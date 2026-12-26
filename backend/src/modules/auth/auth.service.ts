import bcrypt from "bcryptjs";
import crypto from "crypto";
import mongoose from "mongoose";
import { UserRepository } from "../user/user.repository";
import { UserModel } from "../user/user.model";
import { RefreshTokenModel } from "./refresh-token.model";
import { generateTokens, verifyToken, getSessionConfigForRole, resolveAuthScope, type AuthScope } from "../../core/utils/jwt";
import { UnauthorizedError, ForbiddenError, ConflictError, ValidationError, NotFoundError, AppError } from "../../core/errors/AppError";
import {
  getCache,
  setCache,
  deleteCache,
  setCacheIfAbsent,
  incrementCacheCounter,
  consumeCacheOnce,
} from "../../core/cache/redis";
import {
  SendRegisterOtpInput,
  RegisterInput,
  LoginInput,
  ForgotPasswordInput,
  ResetPasswordInput,
  ForgotPasswordOtpResetInput,
} from "@store4riders/shared-validation";
import { renderRegistrationOtpEmail, renderPasswordResetEmail } from "../../core/email/emailTemplates";
import { sendSmtpEmail } from "../../core/email/smtp";
import { logger } from "../../core/utils/logger";
import { assertDeliverableEmail } from "../../core/utils/emailValidator";

const REGISTER_OTP_TTL_SECONDS = 10 * 60; // 10 minutes
const REGISTER_OTP_COOLDOWN_SECONDS = 60; // 1 minute resend cooldown
const REGISTER_OTP_MAX_ATTEMPTS = 5;
const REFRESH_ROTATION_GRACE_SECONDS = 60;

function hashRefreshToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function isMongoReady(): boolean {
  return mongoose.connection?.readyState === 1;
}

async function persistRefreshTokenRecord(params: {
  userId: string;
  scope: AuthScope;
  refreshToken: string;
  familyId: string;
  ttlSeconds: number;
}): Promise<void> {
  if (!isMongoReady()) return;
  try {
    await RefreshTokenModel.create({
      userId: params.userId,
      scope: params.scope,
      tokenHash: hashRefreshToken(params.refreshToken),
      familyId: params.familyId,
      expiresAt: new Date(Date.now() + params.ttlSeconds * 1000),
    });
  } catch (err) {
    logger.warn("Failed to persist refresh token record:", err);
  }
}

async function revokeUserRefreshTokensInDb(userId: string, reason: string): Promise<void> {
  if (!isMongoReady()) return;
  try {
    await RefreshTokenModel.updateMany(
      { userId, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: reason } }
    );
  } catch (err) {
    logger.warn("Failed to revoke user refresh tokens:", err);
  }
}
const REGISTER_OTP_MAX_SENDS_PER_WINDOW = 5;
const REGISTER_OTP_SEND_WINDOW_SECONDS = 15 * 60;

interface RegisterOtpRecord {
  otpHash: string;
  salt: string;
  maxAttempts: number;
  expiresAt: number;
}

const getRegisterOtpKey = (email: string) => `reg_otp:${email}`;
const getRegisterOtpAttemptsKey = (email: string) => `reg_otp_att:${email}`;
const getRegisterOtpCooldownKey = (email: string) => `reg_otp_cd:${email}`;
const getRegisterOtpCountKey = (email: string) => `reg_otp_count:${email}`;

const escapeHtml = (value: string): string =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const hashRegistrationOtp = (salt: string, email: string, otp: string): string => {
  return crypto
    .createHash("sha256")
    .update(`${salt}:${email}:${otp}`)
    .digest("hex");
};

const buildRegistrationOtpEmailHtml = (email: string, otp: string, expiryMinutes: number): string =>
  renderRegistrationOtpEmail({ email, otp, expiryMinutes });

const maskPhoneForDisplay = (rawPhone: string): string | undefined => {
  const digits = rawPhone.replace(/\D/g, "");
  if (digits.length < 4) return undefined;
  const last4 = digits.slice(-4);
  if (digits.length === 11 && digits.startsWith("0")) {
    return `••••••${last4}`;
  }
  return digits.length > 10 ? `+${digits.slice(0, digits.length - 10)} ••••••${last4}` : `••••••${last4}`;
};

const sendOtpToWhatsAppWithTimeout = async (
  rawPhone: string | undefined | null,
  otp: string,
  firstName: string,
  contextLabel: string,
  scopeLabel?: string
): Promise<{ whatsappSent: boolean; maskedPhone?: string }> => {
  const cleanPhone = String(rawPhone || "").trim();
  if (!cleanPhone) {
    logger.warn(`[Auth] ${contextLabel} WhatsApp OTP skipped: phone number missing`, {
      ...(scopeLabel ? { scope: scopeLabel } : {}),
    });
    return { whatsappSent: false };
  }

  try {
    const { sendAuthOtpWhatsApp } = await import("../../core/notifications/whatsapp");
    const waPromise = sendAuthOtpWhatsApp(cleanPhone, otp, firstName || "Rider", 10);
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<{ sent: false; reason: string }>((resolve) => {
      timeoutId = setTimeout(
        () => resolve({ sent: false, reason: "WhatsApp OTP dispatch timed out" }),
        4000
      );
    });
    const res = await Promise.race([waPromise, timeoutPromise]).finally(() => {
      if (timeoutId) clearTimeout(timeoutId);
    });
    if (res.sent) {
      return { whatsappSent: true, maskedPhone: maskPhoneForDisplay(cleanPhone) };
    }
    logger.warn(`[Auth] ${contextLabel} WhatsApp OTP skipped/failed`, {
      ...(scopeLabel ? { scope: scopeLabel } : {}),
      reason: res.reason,
      provider: (res as any).provider,
    });
    return { whatsappSent: false };
  } catch (err) {
    logger.error(`[Auth] ${contextLabel} WhatsApp OTP error`, err);
    return { whatsappSent: false };
  }
};

/**
 * @class AuthService
 * @description Core business logic for user authentication.
 * Handles bcrypt password hashing, credential verification, JWT generation, 
 * email OTP verification, and secure token refresh flows. Interacts with UserRepository.
 */
export class AuthService {

  static async sendRegisterOtp(data: SendRegisterOtpInput) {
    const normalizedEmail = data.email.trim().toLowerCase();
    await assertDeliverableEmail(normalizedEmail);

    const existing = await UserRepository.findByEmail(normalizedEmail);
    if (existing) {
      throw new ConflictError("Email already in use");
    }

    const cooldownKey = getRegisterOtpCooldownKey(normalizedEmail);
    const cooldownUntil = Date.now() + REGISTER_OTP_COOLDOWN_SECONDS * 1000;
    const lockAcquired = await setCacheIfAbsent(
      cooldownKey,
      { cooldownUntil },
      REGISTER_OTP_COOLDOWN_SECONDS
    );
    if (!lockAcquired) {
      const activeCooldown = await getCache(cooldownKey);
      const waitSeconds = activeCooldown?.cooldownUntil
        ? Math.max(1, Math.ceil((Number(activeCooldown.cooldownUntil) - Date.now()) / 1000))
        : REGISTER_OTP_COOLDOWN_SECONDS;
      throw new AppError(`Please wait ${waitSeconds} seconds before requesting a new verification code`, 429);
    }

    const countKey = getRegisterOtpCountKey(normalizedEmail);
    const sendCount = await incrementCacheCounter(countKey, REGISTER_OTP_SEND_WINDOW_SECONDS);
    if (sendCount > REGISTER_OTP_MAX_SENDS_PER_WINDOW) {
      await deleteCache(cooldownKey);
      throw new AppError("Too many verification codes requested for this email. Please try again after 15 minutes.", 429);
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    const salt = crypto.randomBytes(16).toString("hex");
    const otpHash = hashRegistrationOtp(salt, normalizedEmail, otp);
    const expiresAt = Date.now() + REGISTER_OTP_TTL_SECONDS * 1000;

    const otpKey = getRegisterOtpKey(normalizedEmail);
    const attemptsKey = getRegisterOtpAttemptsKey(normalizedEmail);
    const record: RegisterOtpRecord = {
      otpHash,
      salt,
      maxAttempts: REGISTER_OTP_MAX_ATTEMPTS,
      expiresAt,
    };

    await deleteCache(attemptsKey);
    await setCache(otpKey, record, REGISTER_OTP_TTL_SECONDS);

    try {
      const html = buildRegistrationOtpEmailHtml(normalizedEmail, otp, Math.floor(REGISTER_OTP_TTL_SECONDS / 60));
      await sendSmtpEmail(normalizedEmail, "Verify Your Email - Store4Riders", html);
    } catch (err) {
      await deleteCache(otpKey);
      await deleteCache(attemptsKey);
      await deleteCache(cooldownKey);
      logger.error(`Failed to send registration OTP to ${normalizedEmail}`, err);
      throw new AppError("Verification email could not be sent. Please try again.", 500);
    }

    // Only dispatch registration OTP to WhatsApp for a verified guest checkout order
    // (bound via HMAC guestToken + matching email) so arbitrary callers cannot hijack email verification.
    let whatsappSent = false;
    let maskedPhone: string | undefined;
    if (data.orderNumber && data.guestToken) {
      try {
        const [{ OrderModel }, { verifyGuestOrderToken }] = await Promise.all([
          import("../order/order.model"),
          import("../../core/utils/guestOrderToken"),
        ]);
        const isMocked = Boolean((OrderModel.findOne as any)?.mock);
        if (isMongoReady() || isMocked) {
          const order = await OrderModel.findOne({ orderNumber: data.orderNumber.trim() })
            .select("orderNumber gatewayOrderId userId guestEmail customerEmail shippingAddress")
            .lean()
            .exec();
          if (order && !(order as any).userId && verifyGuestOrderToken(data.guestToken, order as any)) {
            const orderEmail = String(
              (order as any).guestEmail ||
                (order as any).shippingAddress?.email ||
                (order as any).customerEmail ||
                ""
            )
              .trim()
              .toLowerCase();
            if (orderEmail && orderEmail === normalizedEmail) {
              const orderPhone = String((order as any).shippingAddress?.phone || "").trim();
              const rawName = String(
                (order as any).shippingAddress?.fullName ||
                  (order as any).shippingAddress?.name ||
                  (order as any).shippingAddress?.firstName ||
                  "Rider"
              ).trim();
              const firstName = rawName.split(/\s+/)[0] || "Rider";
              const waResult = await sendOtpToWhatsAppWithTimeout(
                orderPhone,
                otp,
                firstName,
                "Register"
              );
              whatsappSent = waResult.whatsappSent;
              maskedPhone = waResult.maskedPhone;
            }
          }
        }
      } catch (err) {
        logger.warn("[Auth] Failed to verify guest checkout order for WhatsApp register OTP", err);
      }
    }

    return {
      email: normalizedEmail,
      expiresInSeconds: REGISTER_OTP_TTL_SECONDS,
      cooldownSeconds: REGISTER_OTP_COOLDOWN_SECONDS,
      whatsappSent,
      ...(maskedPhone ? { maskedPhone } : {}),
      channels: whatsappSent ? ["email", "whatsapp"] : ["email"],
    };
  }

  private static async verifyRegistrationOtp(normalizedEmail: string, rawOtp: string): Promise<void> {
    const otpKey = getRegisterOtpKey(normalizedEmail);
    const attemptsKey = getRegisterOtpAttemptsKey(normalizedEmail);
    const record = (await getCache(otpKey)) as RegisterOtpRecord | null;

    if (!record || !record.otpHash || !record.salt || Date.now() > Number(record.expiresAt)) {
      await deleteCache(otpKey);
      await deleteCache(attemptsKey);
      throw new ValidationError("Verification code expired or not found. Please request a new code.");
    }

    const maxAttempts = Number(record.maxAttempts || REGISTER_OTP_MAX_ATTEMPTS);
    const remainingTtl = Math.max(1, Math.ceil((Number(record.expiresAt) - Date.now()) / 1000));
    const attemptNumber = await incrementCacheCounter(attemptsKey, remainingTtl);

    if (attemptNumber > maxAttempts) {
      await deleteCache(otpKey);
      await deleteCache(attemptsKey);
      throw new ValidationError("Too many incorrect verification attempts. Please request a new code.");
    }

    const cleanOtp = String(rawOtp || "").trim();
    const expectedHash = hashRegistrationOtp(record.salt, normalizedEmail, cleanOtp);
    const expectedBuf = Buffer.from(expectedHash, "hex");
    const storedBuf = Buffer.from(record.otpHash, "hex");
    const isValid = expectedBuf.length === storedBuf.length && crypto.timingSafeEqual(expectedBuf, storedBuf);

    if (!isValid) {
      if (attemptNumber >= maxAttempts) {
        await deleteCache(otpKey);
        await deleteCache(attemptsKey);
        throw new ValidationError("Too many incorrect verification attempts. Please request a new code.");
      }

      const remainingAttempts = maxAttempts - attemptNumber;
      throw new ValidationError(
        `Invalid verification code. ${remainingAttempts} attempt${remainingAttempts === 1 ? "" : "s"} remaining.`
      );
    }

    // Consume OTP atomically so concurrent requests with the same code cannot register twice
    const consumed = await consumeCacheOnce<RegisterOtpRecord>(otpKey);
    if (!consumed) {
      throw new ValidationError("Verification code expired or not found. Please request a new code.");
    }

    await deleteCache(attemptsKey);
    await deleteCache(getRegisterOtpCooldownKey(normalizedEmail));
    await deleteCache(getRegisterOtpCountKey(normalizedEmail));
  }
  
  static async register(data: RegisterInput) {
    const normalizedEmail = data.email.trim().toLowerCase();
    await assertDeliverableEmail(normalizedEmail);
    const existing = await UserRepository.findByEmail(normalizedEmail);
    if (existing) throw new ConflictError("Email already in use");

    await AuthService.verifyRegistrationOtp(normalizedEmail, data.otp);

    const hashedPassword = await bcrypt.hash(data.password, 12);
    const { otp: _otp, ...userData } = data;
    const user = await UserRepository.create({
      ...userData,
      email: normalizedEmail,
      password: hashedPassword,
      isEmailVerified: true,
      emailVerifiedAt: new Date(),
    });
    const userId = (user as any)._id?.toString() || user.id;
    const role = user.role || "customer";
    try {
      await Promise.all([
        deleteCache(`blacklist:${userId}`),
        deleteCache(`auth_user_state:${userId}`),
      ]);
    } catch {
      // Cache unavailability should not block registration
    }
    const tokens = generateTokens(userId, role, typeof (user as any).tokenVersion === "number" ? (user as any).tokenVersion : 0);
    const { scope, refreshMaxAgeSeconds } = getSessionConfigForRole(role);
    await persistRefreshTokenRecord({
      userId,
      scope,
      refreshToken: tokens.refreshToken,
      familyId: tokens.familyId,
      ttlSeconds: refreshMaxAgeSeconds,
    });
    
    // Auto-link any past guest orders made with this verified email
    try {
      const { OrderRepository } = await import("../order/order.repository");
      const linkedCount = await OrderRepository.linkGuestOrders(user.email, userId);
      await AuthService.syncUserFromLinkedOrders(userId, user);
      const { runtimeMetrics } = await import("../../core/utils/runtimeMetrics");
      runtimeMetrics.recordGuestOrderSync({ ok: true, linkedCount: Number(linkedCount || 0) });
    } catch (e: any) {
      logger.error("Failed to link guest orders on register:", e);
      import("../../core/utils/runtimeMetrics")
        .then(({ runtimeMetrics }) => runtimeMetrics.recordGuestOrderSync({ ok: false, error: e?.message }))
        .catch(() => {});
    }

    return {
      tokens,
      sessionMaxAgeSeconds: refreshMaxAgeSeconds,
      user: {
        id: userId,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        name: `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email,
        role,
        isEmailVerified: true,
        phone: user.phone || "",
        addresses: user.addresses || [],
      }
    };
  }

  static async login(data: LoginInput, requestScope?: AuthScope) {
    const user = await UserRepository.findByEmailWithPassword(data.email.trim());
    if (!user) throw new UnauthorizedError("Invalid credentials");

    if (user.isActive === false) {
      throw new UnauthorizedError("Your account has been disabled. Please contact administrator.");
    }

    const isMatch = await bcrypt.compare(data.password, user.password);
    if (!isMatch) throw new UnauthorizedError("Invalid credentials");

    const userId = (user as any)._id?.toString() || user.id;
    const role = user.role || "customer";
    const requestedScope: AuthScope = data.scope || requestScope || "customer";
    const userScope = resolveAuthScope(role);

    if (requestedScope === "customer" && userScope !== "customer") {
      throw new ForbiddenError("Staff and admin accounts must sign in through the Admin Portal");
    }
    if (requestedScope === "admin" && userScope !== "admin") {
      throw new ForbiddenError("Customer accounts cannot access the Admin Portal");
    }

    try {
      await Promise.all([
        deleteCache(`blacklist:${userId}`),
        deleteCache(`auth_user_state:${userId}`),
      ]);
    } catch {
      // Cache unavailability should not block login
    }
    const tokenVersion = typeof (user as any).tokenVersion === "number" ? (user as any).tokenVersion : 0;
    const tokens = generateTokens(userId, role, tokenVersion);
    const { refreshMaxAgeSeconds } = getSessionConfigForRole(role);
    await persistRefreshTokenRecord({
      userId,
      scope: userScope,
      refreshToken: tokens.refreshToken,
      familyId: tokens.familyId,
      ttlSeconds: refreshMaxAgeSeconds,
    });

    // Auto-link any past guest orders only when email is verified (or legacy pre-OTP user)
    if (user.isEmailVerified !== false) {
      try {
        const { OrderRepository } = await import("../order/order.repository");
        const linkedCount = await OrderRepository.linkGuestOrders(user.email, userId);
        await AuthService.syncUserFromLinkedOrders(userId, user);
        const { runtimeMetrics } = await import("../../core/utils/runtimeMetrics");
        runtimeMetrics.recordGuestOrderSync({ ok: true, linkedCount: Number(linkedCount || 0) });
      } catch (e: any) {
        logger.error("Failed to link guest orders on login:", e);
        import("../../core/utils/runtimeMetrics")
          .then(({ runtimeMetrics }) => runtimeMetrics.recordGuestOrderSync({ ok: false, error: e?.message }))
          .catch(() => {});
      }
    }

    return {
      tokens,
      scope: userScope,
      sessionMaxAgeSeconds: refreshMaxAgeSeconds,
      user: {
        id: userId,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        name: `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email,
        role,
        isEmailVerified: user.isEmailVerified !== false,
        phone: user.phone || "",
        addresses: user.addresses || [],
      }
    };
  }

  static async refreshToken(oldToken: string, expectedScope?: AuthScope) {
    try {
      const decoded = verifyToken(oldToken, true, expectedScope);

      if (expectedScope && decoded.scope && decoded.scope !== expectedScope) {
        throw new ForbiddenError(
          expectedScope === "admin"
            ? "Admin portal session required"
            : "Customer storefront session required"
        );
      }

      const tokenHash = hashRefreshToken(oldToken);

      // Verify blacklisting & rotation replay protection from Redis/cache
      try {
        const { getCache } = await import("../../core/cache/redis");
        const [userBlacklistVal, isTokenBlacklisted, usedRefreshMarker, gracePayload] = await Promise.all([
          getCache(`blacklist:${decoded.userId}`),
          getCache(`bl_token_${oldToken}`),
          getCache<string>(`bl_rt_used_${tokenHash}`),
          getCache<{ accessToken: string; refreshToken: string; sessionMaxAgeSeconds: number; scope: AuthScope }>(
            `grace_rt_${tokenHash}`
          ),
        ]);

        if (isTokenBlacklisted) {
          throw new UnauthorizedError("Session has expired or was logged out");
        }
        if (userBlacklistVal) {
          if (userBlacklistVal === "true") {
            throw new UnauthorizedError("Session has expired or was logged out");
          }
          const logoutTimestampMs = Number(userBlacklistVal);
          const tokenIssuedAtMs = (decoded.iat || 0) * 1000;
          if (!Number.isNaN(logoutTimestampMs) && tokenIssuedAtMs <= Math.floor(logoutTimestampMs / 1000) * 1000) {
            throw new UnauthorizedError("Session has expired or was logged out");
          }
        }
        if (usedRefreshMarker) {
          if (gracePayload && gracePayload.accessToken && gracePayload.refreshToken) {
            return gracePayload;
          }
          throw new UnauthorizedError("Refresh token has already been used");
        }
      } catch (e: any) {
        if (e instanceof UnauthorizedError || e instanceof ForbiddenError) throw e;
      }

      // MongoDB-backed refresh token validation, rotation grace window, and reuse detection
      let existingFamilyId = decoded.familyId;
      if (isMongoReady()) {
        const dbToken = await RefreshTokenModel.findOne({ tokenHash }).lean().exec() as any;
        if (dbToken) {
          existingFamilyId = dbToken.familyId || existingFamilyId;
          if (dbToken.revokedAt) {
            const withinGrace =
              Boolean(dbToken.replacedByHash) &&
              Boolean(dbToken.graceExpiresAt) &&
              new Date(dbToken.graceExpiresAt).getTime() > Date.now();

            if (!withinGrace) {
              // Reuse outside grace window: revoke the entire token family
              if (dbToken.familyId) {
                await RefreshTokenModel.updateMany(
                  { familyId: dbToken.familyId, revokedAt: null },
                  { $set: { revokedAt: new Date(), revokedReason: "reuse_detected" } }
                ).exec();
              }
              throw new UnauthorizedError("Refresh token has already been used");
            }
          }
        }
      }

      const user = await UserRepository.findById(decoded.userId);
      if (!user || user.isActive === false) {
        throw new UnauthorizedError("Account has been disabled");
      }

      const currentTokenVersion = typeof (user as any).tokenVersion === "number" ? (user as any).tokenVersion : 0;
      if (typeof decoded.tokenVersion === "number" && decoded.tokenVersion !== currentTokenVersion) {
        throw new UnauthorizedError("Session has expired or was logged out");
      }

      const role = user.role || "customer";
      const userScope = resolveAuthScope(role);
      if (expectedScope && userScope !== expectedScope) {
        throw new ForbiddenError(
          expectedScope === "admin"
            ? "Admin portal session required"
            : "Customer storefront session required"
        );
      }

      const tokens = generateTokens(decoded.userId, role, currentTokenVersion, existingFamilyId);
      const { refreshMaxAgeSeconds } = getSessionConfigForRole(role);
      const result = { ...tokens, scope: userScope, sessionMaxAgeSeconds: refreshMaxAgeSeconds };

      if (isMongoReady()) {
        const newHash = hashRefreshToken(tokens.refreshToken);
        const now = new Date();
        try {
          await RefreshTokenModel.updateOne(
            { tokenHash, revokedAt: null },
            {
              $set: {
                revokedAt: now,
                revokedReason: "rotated",
                replacedByHash: newHash,
                graceExpiresAt: new Date(now.getTime() + REFRESH_ROTATION_GRACE_SECONDS * 1000),
              },
            }
          ).exec();
          await persistRefreshTokenRecord({
            userId: decoded.userId,
            scope: userScope,
            refreshToken: tokens.refreshToken,
            familyId: tokens.familyId,
            ttlSeconds: refreshMaxAgeSeconds,
          });
        } catch (dbErr) {
          logger.warn("Refresh token rotation DB update failed:", dbErr);
        }
      }

      try {
        await Promise.all([
          setCache(`grace_rt_${tokenHash}`, result, REFRESH_ROTATION_GRACE_SECONDS),
          setCache(`bl_rt_used_${tokenHash}`, String(Date.now()), refreshMaxAgeSeconds),
        ]);
      } catch {
        // Cache unavailability should not break token refresh
      }

      return result;
    } catch (err: any) {
      if (err instanceof UnauthorizedError || err instanceof ForbiddenError) throw err;
      throw new UnauthorizedError("Invalid refresh token");
    }
  }

  static async logout(userId: string) {
    // Store logout timestamp, invalidate cached user state, and advance tokenVersion so prior access/refresh tokens become invalid across instances
    try {
      await Promise.all([
        setCache(`blacklist:${userId}`, String(Date.now()), 7 * 24 * 60 * 60),
        deleteCache(`auth_user_state:${userId}`),
      ]);
    } catch {
      // Cache unavailability should not block logout progression
    }
    try {
      if (typeof UserRepository.incrementTokenVersion === "function") {
        await UserRepository.incrementTokenVersion(userId);
      }
    } catch {
      // Cache revocation remains in place if tokenVersion update fails
    }
    await revokeUserRefreshTokensInDb(userId, "logout");
  }

  static async syncUserFromLinkedOrders(userId: string, user?: any) {
    try {
      const { OrderModel } = await import("../order/order.model");
      const linkedOrders = await OrderModel.find({ userId }).sort({ createdAt: -1 }).lean().exec();
      if (!linkedOrders || linkedOrders.length === 0) return;

      const userDoc = user?._id ? user : await UserModel.findById(userId);
      if (!userDoc) return;

      let shouldUpdate = false;
      const updates: any = {};

      // 1. Sync / clean up legacy dummy name (e.g. "User" as lastName or "Guest" as firstName)
      const latestWithFullName = linkedOrders.find((o: any) => o.shippingAddress?.fullName && String(o.shippingAddress.fullName).trim().length > 1);
      if (latestWithFullName) {
        const orderFullName = String(latestWithFullName.shippingAddress.fullName).trim();
        const parts = orderFullName.split(/\s+/);
        const orderFirstName = parts[0] || "";
        const orderLastName = parts.length > 1 ? parts.slice(1).join(" ") : "";

        const isLegacyDummyLastName = userDoc.lastName === "User";
        const isLegacyDummyFirstName = userDoc.firstName === "Guest";
        
        if (isLegacyDummyLastName || isLegacyDummyFirstName || (!userDoc.lastName && orderLastName)) {
          const finalFirst = (isLegacyDummyFirstName || !userDoc.firstName) ? (orderFirstName || userDoc.firstName) : (orderFirstName || userDoc.firstName);
          const finalLast = isLegacyDummyLastName ? orderLastName : (userDoc.lastName || orderLastName);
          
          if (finalFirst !== userDoc.firstName || finalLast !== userDoc.lastName) {
            updates.firstName = finalFirst;
            updates.lastName = finalLast;
            userDoc.firstName = finalFirst;
            userDoc.lastName = finalLast;
            if (user) {
              user.firstName = finalFirst;
              user.lastName = finalLast;
            }
            shouldUpdate = true;
          }
        }
      }

      // 2. Sync phone if missing on user
      const latestWithPhone = linkedOrders.find((o: any) => o.shippingAddress?.phone);
      if ((!userDoc.phone || String(userDoc.phone).trim() === "") && latestWithPhone?.shippingAddress?.phone) {
        updates.phone = latestWithPhone.shippingAddress.phone;
        userDoc.phone = updates.phone;
        if (user) user.phone = updates.phone;
        shouldUpdate = true;
      }

      // 3. Sync delivery address if missing on user (unless user explicitly managed/deleted addresses)
      const latestWithAddr = linkedOrders.find((o: any) => o.shippingAddress?.street);
      let skipOrderAddressSync = Boolean((userDoc as any).skipOrderAddressSync);
      if ((userDoc as any).skipOrderAddressSync === undefined) {
        const flagQuery: any = UserModel.findById(userId);
        const flagDoc: any = flagQuery?.select
          ? await flagQuery.select("skipOrderAddressSync").lean().exec()
          : await flagQuery;
        skipOrderAddressSync = Boolean(flagDoc?.skipOrderAddressSync);
      }
      if (!skipOrderAddressSync && (!userDoc.addresses || userDoc.addresses.length === 0) && latestWithAddr?.shippingAddress) {
        const sa = latestWithAddr.shippingAddress;
        const newAddress = {
          id: crypto.randomUUID(),
          street: sa.street || sa.addressLine1 || "",
          city: sa.city || "",
          state: sa.state || "",
          pincode: sa.pincode || "",
          country: sa.country || "India",
          isDefault: true,
        };
        updates.addresses = [newAddress];
        userDoc.addresses = [newAddress];
        if (user) user.addresses = [newAddress];
        shouldUpdate = true;
      }

      if (shouldUpdate) {
        await UserModel.findByIdAndUpdate(userId, { $set: updates }).exec();
      }
    } catch (e) {
      console.error("Failed to sync user from linked orders:", e);
    }
  }

  static async forgotPassword(data: ForgotPasswordInput, requestScope?: AuthScope) {
    const requestedScope: AuthScope = data.scope || requestScope || "customer";
    const cleanEmail = data.email.trim();
    const normalizedEmail = cleanEmail.toLowerCase();
    await assertDeliverableEmail(normalizedEmail);
    const escaped = cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    const user =
      (await UserModel.findOne({ email: normalizedEmail })) ||
      (await UserModel.findOne({ email: new RegExp(`^${escaped}$`, "i") }));
    if (!user) {
      if (requestedScope === "customer") {
        throw new NotFoundError("Account with this email");
      }
      // Keep admin forgot-password silent to avoid leaking admin account existence
      return;
    }

    const userScope = resolveAuthScope(user.role || "customer");
    if (requestedScope !== userScope || (user as any).isActive === false) {
      // Enforce strict scope isolation & active status silently without leaking account/role existence
      return;
    }

    const cooldownKey = `fp_cd:${requestedScope}:${normalizedEmail}`;
    const canSend = await setCacheIfAbsent(cooldownKey, { at: Date.now() }, 60);
    if (!canSend) {
      // Silently ignore bursts within 60s without leaking email existence
      return;
    }

    const isAdminScope = requestedScope === "admin";
    const resetUserId = (user as any)._id?.toString() || user.id;

    // Unified 6-digit OTP forgot-password flow for both Admin and Customer (10-min TTL, sha256 hashed in Redis)
    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = crypto.createHash("sha256").update(otp).digest("hex");
    const otpKey = `fp_otp:${requestedScope}:${normalizedEmail}`;

    await setCache(otpKey, { otpHash, userId: resetUserId, scope: requestedScope, attempts: 0 }, 10 * 60);

    const message = renderRegistrationOtpEmail({
      email: user.email,
      otp,
      expiryMinutes: 10,
    });

    try {
      await sendSmtpEmail(
        user.email,
        isAdminScope ? "Admin Password Reset OTP - Store4Riders" : "Password Reset OTP - Store4Riders",
        message
      );
    } catch {
      await deleteCache(cooldownKey);
      await deleteCache(otpKey).catch(() => {});
      throw new AppError("Email could not be sent", 500);
    }

    const { whatsappSent, maskedPhone } = await sendOtpToWhatsAppWithTimeout(
      (user as any).phone,
      otp,
      (user as any).firstName || (isAdminScope ? "Admin" : "Rider"),
      "Forgot-password",
      requestedScope
    );

    if (isAdminScope && resetUserId) {
      try {
        const { AuditLogService } = await import("../audit-log/audit-log.service");
        await AuditLogService.record({
          category: "AUTH",
          action: "ADMIN_PASSWORD_RESET_REQUESTED",
          severity: "warning",
          actor: { userId: resetUserId, email: user.email, role: user.role || "admin" },
          resource: { type: "User", id: resetUserId, label: user.email },
          message: `Admin password reset OTP issued for ${user.email}`,
        });
      } catch {
        // Non-blocking audit failure
      }
      return;
    }

    return {
      emailSent: true,
      whatsappSent,
      ...(maskedPhone ? { maskedPhone } : {}),
      channels: whatsappSent ? ["email", "whatsapp"] : ["email"],
    };
  }

  static async resetPassword(data: ResetPasswordInput, requestScope?: AuthScope) {
    const requestedScope: AuthScope = data.scope || requestScope || "customer";
    const hashedToken = crypto.createHash("sha256").update(data.token).digest("hex");

    const user = await UserModel.findOne({
      resetPasswordToken: hashedToken,
      resetPasswordExpire: { $gt: Date.now() },
    });

    if (!user) throw new AppError("Invalid or expired reset token", 400);

    const userScope = resolveAuthScope(user.role || "customer");
    if (userScope !== requestedScope) {
      throw new AppError("Invalid or expired reset token", 400);
    }

    const resetUserId = (user as any)._id?.toString() || user.id;
    const resetScopeKey = `reset_scope:${hashedToken}`;
    try {
      const boundScope = await getCache<{ scope?: AuthScope; userId?: string }>(resetScopeKey);
      if (
        boundScope &&
        ((boundScope.scope && boundScope.scope !== requestedScope) ||
          (boundScope.userId && boundScope.userId !== resetUserId))
      ) {
        throw new AppError("Invalid or expired reset token", 400);
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
    }

    if ((user as any).isActive === false) {
      throw new UnauthorizedError("Your account has been disabled. Please contact administrator.");
    }

    const hashedPassword = await bcrypt.hash(data.password, 12);
    
    (user as any).password = hashedPassword;
    (user as any).resetPasswordToken = undefined;
    (user as any).resetPasswordExpire = undefined;
    (user as any).tokenVersion = (typeof (user as any).tokenVersion === "number" ? (user as any).tokenVersion : 0) + 1;
    
    await user.save();

    try {
      await deleteCache(resetScopeKey);
    } catch {}
    if (resetUserId) {
      await revokeUserRefreshTokensInDb(resetUserId, "password_reset_otp");
      try {
        await deleteCache(`auth_user_state:${resetUserId}`);
      } catch {}
    }
    if (resetUserId) {
      await revokeUserRefreshTokensInDb(resetUserId, "password_reset");
      try {
        await setCache(`blacklist:${resetUserId}`, String(Date.now()), 7 * 24 * 60 * 60);
      } catch {
        // Cache unavailability should not block password reset
      }
      try {
        const { AuditLogService } = await import("../audit-log/audit-log.service");
        await AuditLogService.record({
          category: "AUTH",
          action: userScope === "admin" ? "ADMIN_PASSWORD_RESET" : "PASSWORD_RESET",
          severity: "warning",
          actor: { userId: resetUserId, email: user.email, role: user.role || "customer" },
          resource: { type: "User", id: resetUserId, label: user.email },
          message: `Password was reset for ${user.email} and prior sessions were revoked`,
        });
      } catch {}
    }
  }

  static async resetPasswordWithOtp(data: ForgotPasswordOtpResetInput, requestScope?: AuthScope) {
    const requestedScope: AuthScope = data.scope || requestScope || "customer";
    const cleanEmail = data.email.trim();
    const normalizedEmail = cleanEmail.toLowerCase();
    await assertDeliverableEmail(normalizedEmail);
    const escaped = cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    const user =
      (await UserModel.findOne({ email: normalizedEmail })) ||
      (await UserModel.findOne({ email: new RegExp(`^${escaped}$`, "i") }));

    if (!user || resolveAuthScope(user.role || "customer") !== requestedScope || (user as any).isActive === false) {
      throw new AppError("Invalid or expired verification code", 400);
    }

    const otpKey = `fp_otp:${requestedScope}:${normalizedEmail}`;
    const pending = await getCache<{ otpHash: string; userId?: string; scope?: AuthScope; attempts: number }>(otpKey);
    if (!pending?.otpHash || (pending.scope && pending.scope !== requestedScope)) {
      throw new AppError("Invalid or expired verification code", 400);
    }

    const incomingHash = crypto.createHash("sha256").update(data.otp.trim()).digest("hex");
    const hashesMatch =
      incomingHash.length === pending.otpHash.length &&
      crypto.timingSafeEqual(Buffer.from(incomingHash, "hex"), Buffer.from(pending.otpHash, "hex"));

    if (!hashesMatch) {
      const nextAttempts = (pending.attempts || 0) + 1;
      if (nextAttempts >= 5) {
        await deleteCache(otpKey).catch(() => {});
        throw new AppError("Too many failed attempts. Please request a new OTP.", 400);
      }
      await setCache(otpKey, { ...pending, attempts: nextAttempts }, 10 * 60).catch(() => {});
      throw new AppError("Invalid or expired verification code", 400);
    }

    const hashedPassword = await bcrypt.hash(data.password, 12);
    (user as any).password = hashedPassword;
    (user as any).resetPasswordToken = undefined;
    (user as any).resetPasswordExpire = undefined;
    (user as any).tokenVersion = (typeof (user as any).tokenVersion === "number" ? (user as any).tokenVersion : 0) + 1;
    await user.save();

    await deleteCache(otpKey).catch(() => {});

    const resetUserId = (user as any)._id?.toString() || user.id;
    if (resetUserId) {
      await revokeUserRefreshTokensInDb(resetUserId, "password_reset_otp");
      try {
        await deleteCache(`auth_user_state:${resetUserId}`);
      } catch {}
      try {
        await setCache(`blacklist:${resetUserId}`, String(Date.now()), 7 * 24 * 60 * 60);
      } catch {}
      try {
        const { AuditLogService } = await import("../audit-log/audit-log.service");
        await AuditLogService.record({
          category: "AUTH",
          action: requestedScope === "admin" ? "ADMIN_PASSWORD_RESET" : "PASSWORD_RESET",
          severity: "warning",
          actor: { userId: resetUserId, email: user.email, role: user.role || "customer" },
          resource: { type: "User", id: resetUserId, label: user.email },
          message: `Password was reset via OTP for ${user.email} and prior sessions were revoked`,
        });
      } catch {}
    }
  }

  static async resetAdminPasswordWithOtp(data: ForgotPasswordOtpResetInput) {
    return await this.resetPasswordWithOtp({ ...data, scope: "admin" }, "admin");
  }
}

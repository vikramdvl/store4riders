import crypto, { randomUUID } from "crypto";
import { UserRepository } from "./user.repository";
import { IUser, IUserAddress, UserRole } from "@store4riders/shared-types";
import { NotFoundError, ForbiddenError, ConflictError, ValidationError, UnauthorizedError } from "../../core/errors/AppError";
import { getCache, setCache, deleteCache } from "../../core/cache/redis";
import { generateTokens, getSessionConfigForRole, type AuthScope } from "../../core/utils/jwt";

/**
 * @class UserService
 * @description Core business logic for managing user profiles.
 * Highlights:
 * - Completely isolated from HTTP.
 * - Auto-manages address defaults (if a new address is set to default, others are set to false).
 */
export class UserService {
  
  static async getRole(userId: string): Promise<UserRole> {
    if (!userId) {
      throw new UnauthorizedError("Authentication required");
    }
    const user = await UserRepository.findById(userId);
    if (!user || user.isActive === false) {
      throw new ForbiddenError("Account is disabled or no longer exists");
    }
    return user.role || "customer";
  }

  static async getProfile(userId: string): Promise<IUser> {
    const user = await UserRepository.findById(userId);
    if (!user) throw new NotFoundError("User");
    if (user.isActive === false) {
      throw new UnauthorizedError("Account has been disabled");
    }

    const shouldSyncMissingAddress =
      !(user as any).skipOrderAddressSync && (!user.addresses || user.addresses.length === 0);
    const needsSync = !user.phone || !user.phone.trim()
      || shouldSyncMissingAddress
      || user.lastName === "User" || user.firstName === "Guest";

    if (user.email && user.isEmailVerified !== false && needsSync) {
      try {
        const { OrderRepository } = await import("../order/order.repository");
        await OrderRepository.linkGuestOrders(user.email, userId);
        const { AuthService } = await import("../auth/auth.service");
        await AuthService.syncUserFromLinkedOrders(userId, user);
      } catch {}
    }

    return user;
  }

  static async updateProfile(userId: string, data: Partial<IUser>): Promise<IUser> {
    const existing = await UserRepository.findById(userId);
    if (!existing) throw new NotFoundError("User");
    if (existing.isActive === false) {
      throw new UnauthorizedError("Account has been disabled");
    }
    const user = await UserRepository.update(userId, data);
    if (!user) throw new NotFoundError("User");
    return user;
  }

  static async changePassword(
    userId: string,
    currentPass: string,
    newPass: string
  ): Promise<{
    tokens: { accessToken: string; refreshToken: string };
    scope: AuthScope;
    sessionMaxAgeSeconds: number;
  }> {
    const user = await UserRepository.findByIdWithPassword(userId);
    if (!user) throw new NotFoundError("User");
    if (user.isActive === false) {
      throw new UnauthorizedError("Account has been disabled");
    }

    if (!user.password) {
      throw new ValidationError("Account does not have a local password configured");
    }

    const bcrypt = await import("bcryptjs");
    const isMatch = await bcrypt.compare(currentPass, user.password);
    if (!isMatch) {
      throw new ValidationError("Current password is incorrect");
    }

    const hashedPassword = await bcrypt.hash(newPass, 12);
    await UserRepository.update(userId, { password: hashedPassword });

    const fallbackNextVersion = typeof user.tokenVersion === "number" ? user.tokenVersion + 1 : 1;
    const incrementedVersion =
      typeof UserRepository.incrementTokenVersion === "function"
        ? await UserRepository.incrementTokenVersion(userId)
        : null;
    const nextTokenVersion = typeof incrementedVersion === "number" ? incrementedVersion : fallbackNextVersion;
    try {
      const mongoose = (await import("mongoose")).default;
      if (mongoose.connection?.readyState === 1) {
        const { RefreshTokenModel } = await import("../auth/refresh-token.model");
        await RefreshTokenModel.updateMany(
          { userId, revokedAt: null },
          { $set: { revokedAt: new Date(), revokedReason: "password_changed" } }
        ).exec();
      }
    } catch {}

    // Anchor the blacklist timestamp strictly prior to the current second so newly minted tokens (iat)
    // remain valid while prior sessions are rejected alongside the bumped tokenVersion.
    const revocationTimestampMs = Math.max(0, (Math.floor(Date.now() / 1000) - 1) * 1000);
    try {
      await Promise.all([
        setCache(`blacklist:${userId}`, String(revocationTimestampMs), 7 * 24 * 60 * 60),
        deleteCache(`auth_user_state:${userId}`),
      ]);
    } catch {
      // Cache unavailability must not fail password updates once tokenVersion is incremented
    }

    const role = user.role || "customer";
    const tokens = generateTokens(userId, role, nextTokenVersion);
    const { scope, refreshMaxAgeSeconds } = getSessionConfigForRole(role);

    try {
      const { AuditLogService } = await import("../audit-log/audit-log.service");
      await AuditLogService.record({
        category: "AUTH",
        action: "PASSWORD_CHANGED",
        severity: "info",
        actor: { userId, email: user.email, role },
        resource: { type: "User", id: userId, label: user.email },
        message: `Password updated for ${user.email} and prior sessions were revoked`,
      });
    } catch {
      // Audit logging failure must not fail password updates
    }

    return {
      tokens,
      scope,
      sessionMaxAgeSeconds: refreshMaxAgeSeconds,
    };
  }

  static async requestEmailChangeOtp(
    userId: string,
    newEmail: string,
    currentPassword: string
  ): Promise<void> {
    const user = await UserRepository.findByIdWithPassword(userId);
    if (!user) throw new NotFoundError("User");
    if (user.isActive === false) {
      throw new UnauthorizedError("Account has been disabled");
    }
    if (!user.password) {
      throw new ValidationError("Account does not have a local password configured");
    }

    const bcrypt = await import("bcryptjs");
    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      throw new ValidationError("Current password is incorrect");
    }

    const targetEmail = newEmail.trim().toLowerCase();
    const currentEmail = String(user.email || "").trim().toLowerCase();
    if (targetEmail === currentEmail) {
      throw new ValidationError("New email must be different from your current email");
    }

    const existing = await UserRepository.findByEmail(targetEmail);
    if (existing) {
      throw new ConflictError("This email is already in use by another account");
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = crypto.createHash("sha256").update(otp).digest("hex");
    const cacheKey = `email_chg:${userId}`;

    await setCache(cacheKey, { otpHash, newEmail: targetEmail, attempts: 0 }, 10 * 60);

    try {
      const { renderRegistrationOtpEmail } = await import("../../core/email/emailTemplates");
      const { sendSmtpEmail } = await import("../../core/email/smtp");
      const html = renderRegistrationOtpEmail({
        email: targetEmail,
        otp,
        expiryMinutes: 10,
      });
      await sendSmtpEmail(targetEmail, "Verify Your New Email - Store4Riders", html);
    } catch (err) {
      await deleteCache(cacheKey).catch(() => {});
      throw err;
    }
  }

  static async confirmEmailChange(
    userId: string,
    newEmail: string,
    otp: string
  ): Promise<{
    user: IUser;
    tokens: { accessToken: string; refreshToken: string };
    scope: AuthScope;
    sessionMaxAgeSeconds: number;
  }> {
    const user = await UserRepository.findById(userId);
    if (!user) throw new NotFoundError("User");
    if (user.isActive === false) {
      throw new UnauthorizedError("Account has been disabled");
    }

    const targetEmail = newEmail.trim().toLowerCase();
    const oldEmail = String(user.email || "").trim().toLowerCase();
    const cacheKey = `email_chg:${userId}`;

    const pending = await getCache<{ otpHash: string; newEmail: string; attempts: number }>(cacheKey);
    if (!pending || pending.newEmail !== targetEmail) {
      throw new ValidationError("Verification code expired or invalid. Please request a new one.");
    }

    const incomingHash = crypto.createHash("sha256").update(otp.trim()).digest("hex");
    const hashesMatch =
      incomingHash.length === pending.otpHash.length &&
      crypto.timingSafeEqual(Buffer.from(incomingHash, "hex"), Buffer.from(pending.otpHash, "hex"));

    if (!hashesMatch) {
      const nextAttempts = (pending.attempts || 0) + 1;
      if (nextAttempts >= 5) {
        await deleteCache(cacheKey).catch(() => {});
        throw new ValidationError("Too many failed attempts. Please request a new verification code.");
      }
      await setCache(cacheKey, { ...pending, attempts: nextAttempts }, 10 * 60).catch(() => {});
      throw new ValidationError("Invalid verification code");
    }

    const existing = await UserRepository.findByEmail(targetEmail);
    if (existing && String((existing as any)._id || existing.id) !== String(userId)) {
      throw new ConflictError("This email is already in use by another account");
    }

    const updatedUser = await UserRepository.update(userId, {
      email: targetEmail,
      isEmailVerified: true,
      emailVerifiedAt: new Date(),
    } as any);
    if (!updatedUser) throw new NotFoundError("User");

    await deleteCache(cacheKey).catch(() => {});

    const fallbackNextVersion = typeof (user as any).tokenVersion === "number" ? (user as any).tokenVersion + 1 : 1;
    const incrementedVersion =
      typeof UserRepository.incrementTokenVersion === "function"
        ? await UserRepository.incrementTokenVersion(userId)
        : null;
    const nextTokenVersion = typeof incrementedVersion === "number" ? incrementedVersion : fallbackNextVersion;

    const revocationTimestampMs = Math.max(0, (Math.floor(Date.now() / 1000) - 1) * 1000);
    try {
      await Promise.all([
        setCache(`blacklist:${userId}`, String(revocationTimestampMs), 7 * 24 * 60 * 60),
        deleteCache(`auth_user_state:${userId}`),
      ]);
    } catch {
      // Cache unavailability must not fail email update once tokenVersion is incremented
    }

    const role = updatedUser.role || "customer";
    const tokens = generateTokens(userId, role, nextTokenVersion);
    const { scope, refreshMaxAgeSeconds } = getSessionConfigForRole(role);

    try {
      const { AuditLogService } = await import("../audit-log/audit-log.service");
      await AuditLogService.record({
        category: "AUTH",
        action: "EMAIL_CHANGED",
        severity: "warning",
        actor: { userId, email: targetEmail, role },
        resource: { type: "User", id: userId, label: targetEmail },
        changes: { before: { email: oldEmail }, after: { email: targetEmail } },
        message: `Account email changed from ${oldEmail} to ${targetEmail} and prior sessions were revoked`,
      });
    } catch {
      // Audit logging failure must not fail email updates
    }

    return {
      user: updatedUser,
      tokens,
      scope,
      sessionMaxAgeSeconds: refreshMaxAgeSeconds,
    };
  }

  static async getAddresses(userId: string): Promise<IUserAddress[]> {
    const user = await this.getProfile(userId);
    return Array.isArray(user.addresses) ? user.addresses : [];
  }

  static async addAddress(userId: string, data: Omit<IUserAddress, 'id'>): Promise<IUser> {
    const user = await this.getProfile(userId);
    const addresses: IUserAddress[] = Array.isArray(user.addresses) ? [...user.addresses] : [];
    const address: IUserAddress = { ...data, id: randomUUID() };
    
    if (address.isDefault) {
      addresses.forEach(a => (a.isDefault = false));
    } else if (addresses.length === 0) {
      address.isDefault = true;
    }
    
    addresses.push(address);
    return await this.updateProfile(userId, { addresses, skipOrderAddressSync: true } as any);
  }

  static async updateAddress(userId: string, addressId: string, data: Partial<IUserAddress>): Promise<IUser> {
    const user = await this.getProfile(userId);
    const addresses: IUserAddress[] = Array.isArray(user.addresses) ? [...user.addresses] : [];
    const idx = addresses.findIndex(a => a.id === addressId || String((a as any)._id) === addressId);
    if (idx === -1) throw new NotFoundError("Address");
    
    if (data.isDefault) {
      addresses.forEach(a => (a.isDefault = false));
    }
    
    addresses[idx] = {
      ...addresses[idx],
      ...data,
      id: addresses[idx].id || addressId,
    };
    
    return await this.updateProfile(userId, { addresses, skipOrderAddressSync: true } as any);
  }

  static async removeAddress(userId: string, addressId: string): Promise<IUser> {
    const user = await this.getProfile(userId);
    const addresses: IUserAddress[] = (Array.isArray(user.addresses) ? user.addresses : []).filter(
      a => a.id !== addressId && String((a as any)._id) !== addressId
    );
    if (addresses.length > 0 && !addresses.some(a => a.isDefault)) {
      addresses[0].isDefault = true;
    }
    return await this.updateProfile(userId, { addresses, skipOrderAddressSync: true } as any);
  }

  static async getUsers(page: number, limit: number, role?: string, search?: string) {
    const items = await UserRepository.findUsers(page, limit, role, search);
    const totalCount = await UserRepository.countUsers(role, search);
    return { items, totalCount };
  }

  static async createStaffUser(data: {
    email: string;
    password: string;
    firstName: string;
    lastName?: string;
    phone?: string;
    role: UserRole;
  }, requestingUserId?: string): Promise<IUser> {
    const existing = await UserRepository.findByEmail(data.email.toLowerCase().trim());
    if (existing) {
      throw new ConflictError("User with this email already exists");
    }

    if (data.role === "admin" || data.role === "super_admin") {
      if (requestingUserId) {
        const reqRole = await this.getRole(requestingUserId);
        if (reqRole !== "super_admin" && reqRole !== "admin") {
          throw new ForbiddenError("Only Administrators can create Admin users");
        }
      }
    }

    const bcrypt = await import("bcryptjs");
    const hashedPassword = await bcrypt.hash(data.password, 12);

    return await UserRepository.create({
      email: data.email.toLowerCase().trim(),
      password: hashedPassword,
      firstName: data.firstName.trim(),
      lastName: (data.lastName || "").trim(),
      phone: data.phone?.trim(),
      role: data.role,
      isActive: true,
      isEmailVerified: true,
      emailVerifiedAt: new Date(),
      addresses: [],
    });
  }

  static async updateRole(userId: string, role: UserRole, requestingUserId?: string): Promise<IUser> {
    const targetUser = await UserRepository.findById(userId);
    if (!targetUser) throw new NotFoundError("User");

    if (requestingUserId) {
      const reqRole = await this.getRole(requestingUserId);
      if (targetUser.role === "super_admin" && reqRole !== "super_admin") {
        throw new ForbiddenError("Only Super Admin can modify Super Admin roles");
      }
      if (targetUser.role === "admin" && reqRole !== "super_admin") {
        throw new ForbiddenError("Only Super Admin can demote or modify existing Admin accounts");
      }
      if (role === "super_admin" && reqRole !== "super_admin") {
        throw new ForbiddenError("Only Super Admin can assign Super Admin role");
      }
      if (role === "admin" && reqRole !== "super_admin" && reqRole !== "admin") {
        throw new ForbiddenError("Only Administrators can assign Admin role");
      }
    }

    const user = await UserRepository.update(userId, { role });
    if (!user) throw new NotFoundError("User");
    return user;
  }

  static async adminResetStaffPassword(
    targetUserId: string,
    newPassword: string,
    requestingUserId?: string
  ): Promise<IUser> {
    const targetUser = await UserRepository.findById(targetUserId);
    if (!targetUser) throw new NotFoundError("User");

    const targetRole = targetUser.role || "customer";
    if (targetRole === "customer") {
      throw new ForbiddenError("Cannot reset customer password from staff management");
    }

    if (requestingUserId) {
      const reqRole = await this.getRole(requestingUserId);
      if (reqRole !== "super_admin" && reqRole !== "admin") {
        throw new ForbiddenError("Only Administrators can reset staff passwords");
      }
      if ((targetRole === "super_admin" || targetRole === "admin") && reqRole !== "super_admin") {
        throw new ForbiddenError("Only Super Admin can reset Admin or Super Admin passwords");
      }
    }

    const bcrypt = await import("bcryptjs");
    const hashedPassword = await bcrypt.hash(newPassword, 12);

    await UserRepository.update(targetUserId, {
      password: hashedPassword,
      resetPasswordToken: undefined,
      resetPasswordExpire: undefined,
    } as any);

    if (typeof UserRepository.incrementTokenVersion === "function") {
      await UserRepository.incrementTokenVersion(targetUserId);
    }
    try {
      const mongoose = (await import("mongoose")).default;
      if (mongoose.connection?.readyState === 1) {
        const { RefreshTokenModel } = await import("../auth/refresh-token.model");
        await RefreshTokenModel.updateMany(
          { userId: targetUserId, revokedAt: null },
          { $set: { revokedAt: new Date(), revokedReason: "admin_password_reset" } }
        ).exec();
      }
    } catch {}

    const revocationTimestampMs = Math.max(0, (Math.floor(Date.now() / 1000) - 1) * 1000);
    try {
      await Promise.all([
        setCache(`blacklist:${targetUserId}`, String(revocationTimestampMs), 7 * 24 * 60 * 60),
        deleteCache(`auth_user_state:${targetUserId}`),
      ]);
    } catch {
      // Cache unavailability must not fail password reset once tokenVersion is incremented
    }

    return targetUser;
  }

  static async updateStatus(userId: string, isActive: boolean, requestingUserId?: string): Promise<IUser> {
    const targetUser = await UserRepository.findById(userId);
    if (!targetUser) throw new NotFoundError("User");

    if (targetUser.role === "super_admin") {
      throw new ForbiddenError("Super Admin status cannot be modified");
    }

    if (requestingUserId) {
      const reqRole = await this.getRole(requestingUserId);
      if (targetUser.role === "admin" && reqRole !== "super_admin") {
        throw new ForbiddenError("Only Super Admin can enable or disable Admin accounts");
      }
    }

    const user = await UserRepository.update(userId, { isActive });
    if (!user) throw new NotFoundError("User");
    return user;
  }

  static async deleteUser(userId: string, requestingUserId: string): Promise<boolean> {
    const targetUser = await UserRepository.findById(userId);
    if (!targetUser) throw new NotFoundError("User");

    if (userId === requestingUserId) {
      throw new ForbiddenError("You cannot delete your own account");
    }

    if (targetUser.role === "super_admin") {
      throw new ForbiddenError("Super Admin accounts cannot be deleted");
    }

    const reqRole = await this.getRole(requestingUserId);
    if (targetUser.role === "admin" && reqRole !== "super_admin") {
      throw new ForbiddenError("Only Super Admin can delete Admin accounts");
    }

    return await UserRepository.delete(userId);
  }
}

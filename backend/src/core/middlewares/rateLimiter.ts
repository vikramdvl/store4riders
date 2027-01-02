/**
 * @file rateLimiter.ts
 * @description Rate limiting middleware powered by Redis and rate-limiter-flexible.
 * Uses centralized configuration from rateLimit.config.ts.
 */

import crypto from "crypto";
import { NextRequest } from "next/server";
import { RateLimiterRedis, RateLimiterMemory, RateLimiterRes } from "rate-limiter-flexible";
import * as redisModule from "../cache/redis";
import { RateLimitError } from "../errors/AppError";
import { RATE_LIMIT_CONFIG, RateLimitTier, RateLimitRule } from "../config/rateLimit.config";
import { logger } from "../utils/logger";
import { resolveOptionalAuthenticatedContext } from "./auth";

// Store instances of RateLimiterRedis keyed by tier name
const limiterInstances = new Map<string, RateLimiterRedis>();
const memoryLimiterInstances = new Map<string, RateLimiterMemory>();

/**
 * Helper to initialize or retrieve a RateLimiterRedis instance for a given rule
 */
function getLimiter(rule: RateLimitRule): RateLimiterRedis | null {
  let redisClient: { status?: string } | null | undefined;
  try {
    redisClient = (redisModule as { redisClient?: { status?: string } | null }).redisClient;
  } catch {
    return null;
  }
  if (!redisClient || redisClient.status !== "ready") return null;

  if (!limiterInstances.has(rule.keyPrefix)) {
    limiterInstances.set(
      rule.keyPrefix,
      new RateLimiterRedis({
        storeClient: redisClient,
        keyPrefix: rule.keyPrefix,
        points: rule.points,
        duration: rule.duration,
        blockDuration: rule.blockDuration,
        inMemoryBlockOnConsumed: rule.inMemoryBlockOnConsumed,
        inMemoryBlockDuration: rule.inMemoryBlockDuration,
        rejectIfRedisNotReady: true,
      })
    );
  }

  return limiterInstances.get(rule.keyPrefix) || null;
}

/**
 * Helper to initialize or retrieve a RateLimiterMemory instance for fallback
 */
function getMemoryLimiter(rule: RateLimitRule): RateLimiterMemory {
  if (!memoryLimiterInstances.has(rule.keyPrefix)) {
    memoryLimiterInstances.set(
      rule.keyPrefix,
      new RateLimiterMemory({
        keyPrefix: rule.keyPrefix,
        points: rule.points,
        duration: rule.duration,
        blockDuration: rule.blockDuration,
      })
    );
  }
  return memoryLimiterInstances.get(rule.keyPrefix)!;
}

function getRetryAfterSeconds(rejRes: unknown, fallbackDuration: number): number {
  const ms = (rejRes as Partial<RateLimiterRes> | null)?.msBeforeNext;
  if (typeof ms === "number" && Number.isFinite(ms) && ms > 0) {
    return Math.max(1, Math.ceil(ms / 1000));
  }
  return Math.max(1, fallbackDuration);
}

function normalizeRateLimitKey(key: string): string {
  const clean = String(key || "").trim();
  return clean ? clean.slice(0, 128) : "unknown";
}

/**
 * Generic Rate Limit Consumer
 * Consumes points for a key (userId, ip, or ip:emailHash) and throws RateLimitError (HTTP 429) if exceeded.
 */
export async function consumeRateLimit(rule: RateLimitRule, key: string): Promise<void> {
  const safeKey = normalizeRateLimitKey(key);
  const limiter = getLimiter(rule);

  try {
    if (limiter) {
      await limiter.consume(safeKey);
    } else {
      await getMemoryLimiter(rule).consume(safeKey);
    }
  } catch (rejRes) {
    if (rejRes instanceof Error) {
      logger.warn(`Rate limiter Redis error: ${rejRes.message}. Falling back to memory limiter for key ${safeKey}.`);
      try {
        await getMemoryLimiter(rule).consume(safeKey);
      } catch (memRej) {
        throw new RateLimitError(
          rule.errorMessage,
          getRetryAfterSeconds(memRej, rule.blockDuration || rule.duration)
        );
      }
      return;
    }
    throw new RateLimitError(
      rule.errorMessage,
      getRetryAfterSeconds(rejRes, rule.blockDuration || rule.duration)
    );
  }
}

/**
 * Checks whether a key has exhausted its quota WITHOUT consuming a point.
 */
export async function assertRateLimitNotExceeded(rule: RateLimitRule, key: string): Promise<void> {
  const safeKey = normalizeRateLimitKey(key);
  const limiter = getLimiter(rule);
  let state: RateLimiterRes | null = null;

  try {
    if (limiter) {
      state = await limiter.get(safeKey);
    } else {
      state = await getMemoryLimiter(rule).get(safeKey);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown";
    logger.warn(`Rate limiter lookup error: ${message}. Checking memory fallback for key ${safeKey}.`);
    try {
      state = await getMemoryLimiter(rule).get(safeKey);
    } catch {
      state = null;
    }
  }

  if (state && state.remainingPoints <= 0) {
    throw new RateLimitError(
      rule.errorMessage,
      getRetryAfterSeconds(state, rule.blockDuration || rule.duration)
    );
  }
}

/**
 * Clears rate-limit state for a key (for example, resetting failed-login count on success).
 */
export async function clearRateLimit(rule: RateLimitRule, key: string): Promise<void> {
  const safeKey = normalizeRateLimitKey(key);
  const limiter = getLimiter(rule);
  try {
    if (limiter) {
      await limiter.delete(safeKey);
    }
  } catch {
    // Best-effort clear; never block valid auth flow on Redis hiccups
  }
  try {
    await getMemoryLimiter(rule).delete(safeKey);
  } catch {
    // Ignore memory delete error
  }
}

export function buildLoginAttemptKey(ip: string, email: string): string {
  const normalizedIp = normalizeRateLimitKey(ip);
  const emailHash = crypto
    .createHash("sha256")
    .update(email.trim().toLowerCase())
    .digest("hex")
    .slice(0, 24);
  return `${normalizedIp}:${emailHash}`;
}

/**
 * Resolves rate-limit key and whether the caller holds a cryptographically verified Admin JWT session.
 */
export function resolveRateLimitContext(
  req: NextRequest,
  fallbackIp: string
): { key: string; isAdminSession: boolean } {
  const ctx = resolveOptionalAuthenticatedContext(req);
  if (!ctx?.userId) {
    return { key: fallbackIp, isAdminSession: false };
  }
  return {
    key: `user:${ctx.userId}`,
    isAdminSession: ctx.scope === "admin",
  };
}

/**
 * Resolves a rate-limit key preferring verified userId (`user:<id>`) over raw IP
 * so authenticated users on shared CGNAT/office networks never exhaust one bucket.
 */
export function resolveRateLimitKey(req: NextRequest, fallbackIp: string): string {
  return resolveRateLimitContext(req, fallbackIp).key;
}

// =============================================================================
// Exported Tiered Helpers for Easy Import Across Routes
// =============================================================================

/**
 * Customer Auth IP Rate Limiter (Backward-compatible helper)
 */
export const checkAuthRateLimit = async (ip: string) => {
  await consumeRateLimit(RATE_LIMIT_CONFIG.AUTH, ip);
};

// Backward compatibility alias
export const checkRateLimit = checkAuthRateLimit;

/**
 * Admin Auth IP Rate Limiter (Backward-compatible helper)
 */
export const checkAdminAuthRateLimit = async (ip: string) => {
  await consumeRateLimit(RATE_LIMIT_CONFIG.ADMIN_AUTH, ip);
};

/**
 * Non-consuming check for IP-level failed-login ceiling before processing login.
 */
export const assertAuthIpNotBlocked = async (ip: string, scope: "admin" | "customer" = "customer") => {
  const rule = scope === "admin" ? RATE_LIMIT_CONFIG.ADMIN_AUTH : RATE_LIMIT_CONFIG.AUTH;
  await assertRateLimitNotExceeded(rule, ip);
};

/**
 * Non-consuming check for both IP ceiling and per-(ip + email) failed-login lockouts.
 */
export const assertLoginRateLimit = async (
  ip: string,
  email: string,
  scope: "admin" | "customer" = "customer"
) => {
  const ipRule = scope === "admin" ? RATE_LIMIT_CONFIG.ADMIN_AUTH : RATE_LIMIT_CONFIG.AUTH;
  const accountRule =
    scope === "admin" ? RATE_LIMIT_CONFIG.ADMIN_LOGIN_FAILURE : RATE_LIMIT_CONFIG.LOGIN_FAILURE;

  await assertRateLimitNotExceeded(ipRule, ip);
  if (email.trim()) {
    await assertRateLimitNotExceeded(accountRule, buildLoginAttemptKey(ip, email));
  }
};

/**
 * Records a failed login attempt against IP ceiling and (when known) ip:email bucket.
 * Swallows RateLimitError so the current attempt returns its authentic auth error while subsequent attempts get 429.
 */
export const recordFailedLoginAttempt = async (
  ip: string,
  email?: string,
  scope: "admin" | "customer" = "customer"
) => {
  const ipRule = scope === "admin" ? RATE_LIMIT_CONFIG.ADMIN_AUTH : RATE_LIMIT_CONFIG.AUTH;
  const accountRule =
    scope === "admin" ? RATE_LIMIT_CONFIG.ADMIN_LOGIN_FAILURE : RATE_LIMIT_CONFIG.LOGIN_FAILURE;

  try {
    await consumeRateLimit(ipRule, ip);
  } catch (err) {
    if (!(err instanceof RateLimitError)) throw err;
  }

  if (email && email.trim()) {
    try {
      await consumeRateLimit(accountRule, buildLoginAttemptKey(ip, email));
    } catch (err) {
      if (!(err instanceof RateLimitError)) throw err;
    }
  }
};

/**
 * Clears per-(ip + email) failed login counter when a user signs in successfully.
 */
export const clearFailedLoginAttempts = async (
  ip: string,
  email: string,
  scope: "admin" | "customer" = "customer"
) => {
  if (!email.trim()) return;
  const accountRule =
    scope === "admin" ? RATE_LIMIT_CONFIG.ADMIN_LOGIN_FAILURE : RATE_LIMIT_CONFIG.LOGIN_FAILURE;
  await clearRateLimit(accountRule, buildLoginAttemptKey(ip, email));
};

/**
 * Dedicated Registration Rate Limiter (isolated from login)
 */
export const checkRegisterRateLimit = async (ip: string) => {
  await consumeRateLimit(RATE_LIMIT_CONFIG.REGISTER, ip);
};

/**
 * Dedicated Reset-Password Rate Limiter (isolated from login)
 */
export const checkResetPasswordRateLimit = async (ip: string) => {
  await consumeRateLimit(RATE_LIMIT_CONFIG.RESET_PASSWORD, ip);
};

/**
 * Registration Email OTP Rate Limiter
 */
export const checkRegisterOtpRateLimit = async (ip: string) => {
  await consumeRateLimit(RATE_LIMIT_CONFIG.REGISTER_OTP, ip);
};

/**
 * Checkout Email Lookup Rate Limiter
 */
export const checkEmailRateLimit = async (ip: string) => {
  await consumeRateLimit(RATE_LIMIT_CONFIG.CHECK_EMAIL, ip);
};

/**
 * Order & Checkout Rate Limiter
 */
export const checkOrderRateLimit = async (key: string) => {
  await consumeRateLimit(RATE_LIMIT_CONFIG.ORDER, key);
};

/**
 * Media Upload Rate Limiter
 */
export const checkUploadRateLimit = async (key: string) => {
  await consumeRateLimit(RATE_LIMIT_CONFIG.UPLOAD, key);
};

/**
 * Global Baseline API Read Rate Limiter (GET / HEAD)
 */
export const checkGeneralApiRateLimit = async (key: string) => {
  await consumeRateLimit(RATE_LIMIT_CONFIG.GENERAL_API, key);
};

/**
 * Global Baseline API Write Rate Limiter (POST / PUT / PATCH / DELETE)
 */
export const checkGeneralWriteRateLimit = async (key: string) => {
  await consumeRateLimit(RATE_LIMIT_CONFIG.GENERAL_API_WRITE, key);
};

/**
 * Shipping Serviceability Check Rate Limiter
 */
export const checkShippingServiceabilityRateLimit = async (key: string) => {
  await consumeRateLimit(RATE_LIMIT_CONFIG.SHIPPING_SERVICEABILITY, key);
};

/**
 * Shipping Live Rates Comparison Rate Limiter
 */
export const checkShippingRatesRateLimit = async (key: string) => {
  await consumeRateLimit(RATE_LIMIT_CONFIG.SHIPPING_RATES, key);
};

/**
 * Search & Autocomplete Scraper Limiter
 */
export const checkSearchRateLimit = async (key: string) => {
  await consumeRateLimit(RATE_LIMIT_CONFIG.SEARCH, key);
};

/**
 * Newsletter Subscription Anti-Spam Limiter
 */
export const checkNewsletterRateLimit = async (key: string) => {
  await consumeRateLimit(RATE_LIMIT_CONFIG.NEWSLETTER, key);
};

/**
 * RFC 8058 One-Click Unsubscribe Limiter (shared mail-provider proxy safe)
 */
export const checkNewsletterUnsubscribeRateLimit = async (key: string) => {
  await consumeRateLimit(RATE_LIMIT_CONFIG.NEWSLETTER_UNSUBSCRIBE, key);
};

/**
 * Coupon Validation Brute-Force Limiter
 */
export const checkCouponValidateRateLimit = async (key: string) => {
  await consumeRateLimit(RATE_LIMIT_CONFIG.COUPON_VALIDATE, key);
};

/**
 * Product Review Limiter
 */
export const checkReviewRateLimit = async (key: string) => {
  await consumeRateLimit(RATE_LIMIT_CONFIG.REVIEW, key);
};

/**
 * Payment Verification / S2S Sync Rate Limiter
 */
export const checkPaymentSyncRateLimit = async (key: string) => {
  await consumeRateLimit(RATE_LIMIT_CONFIG.PAYMENT_SYNC, key);
};

/**
 * Contact CAPTCHA Refresh Rate Limiter
 */
export const checkContactCaptchaRateLimit = async (ip: string) => {
  await consumeRateLimit(RATE_LIMIT_CONFIG.CONTACT_CAPTCHA, ip);
};

/**
 * Contact Inquiry Rate Limiter
 */
export const checkContactRateLimit = async (key: string) => {
  await consumeRateLimit(RATE_LIMIT_CONFIG.CONTACT, key);
};

/**
 * Forgot Password / Password Reset Link Limiter
 */
export const checkForgotPasswordRateLimit = async (ip: string) => {
  await consumeRateLimit(RATE_LIMIT_CONFIG.FORGOT_PASSWORD, ip);
};

/**
 * Dynamic Rate Limit Checker by Tier Name
 * Allows checking any tier dynamically: e.g. checkTierRateLimit("AUTH", ip)
 */
export const checkTierRateLimit = async (tier: RateLimitTier, key: string) => {
  const rule = RATE_LIMIT_CONFIG[tier];
  if (rule) {
    await consumeRateLimit(rule, key);
  }
};

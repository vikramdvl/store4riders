import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { getClientIp, isLoopbackIp, isPrivateOrLoopbackIp } from "../../utils/clientIp";
import { generateTokens } from "../../utils/jwt";
import { errorHandler } from "../errorHandler";
import { RateLimitError } from "../../errors/AppError";
import {
  assertLoginRateLimit,
  buildLoginAttemptKey,
  checkCouponValidateRateLimit,
  checkGeneralApiRateLimit,
  checkGeneralWriteRateLimit,
  checkNewsletterRateLimit,
  checkRegisterRateLimit,
  checkResetPasswordRateLimit,
  checkSearchRateLimit,
  clearFailedLoginAttempts,
  recordFailedLoginAttempt,
  resolveRateLimitContext,
  resolveRateLimitKey,
} from "../rateLimiter";

vi.mock("../../cache/redis", () => ({
  redisClient: null,
  getCache: vi.fn().mockResolvedValue(null),
  setCache: vi.fn().mockResolvedValue(undefined),
  deleteCache: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../utils/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

describe("Client IP Extraction & Normal-User Rate Limiting", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getClientIp & normalization", () => {
    it("ignores loopback/private req.ip and x-real-ip when public IP exists in proxy headers", () => {
      const req = new NextRequest("https://api.store4riders.com/api/v1/auth/login", {
        headers: {
          "x-real-ip": "127.0.0.1",
          "x-forwarded-for": "unknown, 10.0.0.5, 203.0.113.88, 172.17.0.2",
        },
      });
      (req as { ip?: string }).ip = "::ffff:127.0.0.1";

      expect(getClientIp(req)).toBe("203.0.113.88");
    });

    it("prefers Cloudflare cf-connecting-ip over Nginx x-real-ip and x-forwarded-for", () => {
      const req = new NextRequest("https://api.store4riders.com/api/v1/products", {
        headers: {
          "cf-connecting-ip": "::ffff:198.51.100.24",
          "x-real-ip": "172.68.10.2",
          "x-forwarded-for": "172.68.10.2, 10.0.0.1",
        },
      });

      expect(getClientIp(req)).toBe("198.51.100.24");
    });

    it("strips IPv4 ports and detects normalized loopback addresses", () => {
      const req = new NextRequest("https://api.store4riders.com/api/v1/auth/login", {
        headers: {
          "x-forwarded-for": "203.0.113.45:51422",
        },
      });

      expect(getClientIp(req)).toBe("203.0.113.45");
      expect(isLoopbackIp("::ffff:127.0.0.1")).toBe(true);
      expect(isLoopbackIp("127.0.0.1:4000")).toBe(true);
      expect(isPrivateOrLoopbackIp("100.64.12.34")).toBe(false); // Carrier CGNAT is public-facing client traffic
    });
  });

  describe("resolveRateLimitKey", () => {
    it("isolates authenticated customer even when admin cookie is also present", () => {
      const customerTokens = generateTokens("cust_42", "customer", 0);
      const adminTokens = generateTokens("admin_1", "super_admin", 0);

      const req = new NextRequest("https://api.store4riders.com/api/v1/orders", {
        headers: {
          Authorization: `Bearer ${customerTokens.accessToken}`,
          "x-auth-scope": "customer",
          cookie: `adminAccessToken=${adminTokens.accessToken}`,
        },
      });

      expect(resolveRateLimitKey(req, "203.0.113.9")).toBe("user:cust_42");
    });

    it("falls back to signed refresh token cookie when access token is missing", () => {
      const customerTokens = generateTokens("cust_99", "customer", 0);
      const req = new NextRequest("https://api.store4riders.com/api/v1/products", {
        headers: {
          cookie: `refreshToken=${customerTokens.refreshToken}`,
        },
      });

      expect(resolveRateLimitKey(req, "203.0.113.9")).toBe("user:cust_99");
    });

    it("falls back to IP for unauthenticated or tampered tokens", () => {
      const req = new NextRequest("https://api.store4riders.com/api/v1/products", {
        headers: {
          Authorization: "Bearer invalid.jwt.token",
          cookie: "refreshToken=tampered.token",
        },
      });

      expect(resolveRateLimitKey(req, "203.0.113.77")).toBe("203.0.113.77");
    });
  });

  describe("Login failure isolation and Retry-After header", () => {
    it("never blocks innocent users on the same shared IP when one account fails login repeatedly", async () => {
      const sharedIp = "198.51.100.120";
      const attackerTarget = "locked.user@example.com";
      const innocentUser = "normal.rider@example.com";

      for (let i = 0; i < 8; i++) {
        await recordFailedLoginAttempt(sharedIp, attackerTarget, "customer");
      }

      // Locked account on that IP receives 429 on next attempt
      await expect(
        assertLoginRateLimit(sharedIp, attackerTarget, "customer")
      ).rejects.toMatchObject({ statusCode: 429 });

      // Another normal user sharing the same CGNAT/office IP can still sign in without hitting 429
      await expect(
        assertLoginRateLimit(sharedIp, innocentUser, "customer")
      ).resolves.toBeUndefined();
    });

    it("clears failed login attempts on success so occasional typos do not accumulate", async () => {
      const ip = "198.51.100.121";
      const email = "typo.rider@example.com";

      for (let i = 0; i < 5; i++) {
        await recordFailedLoginAttempt(ip, email, "customer");
      }
      await clearFailedLoginAttempts(ip, email, "customer");

      for (let i = 0; i < 5; i++) {
        await recordFailedLoginAttempt(ip, email, "customer");
      }

      await expect(assertLoginRateLimit(ip, email, "customer")).resolves.toBeUndefined();
    });

    it("isolates register and reset-password buckets from login", async () => {
      const ip = "198.51.100.122";
      await checkRegisterRateLimit(ip);
      await checkResetPasswordRateLimit(ip);
      await expect(assertLoginRateLimit(ip, "fresh@example.com", "customer")).resolves.toBeUndefined();
    });

    it("sets Retry-After header on HTTP 429 responses in errorHandler", () => {
      const res = errorHandler(new RateLimitError("Slow down", 42));
      expect(res.status).toBe(429);
      expect(res.headers.get("Retry-After")).toBe("42");
    });

    it("hashes email in buildLoginAttemptKey so raw PII is not stored in Redis keys", () => {
      const keyA = buildLoginAttemptKey("203.0.113.10", "  Rider@Example.COM ");
      const keyB = buildLoginAttemptKey("203.0.113.10", "rider@example.com");
      expect(keyA).toBe(keyB);
      expect(keyA.startsWith("203.0.113.10:")).toBe(true);
      expect(keyA.toLowerCase()).not.toContain("rider@example.com");
    });

    it("ignores spoofed cf-connecting-ip in production when cf-ray is absent and Nginx x-real-ip is present", () => {
      const origEnv = process.env.NODE_ENV;
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      try {
        const spoofedReq = new NextRequest("https://api.store4riders.com/api/v1/auth/login", {
          headers: {
            "cf-connecting-ip": "1.1.1.1",
            "x-real-ip": "198.51.100.77",
            "x-forwarded-for": "1.1.1.1, 198.51.100.77",
          },
        });
        expect(getClientIp(spoofedReq)).toBe("198.51.100.77");

        const genuineCfReq = new NextRequest("https://api.store4riders.com/api/v1/auth/login", {
          headers: {
            "cf-connecting-ip": "203.0.113.55",
            "cf-ray": "8a1b2c3d4e5f-BOM",
            "x-real-ip": "172.68.10.2",
          },
        });
        expect(getClientIp(genuineCfReq)).toBe("203.0.113.55");
      } finally {
        (process.env as Record<string, string | undefined>).NODE_ENV = origEnv;
      }
    });

    it("separates write flood limits from read browsing and enforces endpoint-specific caps", async () => {
      const attackerIp = "198.51.100.200";
      for (let i = 0; i < 120; i++) {
        await checkGeneralWriteRateLimit(attackerIp);
      }
      await expect(checkGeneralWriteRateLimit(attackerIp)).rejects.toMatchObject({ statusCode: 429 });
      // Read browsing bucket remains completely independent of write flood
      await expect(checkGeneralApiRateLimit(attackerIp)).resolves.toBeUndefined();

      for (let i = 0; i < 15; i++) {
        await checkNewsletterRateLimit(attackerIp);
      }
      await expect(checkNewsletterRateLimit(attackerIp)).rejects.toMatchObject({ statusCode: 429 });

      const userKey = "user:coupon_tester_1";
      for (let i = 0; i < 30; i++) {
        await checkCouponValidateRateLimit(userKey);
      }
      await expect(checkCouponValidateRateLimit(userKey)).rejects.toMatchObject({ statusCode: 429 });

      await expect(checkSearchRateLimit(attackerIp)).resolves.toBeUndefined();
    });

    it("detects verified admin JWT sessions so dashboard bulk saves/deletes/uploads are not throttled", () => {
      const adminTokens = generateTokens("admin_77", "super_admin", 0);
      const customerTokens = generateTokens("cust_77", "customer", 0);

      const adminReq = new NextRequest("https://api.store4riders.com/api/v1/products", {
        headers: {
          Authorization: `Bearer ${adminTokens.accessToken}`,
          "x-auth-scope": "admin",
        },
      });
      expect(resolveRateLimitContext(adminReq, "203.0.113.5")).toEqual({
        key: "user:admin_77",
        isAdminSession: true,
      });

      const custReq = new NextRequest("https://api.store4riders.com/api/v1/products", {
        headers: {
          Authorization: `Bearer ${customerTokens.accessToken}`,
        },
      });
      expect(resolveRateLimitContext(custReq, "203.0.113.5")).toEqual({
        key: "user:cust_77",
        isAdminSession: false,
      });
    });
  });
});

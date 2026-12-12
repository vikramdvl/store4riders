import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { AuthController } from "../auth.controller";
import { UserRepository } from "../../user/user.repository";
import { AuditLogService } from "../../audit-log/audit-log.service";
import { OrderRepository } from "../../order/order.repository";
import { AuthService } from "../auth.service";
import { verifyToken } from "../../../core/utils/jwt";
import {
  ACCESS_TTL_SECONDS,
  ADMIN_REFRESH_TTL_SECONDS,
  CUSTOMER_REFRESH_TTL_SECONDS,
  CSRF_TTL_SECONDS,
  ADMIN_ACCESS_COOKIE,
  ADMIN_REFRESH_COOKIE,
  CUSTOMER_ACCESS_COOKIE,
  CUSTOMER_REFRESH_COOKIE,
} from "../../../lib/auth/cookies";
import { generateCsrfToken, setCsrfCookie, CSRF_COOKIE_NAME } from "../../../core/middlewares/csrf";
import { ApiResponse } from "../../../core/response/ApiResponse";

vi.mock("../../../core/cache/redis", () => ({
  redisClient: null,
  getCache: vi.fn(async () => null),
  setCache: vi.fn(async () => undefined),
  deleteCache: vi.fn(async () => undefined),
  setCacheIfAbsent: vi.fn(async () => true),
  incrementCacheCounter: vi.fn(async () => 1),
  consumeCacheOnce: vi.fn(async () => null),
}));

vi.mock("../../../core/utils/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

describe("Phase 4 Verification: Token Lifetimes, Secrets & Set-Cookie Attributes", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(AuditLogService, "record").mockResolvedValue(undefined as any);
    vi.spyOn(OrderRepository, "linkGuestOrders").mockResolvedValue(0);
    vi.spyOn(AuthService, "syncUserFromLinkedOrders").mockResolvedValue(undefined);
  });

  it("issues 15m access & 24h admin refresh cookies with separate admin secrets", async () => {
    const passwordHash = await bcrypt.hash("Admin@1234", 4);
    vi.mocked(UserRepository.findByEmailWithPassword as any);
    vi.spyOn(UserRepository, "findByEmailWithPassword").mockResolvedValue({
      _id: "admin_verify_1",
      email: "admin@store4riders.com",
      firstName: "Admin",
      lastName: "User",
      role: "logistic",
      isActive: true,
      tokenVersion: 0,
      password: passwordHash,
    } as any);

    const req = new NextRequest("https://www.store4riders.com/api/v1/auth/login?scope=admin", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-proto": "https",
        "x-auth-scope": "admin",
        origin: "https://admin.store4riders.com",
        host: "www.store4riders.com",
      },
      body: JSON.stringify({
        email: "admin@store4riders.com",
        password: "Admin@1234",
        scope: "admin",
      }),
    });

    const res = await AuthController.login(req);
    const body = await res.json();
    const setCookies = res.headers.getSetCookie();

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");

    const decodedAccess = verifyToken(body.data.accessToken, false, "admin");
    const decodedRefresh = verifyToken(body.data.refreshToken, true, "admin");
    expect((decodedAccess.exp || 0) - (decodedAccess.iat || 0)).toBe(ACCESS_TTL_SECONDS);
    expect((decodedRefresh.exp || 0) - (decodedRefresh.iat || 0)).toBe(ADMIN_REFRESH_TTL_SECONDS);

    // Admin tokens must fail verification against customer secrets
    expect(() => verifyToken(body.data.accessToken, false, "customer")).toThrow();
    expect(() => verifyToken(body.data.refreshToken, true, "customer")).toThrow();

    const accessCookie = setCookies.find((c) => c.startsWith(`${ADMIN_ACCESS_COOKIE}=`)) || "";
    const refreshCookie = setCookies.find((c) => c.startsWith(`${ADMIN_REFRESH_COOKIE}=`)) || "";
    expect(accessCookie).toContain(`Max-Age=${ACCESS_TTL_SECONDS}`);
    expect(accessCookie).toContain("HttpOnly");
    expect(accessCookie).toContain("Secure");
    expect(refreshCookie).toContain(`Max-Age=${ADMIN_REFRESH_TTL_SECONDS}`);
    expect(refreshCookie).toContain("HttpOnly");
    expect(refreshCookie).toContain("Secure");
  });

  it("issues 15m access, 7d customer refresh, and 7d CSRF cookies", async () => {
    const passwordHash = await bcrypt.hash("Rider@1234", 4);
    vi.spyOn(UserRepository, "findByEmailWithPassword").mockResolvedValue({
      _id: "cust_verify_1",
      email: "rider@example.com",
      firstName: "Rider",
      lastName: "One",
      role: "customer",
      isActive: true,
      isEmailVerified: true,
      tokenVersion: 0,
      password: passwordHash,
    } as any);

    const req = new NextRequest("https://www.store4riders.com/api/v1/auth/login", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-proto": "https",
        origin: "https://www.store4riders.com",
        host: "www.store4riders.com",
      },
      body: JSON.stringify({
        email: "rider@example.com",
        password: "Rider@1234",
      }),
    });

    const res = await AuthController.login(req);
    const body = await res.json();
    const setCookies = res.headers.getSetCookie();

    expect(res.status).toBe(200);
    const decodedAccess = verifyToken(body.data.accessToken, false, "customer");
    const decodedRefresh = verifyToken(body.data.refreshToken, true, "customer");
    expect((decodedAccess.exp || 0) - (decodedAccess.iat || 0)).toBe(ACCESS_TTL_SECONDS);
    expect((decodedRefresh.exp || 0) - (decodedRefresh.iat || 0)).toBe(CUSTOMER_REFRESH_TTL_SECONDS);

    const accessCookie = setCookies.find((c) => c.startsWith(`${CUSTOMER_ACCESS_COOKIE}=`)) || "";
    const refreshCookie = setCookies.find((c) => c.startsWith(`${CUSTOMER_REFRESH_COOKIE}=`)) || "";
    expect(accessCookie).toContain(`Max-Age=${ACCESS_TTL_SECONDS}`);
    expect(refreshCookie).toContain(`Max-Age=${CUSTOMER_REFRESH_TTL_SECONDS}`);

    const csrfRes = setCsrfCookie(req, ApiResponse.success({ ok: true }), generateCsrfToken());
    const csrfCookie = csrfRes.headers.getSetCookie().find((c) => c.startsWith(`${CSRF_COOKIE_NAME}=`)) || "";
    expect(csrfCookie).toContain(`Max-Age=${CSRF_TTL_SECONDS}`);
    expect(csrfCookie).toContain("HttpOnly");
    expect(csrfCookie).toContain("Secure");
  });
});

import { describe, it, expect, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import {
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  generateCsrfToken,
  validateCsrfRequest,
  verifyCsrfToken,
} from "../csrf";

describe("CSRF Protection Middleware", () => {
  beforeEach(() => {
    process.env.JWT_ACCESS_SECRET = "test-jwt-access-secret-at-least-32-chars";
  });

  it("generates and verifies a valid signed CSRF token", () => {
    const token = generateCsrfToken();
    expect(token.split(".").length).toBe(3);
    expect(verifyCsrfToken(token)).toBe(true);
  });

  it("rejects tampered or malformed CSRF tokens", () => {
    const token = generateCsrfToken();
    expect(verifyCsrfToken(`${token}x`)).toBe(false);
    expect(verifyCsrfToken("invalid.token")).toBe(false);
    expect(verifyCsrfToken("")).toBe(false);
  });

  it("allows GET/HEAD/OPTIONS requests without CSRF tokens", () => {
    const req = new NextRequest("http://localhost:4000/api/v1/products", {
      method: "GET",
      headers: { origin: "http://localhost:3000" },
    });
    expect(validateCsrfRequest(req, false)).toEqual({ valid: true });
  });

  it("exempts webhook endpoints from CSRF validation", () => {
    const req = new NextRequest("http://localhost:4000/api/v1/payments/webhook", {
      method: "POST",
      headers: { origin: "https://secure.payu.in" },
    });
    expect(validateCsrfRequest(req, true)).toEqual({ valid: true });
  });

  it("exempts stateless Authorization Bearer requests", () => {
    const req = new NextRequest("http://localhost:4000/api/v1/orders", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        authorization: "Bearer some.jwt.token",
      },
    });
    expect(validateCsrfRequest(req, false)).toEqual({ valid: true });
  });

  it("blocks browser state-changing requests missing x-csrf-token", () => {
    const req = new NextRequest("http://localhost:4000/api/v1/auth/login", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        cookie: "s4r_customer_refresh=abc",
      },
    });
    const res = validateCsrfRequest(req, false);
    expect(res.valid).toBe(false);
  });

  it("allows browser state-changing requests with matching valid CSRF header and cookie", () => {
    const token = generateCsrfToken();
    const req = new NextRequest("http://localhost:4000/api/v1/auth/login", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        cookie: `${CSRF_COOKIE_NAME}=${token}`,
        [CSRF_HEADER_NAME]: token,
      },
    });
    expect(validateCsrfRequest(req, false)).toEqual({ valid: true });
  });

  it("rejects mismatched cookie and header CSRF tokens", () => {
    const tokenA = generateCsrfToken();
    const tokenB = generateCsrfToken();
    const req = new NextRequest("http://localhost:4000/api/v1/auth/login", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        cookie: `${CSRF_COOKIE_NAME}=${tokenA}`,
        [CSRF_HEADER_NAME]: tokenB,
      },
    });
    const res = validateCsrfRequest(req, false);
    expect(res.valid).toBe(false);
  });

  it("reuses existing valid s4r_csrf cookie across multi-tab GET /auth/csrf-token calls", async () => {
    const { authRouter } = await import("../../../modules/auth/auth.route");
    const existingToken = generateCsrfToken();
    const req = new NextRequest("http://localhost:4000/api/v1/auth/csrf-token", {
      method: "GET",
      headers: {
        origin: "http://localhost:3000",
        cookie: `${CSRF_COOKIE_NAME}=${existingToken}`,
      },
    });
    const res = await authRouter(req, ["csrf-token"]);
    expect(res?.status).toBe(200);
    const body = await res?.json();
    expect(body?.data?.csrfToken).toBe(existingToken);
  });
});

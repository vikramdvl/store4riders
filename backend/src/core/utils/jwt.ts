import { randomUUID } from "crypto";
import jwt from "jsonwebtoken";
import { ENV } from "../config/env";
import type { AuthScope } from "@store4riders/shared-types";
import {
  ACCESS_TTL_SECONDS,
  CUSTOMER_REFRESH_TTL_SECONDS,
  ADMIN_REFRESH_TTL_SECONDS,
} from "../../lib/auth/cookies";

export type { AuthScope };
export type TokenType = "access" | "refresh";
export { ACCESS_TTL_SECONDS, CUSTOMER_REFRESH_TTL_SECONDS, ADMIN_REFRESH_TTL_SECONDS };

export interface AuthTokenPayload {
  userId: string;
  scope?: AuthScope;
  tokenType?: TokenType;
  tokenVersion?: number;
  familyId?: string;
  jti?: string;
  iat?: number;
  exp?: number;
}

function getSecretForScope(scope: AuthScope, isRefresh: boolean): string {
  if (scope === "admin") {
    return isRefresh ? ENV.JWT_ADMIN_REFRESH_SECRET : ENV.JWT_ADMIN_ACCESS_SECRET;
  }
  return isRefresh ? ENV.JWT_REFRESH_SECRET : ENV.JWT_ACCESS_SECRET;
}

/**
 * Resolves refresh token expiry and cookie maxAge based on user role.
 * Customers stay signed in for 7 days; staff/admin expire after 24 hours.
 */
export const resolveAuthScope = (role?: string): AuthScope =>
  role && role !== "customer" ? "admin" : "customer";

export const getSessionConfigForRole = (role?: string) => {
  const scope = resolveAuthScope(role);
  return scope === "admin"
    ? { scope, refreshExpiresIn: "24h" as const, refreshMaxAgeSeconds: ADMIN_REFRESH_TTL_SECONDS }
    : { scope, refreshExpiresIn: "7d" as const, refreshMaxAgeSeconds: CUSTOMER_REFRESH_TTL_SECONDS };
};

/**
 * Generates a scope-isolated access token (15m) and refresh token (7d customer / 24h admin).
 */
export const generateTokens = (
  userId: string,
  role?: string,
  tokenVersion = 0,
  familyId?: string
) => {
  const { scope, refreshExpiresIn } = getSessionConfigForRole(role);
  const accessSecret = getSecretForScope(scope, false);
  const refreshSecret = getSecretForScope(scope, true);
  const resolvedFamilyId = familyId || randomUUID();

  const accessToken = jwt.sign(
    {
      userId,
      scope,
      tokenType: "access" as const,
      tokenVersion,
      jti: randomUUID(),
    },
    accessSecret,
    { algorithm: "HS256", expiresIn: ACCESS_TTL_SECONDS }
  );
  const refreshToken = jwt.sign(
    {
      userId,
      scope,
      tokenType: "refresh" as const,
      tokenVersion,
      familyId: resolvedFamilyId,
      jti: randomUUID(),
    },
    refreshSecret,
    { algorithm: "HS256", expiresIn: refreshExpiresIn }
  );

  return { accessToken, refreshToken, familyId: resolvedFamilyId };
};

function verifyWithSecret(
  token: string,
  secret: string,
  isRefresh: boolean
): AuthTokenPayload {
  const decoded = jwt.verify(token, secret, { algorithms: ["HS256"] }) as AuthTokenPayload;
  if (!decoded || typeof decoded !== "object" || typeof decoded.userId !== "string" || !decoded.userId) {
    throw new Error("Invalid token payload");
  }
  const expectedType: TokenType = isRefresh ? "refresh" : "access";
  if (!decoded.tokenType || decoded.tokenType !== expectedType) {
    throw new Error("Token type mismatch");
  }
  return decoded;
}

/**
 * Verifies a JWT token against scope-specific secrets.
 * When expectedScope is provided, only that scope's secret is accepted.
 */
export const verifyToken = (
  token: string,
  isRefresh = false,
  expectedScope?: AuthScope
): AuthTokenPayload => {
  if (expectedScope) {
    const decoded = verifyWithSecret(token, getSecretForScope(expectedScope, isRefresh), isRefresh);
    if (decoded.scope && decoded.scope !== expectedScope) {
      throw new Error("Token scope mismatch");
    }
    return decoded;
  }

  // When scope is not yet known (e.g. generic logout/rate-limit key), try customer then admin secret
  try {
    return verifyWithSecret(token, getSecretForScope("customer", isRefresh), isRefresh);
  } catch (custErr: any) {
    if (custErr?.message === "Token type mismatch") {
      throw custErr;
    }
    return verifyWithSecret(token, getSecretForScope("admin", isRefresh), isRefresh);
  }
};

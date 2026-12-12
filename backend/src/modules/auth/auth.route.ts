import { NextRequest, NextResponse } from "next/server";
/**
 * @file auth.route.ts
 * @description Defines API endpoints for Authentication and maps them to Controller methods.
 */
import { AuthController } from "./auth.controller";
import {
  assertAuthIpNotBlocked,
  checkRegisterRateLimit,
  checkResetPasswordRateLimit,
  checkRegisterOtpRateLimit,
  checkEmailRateLimit,
  checkForgotPasswordRateLimit,
} from "../../core/middlewares/rateLimiter";
import { getClientIp } from "../../core/utils/clientIp";
import { ApiResponse } from "../../core/response/ApiResponse";
import {
  CSRF_COOKIE_NAME,
  generateCsrfToken,
  setCsrfCookie,
  verifyCsrfToken,
} from "../../core/middlewares/csrf";
import { applyNoStoreHeaders } from "../../lib/auth/cookies";

/**
 * @swagger
 * /api/v1/auth/csrf-token:
 *   get:
 *     summary: Issue a signed CSRF token for state-changing browser requests
 *     tags: [Auth]
 *     responses:
 *       200:
 *         description: CSRF token issued successfully
 */
export async function authRouter(req: NextRequest, routePath: string[]): Promise<NextResponse | null> {
  const method = req.method;
  const pathLen = routePath.length;
  const ip = getClientIp(req);

  if (method === "GET" && pathLen === 1 && routePath[0] === "csrf-token") {
    const existingCookie = req.cookies.get(CSRF_COOKIE_NAME)?.value;
    const csrfToken = existingCookie && verifyCsrfToken(existingCookie)
      ? existingCookie
      : generateCsrfToken();
    const res = ApiResponse.success({ csrfToken }, "CSRF token issued");
    return applyNoStoreHeaders(setCsrfCookie(req, res, csrfToken));
  }

  if (method === "POST" && pathLen === 1) {
    const action = routePath[0];

    if (action === "login") {
      const scope = req.headers.get("x-auth-scope") || req.nextUrl.searchParams.get("scope");
      await assertAuthIpNotBlocked(ip, scope === "admin" ? "admin" : "customer");
      return await AuthController.login(req);
    }

    if (action === "send-register-otp") {
      await checkRegisterOtpRateLimit(ip);
      return await AuthController.sendRegisterOtp(req);
    }

    if (action === "register") {
      await checkRegisterRateLimit(ip);
      return await AuthController.register(req);
    }

    if (action === "refresh") {
      return await AuthController.refresh(req);
    }

    if (action === "logout") {
      return await AuthController.logout(req);
    }

    if (action === "forgot-password") {
      await checkForgotPasswordRateLimit(ip);
      return await AuthController.forgotPassword(req);
    }

    if (action === "reset-password") {
      await checkResetPasswordRateLimit(ip);
      return await AuthController.resetPassword(req);
    }

    if (action === "reset-password-otp") {
      await checkResetPasswordRateLimit(ip);
      return await AuthController.resetPasswordWithOtp(req);
    }

    if (action === "admin-reset-password-otp") {
      await checkResetPasswordRateLimit(ip);
      return await AuthController.resetAdminPasswordWithOtp(req);
    }

    if (action === "check-email") {
      await checkEmailRateLimit(ip);
      return await AuthController.checkEmail(req);
    }
  }

  if (method === "GET" && pathLen === 1 && routePath[0] === "me") {
    return await AuthController.me(req);
  }

  return null;
}

import { NextRequest } from "next/server";
import { NewsletterController } from "./newsletter.controller";
import { extractUserFromAuth } from "../../core/middlewares/auth";
import { checkAdmin } from "../../core/middlewares/admin";
import { UserService } from "../user/user.service";
import { ApiResponse } from "../../core/response/ApiResponse";
import { checkNewsletterRateLimit, resolveRateLimitKey } from "../../core/middlewares/rateLimiter";
import { getClientIp } from "../../core/utils/clientIp";

/**
 * @swagger
 * tags:
 *   name: Newsletter
 *   description: Newsletter subscription & subscriber management
 */
export async function newsletterRouter(req: NextRequest, routePath: string[]) {
  const method = req.method;
  const subPath = routePath.join("/");
  const ip = getClientIp(req);

  // Public: POST /newsletter/subscribe
  if (method === "POST" && (subPath === "subscribe" || subPath === "")) {
    await checkNewsletterRateLimit(resolveRateLimitKey(req, ip));
    return NewsletterController.subscribe(req);
  }

  // Public: POST /newsletter/unsubscribe
  if (method === "POST" && subPath === "unsubscribe") {
    await checkNewsletterRateLimit(resolveRateLimitKey(req, ip));
    return NewsletterController.unsubscribe(req);
  }

  // Admin: GET /newsletter/subscribers
  if (method === "GET" && subPath === "subscribers") {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return NewsletterController.listSubscribers(req);
  }

  return ApiResponse.error("Newsletter route not found", 404);
}

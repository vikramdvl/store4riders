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
 *   description: Newsletter subscription, templates, and campaign broadcasting
 *
 * /api/v1/newsletter/templates:
 *   get:
 *     summary: List newsletter email templates (Admin)
 *     tags: [Newsletter]
 *     responses:
 *       200:
 *         description: List of newsletter templates
 *   post:
 *     summary: Create a newsletter email template (Admin)
 *     tags: [Newsletter]
 *     responses:
 *       201:
 *         description: Template created
 *
 * /api/v1/newsletter/templates/{id}:
 *   put:
 *     summary: Update a newsletter email template (Admin)
 *     tags: [Newsletter]
 *     responses:
 *       200:
 *         description: Template updated
 *   delete:
 *     summary: Delete a newsletter email template (Admin)
 *     tags: [Newsletter]
 *     responses:
 *       200:
 *         description: Template deleted
 *
 * /api/v1/newsletter/campaigns:
 *   get:
 *     summary: List sent newsletter campaigns (Admin)
 *     tags: [Newsletter]
 *     responses:
 *       200:
 *         description: Paginated campaign history
 *
 * /api/v1/newsletter/send:
 *   post:
 *     summary: Send a test email or broadcast a newsletter campaign to active subscribers (Admin)
 *     tags: [Newsletter]
 *     responses:
 *       200:
 *         description: Campaign send summary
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

  // Admin: GET /newsletter/templates
  if (method === "GET" && subPath === "templates") {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return NewsletterController.listTemplates();
  }

  // Admin: POST /newsletter/templates
  if (method === "POST" && subPath === "templates") {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return NewsletterController.createTemplate(req);
  }

  // Admin: PUT/DELETE /newsletter/templates/:id
  if (routePath[0] === "templates" && routePath[1] && routePath.length === 2) {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    const id = routePath[1];
    if (method === "PUT") return NewsletterController.updateTemplate(req, id);
    if (method === "DELETE") return NewsletterController.deleteTemplate(id);
  }

  // Admin: GET /newsletter/campaigns
  if (method === "GET" && subPath === "campaigns") {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return NewsletterController.listCampaigns(req);
  }

  // Admin: POST /newsletter/campaigns/:id/cancel
  if (
    method === "POST" &&
    routePath[0] === "campaigns" &&
    routePath[1] &&
    routePath[2] === "cancel" &&
    routePath.length === 3
  ) {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return NewsletterController.cancelCampaign(routePath[1]);
  }

  // Admin: POST /newsletter/send
  if (method === "POST" && subPath === "send") {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return NewsletterController.sendCampaign(req, userId);
  }

  return ApiResponse.error("Newsletter route not found", 404);
}

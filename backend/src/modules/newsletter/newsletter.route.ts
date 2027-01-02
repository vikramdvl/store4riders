import { NextRequest } from "next/server";
import { NewsletterController } from "./newsletter.controller";
import { extractUserFromAuth } from "../../core/middlewares/auth";
import { checkAdmin } from "../../core/middlewares/admin";
import { UserService } from "../user/user.service";
import { ApiResponse } from "../../core/response/ApiResponse";
import {
  checkNewsletterRateLimit,
  checkNewsletterUnsubscribeRateLimit,
  resolveRateLimitKey,
} from "../../core/middlewares/rateLimiter";
import { getClientIp } from "../../core/utils/clientIp";

/**
 * @swagger
 * tags:
 *   name: Newsletter
 *   description: Newsletter subscription, grouping, smart segments, and staggered batch campaign delivery
 *
 * /api/v1/newsletter/groups:
 *   get:
 *     summary: List subscriber groups (Admin)
 *     tags: [Newsletter]
 *     responses:
 *       200:
 *         description: List of manual and smart segment groups
 *   post:
 *     summary: Create a subscriber group or saved smart segment (Admin)
 *     tags: [Newsletter]
 *     responses:
 *       201:
 *         description: Group created
 *
 * /api/v1/newsletter/groups/{id}:
 *   put:
 *     summary: Update a subscriber group (Admin)
 *     tags: [Newsletter]
 *     responses:
 *       200:
 *         description: Group updated
 *   delete:
 *     summary: Delete a subscriber group (Admin)
 *     tags: [Newsletter]
 *     responses:
 *       200:
 *         description: Group deleted
 *
 * /api/v1/newsletter/groups/{id}/members:
 *   post:
 *     summary: Bulk add subscribers/emails to a manual group (Admin)
 *     tags: [Newsletter]
 *     responses:
 *       200:
 *         description: Members added summary
 *   delete:
 *     summary: Remove subscribers/emails from a manual group (Admin)
 *     tags: [Newsletter]
 *     responses:
 *       200:
 *         description: Members removed summary
 *
 * /api/v1/newsletter/segment-options:
 *   get:
 *     summary: Fetch categories, brands, subscriber sources, and order statuses for smart segment builder (Admin)
 *     tags: [Newsletter]
 *     responses:
 *       200:
 *         description: Segment dropdown options
 *
 * /api/v1/newsletter/audience/preview:
 *   post:
 *     summary: Dry-run audience match count, suppression/cooldown counts, samples, and batch ETA (Admin)
 *     tags: [Newsletter]
 *     responses:
 *       200:
 *         description: Audience preview summary
 *
 * /api/v1/newsletter/queue-status:
 *   get:
 *     summary: Check dedicated newsletterQueue and worker status (Admin)
 *     tags: [Newsletter]
 *     responses:
 *       200:
 *         description: Queue health stats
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
 *     summary: List newsletter campaigns with live batch progress (Admin)
 *     tags: [Newsletter]
 *     responses:
 *       200:
 *         description: Paginated campaign history
 *
 * /api/v1/newsletter/campaigns/{id}:
 *   get:
 *     summary: Get single campaign details with recipient status breakdown (Admin)
 *     tags: [Newsletter]
 *     responses:
 *       200:
 *         description: Campaign details
 *
 * /api/v1/newsletter/campaigns/{id}/pause:
 *   post:
 *     summary: Pause a queued or sending campaign (Admin)
 *     tags: [Newsletter]
 *     responses:
 *       200:
 *         description: Campaign paused
 *
 * /api/v1/newsletter/campaigns/{id}/resume:
 *   post:
 *     summary: Resume a paused campaign (Admin)
 *     tags: [Newsletter]
 *     responses:
 *       200:
 *         description: Campaign resumed
 *
 * /api/v1/newsletter/campaigns/{id}/cancel:
 *   post:
 *     summary: Cancel a scheduled, queued, sending, or paused campaign (Admin)
 *     tags: [Newsletter]
 *     responses:
 *       200:
 *         description: Campaign cancelled
 *
 * /api/v1/newsletter/campaigns/{id}/retry-failed:
 *   post:
 *     summary: Retry failed recipients for a finished or paused campaign (Admin)
 *     tags: [Newsletter]
 *     responses:
 *       200:
 *         description: Failed recipients requeued
 *
 * /api/v1/newsletter/send:
 *   post:
 *     summary: Send a test email or launch/schedule a staggered batch newsletter campaign (Admin)
 *     tags: [Newsletter]
 *     responses:
 *       200:
 *         description: Campaign queued or scheduled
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

  // Public: POST /newsletter/unsubscribe (supports JSON + RFC 8058 one-click POST)
  if (method === "POST" && subPath === "unsubscribe") {
    await checkNewsletterUnsubscribeRateLimit(resolveRateLimitKey(req, ip));
    return NewsletterController.unsubscribe(req);
  }

  // Admin: GET /newsletter/subscribers
  if (method === "GET" && subPath === "subscribers") {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return NewsletterController.listSubscribers(req);
  }

  // Admin: GET /newsletter/queue-status
  if (method === "GET" && subPath === "queue-status") {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return NewsletterController.getQueueStatus();
  }

  // Admin: GET /newsletter/segment-options
  if (method === "GET" && subPath === "segment-options") {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return NewsletterController.getSegmentOptions();
  }

  // Admin: POST /newsletter/audience/preview
  if (method === "POST" && subPath === "audience/preview") {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return NewsletterController.previewAudience(req);
  }

  // Admin: GET/POST /newsletter/groups
  if (subPath === "groups") {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    if (method === "GET") return NewsletterController.listGroups();
    if (method === "POST") return NewsletterController.createGroup(req);
  }

  // Admin: PUT/DELETE /newsletter/groups/:id
  if (routePath[0] === "groups" && routePath[1] && routePath.length === 2) {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    if (method === "PUT") return NewsletterController.updateGroup(req, routePath[1]);
    if (method === "DELETE") return NewsletterController.deleteGroup(routePath[1]);
  }

  // Admin: POST/DELETE /newsletter/groups/:id/members
  if (
    routePath[0] === "groups" &&
    routePath[1] &&
    routePath[2] === "members" &&
    routePath.length === 3
  ) {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    if (method === "POST") return NewsletterController.addGroupMembers(req, routePath[1]);
    if (method === "DELETE") return NewsletterController.removeGroupMembers(req, routePath[1]);
  }

  // Admin: GET/POST /newsletter/templates
  if (subPath === "templates") {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    if (method === "GET") return NewsletterController.listTemplates();
    if (method === "POST") return NewsletterController.createTemplate(req);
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

  // Admin: GET /newsletter/campaigns/:id
  if (method === "GET" && routePath[0] === "campaigns" && routePath[1] && routePath.length === 2) {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return NewsletterController.getCampaignDetails(routePath[1]);
  }

  // Admin: POST /newsletter/campaigns/:id/(pause|resume|cancel|retry-failed)
  if (
    method === "POST" &&
    routePath[0] === "campaigns" &&
    routePath[1] &&
    routePath[2] &&
    routePath.length === 3
  ) {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    const id = routePath[1];
    if (routePath[2] === "pause") return NewsletterController.pauseCampaign(id);
    if (routePath[2] === "resume") return NewsletterController.resumeCampaign(id);
    if (routePath[2] === "cancel") return NewsletterController.cancelCampaign(id);
    if (routePath[2] === "retry-failed") return NewsletterController.retryFailedCampaign(id);
  }

  // Admin: POST /newsletter/send
  if (method === "POST" && subPath === "send") {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return NewsletterController.sendCampaign(req, userId);
  }

  return ApiResponse.error("Newsletter route not found", 404);
}

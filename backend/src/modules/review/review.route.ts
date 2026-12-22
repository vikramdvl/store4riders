import { NextRequest, NextResponse } from "next/server";
import { ReviewController } from "./review.controller";
import { checkReviewRateLimit, resolveRateLimitKey } from "../../core/middlewares/rateLimiter";
import { extractAdminFromAuth, extractUserFromAuth } from "../../core/middlewares/auth";
import { checkAdmin } from "../../core/middlewares/admin";
import { UserService } from "../user/user.service";
import { getClientIp } from "../../core/utils/clientIp";

/**
 * @swagger
 * /api/v1/reviews/store:
 *   get:
 *     summary: Get saved Store/Google reviews for homepage
 *     tags: [Reviews]
 *     parameters:
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 30 }
 *         description: Number of reviews to return
 *       - in: query
 *         name: random
 *         schema: { type: boolean, default: false }
 *         description: Shuffle and sample randomly from fresh 4+ star reviews (last 60 days when at least 10 qualify, or most recent 20 otherwise). Sets Cache-Control no-store.
 *       - in: query
 *         name: exclude
 *         schema: { type: string }
 *         description: Comma-separated review IDs or external IDs to exclude
 *     responses:
 *       200:
 *         description: List of saved store reviews
 * 
 * /api/v1/reviews/store/stats:
 *   get:
 *     summary: Get dynamic Google store rating and review count
 *     tags: [Reviews]
 *     responses:
 *       200:
 *         description: Dynamic rating stats
 * 
 * /api/v1/reviews/store/sync:
 *   post:
 *     summary: Fetch latest 10 reviews from SerpApi and save to database (Admin only)
 *     tags: [Reviews]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Reviews fetched and saved successfully
 *
 * /api/v1/reviews/admin:
 *   get:
 *     summary: List product reviews for admin moderation (Admin only)
 *     tags: [Reviews]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Paginated reviews with moderation status counts
 *
 * /api/v1/reviews/admin/{id}:
 *   patch:
 *     summary: Approve, reject, verify, or reply to a product review (Admin only)
 *     tags: [Reviews]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Review updated
 *   delete:
 *     summary: Permanently delete a product review and recalculate product rating (Admin only)
 *     tags: [Reviews]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Review deleted
 *
 * /api/v1/reviews/{id}/helpful:
 *   post:
 *     summary: Increment helpful votes for an approved product review
 *     tags: [Reviews]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Helpful vote recorded
 */
export async function reviewRouter(req: NextRequest, routePath: string[]): Promise<NextResponse | null> {
  const method = req.method;
  const pathLen = routePath.length;

  if (method === "POST" && pathLen === 0) {
    const ip = getClientIp(req);
    await checkReviewRateLimit(resolveRateLimitKey(req, ip));
    return await ReviewController.create(req);
  }

  if (method === "GET" && pathLen === 2 && routePath[0] === "product") {
    return await ReviewController.getByProduct(req, routePath[1]);
  }

  if (method === "POST" && pathLen === 2 && routePath[0] && routePath[1] === "helpful") {
    const ip = getClientIp(req);
    await checkReviewRateLimit(resolveRateLimitKey(req, ip));
    const userId = extractUserFromAuth(req);
    return await ReviewController.markHelpful(routePath[0], userId);
  }

  if (method === "GET" && pathLen === 2 && routePath[0] === "store" && routePath[1] === "account") {
    const userId = extractAdminFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return await ReviewController.getAccountStatus(req);
  }

  if (method === "GET" && pathLen === 2 && routePath[0] === "store" && routePath[1] === "stats") {
    return await ReviewController.getStoreRatingStats(req);
  }

  if (method === "GET" && pathLen === 1 && routePath[0] === "store") {
    return await ReviewController.getStoreReviews(req);
  }

  if (method === "POST" && pathLen === 2 && routePath[0] === "store" && routePath[1] === "sync") {
    const userId = extractAdminFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return await ReviewController.syncGoogleReviews(req);
  }

  if (method === "GET" && pathLen === 1 && routePath[0] === "admin") {
    const userId = extractAdminFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return await ReviewController.listAdminReviews(req);
  }

  if (pathLen === 2 && routePath[0] === "admin" && routePath[1]) {
    const userId = extractAdminFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    const reviewId = routePath[1];
    if (method === "PATCH") return await ReviewController.moderateReview(req, reviewId);
    if (method === "DELETE") return await ReviewController.deleteReview(reviewId);
  }

  return null;
}

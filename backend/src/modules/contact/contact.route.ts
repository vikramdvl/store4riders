import { NextRequest, NextResponse } from "next/server";
import { ContactController } from "./contact.controller";
import {
  checkContactCaptchaRateLimit,
  checkContactRateLimit,
  resolveRateLimitKey,
} from "../../core/middlewares/rateLimiter";
import { extractAdminFromAuth } from "../../core/middlewares/auth";
import { UserService } from "../user/user.service";
import { ForbiddenError } from "../../core/errors/AppError";
import { getClientIp } from "../../core/utils/clientIp";

const ALLOWED_STAFF_ROLES = [
  "super_admin",
  "admin",
  "customer_care",
  "customer_support",
  "order_manager",
];

/**
 * @swagger
 * /api/v1/contact/captcha:
 *   get:
 *     summary: Generate a server-signed math CAPTCHA challenge for Contact Us
 *     tags: [Contact]
 *     responses:
 *       200:
 *         description: Returns math question and signed captchaToken
 *
 * /api/v1/contact/verify-order:
 *   get:
 *     summary: Check whether an order number exists (returns only boolean, no PII)
 *     tags: [Contact]
 *     parameters:
 *       - in: query
 *         name: orderNumber
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Returns { exists: boolean }
 *
 * /api/v1/contact:
 *   post:
 *     summary: Submit a contact us / customer care issue
 *     tags: [Contact]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, email, phone, subject, message, captchaToken, captchaAnswer]
 *             properties:
 *               name: { type: string }
 *               email: { type: string }
 *               phone: { type: string }
 *               orderNumber: { type: string }
 *               category: { type: string, enum: [order_issue, payment_issue, return_exchange, product_sizing, shipping_delay, other] }
 *               subject: { type: string }
 *               message: { type: string }
 *               captchaToken: { type: string }
 *               captchaAnswer: { type: string }
 *     responses:
 *       201:
 *         description: Issue logged with ticketId
 * 
 * /api/v1/contact/admin:
 *   get:
 *     summary: List all contact issues (Staff/Customer Care)
 *     tags: [Contact]
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 20 }
 *       - in: query
 *         name: status
 *         schema: { type: string }
 *       - in: query
 *         name: category
 *         schema: { type: string }
 *       - in: query
 *         name: search
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Paginated contact issues
 * 
 * /api/v1/contact/admin/stats:
 *   get:
 *     summary: Get counts of open, in_progress, resolved tickets
 *     tags: [Contact]
 *     responses:
 *       200:
 *         description: Statistics summary
 */
export async function contactRouter(
  req: NextRequest,
  routePath: string[]
): Promise<NextResponse | null> {
  const method = req.method;
  const pathLen = routePath.length;
  const ip = getClientIp(req);

  // GET /contact/captcha (Public CAPTCHA challenge — isolated from submission bucket)
  if (method === "GET" && pathLen === 1 && routePath[0] === "captcha") {
    await checkContactCaptchaRateLimit(ip);
    return await ContactController.getCaptcha();
  }

  // GET /contact/verify-order?orderNumber=... (Public boolean existence check — no PII)
  if (method === "GET" && pathLen === 1 && routePath[0] === "verify-order") {
    await checkContactCaptchaRateLimit(ip);
    return await ContactController.verifyOrder(req);
  }

  // POST /contact (Public submission — keyed by userId when authenticated, else IP)
  if (method === "POST" && pathLen === 0) {
    await checkContactRateLimit(resolveRateLimitKey(req, ip));
    return await ContactController.submit(req);
  }

  // Enforce staff/admin authorization for all /contact/admin routes
  if (pathLen > 0 && routePath[0] === "admin") {
    const userId = extractAdminFromAuth(req);
    const role = await UserService.getRole(userId);
    if (!ALLOWED_STAFF_ROLES.includes(role)) {
      throw new ForbiddenError("Staff access required");
    }

    // GET /contact/admin/stats
    if (method === "GET" && pathLen === 2 && routePath[1] === "stats") {
      return await ContactController.adminGetStats(req);
    }

    // GET /contact/admin (Paginated list)
    if (method === "GET" && pathLen === 1) {
      return await ContactController.adminGetAll(req);
    }

    // GET /contact/admin/:id
    if (method === "GET" && pathLen === 2) {
      return await ContactController.adminGetById(req, routePath[1]);
    }

    // PUT /contact/admin/:id/status
    if (method === "PUT" && pathLen === 3 && routePath[2] === "status") {
      return await ContactController.adminUpdateStatus(req, routePath[1]);
    }

    // POST /contact/admin/:id/notes (Support / Chat thread reply)
    if (method === "POST" && pathLen === 3 && routePath[2] === "notes") {
      return await ContactController.adminAddNote(req, routePath[1]);
    }
  }

  return null;
}

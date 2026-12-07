import { NextRequest } from "next/server";
import { FeedController } from "./feed.controller";

/**
 * @swagger
 * /api/v1/feed/google-merchant.xml:
 *   get:
 *     summary: Generate Google Merchant Center RSS 2.0 XML product feed
 *     tags: [Feed]
 *     responses:
 *       200:
 *         description: XML product feed for Google Merchant Center
 *         content:
 *           application/xml:
 *             schema:
 *               type: string
 */
export async function feedRouter(req: NextRequest, rest: string[]) {
  const path = rest.join("/");
  if (req.method === "GET" && (path === "google-merchant.xml" || path === "google-merchant")) {
    return FeedController.getGoogleMerchantFeed(req);
  }
  return null;
}

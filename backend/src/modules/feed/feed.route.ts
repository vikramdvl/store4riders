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
 * /api/v1/feed/facebook.csv:
 *   get:
 *     summary: Generate Facebook / Meta Commerce Manager CSV product catalog feed
 *     tags: [Feed]
 *     responses:
 *       200:
 *         description: CSV product catalog feed for Facebook / Meta Commerce Manager
 *         content:
 *           text/csv:
 *             schema:
 *               type: string
 */
export async function feedRouter(req: NextRequest, rest: string[]) {
  const path = rest.join("/");
  if (
    req.method === "GET" &&
    (path === "google-merchant.xml" || path === "google-merchant" || path === "meta.xml" || path === "facebook.xml")
  ) {
    return FeedController.getGoogleMerchantFeed(req);
  }
  if (
    req.method === "GET" &&
    (path === "facebook.csv" || path === "facebook" || path === "meta.csv" || path === "meta-catalog.csv")
  ) {
    return FeedController.getFacebookCatalogFeed(req);
  }
  return null;
}

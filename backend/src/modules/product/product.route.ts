import { NextRequest, NextResponse } from "next/server";
/**
 * @file product.route.ts
 * @description Defines API endpoints for Products and maps them to Controller methods.
 */
import { ProductController } from "./product.controller";
import { extractUserFromAuth } from "../../core/middlewares/auth";
import { checkAdmin } from "../../core/middlewares/admin";
import { UserService } from "../user/user.service";

/**
 * @swagger
 * /api/v1/products/export:
 *   get:
 *     summary: Export full or brand-filtered product catalog as CSV including weight and LxBxH dimensions (Admin)
 *     tags: [Products]
 *     parameters:
 *       - in: query
 *         name: brand
 *         schema: { type: string }
 *         description: Optional brand name or "all"
 *     responses:
 *       200:
 *         description: CSV file download
 *         content:
 *           text/csv:
 *             schema:
 *               type: string
 *
 * /api/v1/products/browse-riding-gear:
 *   get:
 *     summary: Pick one random in-stock non-helmet riding gear product from each hot category
 *     tags: [Products]
 *     parameters:
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 16, default: 8 }
 *       - in: query
 *         name: excludeIds
 *         schema: { type: string }
 *         description: Comma-separated product IDs already pinned on the homepage
 *       - in: query
 *         name: excludeSlugs
 *         schema: { type: string }
 *         description: Comma-separated product slugs already pinned on the homepage
 *     responses:
 *       200:
 *         description: Randomized list of non-helmet riding gear items across hot categories
 */
export async function productRouter(req: NextRequest, routePath: string[]): Promise<NextResponse | null> {
  const method = req.method;
  const pathLen = routePath.length;

  if (method === "GET" && pathLen === 0) {
    return await ProductController.list(req);
  }


  if (method === "GET" && pathLen === 1 && routePath[0] === "browse-riding-gear") {
    return await ProductController.getBrowseRidingGear(req);
  }

  if (method === "GET" && pathLen === 1 && routePath[0] === "aggregations") {
    return await ProductController.getAggregations(req);
  }

  if (method === "GET" && pathLen === 1 && routePath[0] === "export") {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return await ProductController.export(req);
  }

  if (method === "POST" && pathLen === 0) {
    const userId = extractUserFromAuth(req);
    // Mock role fetch for now
    await checkAdmin(userId, UserService.getRole); 
    return await ProductController.create(req);
  }

  if (method === 'GET' && pathLen === 1 && routePath[0] === 'check-sku') {
    return await ProductController.checkSku(req);
  }

  if (method === 'GET' && pathLen === 1 && routePath[0] === 'check-slug') {
    return await ProductController.checkSlug(req);
  }

  if (method === 'GET' && pathLen === 1 && routePath[0] === 'by-skus') {
    return await ProductController.getBySkus(req);
  }

  if (method === 'GET' && pathLen === 2 && routePath[1] === 'kit') {
    return await ProductController.getKit(req, routePath[0]);
  }

  if (method === 'GET' && pathLen === 2 && routePath[1] === 'upsell') {
    return await ProductController.getUpsell(req, routePath[0]);
  }

  if (method === 'GET' && pathLen === 2 && routePath[1] === 'cross-sell') {
    return await ProductController.getCrossSell(req, routePath[0]);
  }

  if (pathLen === 1) {
    const param = routePath[0];

    if (method === "GET") {
      return await ProductController.getBySlug(req, param);
    }

    if (method === "PUT") {
      const userId = extractUserFromAuth(req);
      await checkAdmin(userId, UserService.getRole);
      return await ProductController.update(req, param);
    }

    if (method === "DELETE") {
      const userId = extractUserFromAuth(req);
      await checkAdmin(userId, UserService.getRole);
      return await ProductController.delete(req, param);
    }
  }

  return null; // Route not matched
}

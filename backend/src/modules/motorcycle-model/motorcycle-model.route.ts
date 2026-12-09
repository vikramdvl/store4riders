import { NextRequest, NextResponse } from "next/server";
import { MotorcycleModelController } from "./motorcycle-model.controller";
import { extractUserFromAuth } from "../../core/middlewares/auth";
import { checkAdmin } from "../../core/middlewares/admin";
import { UserService } from "../user/user.service";

/**
 * @swagger
 * /api/v1/motorcycle-models:
 *   get:
 *     summary: List all motorcycle models with product counts
 *     tags: [Motorcycle Models]
 *     responses:
 *       200:
 *         description: List of motorcycle models
 *   post:
 *     summary: Create a new motorcycle model
 *     tags: [Motorcycle Models]
 *     responses:
 *       201:
 *         description: Created motorcycle model
 */
export async function motorcycleModelRouter(
  req: NextRequest,
  routePath: string[]
): Promise<NextResponse | null> {
  const method = req.method;
  const pathLen = routePath.length;

  const requireAdmin = async () => {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
  };

  if (pathLen === 0) {
    if (method === "GET") {
      await requireAdmin();
      return await MotorcycleModelController.getAll(req);
    }
    if (method === "POST") {
      await requireAdmin();
      return await MotorcycleModelController.create(req);
    }
  }

  if (pathLen === 1 && routePath[0] === "visibility" && method === "PUT") {
    await requireAdmin();
    return await MotorcycleModelController.toggleVisibility(req);
  }

  if (pathLen === 1 && routePath[0] === "assign" && method === "POST") {
    await requireAdmin();
    return await MotorcycleModelController.assignProducts(req);
  }

  if (pathLen === 2 && routePath[1] === "products" && method === "GET") {
    await requireAdmin();
    return await MotorcycleModelController.getProducts(req, routePath[0]);
  }

  if (pathLen === 1) {
    if (method === "PUT") {
      await requireAdmin();
      return await MotorcycleModelController.update(req, routePath[0]);
    }
    if (method === "DELETE") {
      await requireAdmin();
      return await MotorcycleModelController.delete(req, routePath[0]);
    }
  }

  return null;
}

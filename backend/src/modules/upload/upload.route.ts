import { NextRequest, NextResponse } from "next/server";
import { UploadController } from "./upload.controller";
import { checkUploadRateLimit } from "../../core/middlewares/rateLimiter";
import { extractAdminFromAuth } from "../../core/middlewares/auth";
import { checkPermission } from "../../core/middlewares/permission";
import { PermissionAction } from "../../core/config/permissions";
import { UserService } from "../user/user.service";

export async function uploadRouter(req: NextRequest, routePath: string[]): Promise<NextResponse | null> {
  const userId = extractAdminFromAuth(req);
  await checkPermission(userId, PermissionAction.VIEW_DASHBOARD, UserService.getRole);
  const uploadRateLimitKey = `user:${userId}`;

  if (req.method === "POST" && routePath.length === 1 && routePath[0] === "presigned-url") {
    await checkUploadRateLimit(uploadRateLimitKey);
    return await UploadController.getPresignedUrl(req);
  }

  if (req.method === "POST" && routePath.length === 1 && routePath[0] === "direct") {
    await checkUploadRateLimit(uploadRateLimitKey);
    return await UploadController.directUpload(req);
  }

  if (req.method === "POST" && routePath.length === 1 && routePath[0] === "scrape-url") {
    await checkUploadRateLimit(uploadRateLimitKey);
    return await UploadController.scrapeUrl(req);
  }

  if (req.method === "POST" && routePath.length === 1 && routePath[0] === "import-from-url") {
    await checkUploadRateLimit(uploadRateLimitKey);
    return await UploadController.importFromUrl(req);
  }

  if (req.method === "GET" && routePath.length === 1 && routePath[0] === "preview-proxy") {
    return await UploadController.proxyPreview(req);
  }

  return null;
}

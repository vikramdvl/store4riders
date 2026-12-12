import { NextRequest } from "next/server";
import { MigrationController } from "./migration.controller";
import { checkAdmin } from "../../core/middlewares/admin";
import { extractUserFromAuth } from "../../core/middlewares/auth";

/**
 * @swagger
 * /api/v1/migration/presigned-url:
 *   post:
 *     summary: Generate direct S3 presigned URL for large CSV upload
 *     tags: [Migration]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - fileName
 *             properties:
 *               fileName:
 *                 type: string
 *               fileType:
 *                 type: string
 *                 default: text/csv
 *     responses:
 *       200:
 *         description: Presigned URL generated successfully
 *
 * /api/v1/migration/start:
 *   post:
 *     summary: Start CSV migration job from S3 key
 *     tags: [Migration]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - s3Key
 *             properties:
 *               s3Key:
 *                 type: string
 *               fileName:
 *                 type: string
 *     responses:
 *       202:
 *         description: Migration job started in background
 *
 * /api/v1/migration/preview:
 *   post:
 *     summary: Validate and preview CSV migration changes without modifying the database
 *     tags: [Migration]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               file:
 *                 type: string
 *                 format: binary
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - s3Key
 *             properties:
 *               s3Key:
 *                 type: string
 *               fileName:
 *                 type: string
 *     responses:
 *       200:
 *         description: Dry-run CSV validation report and change preview generated successfully (multipart upload)
 *       202:
 *         description: Background CSV preview job queued (when s3Key is provided)
 *       400:
 *         description: Invalid or empty CSV file
 *
 * /api/v1/migration/upload:
 *   post:
 *     summary: Upload Magento CSV for migration (Multipart fallback)
 *     tags: [Migration]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               file:
 *                 type: string
 *                 format: binary
 *     responses:
 *       202:
 *         description: Migration started in background
 *
 * /api/v1/migration/export/start:
 *   post:
 *     summary: Start background CSV export job (full catalog or by brand)
 *     tags: [Migration]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               brand:
 *                 type: string
 *     responses:
 *       202:
 *         description: CSV export job started in background
 *
 * /api/v1/migration/export/status/{jobId}:
 *   get:
 *     summary: Get status and S3 download URL of a background CSV export job
 *     tags: [Migration]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: jobId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Export job status fetched
 *       404:
 *         description: Export job not found
 *
 * /api/v1/migration/export/download/{jobId}:
 *   get:
 *     summary: Download locally staged CSV export file (Admin authenticated fallback)
 *     tags: [Migration]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: jobId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: CSV file download
 *       404:
 *         description: Export file not found
 */
import { UserService } from "../user/user.service";

export async function migrationRouter(req: NextRequest, routePath: string[]) {
  const method = req.method;
  const path = routePath.join("/");

  if (method === "POST" && path === "presigned-url") {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return MigrationController.getPresignedUrl(req);
  }

  if (method === "POST" && path === "start") {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return MigrationController.startMigration(req);
  }

  if (method === "POST" && path === "preview") {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return MigrationController.previewCsv(req);
  }

  if (method === "POST" && path === "upload") {
    // Apply admin middleware
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return MigrationController.uploadCsv(req);
  }

  if (method === "GET" && routePath[0] === "status" && routePath[1]) {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return MigrationController.getStatus(req, routePath[1]);
  }

  if (method === "POST" && path === "export/start") {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return MigrationController.startExport(req);
  }

  if (method === "GET" && routePath[0] === "export" && routePath[1] === "status" && routePath[2]) {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return MigrationController.getExportStatus(req, routePath[2]);
  }

  if (method === "GET" && routePath[0] === "export" && routePath[1] === "download" && routePath[2]) {
    const userId = extractUserFromAuth(req);
    await checkAdmin(userId, UserService.getRole);
    return MigrationController.downloadExport(req, routePath[2]);
  }

  return null; // Route not found
}

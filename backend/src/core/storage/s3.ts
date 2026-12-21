import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, DeleteObjectsCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { logger } from "../utils/logger";
import { AppError } from "../errors/AppError";
import fs from "fs";
import os from "os";
import path from "path";
import { Readable } from "stream";

const REGION = process.env.AWS_REGION || process.env.S3_REGION || "ap-south-2";
const BUCKET = process.env.AWS_S3_BUCKET || process.env.S3_BUCKET || "store4riders";
const ACCESS_KEY_ID = process.env.AWS_ACCESS_KEY_ID || process.env.S3_ACCESS_KEY_ID;
const SECRET_ACCESS_KEY = process.env.AWS_SECRET_ACCESS_KEY || process.env.S3_SECRET_ACCESS_KEY;

let s3Client: S3Client | null = null;

if (ACCESS_KEY_ID && SECRET_ACCESS_KEY) {
  s3Client = new S3Client({
    region: REGION,
    credentials: {
      accessKeyId: ACCESS_KEY_ID,
      secretAccessKey: SECRET_ACCESS_KEY,
    },
  });
} else {
  logger.warn("AWS S3 credentials missing. Direct uploads will use local self-hosted storage.");
}

/**
 * Generates a pre-signed URL for direct browser uploads to S3.
 */
export const getPresignedUrl = async (fileName: string, fileType: string): Promise<string> => {
  if (!s3Client) {
    throw new AppError("AWS S3 credentials are not configured", 500);
  }

  const cleanName = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^\.+/, "") || "file";
  const command = new PutObjectCommand({
    Bucket: BUCKET,
    Key: `uploads/${Date.now()}-${cleanName}`,
    ContentType: fileType,
    CacheControl: "public, max-age=31536000, immutable",
  });

  return getSignedUrl(s3Client, command, { expiresIn: 3600 });
};

/**
 * Generates a pre-signed URL for direct browser CSV migration uploads to S3.
 * Completely bypasses Vercel/Serverless body limits.
 */
export const getMigrationPresignedUrl = async (
  fileName: string,
  fileType = "text/csv"
): Promise<{ uploadUrl: string; s3Key: string }> => {
  if (!s3Client) {
    throw new AppError("AWS S3 credentials are not configured", 500);
  }

  const cleanName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
  const s3Key = `migrations/${Date.now()}-${cleanName}`;

  const command = new PutObjectCommand({
    Bucket: BUCKET,
    Key: s3Key,
    ContentType: fileType || "text/csv",
  });

  const uploadUrl = await getSignedUrl(s3Client, command, { expiresIn: 3600 });
  return { uploadUrl, s3Key };
};

/**
 * Returns a readable stream from S3 for a given S3 key.
 */
export const getS3Stream = async (s3Key: string): Promise<Readable> => {
  if (!s3Client) {
    throw new AppError("AWS S3 credentials are not configured", 500);
  }

  const command = new GetObjectCommand({
    Bucket: BUCKET,
    Key: s3Key,
  });

  const response = await s3Client.send(command);
  if (!response.Body) {
    throw new AppError(`Empty body returned from S3 for key: ${s3Key}`, 500);
  }

  return response.Body as Readable;
};

/**
 * Returns the configured public CloudFront/CDN base URL without trailing slashes.
 */
export const getPublicCdnBaseUrl = (): string =>
  (
    process.env.CDN_URL?.trim() ||
    process.env.NEXT_PUBLIC_CDN_URL?.trim() ||
    "https://d2zuvpvc0pfkya.cloudfront.net"
  ).replace(/\/+$/, "");

/**
 * Builds a public CloudFront/CDN URL for an S3 object key.
 */
export const buildPublicMediaUrl = (s3Key: string): string => {
  const encodedKey = s3Key
    .replace(/^\/+/, "")
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `${getPublicCdnBaseUrl()}/${encodedKey}`;
};

/**
 * Directly uploads a binary buffer to S3 or local self-hosted public storage.
 * Ensures images are 100% saved on Store4Riders infrastructure with zero broken links.
 */
export const uploadBufferToS3 = async (
  buffer: Buffer,
  fileName: string,
  contentType = "image/webp"
): Promise<string> => {
  const cleanName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
  const uniquePrefix = Date.now();
  const fileKey = `${uniquePrefix}-${cleanName}`;
  const s3Key = `uploads/${fileKey}`;

  // 1. Try AWS S3 if credentials are active
  if (s3Client) {
    try {
      const command = new PutObjectCommand({
        Bucket: BUCKET,
        Key: s3Key,
        Body: buffer,
        ContentType: contentType,
        CacheControl: "public, max-age=31536000, immutable",
      });

      await s3Client.send(command);
      return buildPublicMediaUrl(s3Key);
    } catch (err: any) {
      logger.warn({ err: err.message }, "S3 direct upload failed; saving to self-hosted local public storage");
    }
  }

  // 2. Self-hosted storage fallback: saves to frontend/public/uploads/
  try {
    const uploadsDir = path.resolve(process.cwd(), "..", "frontend", "public", "uploads");
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }
    const localFilePath = path.join(uploadsDir, fileKey);
    fs.writeFileSync(localFilePath, buffer);
    return `/uploads/${fileKey}`;
  } catch (localErr: any) {
    logger.error({ localErr }, "Failed to write image buffer to local uploads directory");
    throw new AppError("Failed to save image on server storage", 500);
  }
};

/**
 * Returns true when AWS S3 client is initialized with valid credentials.
 */
export const isS3Configured = (): boolean => Boolean(s3Client && BUCKET);

export const getLocalCsvExportDir = (): string =>
  path.join(os.tmpdir(), "store4riders-exports");

/**
 * Uploads a generated CSV export to S3 (or authenticated tmpdir fallback)
 * and returns either a short-lived S3 pre-signed URL or localFilePath.
 */
export const uploadCsvExportAndGetDownloadUrl = async (
  csvContent: string,
  fileName: string
): Promise<{ downloadUrl: string; s3Key?: string; localFilePath?: string }> => {
  const cleanName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
  const uniqueKey = `${Date.now()}-${cleanName}`;
  const buffer = Buffer.from(csvContent, "utf-8");

  if (s3Client) {
    const s3Key = `exports/${uniqueKey}`;
    await s3Client.send(
      new PutObjectCommand({
        Bucket: BUCKET,
        Key: s3Key,
        Body: buffer,
        ContentType: "text/csv; charset=utf-8",
        ContentDisposition: `attachment; filename="${cleanName}"`,
      })
    );

    const getCommand = new GetObjectCommand({
      Bucket: BUCKET,
      Key: s3Key,
      ResponseContentDisposition: `attachment; filename="${cleanName}"`,
      ResponseContentType: "text/csv; charset=utf-8",
    });

    const downloadUrl = await getSignedUrl(s3Client, getCommand, { expiresIn: 3600 });
    return { downloadUrl, s3Key };
  }

  // Private tmpdir storage when S3 is not configured; served via Admin-authenticated download route
  const exportDir = getLocalCsvExportDir();
  if (!fs.existsSync(exportDir)) {
    fs.mkdirSync(exportDir, { recursive: true });
  }
  const localFilePath = path.join(exportDir, uniqueKey);
  fs.writeFileSync(localFilePath, buffer);
  return { downloadUrl: "", localFilePath };
};

/**
 * Extracts the S3 object key from a hosted CloudFront or S3 URL.
 */
export const extractS3KeyFromUrl = (url?: string): string | null => {
  if (!url || !url.startsWith("http")) return null;
  const cdnBase = getPublicCdnBaseUrl();

  if (url.startsWith(`${cdnBase}/`)) {
    return decodeURIComponent(url.slice(cdnBase.length + 1).split("?")[0] || "");
  }

  const s3Match = url.match(/^https:\/\/[^/]+\.s3\.[^/]+\.amazonaws\.com\/(.+)$/i);
  if (s3Match?.[1]) {
    return decodeURIComponent(s3Match[1].split("?")[0] || "");
  }
  return null;
};

/**
 * Deletes hosted S3 objects by their CloudFront/S3 URLs (best-effort cleanup for evicted media).
 * Optional `allowedPrefixes` restricts deletion strictly to specific S3 key prefixes (defense in depth).
 */
export const deleteS3ObjectsByUrls = async (
  urls: string[],
  allowedPrefixes: string[] = []
): Promise<number> => {
  if (!s3Client || !BUCKET || urls.length === 0) return 0;

  const keys = Array.from(
    new Set(
      urls
        .map((u) => extractS3KeyFromUrl(u))
        .filter((k): k is string => {
          if (!k) return false;
          if (allowedPrefixes.length === 0) return true;
          return allowedPrefixes.some((prefix) => k.startsWith(prefix));
        })
    )
  );
  if (keys.length === 0) return 0;

  try {
    await s3Client.send(
      new DeleteObjectsCommand({
        Bucket: BUCKET,
        Delete: {
          Objects: keys.map((Key) => ({ Key })),
          Quiet: true,
        },
      })
    );
    return keys.length;
  } catch (err: any) {
    logger.warn({ err: err?.message, count: keys.length }, "Failed to delete evicted S3 objects");
    return 0;
  }
};

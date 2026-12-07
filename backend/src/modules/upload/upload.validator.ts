import { NextRequest } from "next/server";
import { z } from "zod";
import { extractUserFromAuth } from "../../core/middlewares/auth";
import { AppError } from "../../core/errors/AppError";

const isValidHttpUrl = (val: string) => {
  if (!val || typeof val !== "string") return false;
  try {
    const u = new URL(val.trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
};

export const ALLOWED_UPLOAD_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "video/mp4",
  "video/webm",
  "video/quicktime",
] as const;

export type AllowedUploadMimeType = (typeof ALLOWED_UPLOAD_MIME_TYPES)[number];

export const MAX_DIRECT_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB

const EXTENSION_TO_MIME: Record<string, AllowedUploadMimeType> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
};

export function resolveUploadMimeType(rawType: string, fileName: string): AllowedUploadMimeType | null {
  const normalized = (rawType || "").split(";")[0].trim().toLowerCase();
  const mapped = normalized === "image/jpg" ? "image/jpeg" : normalized;
  if (ALLOWED_UPLOAD_MIME_TYPES.includes(mapped as AllowedUploadMimeType)) {
    return mapped as AllowedUploadMimeType;
  }
  if (!mapped) {
    const extMatch = (fileName || "").toLowerCase().match(/\.[a-z0-9]+$/);
    if (extMatch && EXTENSION_TO_MIME[extMatch[0]]) {
      return EXTENSION_TO_MIME[extMatch[0]];
    }
  }
  return null;
}

export function hasValidUploadMagicBytes(buffer: Buffer, mimeType: AllowedUploadMimeType): boolean {
  if (!buffer || buffer.length < 12) return false;

  switch (mimeType) {
    case "image/jpeg":
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case "image/png":
      return (
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47
      );
    case "image/webp":
      return (
        buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
        buffer.subarray(8, 12).toString("ascii") === "WEBP"
      );
    case "image/avif":
    case "video/mp4":
    case "video/quicktime":
      return buffer.subarray(4, 8).toString("ascii") === "ftyp";
    case "video/webm":
      return (
        buffer[0] === 0x1a &&
        buffer[1] === 0x45 &&
        buffer[2] === 0xdf &&
        buffer[3] === 0xa3
      );
    default:
      return false;
  }
}

export function sanitizeUploadFileName(rawName: string): string {
  const baseName = rawName.split(/[\\/]/).pop() || "file";
  const cleaned = baseName.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^\.+/, "");
  return (cleaned || "file").slice(0, 180);
}

const presignedUrlSchema = z.object({
  fileName: z.string().min(1, "fileName is required").max(255),
  fileType: z.enum(ALLOWED_UPLOAD_MIME_TYPES),
});

const scrapeUrlSchema = z.object({
  url: z.string().trim().refine(isValidHttpUrl, "A valid HTTP or HTTPS URL is required"),
});

const importFromUrlSchema = z.object({
  items: z
    .array(
      z.object({
        url: z.string().trim().refine(isValidHttpUrl, "Valid HTTP or HTTPS image URL required"),
        altText: z.string().optional(),
      })
    )
    .min(1, "At least one image URL must be provided")
    .max(50, "Maximum 50 images can be imported at once"),
  maxDimension: z.number().int().min(400).max(3000).optional().default(1600),
  quality: z.number().min(0.5).max(1.0).optional().default(0.86),
});

/**
 * @class UploadValidator
 * @description Extracts and strictly validates incoming JSON payloads for file uploads and URL scraping/imports.
 */
export class UploadValidator {
  static async validatePresignedUrl(req: NextRequest) {
    extractUserFromAuth(req);

    const body = await req.json().catch(() => ({}));
    const parsed = presignedUrlSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(parsed.error.errors[0]?.message || "Invalid presigned URL request", 400);
    }

    return parsed.data;
  }

  static async validateScrapeUrl(req: NextRequest) {
    extractUserFromAuth(req);

    const body = await req.json().catch(() => ({}));
    const parsed = scrapeUrlSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(parsed.error.errors[0]?.message || "A valid webpage or image URL is required", 400);
    }

    return parsed.data;
  }

  static async validateImportFromUrl(req: NextRequest) {
    extractUserFromAuth(req);

    const body = await req.json().catch(() => ({}));
    const parsed = importFromUrlSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(parsed.error.errors[0]?.message || "Invalid import request", 400);
    }

    return parsed.data;
  }
}

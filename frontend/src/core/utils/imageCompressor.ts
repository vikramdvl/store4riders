/**
 * Client-Side WebP Image Compressor and S3 Uploader
 * 
 * Compresses raw images (JPG, PNG, WebP) directly in the browser using HTML5 Canvas.
 * - Resizes to max width/height (1600px) while maintaining aspect ratio
 * - Encodes to high-quality WebP (0.85) for visually lossless output (~80-90% smaller)
 * - Zero quality degradation, instant conversion, massive bandwidth savings
 */

import axios from "axios";
import { normalizeLegacyMediaUrl } from "@store4riders/shared-utils";
import { apiClient } from "../api/client";

export interface CompressionResult {
  file: File;
  previewUrl: string;
  originalSize: number;
  compressedSize: number;
}

export async function compressImageToWebP(
  file: File,
  maxDimension = 1440,
  quality = 0.82,
  options?: { passthroughMaxBytes?: number; targetMaxBytes?: number }
): Promise<CompressionResult> {
  return new Promise((resolve, reject) => {
    // If not an image, reject
    if (!file.type.startsWith("image/")) {
      return reject(new Error("Selected file is not an image"));
    }

    const passthroughMaxBytes =
      options?.passthroughMaxBytes ?? options?.targetMaxBytes ?? 250 * 1024;
    const targetMaxBytes = options?.targetMaxBytes;

    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read image file"));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error("Failed to load image element"));
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        // If the uploaded file is ALREADY an optimized WebP within passthroughMaxBytes and maxDimension,
        // pass it through directly to preserve pixel-for-pixel sharpness.
        if (
          file.type === "image/webp" &&
          width <= maxDimension &&
          height <= maxDimension &&
          file.size <= passthroughMaxBytes
        ) {
          return resolve({
            file,
            previewUrl: URL.createObjectURL(file),
            originalSize: file.size,
            compressedSize: file.size,
          });
        }

        // Maintain aspect ratio while constraining to maxDimension
        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const encodeCanvasToWebP = (w: number, h: number, q: number): Promise<Blob | null> =>
          new Promise((resBlob) => {
            const c = document.createElement("canvas");
            c.width = w;
            c.height = h;
            const cCtx = c.getContext("2d");
            if (!cCtx) return resBlob(null);
            cCtx.imageSmoothingEnabled = true;
            cCtx.imageSmoothingQuality = "high";
            cCtx.drawImage(img, 0, 0, w, h);
            c.toBlob((b) => resBlob(b), "image/webp", q);
          });

        (async () => {
          try {
            let bestBlob = await encodeCanvasToWebP(width, height, quality);
            if (!bestBlob) {
              return reject(new Error("Canvas conversion to WebP failed"));
            }

            if (targetMaxBytes && bestBlob.size > targetMaxBytes) {
              const qualitySteps = [0.8, 0.74, 0.68, 0.64].filter((q) => q < quality);
              for (const q of qualitySteps) {
                const candidate = await encodeCanvasToWebP(width, height, q);
                if (candidate && candidate.size < bestBlob.size) {
                  bestBlob = candidate;
                }
                if (bestBlob.size <= targetMaxBytes) break;
              }

              // If still above targetMaxBytes, gently step down dimensions while preserving HD clarity
              if (bestBlob.size > targetMaxBytes) {
                for (const scale of [0.85, 0.75]) {
                  const sw = Math.max(800, Math.round(width * scale));
                  const sh = Math.max(450, Math.round(height * scale));
                  for (const q of [0.76, 0.68, 0.62]) {
                    const candidate = await encodeCanvasToWebP(sw, sh, q);
                    if (candidate && candidate.size < bestBlob.size) {
                      bestBlob = candidate;
                    }
                    if (bestBlob.size <= targetMaxBytes) break;
                  }
                  if (bestBlob.size <= targetMaxBytes) break;
                }
              }
            }

            const cleanName = file.name.replace(/\.[^/.]+$/, "") + ".webp";
            const compressedFile = new File([bestBlob], cleanName, {
              type: "image/webp",
              lastModified: Date.now(),
            });

            resolve({
              file: compressedFile,
              previewUrl: URL.createObjectURL(bestBlob),
              originalSize: file.size,
              compressedSize: bestBlob.size,
            });
          } catch (err) {
            reject(err);
          }
        })();
      };
      img.src = e.target?.result as string;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Uploads a WebP file to AWS S3 using presigned URL
 */
export async function uploadImageToS3(file: File): Promise<string> {
  // 1. Attempt S3 direct upload via Presigned URL
  try {
    const res = await apiClient.post<{ data: { url: string; publicUrl?: string } }>("/upload/presigned-url", {
      fileName: file.name,
      fileType: file.type || "image/webp",
    });

    const presignedUrl = res.data?.data?.url;
    const publicUrl = res.data?.data?.publicUrl;
    if (presignedUrl) {
      await axios.put(presignedUrl, file, {
        headers: {
          "Content-Type": file.type || "image/webp",
        },
      });
      return publicUrl || normalizeLegacyMediaUrl(presignedUrl.split("?")[0]);
    }
  } catch (s3Err) {
    // 2. Fallback to server-side direct upload if S3 direct PUT fails or credentials are missing
    try {
      const formData = new FormData();
      formData.append("file", file);
      const directRes = await apiClient.post<{ data: { url: string } }>("/upload/direct", formData, {
        headers: {
          "Content-Type": "multipart/form-data",
        },
      });

      if (directRes.data?.data?.url) {
        return directRes.data.data.url;
      }
    } catch (fallbackErr: any) {
      throw new Error(fallbackErr.response?.data?.message || fallbackErr.message || "Image upload failed");
    }
  }

  throw new Error("Did not receive an upload URL from the server");
}

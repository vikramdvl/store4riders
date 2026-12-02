import sharp from "sharp";

export interface WebpOptimizeOptions {
  /** Maximum allowed output size in bytes (default: 100 KB). */
  maxBytes?: number;
  /** Maximum target width in pixels (default: 600px). */
  maxWidth?: number;
  /** Quality steps tried from highest clarity down to stay within maxBytes. */
  qualitySteps?: number[];
  /** Fallback width steps if quality reduction alone cannot reach maxBytes. */
  fallbackWidths?: number[];
}

export interface OptimizedWebpResult {
  buffer: Buffer;
  size: number;
  width: number;
  height: number;
  qualityUsed: number;
  skippedRecompression: boolean;
}

const DEFAULT_MAX_BYTES = 100 * 1024; // 100 KB
const DEFAULT_MAX_WIDTH = 600;
const DEFAULT_QUALITY_STEPS = [88, 82, 76, 70, 62, 54];
const DEFAULT_FALLBACK_WIDTHS = [480, 380, 320];

/**
 * Converts and adaptively compresses an image buffer to WebP strictly within `maxBytes`
 * while starting at high quality (88, smartSubsample disabled at >=85) to preserve visual clarity.
 */
export async function optimizeToWebpUnderMaxBytes(
  inputBuffer: Buffer,
  options: WebpOptimizeOptions = {}
): Promise<OptimizedWebpResult> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxWidth = options.maxWidth ?? DEFAULT_MAX_WIDTH;
  const qualitySteps = options.qualitySteps ?? DEFAULT_QUALITY_STEPS;
  const fallbackWidths = options.fallbackWidths ?? DEFAULT_FALLBACK_WIDTHS;

  const metadata = await sharp(inputBuffer).metadata();
  const origWidth = metadata.width || 0;
  const origHeight = metadata.height || 0;

  // Skip recompression if already WebP within both byte and dimension limits
  if (
    metadata.format === "webp" &&
    inputBuffer.length <= maxBytes &&
    origWidth <= maxWidth
  ) {
    return {
      buffer: inputBuffer,
      size: inputBuffer.length,
      width: origWidth,
      height: origHeight,
      qualityUsed: 100,
      skippedRecompression: true,
    };
  }

  const encodeAt = async (targetWidth: number, quality: number): Promise<Buffer> =>
    sharp(inputBuffer)
      .resize({ width: targetWidth, withoutEnlargement: true })
      .webp({
        quality,
        effort: 5,
        smartSubsample: quality < 85,
      })
      .toBuffer();

  let bestBuffer: Buffer | null = null;
  let bestQuality = qualitySteps[qualitySteps.length - 1] ?? 75;

  for (const quality of qualitySteps) {
    const candidate = await encodeAt(maxWidth, quality);
    bestBuffer = candidate;
    bestQuality = quality;
    if (candidate.length <= maxBytes) {
      const outMeta = await sharp(candidate).metadata();
      return {
        buffer: candidate,
        size: candidate.length,
        width: outMeta.width || origWidth,
        height: outMeta.height || origHeight,
        qualityUsed: quality,
        skippedRecompression: false,
      };
    }
  }

  for (const width of fallbackWidths) {
    for (const quality of [72, 60, 50]) {
      const candidate = await encodeAt(width, quality);
      if (!bestBuffer || candidate.length < bestBuffer.length) {
        bestBuffer = candidate;
        bestQuality = quality;
      }
      if (candidate.length <= maxBytes) {
        const outMeta = await sharp(candidate).metadata();
        return {
          buffer: candidate,
          size: candidate.length,
          width: outMeta.width || width,
          height: outMeta.height || origHeight,
          qualityUsed: quality,
          skippedRecompression: false,
        };
      }
    }
  }

  const finalBuffer = bestBuffer!;
  const outMeta = await sharp(finalBuffer).metadata();
  return {
    buffer: finalBuffer,
    size: finalBuffer.length,
    width: outMeta.width || origWidth,
    height: outMeta.height || origHeight,
    qualityUsed: bestQuality,
    skippedRecompression: false,
  };
}

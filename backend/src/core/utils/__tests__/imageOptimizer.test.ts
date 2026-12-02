import { describe, it, expect } from "vitest";
import crypto from "crypto";
import sharp from "sharp";
import { optimizeToWebpUnderMaxBytes } from "../imageOptimizer";

describe("optimizeToWebpUnderMaxBytes", () => {
  it("converts a large noisy PNG (> 100KB) into a WebP strictly <= 100KB while preserving width <= 600px", async () => {
    // Generate a 1080x1350 noisy PNG (> 100KB) to simulate a high-detail Instagram reel cover
    const width = 1080;
    const height = 1350;
    const rawPixels = crypto.randomBytes(width * height * 3);

    const largePng = await sharp(rawPixels, {
      raw: { width, height, channels: 3 },
    })
      .png()
      .toBuffer();

    expect(largePng.length).toBeGreaterThan(100 * 1024);

    const result = await optimizeToWebpUnderMaxBytes(largePng, {
      maxBytes: 100 * 1024,
      maxWidth: 600,
    });

    const outMeta = await sharp(result.buffer).metadata();
    expect(outMeta.format).toBe("webp");
    expect(result.size).toBeLessThanOrEqual(100 * 1024);
    expect(result.width).toBeLessThanOrEqual(600);
    expect(result.skippedRecompression).toBe(false);
  });

  it("skips recompression when input is already WebP <= 100KB and within maxWidth", async () => {
    const smallWebp = await sharp({
      create: {
        width: 400,
        height: 500,
        channels: 3,
        background: { r: 171, g: 21, b: 9 },
      },
    })
      .webp({ quality: 88 })
      .toBuffer();

    expect(smallWebp.length).toBeLessThanOrEqual(100 * 1024);

    const result = await optimizeToWebpUnderMaxBytes(smallWebp, {
      maxBytes: 100 * 1024,
      maxWidth: 600,
    });

    expect(result.skippedRecompression).toBe(true);
    expect(result.buffer).toBe(smallWebp);
  });
});

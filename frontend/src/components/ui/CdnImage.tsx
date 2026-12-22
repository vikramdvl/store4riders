"use client";

import React, { useEffect, useMemo, useState } from "react";
import Image, { ImageProps } from "next/image";
import { normalizeExternalImageUrl, toCatalogCdnWebpUrl } from "@/core/utils/mediaUrlHelper";

function buildCdnCandidates(src: ImageProps["src"]): string[] {
  if (typeof src !== "string") return [];
  const raw = src.trim();
  if (!raw) return [];
  const normalized = normalizeExternalImageUrl(raw);
  const webp = toCatalogCdnWebpUrl(normalized);
  return Array.from(new Set([webp, normalized, raw].filter(Boolean)));
}

/**
 * Resilient Next.js Image wrapper that:
 * 1. Normalizes private S3 `/uploads/*` and legacy `store4riders-media` URLs through CloudFront CDN
 * 2. Serves CloudFront WebP for legacy S3 `catalog/product/*` URLs
 * 3. Seamlessly falls back through normalized and original URLs on error without looping
 */
export const CdnImage: React.FC<ImageProps> = ({ src, onError, ...rest }) => {
  const candidates = useMemo(() => buildCdnCandidates(src), [src]);
  const [attemptIdx, setAttemptIdx] = useState(0);

  useEffect(() => {
    setAttemptIdx(0);
  }, [src]);

  const currentSrc: ImageProps["src"] =
    typeof src === "string"
      ? candidates[Math.min(attemptIdx, Math.max(candidates.length - 1, 0))] || src
      : src;

  return (
    <Image
      {...rest}
      src={currentSrc}
      onError={(e) => {
        if (typeof src === "string" && attemptIdx + 1 < candidates.length) {
          setAttemptIdx((prev) => prev + 1);
          return;
        }
        onError?.(e);
      }}
    />
  );
};

export default CdnImage;

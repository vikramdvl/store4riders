"use client";

import React, { useEffect, useState } from "react";
import Image, { ImageProps } from "next/image";
import { toCatalogCdnWebpUrl } from "@/core/utils/mediaUrlHelper";

/**
 * Resilient Next.js Image wrapper that serves CloudFront WebP for legacy
 * S3 catalog/product URLs and seamlessly falls back to the original URL
 * if the WebP variant is missing.
 */
export const CdnImage: React.FC<ImageProps> = ({ src, onError, ...rest }) => {
  const rawSrc = typeof src === "string" ? src : "";
  const optimizedSrc = typeof src === "string" ? toCatalogCdnWebpUrl(src) : src;
  const [currentSrc, setCurrentSrc] = useState<ImageProps["src"]>(optimizedSrc);
  const [fellBack, setFellBack] = useState(false);

  useEffect(() => {
    setCurrentSrc(typeof src === "string" ? toCatalogCdnWebpUrl(src) : src);
    setFellBack(false);
  }, [src]);

  return (
    <Image
      {...rest}
      src={currentSrc}
      onError={(e) => {
        if (!fellBack && rawSrc && currentSrc !== rawSrc) {
          setFellBack(true);
          setCurrentSrc(rawSrc);
          return;
        }
        onError?.(e);
      }}
    />
  );
};

export default CdnImage;

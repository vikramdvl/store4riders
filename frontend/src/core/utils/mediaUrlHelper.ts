import {
  normalizeColorCompareKey,
  normalizeLegacyMediaUrl,
  resolveDirectExternalImageUrl,
} from "@store4riders/shared-utils";

export interface VideoEmbedInfo {
  type: "youtube" | "vimeo" | "video" | "iframe";
  embedUrl: string;
  originalUrl: string;
  videoId?: string;
  thumbnailUrl?: string;
}

/**
 * Normalizes external/third-party image URLs so that:
 * 1. Google Drive preview links become direct viewable image links
 * 2. Dropbox share links become direct image links (?raw=1)
 * 3. Imgur page links become direct image links
 * 4. Google Images search redirect URLs extract the genuine image URL
 * 5. Insecure "http://" URLs are upgraded to "https://" to prevent browser Mixed Content Blocking
 */
export function normalizeExternalImageUrl(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  let url = rawUrl.trim().replace(/^["']|["']$/g, "");
  if (!url) return "";
  url = normalizeLegacyMediaUrl(url);
  url = resolveDirectExternalImageUrl(url);

  // Upgrade http to https where applicable to avoid browser Mixed Content Blocking
  if (url.startsWith("http://") && !url.includes("localhost") && !url.includes("127.0.0.1")) {
    url = url.replace("http://", "https://");
  }

  // 6. Append cache-busting version query parameter to CloudFront URLs
  // This guarantees all client browsers instantly discard stale low-res thumbnails from local disk cache
  if (url.includes("d2zuvpvc0pfkya.cloudfront.net") && !url.includes("?v=") && !url.includes("&v=")) {
    url = `${url}?v=2`;
  }

  return url;
}

/**
 * Parses video URLs (YouTube, Vimeo, HTML5 .mp4/.webm, or generic embeds)
 * and returns ready-to-use embed metadata for responsive players.
 */
export function getVideoEmbedInfo(url?: string | null): VideoEmbedInfo | null {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  // 1. YouTube formats:
  // - https://www.youtube.com/watch?v=dQw4w9WgXcQ
  // - https://youtu.be/dQw4w9WgXcQ
  // - https://www.youtube.com/embed/dQw4w9WgXcQ
  // - https://www.youtube.com/shorts/dQw4w9WgXcQ
  // - https://www.youtube.com/live/dQw4w9WgXcQ
  const ytRegex = /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i;
  const ytMatch = trimmed.match(ytRegex);
  if (ytMatch && ytMatch[1]) {
    const videoId = ytMatch[1];
    return {
      type: "youtube",
      embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1`,
      originalUrl: trimmed,
      videoId,
      thumbnailUrl: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
    };
  }

  // 2. Vimeo formats:
  // - https://vimeo.com/123456789
  // - https://player.vimeo.com/video/123456789
  const vimeoRegex = /(?:vimeo\.com\/(?:channels\/(?:\w+\/)?|groups\/[^\/]*\/videos\/|album\/(?:\d+\/)?video\/|video\/|)(\d+))/i;
  const vimeoMatch = trimmed.match(vimeoRegex);
  if (vimeoMatch && vimeoMatch[1]) {
    const videoId = vimeoMatch[1];
    return {
      type: "vimeo",
      embedUrl: `https://player.vimeo.com/video/${videoId}?title=0&byline=0&portrait=0`,
      originalUrl: trimmed,
      videoId,
    };
  }

  // 3. Direct HTML5 video file (.mp4, .webm, .ogg, .mov, including S3 signed URLs)
  if (/\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(trimmed)) {
    return {
      type: "video",
      embedUrl: trimmed,
      originalUrl: trimmed,
    };
  }

  // 4. Generic iframe / embed URL (e.g. Cloudflare Stream, Bunny Stream, Dailymotion embed, etc.)
  if (trimmed.includes("/embed/") || trimmed.includes("player.")) {
    return {
      type: "iframe",
      embedUrl: trimmed,
      originalUrl: trimmed,
    };
  }

  return null;
}

const TRUSTED_VIDEO_IFRAME_HOSTS = new Set([
  "www.youtube.com",
  "youtube.com",
  "www.youtube-nocookie.com",
  "youtube-nocookie.com",
  "player.vimeo.com",
]);

function extractIframeAttr(attrs: string, attrName: string): string {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const match = attrs.match(re);
  return (match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim();
}

/**
 * Strips untrusted <iframe> tags while preserving safe, sandboxed YouTube and Vimeo embeds.
 * Re-normalizes embed URLs through `getVideoEmbedInfo` and strips inline event handlers/styles.
 */
export function sanitizeTrustedVideoIframes(html: string): string {
  if (!html) return "";

  const sanitizeMatch = (rawAttrs: string): string => {
    const rawSrc = extractIframeAttr(rawAttrs, "src");
    if (!rawSrc) return "";

    const normalizedSrc = rawSrc.startsWith("//")
      ? `https:${rawSrc}`
      : rawSrc.replace(/^http:\/\//i, "https://");

    let parsedHost = "";
    try {
      parsedHost = new URL(normalizedSrc).hostname.toLowerCase();
    } catch {
      return "";
    }

    if (!TRUSTED_VIDEO_IFRAME_HOSTS.has(parsedHost)) {
      return "";
    }

    const embed = getVideoEmbedInfo(normalizedSrc);
    if (!embed || (embed.type !== "youtube" && embed.type !== "vimeo")) {
      return "";
    }

    const rawTitle = extractIframeAttr(rawAttrs, "title");
    const safeTitle = (rawTitle || (embed.type === "vimeo" ? "Vimeo video player" : "YouTube video player"))
      .replace(/["<>]/g, "")
      .trim();

    return `<iframe src="${embed.embedUrl}" title="${safeTitle}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen loading="lazy" class="w-full h-full rounded-xl"></iframe>`;
  };

  return html.replace(
    /<iframe\b([^>]*)>(?:(?:(?!<iframe\b)[\s\S])*?<\/iframe>)?/gi,
    (_m, attrs) => sanitizeMatch(String(attrs || ""))
  );
}


/**
 * Normalizes a string for comparison by stripping all non-alphanumeric characters.
 */
export function normalizeForCompare(str?: string | null): string {
  if (!str) return "";
  return str.replace(/[^a-z0-9]/gi, "").toLowerCase();
}

/**
 * Detects whether an image is a common utility graphic, safety certification,
 * size chart, warranty badge, or technical specification sheet rather than a product photo.
 * Ensures these utility images never leak as product card thumbnails or variant colors.
 */
export function isUtilityOrInfographicImage(
  img?: { url?: string; altText?: string } | string | null
): boolean {
  if (!img) return false;
  const url = typeof img === "string" ? img : img.url || "";
  const alt = typeof img === "string" ? "" : img.altText || "";
  const text = `${url} ${alt}`.toLowerCase();

  const utilityPatterns = [
    /\bsafety[-_\s]+(?:cert|certification|certificate|badge|mark|standard|info|graphic|banner)\b/,
    /\bsafety[-_\s]?cert\b/,
    /\bcertif(?:ication|icate)\b/,
    /\bece[-_\s]?22[-_\.]?0[56]\b/,
    /\b(?:dot|snell|isi)[-_\s]+(?:certified|cert|mark|approved|badge|standard)\b/,
    /\b(?:dot|isi)[-_\s]?mark\b/,
    /\bwarranty\b/,
    /\bguarantee\b/,
    /\bsize[-_\s]?(?:chart|guide)\b/,
    /\bsizing[-_\s]?(?:chart|guide|info)\b/,
    /\bdimension(?:s)?\b/,
    /\bspec(?:s|ifications?)\b/,
    /\bspec[-_\s]?sheet\b/,
    /\bfeature(?:s)?[-_\s]+(?:diagram|chart|overview|guide)\b/,
    /\binfographic\b/,
    /\banatomy\b/,
    /\bdiagram\b/,
    /\bwash[-_\s]?care\b/,
    /\bcare[-_\s]?instruction\b/,
    /\bhow[-_\s]?to[-_\s]?measure\b/,
  ];

  return utilityPatterns.some((pattern) => pattern.test(text));
}

/**
 * Detects whether an image is a lifestyle / action shot / banner image
 * rather than a clean studio product cutout.
 */
export function isLifestyleOrBannerImage(
  img?: { url?: string; altText?: string } | string | null
): boolean {
  if (!img) return false;
  const url = typeof img === "string" ? img : img.url || "";
  const alt = typeof img === "string" ? "" : img.altText || "";
  const text = `${url} ${alt}`.toLowerCase();

  // Keyword check
  if (/\b(lifestyle|action[-_]?shot|action[-_]?photo|banner|in[-_]?use|promotional|riding[-_]?photo|outdoor)\b/i.test(text)) {
    return true;
  }

  return false;
}

/**
 * Detects whether an image is an Angle 1 / primary studio product cutout:
 * e.g., filenames with _1_., -1_., _1., -1., _1_1., angle-1, angle1.
 */
export function isAngle1StudioImage(
  img?: { url?: string; altText?: string } | string | null
): boolean {
  if (!img) return false;
  if (isUtilityOrInfographicImage(img)) return false;
  if (isLifestyleOrBannerImage(img)) return false;

  const url = typeof img === "string" ? img : img.url || "";
  const alt = typeof img === "string" ? "" : img.altText || "";
  const text = `${url} ${alt}`.toLowerCase();

  const filename = url.split("?")[0].split("/").pop() || "";
  return (
    /(?:[-_]1(?:_\d+|_)?|[-_]photo[-_]?1|[-_]image[-_]?1|[-_]front)(?:\.[a-z0-9]+|\?|$)/i.test(filename) ||
    /\b(?:angle[-_\s]?1|front[-_\s]?view|studio[-_\s]?1)\b/i.test(text)
  );
}

/**
 * Detects which known color an image belongs to based on altText or URL tokens.
 * Accurately parses altText formats: 'Product - Color', 'Product-Color', 'Product- Color', etc.
 */
export function detectImageColor(
  img: { url?: string; altText?: string },
  knownColors: string[]
): string | null {
  if (!img || !knownColors || knownColors.length === 0) return null;
  // Safety certifications, size charts, warranty, and utility graphics NEVER represent a color variant
  if (isUtilityOrInfographicImage(img)) return null;

  const alt = (img.altText || "").toLowerCase();
  const url = (img.url || "").toLowerCase();

  // 1. Check altText split by dash (supports '-', ' - ', '- ', ' _ ')
  const altParts = alt.split(/-(?:\s*)/);
  if (altParts.length > 1) {
    const lastPart = altParts[altParts.length - 1].trim();
    for (const c of knownColors) {
      if (normalizeForCompare(lastPart) === normalizeForCompare(c)) {
        return c;
      }
    }
  }

  // 2. Exact or substring match in altText or URL
  const FINISH_AND_PRODUCT_WORDS = new Set([
    "matt", "matte", "gloss", "glossy", "pearl", "metallic", "satin", "fluro", "fluo",
    "graphic", "graphics", "helmet", "jacket", "gloves", "boots", "pants", "suit", "armor"
  ]);

  for (const c of knownColors) {
    const cNorm = normalizeForCompare(c);
    // If specific color segment in altText includes the full color name
    if (altParts.length > 1 && normalizeForCompare(altParts[altParts.length - 1]).includes(cNorm)) {
      return c;
    }
    // If URL contains the full normalized color name (e.g. black-red, matte-black)
    const urlSlug = c.toLowerCase().replace(/[\/\s_]+/g, "-");
    const urlUnderscore = c.toLowerCase().replace(/[\/\s-]+/g, "_");
    if (url.includes(urlSlug) || url.includes(urlUnderscore)) {
      return c;
    }

    // Multi-color tokens (e.g. 'orange', 'green', 'red', 'yellow')
    const tokens = c.toLowerCase().split(/[\/\\&\-_+ ]/).filter((t) => t.length > 2);
    // Distinctive accent colors (excluding neutral black and generic finish/product words)
    const accentTokens = tokens.filter((t) => t !== "black" && !FINISH_AND_PRODUCT_WORDS.has(t));
    const targetText = altParts.length > 1 ? `${url} ${altParts[altParts.length - 1]}` : url;

    if (accentTokens.length > 0) {
      if (accentTokens.every((t) => targetText.includes(t))) {
        return c;
      }
    } else {
      // Solid/monochrome colors (e.g. "Matt Black", "Gloss White")
      const solidTokens = tokens.filter((t) => !FINISH_AND_PRODUCT_WORDS.has(t));
      if (solidTokens.length > 0 && solidTokens.every((t) => targetText.includes(t))) {
        return c;
      }
    }
  }

  return null;
}

/**
 * Extracts angle / sequence number from image filenames (e.g., -2_1.jpg -> 2, _1_2.jpg -> 1, _2.jpg -> 2, -_1_.jpg -> 1).
 */
export function extractAngleNumber(filename?: string | null): number {
  if (!filename) return 1;
  const clean = filename.split("?")[0].replace(/\.[^/.]+$/, "");
  const match = clean.match(/(?:[-_])(\d+)(?:_\d+|_)?$/);
  if (match) {
    return parseInt(match[1], 10);
  }
  return 1;
}

/**
 * Enterprise product image deduplicator:
 * 1. Groups images by color and sequence angle.
 * 2. Deduplicates Magento duplicate re-uploads (_1.jpg, -1_1.jpg, _1_2.jpg).
 * 3. Keeps exactly one clean, canonical photo per (color, angle).
 * 4. Orders images logically by angle (1, 2, 3...) per color.
 */
export function deduplicateProductImages(
  images: Array<{ url: string; altText?: string; detectedColor?: string; angle?: number }>,
  knownColors: string[],
  productName: string = ""
): Array<{ url: string; altText: string; detectedColor?: string; angle: number }> {
  if (!images || images.length === 0) return [];

  const seenKeys = new Set<string>();
  const result: Array<{ url: string; altText: string; detectedColor?: string; angle: number }> = [];

  for (const img of images) {
    if (!img || !img.url || img.url === "/no-image.svg") continue;
    const cleanUrl = normalizeExternalImageUrl(img.url);
    const filename = cleanUrl.split("/").pop() || "";
    const isUtility = isUtilityOrInfographicImage(img);
    const color = isUtility ? null : (img.detectedColor || detectImageColor(img, knownColors));
    const angle = img.angle !== undefined ? img.angle : extractAngleNumber(filename);

    let key: string;
    if (color) {
      key = `${color.toLowerCase()}-angle-${angle}`;
    } else if (isUtility) {
      const baseFn = filename.replace(/\.[^/.]+$/, "");
      key = `utility-${baseFn}`;
    } else {
      const baseFn = filename.replace(/\.[^/.]+$/, "").replace(/(?:[-_])\d+(?:_\d+|_)?$/, "");
      key = `common-${baseFn}-angle-${angle}`;
    }

    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      const cleanAlt = color && productName ? `${productName} - ${color}` : (img.altText || productName);
      result.push({
        url: cleanUrl,
        altText: cleanAlt,
        detectedColor: color || undefined,
        angle,
      });
    }
  }

  // Sort: keep colors grouped, with angles 1, 2, 3...
  result.sort((a, b) => {
    if (a.detectedColor && b.detectedColor) {
      if (a.detectedColor !== b.detectedColor) {
        const idxA = knownColors.findIndex((c) => normalizeForCompare(c) === normalizeForCompare(a.detectedColor));
        const idxB = knownColors.findIndex((c) => normalizeForCompare(c) === normalizeForCompare(b.detectedColor));
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        if (idxA !== -1) return -1;
        if (idxB !== -1) return 1;
        return a.detectedColor.localeCompare(b.detectedColor);
      }
      return a.angle - b.angle;
    }
    if (a.detectedColor && !b.detectedColor) return -1;
    if (!a.detectedColor && b.detectedColor) return 1;
    return a.angle - b.angle;
  });

  return result;
}

/**
 * Generates SEO-compliant alt text for a child variant image.
 * Incorporates Product Name, Color, and Size/Volume.
 * 
 * Rules:
 * - If color is "Standard" or omitted, color is excluded: "Product Name (Size)"
 * - If size is omitted: "Product Name - Color"
 * - If both color & size exist: "Product Name - Color (Size)"
 * - If product name is empty, defaults to "Product"
 */
export function buildVariantAltText(
  productName?: string,
  color?: string,
  size?: string
): string {
  const pName = productName?.trim() || "Product";
  const c = color?.trim();
  const s = size?.trim();
  const isStandard = !c || c.toLowerCase() === "standard";

  if (isStandard) {
    return s ? `${pName} (${s})` : pName;
  }
  return s ? `${pName} - ${c} (${s})` : `${pName} - ${c}`;
}

/**
 * Enterprise image resolver for Cart items, Drawers, and Checkout.
 * Accurately shows the selected variant / color image instead of defaulting to product.images[0].
 */
export function getCartItemImage(item: any, fallback: string = "/no-image.svg"): string {
  if (!item) return fallback;
  const product = item.product || {};
  const rawColor = (
    product.selectedColor ||
    item.selectedColor ||
    item.selectedAttributes?.Color ||
    item.selectedAttributes?.color ||
    ""
  ).toLowerCase().trim();
  const isDummyColor = ["standard", "default", "none", "n/a", "na", "-", "--"].includes(rawColor);
  const selectedColor = isDummyColor ? "" : rawColor;

  // 1. Explicit item image
  if (item.image && typeof item.image === "string" && item.image !== "/no-image.svg") {
    return normalizeExternalImageUrl(item.image);
  }

  // 2. Explicit product image attached to item
  if (product.image && typeof product.image === "string" && product.image !== "/no-image.svg") {
    return normalizeExternalImageUrl(product.image);
  }

  // 2b. Exact variant image match (by variantId or sku) when variants exist on item
  const rawVariantRef = String(item.variantId || item.sku || "").trim().toLowerCase();
  if (rawVariantRef && Array.isArray(product.variants) && product.variants.length > 0) {
    const matchedVar = product.variants.find(
      (v: any) =>
        String(v?.id || "").trim().toLowerCase() === rawVariantRef ||
        String(v?.sku || "").trim().toLowerCase() === rawVariantRef
    );
    const varImg = matchedVar?.imageUrl || matchedVar?.images?.[0]?.url;
    if (varImg && typeof varImg === "string" && varImg !== "/no-image.svg") {
      return normalizeExternalImageUrl(varImg);
    }
  }

  // 2c. Exact colorImages map match
  if (selectedColor && product.colorImages && typeof product.colorImages === "object") {
    const cMap =
      product.colorImages instanceof Map
        ? Object.fromEntries(product.colorImages)
        : product.colorImages;
    const matchKey = Object.keys(cMap).find((k) => k.trim().toLowerCase() === selectedColor);
    const cImg = matchKey ? cMap[matchKey] : undefined;
    if (cImg && typeof cImg === "string" && cImg !== "/no-image.svg") {
      return normalizeExternalImageUrl(cImg);
    }
  }

  // 3. Match against product images by color (exact match first so "black" never steals "black/flu green")
  const images = Array.isArray(product.images) ? product.images : [];
  if (selectedColor && images.length > 0) {
    const exactMatch = images.find((img: any) => {
      const detected = (img?.detectedColor || "").toLowerCase().trim();
      if (detected && detected === selectedColor) return true;
      const alt = (img?.altText || "").toLowerCase().trim();
      const altColorPart = alt.includes(" - ") ? alt.split(" - ").pop()?.trim() || "" : "";
      if (altColorPart && altColorPart === selectedColor) return true;
      return false;
    });
    if (exactMatch?.url) {
      return normalizeExternalImageUrl(exactMatch.url);
    }

    const tokenMatch = images.find((img: any) => {
      const alt = (img?.altText || "").toLowerCase();
      const url = (img?.url || "").toLowerCase();
      if (!selectedColor.includes("/") && (alt.includes(`${selectedColor}/`) || alt.includes(`/${selectedColor}`))) {
        return false;
      }
      return alt.split(/[-_/\s]+/).includes(selectedColor) || url.includes(selectedColor);
    });
    if (tokenMatch?.url) {
      return normalizeExternalImageUrl(tokenMatch.url);
    }

    const looseMatch = images.find((img: any) => {
      const alt = (img?.altText || "").toLowerCase();
      const url = (img?.url || "").toLowerCase();
      return alt.includes(selectedColor) || url.includes(selectedColor);
    });
    if (looseMatch?.url) {
      return normalizeExternalImageUrl(looseMatch.url);
    }
  }

  // 4. Default to first product image
  if (images.length > 0 && images[0]?.url) {
    return normalizeExternalImageUrl(images[0].url);
  }

  return fallback;
}

/**
 * Determines the preferred in-stock color for a product:
 * If the default thumbnail's color is out of stock (stock === 0),
 * finds and returns the first variant color that is actually in stock.
 * When `preferredSize` is supplied (e.g. from an active catalog size filter),
 * prioritizes colors that have stock available in that requested size.
 */
export function getPreferredInStockColor(product: any, preferredSize?: string): string | null {
  if (!product) return null;
  const variants = Array.isArray(product.variants) && product.variants.length > 0
    ? product.variants
    : (Array.isArray(product.rawVariants) && product.rawVariants.length > 0 ? product.rawVariants : []);

  const normPreferredSize = preferredSize ? preferredSize.trim().toLowerCase() : "";

  // Collect total stock per color (and per color matching preferredSize when provided)
  const colorStockMap = new Map<string, number>();
  const sizeColorStockMap = new Map<string, number>();

  if (variants.length > 0) {
    for (const v of variants) {
      if (!v) continue;
      const attrs = v.attributes instanceof Map ? Object.fromEntries(v.attributes) : (v.attributes || {});

      // Robustly extract color attribute (handles color, colour, Color, Colour, helmet_color, etc.)
      let col: string | undefined = v.color || v.colour;
      if (!col && attrs) {
        if (attrs.color) col = String(attrs.color);
        else if (attrs.colour) col = String(attrs.colour);
        else if (attrs.Color) col = String(attrs.Color);
        else if (attrs.Colour) col = String(attrs.Colour);
        else {
          for (const [k, val] of Object.entries(attrs)) {
            const kl = k.toLowerCase();
            if (kl.includes("color") || kl.includes("colour")) {
              col = String(val);
              break;
            }
          }
        }
      }

      if (col && typeof col === "string") {
        const cName = col.trim();
        const stockQty = Number(v.stock) || 0;
        colorStockMap.set(cName, (colorStockMap.get(cName) || 0) + stockQty);

        if (normPreferredSize) {
          let vSize: string | undefined = v.size;
          if (!vSize && attrs) {
            if (attrs.size) vSize = String(attrs.size);
            else if (attrs.Size) vSize = String(attrs.Size);
            else if (attrs.eu_size) vSize = String(attrs.eu_size);
            else if (attrs.eu_size_for_boots) vSize = String(attrs.eu_size_for_boots);
            else {
              for (const [k, val] of Object.entries(attrs)) {
                const kl = k.toLowerCase();
                if (kl === "size" || kl.includes("size") || kl.startsWith("eu_")) {
                  vSize = String(val);
                  break;
                }
              }
            }
          }
          if (vSize && String(vSize).trim().toLowerCase() === normPreferredSize) {
            sizeColorStockMap.set(cName, (sizeColorStockMap.get(cName) || 0) + stockQty);
          }
        }
      }
    }
  }

  // If variants had no color attributes, check configurableVariations string
  if (colorStockMap.size === 0 && product.configurableVariations) {
    const rawVariations = String(product.configurableVariations).split("|");
    for (const variation of rawVariations) {
      const parts = variation.split(",");
      let varColor = "";
      let varSize = "";
      let varStock = product.stockStatus !== 0 ? 1 : 0;
      for (const p of parts) {
        const [k, val] = p.split("=");
        if (!k || !val) continue;
        const kl = k.trim().toLowerCase();
        const vl = val.trim();
        if (kl.includes("color") || kl.includes("colour")) varColor = vl;
        else if (kl === "size" || kl.includes("size")) varSize = vl;
        else if (kl === "qty" || kl === "stock") varStock = Number(vl) || 0;
      }
      if (varColor) {
        colorStockMap.set(varColor, (colorStockMap.get(varColor) || 0) + varStock);
        if (normPreferredSize && varSize && varSize.toLowerCase() === normPreferredSize) {
          sizeColorStockMap.set(varColor, (sizeColorStockMap.get(varColor) || 0) + varStock);
        }
      }
    }
  }

  // If no variants with color attributes, check product.colors or product.colorImages
  if (colorStockMap.size === 0) {
    if (Array.isArray(product.colors) && product.colors.length > 0) {
      for (const c of product.colors) {
        const name = typeof c === "string" ? c : c?.name;
        if (name && typeof name === "string") colorStockMap.set(name.trim(), product.stockStatus !== 0 ? 1 : 0);
      }
    } else if (product.colorImages) {
      const cMap = product.colorImages instanceof Map ? Object.fromEntries(product.colorImages) : product.colorImages;
      for (const k of Object.keys(cMap)) {
        if (k) colorStockMap.set(k.trim(), product.stockStatus !== 0 ? 1 : 0);
      }
    }
  }

  if (colorStockMap.size === 0) return null;

  // Check which color the primary thumbnail or image represents
  const knownColors = Array.from(colorStockMap.keys());
  const images = Array.isArray(product.images) ? product.images : [];
  const rawThumbUrl =
    product.thumbnail && typeof product.thumbnail === "string" && !isUtilityOrInfographicImage(product.thumbnail)
      ? product.thumbnail
      : null;
  const matchingGalleryThumb = rawThumbUrl
    ? images.find((img: any) => (typeof img === "string" ? img : img?.url) === rawThumbUrl)
    : null;
  const primaryImg =
    matchingGalleryThumb ||
    rawThumbUrl ||
    images.find((img: any) => !isUtilityOrInfographicImage(img)) ||
    images[0];
  const primaryImgObj = typeof primaryImg === "string" ? { url: primaryImg } : primaryImg;
  const primaryColor = primaryImgObj ? detectImageColor(primaryImgObj, knownColors) : null;

  // When a specific size filter is active and variants match that size, prefer a color in stock for that size
  if (normPreferredSize && sizeColorStockMap.size > 0) {
    if (primaryColor && (sizeColorStockMap.get(primaryColor) || 0) > 0) {
      return primaryColor;
    }
    for (const [col, stock] of sizeColorStockMap.entries()) {
      if (stock > 0) {
        return col;
      }
    }
    const firstForSize = Array.from(sizeColorStockMap.keys())[0];
    if (firstForSize) return firstForSize;
  }

  // If primary color has stock > 0, keep it (preserves alignment with product card thumbnail)
  if (primaryColor && (colorStockMap.get(primaryColor) || 0) > 0) {
    return primaryColor;
  }

  // If no size filter is active and the product already has an explicit non-utility primary cover
  // whose color isn't tied to any specific variant (e.g. an Admin-uploaded front cover photo),
  // return null so getProductThumbnailUrl preserves that chosen cover instead of overriding it.
  if (!normPreferredSize && !primaryColor && primaryImgObj) {
    return null;
  }

  // Otherwise, find the first color with actual stock > 0
  for (const [col, stock] of colorStockMap.entries()) {
    if (stock > 0) {
      return col;
    }
  }

  // Fallback: if all colors have 0 stock, return primaryColor (matching the card photo)
  // or the first known color, rather than null (which breaks color sync between card and PDP)
  return primaryColor || knownColors[0] || null;
}

/**
 * Resolves the primary thumbnail/display image for any product across catalog,
 * homepage, search, admin, and cart.
 *
 * Priority:
 * 1. If preferredColor is supplied:
 *    1a. Matching Angle 1 studio cutout of that color in images
 *    1b. Matching non-lifestyle studio photo of that color in images
 *    1c. Matching entry in colorImages map
 *    1d. Matching variant imageUrl in variants
 *    1e. Any matching image in images
 * 2. If no preferredColor (standard catalog / card view):
 *    2a. Angle 1 studio cutout from product.images (_1_., -1_., _1., etc.)
 *    2b. First valid studio image from colorImages map (curated per-color cutouts)
 *    2c. First valid variant imageUrl from variants list
 *    2d. First clean, non-lifestyle studio photo from product.images
 *    2e. product.thumbnail (if genuine, not utility/lifestyle)
 *    2f. product.image (if genuine, not utility/lifestyle)
 *    2g. Any genuine photo from product.images (fallback if only lifestyle images exist)
 *    2h. Explicit thumbnail or image fallback
 *    2i. Fallback placeholder ("/no-image.svg")
 */
export function getProductThumbnailUrl(
  product: any,
  preferredColor?: string,
  fallback: string = "/no-image.svg"
): string {
  if (!product) return fallback;

  // 1. If preferredColor is specified, try to match it with highest studio fidelity
  if (preferredColor) {
    const normColor = preferredColor.trim().toLowerCase();
    const normCompareKey = normalizeColorCompareKey(preferredColor);
    const colorSlug = normCompareKey.replace(/[\/\s_]+/g, "-");
    const colorUnderscore = normCompareKey.replace(/[\/\s-]+/g, "_");
    const colorTokens = normCompareKey.split(/[\/\s-]+/).filter((t) => t.length > 2);
    const matchesImgColor = (img: any) => {
      if (detectImageColor(img, [preferredColor]) === preferredColor) return true;
      const alt = (img?.altText || "").toLowerCase();
      const url = (typeof img === "string" ? img : img?.url || "").toLowerCase();
      const altCompare = normalizeColorCompareKey(alt);
      return (
        alt.includes(normColor) ||
        (normCompareKey.length > 0 && altCompare.includes(normCompareKey)) ||
        (colorSlug.length > 0 && url.includes(colorSlug)) ||
        (colorUnderscore.length > 0 && url.includes(colorUnderscore)) ||
        (colorTokens.length > 1 && colorTokens.every((t) => url.includes(t) || alt.includes(t)))
      );
    };

    // 1a. Angle 1 studio cutout matching this color in images array
    if (Array.isArray(product.images) && product.images.length > 0) {
      const matchedAngle1 = product.images.find((img: any) => {
        if (isUtilityOrInfographicImage(img) || isLifestyleOrBannerImage(img)) return false;
        if (!isAngle1StudioImage(img)) return false;
        return matchesImgColor(img);
      });
      if (matchedAngle1) {
        const u = typeof matchedAngle1 === "string" ? matchedAngle1 : matchedAngle1.url;
        const clean = normalizeExternalImageUrl(u);
        if (clean) return clean;
      }
    }

    // 1b. Non-lifestyle photo matching this color in images array
    if (Array.isArray(product.images) && product.images.length > 0) {
      const matchedImg = product.images.find((img: any) => {
        if (isUtilityOrInfographicImage(img) || isLifestyleOrBannerImage(img)) return false;
        return matchesImgColor(img);
      });
      if (matchedImg) {
        const u = typeof matchedImg === "string" ? matchedImg : matchedImg.url;
        const clean = normalizeExternalImageUrl(u);
        if (clean) return clean;
      }
    }

    // 1c. Check colorImages map (exact normalized match first; never let shorter key like "Black" hijack "Black/Orange")
    if (product.colorImages) {
      const cMap: Record<string, string> = product.colorImages instanceof Map
        ? Object.fromEntries(product.colorImages)
        : product.colorImages;
      const keys = Object.keys(cMap);
      const exactKey = keys.find((k) => normalizeColorCompareKey(k) === normCompareKey);
      const superKey =
        exactKey ||
        keys.find((k) => {
          const kNorm = normalizeColorCompareKey(k);
          return kNorm && normCompareKey && kNorm.includes(normCompareKey);
        });
      const tokenKey =
        superKey ||
        (colorTokens.length > 1
          ? keys.find((k) => {
              const kNorm = normalizeColorCompareKey(k);
              return colorTokens.every((t) => kNorm.includes(t));
            })
          : undefined);
      const matchedKey = tokenKey;
      if (matchedKey && cMap[matchedKey] && cMap[matchedKey] !== fallback) {
        const clean = normalizeExternalImageUrl(cMap[matchedKey]);
        if (clean) return clean;
      }
    }

    // 1d. Check variants (exact normalized match first, then SKU token match against product.images)
    const variantsList = Array.isArray(product.variants) && product.variants.length > 0
      ? product.variants
      : (Array.isArray(product.rawVariants) && product.rawVariants.length > 0 ? product.rawVariants : []);

    if (variantsList.length > 0) {
      const getVariantColorKey = (v: any) => {
        const vAttrs = v?.attributes instanceof Map ? Object.fromEntries(v.attributes) : (v?.attributes || {});
        const raw = (vAttrs.color || vAttrs.colour || v?.color || v?.colour || "").trim();
        return normalizeColorCompareKey(raw);
      };
      const exactVariants = variantsList.filter((v: any) => {
        const vk = getVariantColorKey(v);
        return vk && vk === normCompareKey;
      });
      const candidateVariants =
        exactVariants.length > 0
          ? exactVariants
          : variantsList.filter((v: any) => {
              const vk = getVariantColorKey(v);
              return vk && normCompareKey && (vk.includes(normCompareKey) || (colorTokens.length > 1 && colorTokens.every((t) => vk.includes(t))));
            });

      const matchedVariantWithImg =
        candidateVariants.find((v: any) => (Number(v?.stock) || 0) > 0 && (v?.imageUrl || v?.images?.[0]?.url)) ||
        candidateVariants.find((v: any) => Boolean(v?.imageUrl || v?.images?.[0]?.url));
      const vUrl = matchedVariantWithImg?.imageUrl || matchedVariantWithImg?.images?.[0]?.url;
      if (vUrl && vUrl !== fallback && !isUtilityOrInfographicImage(vUrl)) {
        const clean = normalizeExternalImageUrl(vUrl);
        if (clean) return clean;
      }

      const skuVariant = candidateVariants.find((v: any) => Boolean(v?.sku));
      if (skuVariant?.sku && Array.isArray(product.images) && product.images.length > 0) {
        const skuTokens = String(skuVariant.sku)
          .toLowerCase()
          .split(/[-_/\s+]+/)
          .filter((t) => t.length > 2);
        let bestImg: any = null;
        let bestScore = 0;
        for (const img of product.images) {
          if (isUtilityOrInfographicImage(img)) continue;
          const urlLower = (typeof img === "string" ? img : img?.url || "").toLowerCase();
          let score = 0;
          for (const token of skuTokens) {
            if (urlLower.includes(token)) score += token.length;
          }
          if (score > bestScore) {
            bestScore = score;
            bestImg = img;
          }
        }
        if (bestImg && bestScore > 3) {
          const u = typeof bestImg === "string" ? bestImg : bestImg.url;
          const clean = normalizeExternalImageUrl(u);
          if (clean) return clean;
        }
      }
    }

    // 1e. Any matching image in images (even if lifestyle/non-angle1)
    if (Array.isArray(product.images) && product.images.length > 0) {
      const matchedImg = product.images.find((img: any) => {
        if (isUtilityOrInfographicImage(img)) return false;
        return matchesImgColor(img);
      });
      if (matchedImg) {
        const u = typeof matchedImg === "string" ? matchedImg : matchedImg.url;
        const clean = normalizeExternalImageUrl(u);
        if (clean) return clean;
      }
    }
  }

  // 2. Default thumbnail resolution
  // Photo #1 (product.images[0]) is explicitly configured as the primary cover / card thumbnail by the admin.
  // We strictly respect the admin's chosen image, shielding only against utility graphics (size charts / safety certs).
  if (Array.isArray(product.images) && product.images.length > 0) {
    const genuinePhoto = product.images.find(
      (img: any) => !isUtilityOrInfographicImage(img) && (typeof img === "string" ? img : img?.url) !== fallback
    );
    if (genuinePhoto) {
      const u = typeof genuinePhoto === "string" ? genuinePhoto : genuinePhoto.url;
      const clean = normalizeExternalImageUrl(u);
      if (clean) return clean;
    }
  }

  // 3. Explicit thumbnail field (if genuine product photo)
  if (
    product.thumbnail &&
    typeof product.thumbnail === "string" &&
    product.thumbnail !== fallback &&
    !isUtilityOrInfographicImage(product.thumbnail)
  ) {
    const clean = normalizeExternalImageUrl(product.thumbnail);
    if (clean) return clean;
  }

  // 4. Explicit image field (if genuine product photo)
  if (
    product.image &&
    typeof product.image === "string" &&
    product.image !== fallback &&
    !isUtilityOrInfographicImage(product.image)
  ) {
    const clean = normalizeExternalImageUrl(product.image);
    if (clean) return clean;
  }

  // 5. colorImages map (first available)
  if (product.colorImages) {
    const cMap = product.colorImages instanceof Map
      ? Object.fromEntries(product.colorImages)
      : product.colorImages;
    for (const val of Object.values(cMap)) {
      if (typeof val === "string" && val && val !== fallback && !isUtilityOrInfographicImage(val)) {
        const clean = normalizeExternalImageUrl(val);
        if (clean) return clean;
      }
    }
  }

  // 6. Variants imageUrl (first available)
  const variantsPool = Array.isArray(product.variants) && product.variants.length > 0
    ? product.variants
    : (Array.isArray(product.rawVariants) && product.rawVariants.length > 0 ? product.rawVariants : []);

  if (variantsPool.length > 0) {
    for (const v of variantsPool) {
      const vUrl = v?.imageUrl || v?.images?.[0]?.url;
      if (vUrl && vUrl !== fallback && !isUtilityOrInfographicImage(vUrl)) {
        const clean = normalizeExternalImageUrl(vUrl);
        if (clean) return clean;
      }
    }
  }

  // 7. Last resort fallback to any gallery image
  if (Array.isArray(product.images) && product.images.length > 0) {
    for (const img of product.images) {
      const u = typeof img === "string" ? img : img?.url;
      if (u && u !== fallback) {
        const clean = normalizeExternalImageUrl(u);
        if (clean) return clean;
      }
    }
  }

  return fallback;
}

/**
 * Returns all distinct, valid candidate image URLs available for a product.
 * Useful for image error fallback chains before falling back to placeholder.
 */
export function getProductCandidateImages(product: any): string[] {
  if (!product) return [];
  const candidates: string[] = [];
  const seen = new Set<string>();

  const add = (raw?: string | null) => {
    if (!raw || typeof raw !== "string" || raw === "/no-image.svg") return;
    const clean = normalizeExternalImageUrl(raw);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      candidates.push(clean);
    }
  };

  if (product.thumbnail) add(product.thumbnail);
  if (product.image) add(product.image);
  if (Array.isArray(product.images)) {
    product.images.forEach((img: any) => {
      add(typeof img === "string" ? img : img?.url);
    });
  }
  if (product.colorImages) {
    const cMap = product.colorImages instanceof Map
      ? Object.fromEntries(product.colorImages)
      : product.colorImages;
    Object.values(cMap).forEach((val: any) => add(val));
  }
  if (Array.isArray(product.variants)) {
    product.variants.forEach((v: any) => {
      add(v?.imageUrl);
      if (Array.isArray(v?.images)) {
        v.images.forEach((im: any) => add(typeof im === "string" ? im : im?.url));
      }
    });
  }

  // Prioritize Angle 1 studio cutouts, then studio photos, then lifestyle, then utility
  const angle1 = candidates.filter((u) => isAngle1StudioImage(u));
  const studio = candidates.filter((u) => !isAngle1StudioImage(u) && !isLifestyleOrBannerImage(u) && !isUtilityOrInfographicImage(u));
  const lifestyle = candidates.filter((u) => isLifestyleOrBannerImage(u) && !isUtilityOrInfographicImage(u));
  const utility = candidates.filter((u) => isUtilityOrInfographicImage(u));
  return [...angle1, ...studio, ...lifestyle, ...utility];
}

export const S3_MEDIA_BASE = "https://store4riders.s3.ap-south-2.amazonaws.com";
export const CDN_MEDIA_BASE = "https://d2zuvpvc0pfkya.cloudfront.net";

function encodeMediaPathSegments(pathStr: string): string {
  return pathStr
    .split("/")
    .map((seg: string) => {
      try {
        return encodeURIComponent(decodeURIComponent(seg));
      } catch {
        return encodeURIComponent(seg);
      }
    })
    .join("/");
}

function resolveStore4RidersMediaSubpath(rawSubpath: string): string {
  let cleanPath = rawSubpath.replace(/&quot;/g, "").replace(/^["'\\]+|["'\\]+$/g, "").trim();
  cleanPath = cleanPath.replace(/^\/+/, "");
  if (cleanPath.startsWith("pub/media/")) {
    cleanPath = cleanPath.substring(10);
  } else if (cleanPath.startsWith("media/")) {
    cleanPath = cleanPath.substring(6);
  }

  // Magento blog (Magefan) assets: stored as WebP under magefan_blog/ on active CloudFront CDN
  const magefanMatch = cleanPath.match(/(?:^|\/)magefan_blog\/(.+)$/i);
  if (magefanMatch && magefanMatch[1]) {
    const webpBlogPath = magefanMatch[1].replace(/\.(jpe?g|png)$/i, ".webp");
    return `${CDN_MEDIA_BASE}/magefan_blog/${encodeMediaPathSegments(webpBlogPath)}`;
  }

  // Product catalog shard paths (including /catalog/product/cache/<md5>/a/b/img.jpg): served as WebP from CloudFront
  if (/^catalog\/product\//i.test(cleanPath)) {
    const withoutPrefix = cleanPath
      .replace(/^catalog\/product\//i, "")
      .replace(/^cache\/[a-f0-9]+\//i, "");
    if (/^[a-z0-9_-]\/[a-z0-9_-]\//i.test(withoutPrefix)) {
      const webpCatalogPath = withoutPrefix.replace(/\.(jpe?g|png)$/i, ".webp");
      return `${CDN_MEDIA_BASE}/catalog/product/${encodeMediaPathSegments(webpCatalogPath)}`;
    }
    const strippedWysiwyg = withoutPrefix.replace(/^wysiwyg\//i, "");
    return `${S3_MEDIA_BASE}/wysiwyg/${encodeMediaPathSegments(strippedWysiwyg)}`;
  }

  const wysiwygRel = cleanPath.replace(/^wysiwyg\//i, "");
  if (wysiwygRel === "helmets.jpg") {
    return `${CDN_MEDIA_BASE}/wysiwyg/helmets.webp`;
  }
  if (/^axxis-draken-s-cougar-motorcycle-helmet\.jpe?g$/i.test(wysiwygRel)) {
    return `${CDN_MEDIA_BASE}/wysiwyg/axxis-draken-s-cougar-motorcycle-helmet.webp`;
  }
  if (wysiwygRel.toLowerCase().endsWith("2-shells.jpg")) {
    return `${S3_MEDIA_BASE}/wysiwyg/${encodeMediaPathSegments(wysiwygRel.replace(/\.jpg$/i, ".png"))}`;
  }

  return `${S3_MEDIA_BASE}/wysiwyg/${encodeMediaPathSegments(wysiwygRel)}`;
}

/**
 * Resolves legacy Magento media directives, wysiwyg paths, and corrupted image URLs
 * into valid, high-resolution direct AWS S3 / CloudFront URLs.
 */
export function resolveMagentoMediaUrls(html: string): string {
  if (!html) return "";

  let clean = html;

  // 1. Decode escaped HTML entities if content contains escaped tags (e.g. from CSV exports)
  if (/&lt;[a-z\/][\s\S]*?&gt;/i.test(clean)) {
    clean = clean
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, "&");
  }

  // 2. Normalize repeated quotes from CSV exports ("""" or "" -> ")
  // Strips quadruple and doubled quotes so attributes don't become src=""
  clean = clean.replace(/""+/g, '"');

  // 3. Fix broken /catalog/product/ URLs in S3/CloudFront image paths while keeping valid x/y/file.webp shards
  clean = clean.replace(
    /https?:\/\/(?:store4riders\.s3[^\/]*\.amazonaws\.com|store4riders-media\.s3[^\/]*\.amazonaws\.com|d2zuvpvc0pfkya\.cloudfront\.net)\/catalog\/product\/([^"'>]+)/gi,
    (_match, filePath) => {
      const cleanPath = String(filePath || "")
        .replace(/&quot;/g, "")
        .replace(/^["']|["']$/g, "")
        .replace(/^cache\/[a-f0-9]+\//i, "")
        .trim();
      if (/^[a-z0-9_-]\/[a-z0-9_-]\//i.test(cleanPath)) {
        const webpPath = cleanPath.replace(/\.(jpe?g|png)$/i, ".webp");
        return `${CDN_MEDIA_BASE}/catalog/product/${encodeMediaPathSegments(webpPath)}`;
      }
      const normalizedWysiwyg = cleanPath.replace(/^wysiwyg\//i, "");
      return `${S3_MEDIA_BASE}/wysiwyg/${encodeMediaPathSegments(normalizedWysiwyg)}`;
    }
  );

  // 4. Resolve Magento {{media url="..."}} tokens (with spaces, quotes, and directives)
  clean = clean.replace(
    /\{\{media\s+url=(?:&quot;|""|"|'|\\")?(.*?)(?:&quot;|""|"|'|\\")?\}\}/gi,
    (_match, rawPath) => resolveStore4RidersMediaSubpath(String(rawPath || ""))
  );

  // 5. Resolve legacy mmpl.store4riders.com or store4riders.com media domains in img src
  clean = clean.replace(
    /src=(?:(["'])(?:https?:\/\/(?:www\.)?(?:mmpl\.)?store4riders\.com\/(?:pub\/)?media\/([^"'>]+))\1|https?:\/\/(?:www\.)?(?:mmpl\.)?store4riders\.com\/(?:pub\/)?media\/([^\s>]+))/gi,
    (_match, _q, quotedPath, unquotedPath) => {
      const raw = quotedPath || unquotedPath || "";
      return `src="${resolveStore4RidersMediaSubpath(raw)}"`;
    }
  );

  // 6. Resolve raw relative media paths: src="/media/...", src="/pub/media/...", src="media/..."
  clean = clean.replace(
    /src=(?:(["'])\/?(?:pub\/)?media\/([^"'>]+)\1|\/?(?:pub\/)?media\/([^\s>]+))/gi,
    (_match, _q, quotedPath, unquotedPath) => {
      const raw = quotedPath || unquotedPath || "";
      return `src="${resolveStore4RidersMediaSubpath(raw)}"`;
    }
  );

  // 7. Resolve raw wysiwyg paths: src="/wysiwyg/..." or src="wysiwyg/..."
  clean = clean.replace(
    /src=(?:(["'])\/?wysiwyg\/([^"'>]+)\1|\/?wysiwyg\/([^\s>]+))/gi,
    (_match, _q, quotedPath, unquotedPath) => {
      const raw = quotedPath || unquotedPath || "";
      return `src="${resolveStore4RidersMediaSubpath(`wysiwyg/${raw}`)}"`;
    }
  );

  // 8. Ensure any spaces inside existing S3 or CloudFront image URLs are URL-encoded
  clean = clean.replace(
    /src=(["'])(https?:\/\/(?:store4riders\.s3[^\/]*\.amazonaws\.com|store4riders-media\.s3[^\/]*\.amazonaws\.com|d2zuvpvc0pfkya\.cloudfront\.net)\/[^"'>]+)\1/gi,
    (_match, quote, fullUrl) => {
      try {
        const urlObj = new URL(normalizeLegacyMediaUrl(fullUrl));
        const encodedPath = encodeMediaPathSegments(urlObj.pathname.replace(/^\/+/, ""));
        return `src=${quote}${urlObj.origin}/${encodedPath}${urlObj.search}${quote}`;
      } catch {
        return `src=${quote}${encodeURI(normalizeLegacyMediaUrl(fullUrl))}${quote}`;
      }
    }
  );

  // 9. Clean up any remaining malformed quotes around src attributes (e.g. src=""https:..."")
  clean = clean.replace(/src=["']{2,}([^"'>]+)["']{2,}/gi, 'src="$1"');

  return clean;
}

/**
 * Maps legacy S3 / CloudFront catalog/product shard URLs (.jpg/.jpeg/.png)
 * to their pre-converted WebP equivalents on CloudFront CDN.
 * Leaves presigned URLs, non-catalog paths, and already-WebP/AVIF URLs untouched.
 */
export function toCatalogCdnWebpUrl(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith("/") || trimmed.startsWith("data:") || trimmed.startsWith("blob:")) {
    return trimmed;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return trimmed;
  }

  // Never alter signed S3 URLs
  if (parsed.searchParams.has("X-Amz-Signature") || parsed.searchParams.has("Signature")) {
    return trimmed;
  }

  const host = parsed.hostname.toLowerCase();
  const isStore4RidersBucketHost =
    /^store4riders(?:-media)?\.s3[^/]*\.amazonaws\.com$/.test(host) ||
    host === "d2zuvpvc0pfkya.cloudfront.net";
  const isPathStyleS3 =
    /^s3[^/]*\.amazonaws\.com$/.test(host) &&
    parsed.pathname.toLowerCase().startsWith("/store4riders/");

  if (!isStore4RidersBucketHost && !isPathStyleS3) {
    return trimmed;
  }

  let pathname = parsed.pathname;
  if (isPathStyleS3) {
    pathname = pathname.replace(/^\/store4riders/i, "");
  }

  const catalogMatch = pathname.match(/^\/catalog\/product\/(.+)$/i);
  if (!catalogMatch || !catalogMatch[1]) {
    return trimmed;
  }

  const withoutCache = catalogMatch[1].replace(/^cache\/[a-f0-9]+\//i, "");
  if (!/^[a-z0-9_-]\/[a-z0-9_-]\/.+\.(jpe?g|png)$/i.test(withoutCache)) {
    return trimmed;
  }

  const webpPath = withoutCache.replace(/\.(jpe?g|png)$/i, ".webp");
  return `${CDN_MEDIA_BASE}/catalog/product/${encodeMediaPathSegments(webpPath)}`;
}

const PRELOADED_IMAGE_CACHE_MAX = 500;
const preloadedImageUrlCache = new Set<string>();

/**
 * Quietly warms the browser cache for the given image URLs without blocking rendering.
 * Deduplicates across calls and falls back to the raw URL if a CloudFront WebP variant fails.
 */
export function preloadImageUrls(
  urls: Array<string | null | undefined>,
  options: { convertToCdnWebp?: boolean } = {}
): void {
  if (typeof window === "undefined" || typeof window.Image !== "function") return;
  const convertToCdnWebp = options.convertToCdnWebp !== false;

  for (const rawInput of urls) {
    const rawUrl = normalizeExternalImageUrl(rawInput);
    if (!rawUrl || rawUrl === "/no-image.svg" || rawUrl.startsWith("data:") || rawUrl.startsWith("blob:")) {
      continue;
    }

    const primaryUrl = convertToCdnWebp ? toCatalogCdnWebpUrl(rawUrl) || rawUrl : rawUrl;
    if (!primaryUrl || preloadedImageUrlCache.has(primaryUrl)) continue;

    if (preloadedImageUrlCache.size >= PRELOADED_IMAGE_CACHE_MAX) {
      preloadedImageUrlCache.clear();
    }
    preloadedImageUrlCache.add(primaryUrl);

    const img = new window.Image();
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    if (rawUrl !== primaryUrl) {
      img.onerror = () => {
        if (preloadedImageUrlCache.has(rawUrl)) return;
        preloadedImageUrlCache.add(rawUrl);
        const fallbackImg = new window.Image();
        fallbackImg.decoding = "async";
        fallbackImg.referrerPolicy = "no-referrer";
        fallbackImg.src = rawUrl;
      };
    }
    img.src = primaryUrl;
  }
}

/**
 * Builds an ordered, deduplicated list of candidate image URLs (with CloudFront WebP
 * variants and normalized external URLs) ending with a local fallback asset.
 */
export function buildImageFallbackCandidates(
  rawUrls: Array<string | undefined | null>,
  fallback: string = "/no-image.svg"
): string[] {
  const urls: string[] = [];
  for (const raw of rawUrls) {
    if (!raw || typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed || trimmed === fallback) continue;
    const normalized = normalizeExternalImageUrl(trimmed);
    if (normalized && normalized !== fallback && !urls.includes(normalized)) {
      urls.push(normalized);
    }
    const webp = toCatalogCdnWebpUrl(normalized);
    if (webp && webp !== normalized && !urls.includes(webp)) {
      urls.push(webp);
    }
  }
  urls.push(fallback);
  return urls;
}



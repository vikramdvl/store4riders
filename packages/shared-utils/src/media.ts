/**
 * Rewrites decommissioned legacy S3 bucket URLs (e.g. `store4riders-media.s3.ap-south-1.amazonaws.com`,
 * which returns 403 Forbidden) to the active `store4riders.s3.ap-south-2.amazonaws.com` bucket,
 * routes private active-bucket `/uploads/...` objects through CloudFront CDN,
 * enforces HTTPS for Store4Riders S3/CloudFront origins, and encodes raw spaces in HTTP URLs.
 * Presigned S3 URLs are never rewritten so browser PUT signatures remain valid.
 */
export function normalizeLegacyMediaUrl(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  let url = rawUrl.trim();
  if (!url) return "";

  const isPresignedUrl = /[?&](?:X-Amz-Signature|Signature)=/i.test(url);

  // Virtual-hosted legacy bucket: https://store4riders-media.s3(.ap-south-1).amazonaws.com/...
  if (!isPresignedUrl) {
    url = url.replace(
      /^https?:\/\/store4riders-media\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com(?=\/|$)/i,
      "https://store4riders.s3.ap-south-2.amazonaws.com"
    );

    // Path-style legacy bucket: https://s3(.ap-south-1).amazonaws.com/store4riders-media/...
    url = url.replace(
      /^https?:\/\/s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com\/store4riders-media(?=\/|$)/i,
      "https://store4riders.s3.ap-south-2.amazonaws.com"
    );

    // Route direct active-bucket /uploads/* reads through CloudFront (S3 bucket blocks public GET with 403)
    url = url.replace(
      /^https?:\/\/store4riders\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com(?=\/uploads\/.+)/i,
      "https://d2zuvpvc0pfkya.cloudfront.net"
    );
    url = url.replace(
      /^https?:\/\/s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com\/store4riders(?=\/uploads\/.+)/i,
      "https://d2zuvpvc0pfkya.cloudfront.net"
    );
  }

  // Upgrade http -> https on active Store4Riders media hosts
  url = url.replace(
    /^http:\/\/(store4riders\.s3[^/]*\.amazonaws\.com|d2zuvpvc0pfkya\.cloudfront\.net)(?=\/|$)/i,
    "https://$1"
  );

  // Encode raw whitespace inside http(s) URLs so crawlers/feeds never fail strict URL validation
  if (/^https?:\/\//i.test(url) && /\s/.test(url)) {
    url = url.replace(/ /g, "%20");
  }

  return url;
}

/**
 * Converts common third-party image viewer/share links (Google Images redirect,
 * Google Drive, Dropbox, Imgur single-image page) into direct downloadable image URLs.
 * Shared across frontend rendering and backend image mirroring.
 */
export function resolveDirectExternalImageUrl(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  let url = rawUrl.trim().replace(/^["']|["']$/g, "");
  if (!url) return "";

  // 1. Google Images redirect: extract actual imgurl parameter
  if (url.includes("google.") && url.includes("/imgres")) {
    try {
      const parsed = new URL(url);
      const imgurl = parsed.searchParams.get("imgurl");
      if (imgurl) {
        url = decodeURIComponent(imgurl);
      }
    } catch {
      // Keep as-is
    }
  }

  // 2. Google Drive share links -> direct high-speed image stream
  const gDriveMatch = url.match(
    /(?:drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=view&)?id=))([a-zA-Z0-9_-]+)/i
  );
  if (gDriveMatch && gDriveMatch[1]) {
    return `https://lh3.googleusercontent.com/d/${gDriveMatch[1]}`;
  }

  // 3. Dropbox share links -> direct raw file
  if (url.includes("dropbox.com")) {
    if (url.includes("?dl=0")) {
      url = url.replace("?dl=0", "?raw=1");
    } else if (!url.includes("?raw=1") && !url.includes("&raw=1")) {
      url = `${url}${url.includes("?") ? "&" : "?"}raw=1`;
    }
  }

  // 4. Imgur page links -> direct image
  const imgurMatch = url.match(/^https?:\/\/(?:www\.)?imgur\.com\/([a-zA-Z0-9]+)$/i);
  if (imgurMatch && imgurMatch[1] && !["a", "gallery"].includes(imgurMatch[1])) {
    return `https://i.imgur.com/${imgurMatch[1]}.jpg`;
  }

  return url;
}

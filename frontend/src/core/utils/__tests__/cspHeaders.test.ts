import { describe, it, expect } from "vitest";
import nextConfig from "../../../../next.config.js";
import { getVideoEmbedInfo, normalizeExternalImageUrl } from "../mediaUrlHelper";

function parseCspDirectives(cspValue: string): Map<string, string[]> {
  const directives = new Map<string, string[]>();
  for (const part of cspValue.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const [name, ...tokens] = trimmed.split(/\s+/);
    directives.set(name.toLowerCase(), tokens);
  }
  return directives;
}

function isUrlAllowedByCspSource(rawUrl: string, sources: string[]): boolean {
  if (rawUrl.startsWith("data:")) return sources.includes("data:");
  if (rawUrl.startsWith("blob:")) return sources.includes("blob:");
  if (rawUrl.startsWith("/")) return sources.includes("'self'");

  const parsed = new URL(rawUrl);
  const scheme = parsed.protocol; // e.g. "https:"
  const host = parsed.hostname.toLowerCase();

  return sources.some((source) => {
    const token = source.toLowerCase();
    if (token === "*" || token === scheme) return true;
    if (!token.includes("://")) return false;
    const [srcScheme, srcHost] = token.split("://");
    if (`${srcScheme}:` !== scheme) return false;
    if (srcHost.startsWith("*.")) {
      return host.endsWith(srcHost.slice(1));
    }
    return host === srcHost;
  });
}

describe("next.config.js Content-Security-Policy — media & embed regression guards", () => {
  const getGlobalCsp = async (): Promise<Map<string, string[]>> => {
    expect(nextConfig.headers, "nextConfig.headers must be defined").toBeTypeOf("function");
    const rules = await nextConfig.headers!();
    const globalRule = rules.find((r: { source: string }) => r.source === "/:path*");
    if (!globalRule) {
      throw new Error("global /:path* header rule must exist");
    }

    const cspHeader = globalRule.headers.find(
      (h: { key: string; value: string }) => h.key.toLowerCase() === "content-security-policy"
    );
    if (!cspHeader) {
      throw new Error("enforced Content-Security-Policy header must exist");
    }
    return parseCspDirectives(cspHeader.value);
  };

  it("allows all live catalog, vendor CDN, and mediaUrlHelper image URLs in img-src", async () => {
    const directives = await getGlobalCsp();
    const imgSrc = directives.get("img-src") ?? [];

    const requiredImageUrls = [
      "/no-image.svg",
      "data:image/png;base64,abc",
      "blob:https://www.store4riders.com/123",
      "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1794383686370-slider.webp",
      // MadDog Scout X primary image that was broken on live PDP by strict CSP
      "https://d32yu5nuptb5qv.cloudfront.net/products/SCX-1/original/product_1752415144_7809344.webp",
      "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/m/a/maddog_scout-x_auxiliary_lights_1__1.jpg",
      "https://s3.ap-south-2.amazonaws.com/store4riders/brand-logos/maddog-logo-2.png",
      "https://solacegears.com/cdn/shop/files/mercurty_blac_k.jpg",
      "https://skm-global.b-cdn.net/wp-content/uploads/2022/11/SMK_GL136.png",
      "https://cdn.shopify.com/s/files/1/0969/2790/8120/files/BB-BM-004-102001.webp",
      // Outputs generated dynamically by mediaUrlHelper
      normalizeExternalImageUrl("https://imgur.com/abc1234"),
      normalizeExternalImageUrl("https://drive.google.com/file/d/1A2B3C4D/view"),
      getVideoEmbedInfo("https://www.youtube.com/watch?v=dQw4w9WgXcQ")?.thumbnailUrl || "",
    ];

    for (const url of requiredImageUrls) {
      expect(url).toBeTruthy();
      expect(
        isUrlAllowedByCspSource(url, imgSrc),
        `CSP img-src must allow ${url}; got: ${imgSrc.join(" ")}`
      ).toBe(true);
    }

    // Never allow insecure http:// images (mixed content)
    expect(isUrlAllowedByCspSource("http://example.com/photo.jpg", imgSrc)).toBe(false);
  });

  it("allows all supported video embed hosts (YouTube & Vimeo) in frame-src", async () => {
    const directives = await getGlobalCsp();
    const frameSrc = directives.get("frame-src") ?? [];

    const youtubeEmbed = getVideoEmbedInfo("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    const vimeoEmbed = getVideoEmbedInfo("https://vimeo.com/123456789");

    expect(youtubeEmbed?.embedUrl).toBeTruthy();
    expect(vimeoEmbed?.embedUrl).toBeTruthy();
    expect(isUrlAllowedByCspSource(youtubeEmbed!.embedUrl, frameSrc)).toBe(true);
    expect(isUrlAllowedByCspSource(vimeoEmbed!.embedUrl, frameSrc)).toBe(true);
    expect(isUrlAllowedByCspSource("https://www.youtube.com/embed/dQw4w9WgXcQ", frameSrc)).toBe(true);
  });

  it("defines media-src allowing CloudFront, S3, Instagram CDN, and API proxy reel streams", async () => {
    const directives = await getGlobalCsp();
    expect(
      directives.has("media-src"),
      "CSP must explicitly define media-src so HTML5 <video> reels do not fall back to default-src 'self'"
    ).toBe(true);
    const mediaSrc = directives.get("media-src") ?? [];

    const requiredMediaUrls = [
      "/uploads/reel-local.mp4",
      "data:video/mp4;base64,abc",
      "blob:https://www.store4riders.com/reel-1",
      "https://d2zuvpvc0pfkya.cloudfront.net/uploads/reel-1.mp4",
      "https://store4riders.s3.ap-south-2.amazonaws.com/uploads/reel-1.mp4",
      "https://instagram.fbom19-6.fna.fbcdn.net/o1/v/t2/f2/m86/sample.mp4",
      "https://scontent.cdninstagram.com/v/t50/sample.mp4",
      "https://api.store4riders.com/api/v1/homepage/reel-video/upload-1",
    ];

    for (const url of requiredMediaUrls) {
      expect(
        isUrlAllowedByCspSource(url, mediaSrc),
        `CSP media-src must allow ${url}; got: ${mediaSrc.join(" ")}`
      ).toBe(true);
    }

    // Never allow insecure http:// videos in production media-src
    expect(isUrlAllowedByCspSource("http://example.com/video.mp4", mediaSrc)).toBe(false);
  });

  it("allows Meta Pixel CAPI Gateway endpoints in connect-src", async () => {
    const directives = await getGlobalCsp();
    const connectSrc = directives.get("connect-src") ?? [];

    const requiredConnectUrls = [
      "https://9g-ac6a647e3798428284c03f22dad79a04.ecs.us-east-1.on.aws/events?cee=no",
      "https://n2n5o3nlb661.cloud.run/events?cee=no",
    ];

    for (const url of requiredConnectUrls) {
      expect(
        isUrlAllowedByCspSource(url, connectSrc),
        `CSP connect-src must allow ${url}; got: ${connectSrc.join(" ")}`
      ).toBe(true);
    }
  });

  it("keeps core security directives tightly locked down", async () => {
    const directives = await getGlobalCsp();
    const scriptSrc = directives.get("script-src") ?? [];

    expect(directives.get("object-src")).toEqual(["'none'"]);
    expect(directives.get("base-uri")).toEqual(["'self'"]);
    expect(directives.get("frame-ancestors")).toEqual(["'none'"]);
    expect(scriptSrc).not.toContain("https:");
    expect(scriptSrc).not.toContain("*");
    expect(scriptSrc).not.toContain("'unsafe-eval'");
  });
});

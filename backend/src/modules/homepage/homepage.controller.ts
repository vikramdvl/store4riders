/**
 * @file homepage.controller.ts
 * @description HTTP Controller handling requests for Homepage & SEO configuration.
 */
import { NextResponse } from "next/server";
import { isDirectVideoUrl } from "@store4riders/shared-utils";
import { HomepageService } from "./homepage.service";
import { HomepageValidator } from "./homepage.validator";
import { ApiResponse } from "../../core/response/ApiResponse";
import { logger } from "../../core/utils/logger";
import { timingSafeTokenCompare, verifyHmacSha256Signature } from "../../core/utils/webhookAuth";

export class HomepageController {
  /**
   * Public endpoint to fetch active homepage settings (cached).
   */
  static async getPublic(req: any) {
    try {
      const url = new URL(req.url);
      if (url.searchParams.get("refresh") === "true") {
        await HomepageService.invalidateCache();
      }
    } catch {
      // Ignore URL parse error
    }
    const config = await HomepageService.getPublicConfig();
    return ApiResponse.success(config, "Homepage configuration fetched successfully");
  }

  /**
   * Admin endpoint to fetch full homepage settings.
   */
  static async getAdmin(req: any) {
    const config = await HomepageService.getAdminConfig();
    return ApiResponse.success(config, "Admin homepage configuration retrieved");
  }

  /**
   * Admin endpoint to update Hero & SEO settings.
   */
  static async updateHeroAndSeo(req: any) {
    const validatedData = await HomepageValidator.validateUpdateHeroAndSeo(req);
    const { hero, seo } = validatedData;
    const updated = await HomepageService.updateHeroAndSeo(hero, seo);
    return ApiResponse.success(updated, "Hero and SEO updated successfully");
  }

  /**
   * Admin endpoint to update homepage sections (titles, categories, reels, etc.).
   */
  static async updateSections(req: any) {
    const validatedData = await HomepageValidator.validateUpdateSections(req);
    const { sections } = validatedData;
    const updated = await HomepageService.updateSections(sections);
    return ApiResponse.success(updated, "Homepage sections updated successfully");
  }

  /**
   * Admin endpoint to update full homepage configuration.
   */
  static async updateConfig(req: any) {
    const validatedData = await HomepageValidator.validateUpdateConfig(req);
    const updated = await HomepageService.updateConfig(validatedData);
    return ApiResponse.success(updated, "Homepage configuration updated successfully");
  }

  /**
   * Admin endpoint to sync live Instagram Reels and Account Stats.
   */
  static async syncInstagram(req: any) {
    let body: any = {};
    try {
      body = await req.json();
    } catch {
      body = {};
    }
    const updated = await HomepageService.syncInstagramFeed(body?.accessToken, body?.accountId);
    return ApiResponse.success(updated, "Instagram feed synced successfully");
  }

  /**
   * Public endpoint to stream a synced reel MP4 with Range support when direct CDN is blocked by client.
   * Supports GET and HEAD, clears connect timeout before streaming body, normalizes MIME type for iOS Safari,
   * and auto-refreshes expired Meta CDN signed URLs once from the reel's Instagram permalink.
   */
  static async streamReelVideo(req: any, reelId: string) {
    const isMetaCdnHost = (rawUrl: string): boolean => {
      try {
        const host = new URL(rawUrl).hostname.toLowerCase();
        return (
          host === "fbcdn.net" ||
          host.endsWith(".fbcdn.net") ||
          host === "cdninstagram.com" ||
          host.endsWith(".cdninstagram.com")
        );
      } catch {
        return false;
      }
    };

    const fetchWithConnectTimeout = async (
      url: string,
      rangeHeader: string | null,
      method: string
    ): Promise<Response | null> => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000);
      try {
        const headers: Record<string, string> = { Accept: "*/*" };
        if (rangeHeader) headers.Range = rangeHeader;
        const response = await fetch(url, {
          method: method === "HEAD" ? "HEAD" : "GET",
          headers,
          signal: controller.signal,
        });
        return response;
      } catch {
        return null;
      } finally {
        // Clear connect timeout once headers arrive so slow mobile streams never abort mid-playback
        clearTimeout(timeoutId);
      }
    };

    const target = await HomepageService.getReelPlaybackTargetById(reelId);
    const rangeHeader = req.headers?.get?.("range") || null;
    const reqMethod = String(req.method || "GET").toUpperCase();

    let upstream = await fetchWithConnectTimeout(target.videoUrl, rangeHeader, reqMethod);

    // If a stored Meta CDN signed URL has expired (403/404/410), refresh it once from the Instagram permalink
    const isExpiredMetaStatus =
      upstream && (upstream.status === 403 || upstream.status === 404 || upstream.status === 410);
    if (upstream && isExpiredMetaStatus && target.instagramUrl && isMetaCdnHost(target.videoUrl)) {
      upstream.body?.cancel?.().catch(() => {});
      const refreshed = await HomepageService.extractVideoData(target.instagramUrl);
      if (
        refreshed.videoUrl &&
        refreshed.videoUrl.startsWith("https://") &&
        isDirectVideoUrl(refreshed.videoUrl) &&
        isMetaCdnHost(refreshed.videoUrl) &&
        refreshed.videoUrl !== target.videoUrl
      ) {
        upstream = await fetchWithConnectTimeout(refreshed.videoUrl, rangeHeader, reqMethod);
      }
    }

    if (!upstream || (!upstream.ok && upstream.status !== 206)) {
      upstream?.body?.cancel?.().catch(() => {});
      return ApiResponse.error("Upstream reel video unavailable", 502);
    }

    const rawContentType = (upstream.headers.get("content-type") || "").toLowerCase();
    const contentType =
      !rawContentType || rawContentType.includes("octet-stream")
        ? "video/mp4"
        : upstream.headers.get("content-type")!;

    const headers = new Headers();
    headers.set("Content-Type", contentType);
    headers.set("Accept-Ranges", upstream.headers.get("accept-ranges") || "bytes");
    headers.set("Cache-Control", "public, max-age=3600");
    headers.set("Cross-Origin-Resource-Policy", "cross-origin");
    headers.set("X-Content-Type-Options", "nosniff");

    const contentRange = upstream.headers.get("content-range");
    if (contentRange) headers.set("Content-Range", contentRange);

    const contentLength = upstream.headers.get("content-length");
    if (contentLength) headers.set("Content-Length", contentLength);

    if (reqMethod === "HEAD") {
      upstream.body?.cancel?.().catch(() => {});
      return new NextResponse(null, {
        status: upstream.status,
        headers,
      });
    }

    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers,
    });
  }

  /**
   * Meta Real-Time Webhook (GET handshake verification + POST real-time post trigger).
   */
  static async handleWebhook(req: any) {
    const method = req.method;
    const url = new URL(req.url);

    if (method === "GET") {
      const mode = url.searchParams.get("hub.mode");
      const token = url.searchParams.get("hub.verify_token");
      const challenge = url.searchParams.get("hub.challenge");
      const verifyToken = process.env.META_WEBHOOK_VERIFY_TOKEN;

      if (mode === "subscribe" && verifyToken && timingSafeTokenCompare(token, verifyToken)) {
        return new NextResponse(challenge || "", { status: 200, headers: { "Content-Type": "text/plain" } });
      }
      return new NextResponse("Forbidden", { status: 403 });
    }

    if (method === "POST") {
      const rawBody = await req.text();
      const appSecret = process.env.META_APP_SECRET || process.env.INSTAGRAM_APP_SECRET;
      if (appSecret) {
        const sigHeader = req.headers.get("x-hub-signature-256") || "";
        const sig = sigHeader.replace(/^sha256=/i, "").trim();
        if (!sig || !verifyHmacSha256Signature([rawBody], appSecret, sig)) {
          return ApiResponse.error("Invalid Meta webhook signature", 403);
        }
      }
      try {
        logger.info("Instagram Real-Time Webhook received from Meta. Triggering live sync...");
        await HomepageService.syncInstagramFeed();
      } catch (err: any) {
        logger.warn("Webhook triggered sync failed:", { error: err.message });
      }
      return ApiResponse.success({ received: true }, "Instagram webhook processed");
    }

    return ApiResponse.error("Method not allowed", 405);
  }
}

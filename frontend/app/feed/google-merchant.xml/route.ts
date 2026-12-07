import { NextResponse } from "next/server";
import { getApiBaseUrl } from "@/core/utils/urlRedirects";
import { getSiteUrl } from "@/core/utils/seo-schema";

export const dynamic = "force-dynamic";

export async function GET() {
  const apiBase = getApiBaseUrl();
  const siteOrigin = getSiteUrl();
  const feedUrl = `${apiBase}/feed/google-merchant.xml?origin=${encodeURIComponent(siteOrigin)}`;

  try {
    const res = await fetch(feedUrl, {
      cache: "no-store",
      signal: AbortSignal.timeout(60000),
    });

    if (!res.ok) {
      return new NextResponse("Failed to generate Google Merchant feed", {
        status: res.status,
      });
    }

    const xml = await res.text();
    return new NextResponse(xml, {
      status: 200,
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=3600",
      },
    });
  } catch {
    return new NextResponse("Google Merchant feed service unavailable", {
      status: 503,
    });
  }
}

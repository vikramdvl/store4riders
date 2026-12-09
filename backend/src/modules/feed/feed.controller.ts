import { NextRequest, NextResponse } from "next/server";
import { FeedService } from "./feed.service";

export class FeedController {
  static async getGoogleMerchantFeed(req: NextRequest) {
    const originParam = req.nextUrl?.searchParams?.get("origin")?.trim();
    const xml = await FeedService.generateGoogleMerchantFeed(originParam || undefined);

    return new NextResponse(xml, {
      status: 200,
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=3600",
      },
    });
  }

  static async getFacebookCatalogFeed(req: NextRequest) {
    const originParam = req.nextUrl?.searchParams?.get("origin")?.trim();
    const csv = await FeedService.generateFacebookCatalogCsv(originParam || undefined);

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'inline; filename="facebook-catalog.csv"',
        "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=3600",
      },
    });
  }
}

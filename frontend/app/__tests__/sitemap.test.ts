import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import sitemap from "../sitemap";

const SNAPSHOT_SYMBOL = Symbol.for("store4riders.sitemapSnapshot");

function jsonResponse(data: any, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function defaultResponses(overrides: Record<string, () => Response | Promise<Response>> = {}) {
  return (input: RequestInfo | URL): Promise<Response> => {
    const url = String(input);
    for (const [pattern, handler] of Object.entries(overrides)) {
      if (url.includes(pattern)) {
        return Promise.resolve(handler());
      }
    }
    if (url.includes("/categories/tree")) {
      return Promise.resolve(
        jsonResponse({
          success: true,
          data: [
            {
              name: "Motorcycle Helmets",
              slug: "motorcycle-helmets",
              updatedAt: "2026-12-20T00:00:00.000Z",
              children: [],
            },
          ],
        })
      );
    }
    if (url.includes("/brands")) {
      return Promise.resolve(
        jsonResponse({
          success: true,
          data: [
            {
              slug: "maddog",
              isActive: true,
              updatedAt: "2026-12-19T00:00:00.000Z",
            },
          ],
        })
      );
    }
    if (url.includes("/products/sitemap")) {
      return Promise.resolve(
        jsonResponse({
          success: true,
          data: [
            {
              slug: "maddog-lycan-auxiliary-light-set",
              updatedAt: "2026-12-21T12:12:38.273Z",
            },
          ],
        })
      );
    }
    if (url.includes("/blog/sitemap")) {
      return Promise.resolve(
        jsonResponse({
          success: true,
          data: [
            {
              slug: "choosing-a-motorcycle-smart-display",
              updatedAt: "2026-12-20T07:46:00.605Z",
            },
          ],
        })
      );
    }
    if (url.includes("/blog/categories")) {
      return Promise.resolve(
        jsonResponse({
          success: true,
          data: [
            {
              slug: "expert-tips",
              updatedAt: "2026-12-10T00:00:00.000Z",
            },
          ],
        })
      );
    }
    return Promise.resolve(jsonResponse({ success: false }, 404));
  };
}

describe("sitemap.ts resilience & edge cases", () => {
  const originalFetch = globalThis.fetch;
  const originalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  const originalApiUrl = process.env.API_URL;
  const originalPublicApiUrl = process.env.NEXT_PUBLIC_API_URL;

  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as Record<symbol, unknown>)[SNAPSHOT_SYMBOL] = undefined;
    process.env.NEXT_PUBLIC_SITE_URL = "https://www.store4riders.com";
    process.env.API_URL = "https://api.store4riders.com/api/v1";
    process.env.NEXT_PUBLIC_API_URL = "https://api.store4riders.com/api/v1";
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env.NEXT_PUBLIC_SITE_URL = originalSiteUrl;
    process.env.API_URL = originalApiUrl;
    process.env.NEXT_PUBLIC_API_URL = originalPublicApiUrl;
    (globalThis as Record<symbol, unknown>)[SNAPSHOT_SYMBOL] = undefined;
  });

  it("builds all sections cleanly and omits lastModified on static routes and missing dates", async () => {
    globalThis.fetch = vi.fn(
      defaultResponses({
        "/products/sitemap": () =>
          jsonResponse({
            success: true,
            data: [
              { slug: "product-with-date", updatedAt: "2026-12-21T12:12:38.273Z" },
              { slug: "product-without-date" },
              { slug: "draft-product", status: "draft" },
              { slug: "test-hidden-product" },
            ],
          }),
      })
    ) as any;

    const entries = await sitemap();
    const urls = entries.map((e) => e.url);

    expect(new Set(urls).size).toBe(urls.length);
    expect(urls).toContain("https://www.store4riders.com/motorcycle-helmets");
    expect(urls).toContain("https://www.store4riders.com/brands/maddog");
    expect(urls).toContain("https://www.store4riders.com/product-with-date");
    expect(urls).toContain("https://www.store4riders.com/product-without-date");
    expect(urls).not.toContain("https://www.store4riders.com/draft-product");
    expect(urls).not.toContain("https://www.store4riders.com/test-hidden-product");
    expect(urls).toContain("https://www.store4riders.com/guides/category/expert-tips");
    expect(urls).toContain(
      "https://www.store4riders.com/guides/post/choosing-a-motorcycle-smart-display"
    );

    const staticHome = entries.find((e) => e.url === "https://www.store4riders.com");
    const productNoDate = entries.find(
      (e) => e.url === "https://www.store4riders.com/product-without-date"
    );
    expect(staticHome?.lastModified).toBeUndefined();
    expect(productNoDate?.lastModified).toBeUndefined();
  });

  it("retries transient 503 responses and preserves all products", async () => {
    let prodCalls = 0;
    globalThis.fetch = vi.fn(
      defaultResponses({
        "/products/sitemap": () => {
          prodCalls++;
          if (prodCalls === 1) {
            return jsonResponse({ success: false }, 503);
          }
          return jsonResponse({
            success: true,
            data: [{ slug: "recovered-product", updatedAt: "2026-12-22T00:00:00.000Z" }],
          });
        },
      })
    ) as any;

    const entries = await sitemap();
    const urls = entries.map((e) => e.url);

    expect(prodCalls).toBe(2);
    expect(urls).toContain("https://www.store4riders.com/recovered-product");
  });

  it("paginates all fallback pages when /products/sitemap fails instead of truncating at 100", async () => {
    globalThis.fetch = vi.fn(
      defaultResponses({
        "/products/sitemap": () => jsonResponse({ success: false }, 502),
        "/products?limit=100&page=1": () =>
          jsonResponse({
            success: true,
            data: {
              items: [{ slug: "fallback-page-1-product" }],
              totalCount: 150,
              page: 1,
              limit: 100,
              totalPages: 2,
            },
          }),
        "/products?limit=100&page=2": () =>
          jsonResponse({
            success: true,
            data: {
              items: [{ slug: "fallback-page-2-product" }],
              totalCount: 150,
              page: 2,
              limit: 100,
              totalPages: 2,
            },
          }),
      })
    ) as any;

    const entries = await sitemap();
    const urls = entries.map((e) => e.url);

    expect(urls).toContain("https://www.store4riders.com/fallback-page-1-product");
    expect(urls).toContain("https://www.store4riders.com/fallback-page-2-product");
  });

  it("keeps live blog categories and falls back to last-known-good posts on partial blog failure", async () => {
    // Prime healthy snapshot
    globalThis.fetch = vi.fn(defaultResponses()) as any;
    const initial = await sitemap();
    expect(initial.map((e) => e.url)).toContain(
      "https://www.store4riders.com/guides/post/choosing-a-motorcycle-smart-display"
    );

    // Next fetch: categories succeed with a new category, blog posts endpoints fail completely
    globalThis.fetch = vi.fn(
      defaultResponses({
        "/blog/categories": () =>
          jsonResponse({
            success: true,
            data: [{ slug: "new-live-category" }],
          }),
        "/blog/sitemap": () => jsonResponse({ success: false }, 504),
        "/blog/posts": () => jsonResponse({ success: false }, 504),
      })
    ) as any;

    const recovered = await sitemap();
    const urls = recovered.map((e) => e.url);

    expect(urls).toContain("https://www.store4riders.com/guides/category/new-live-category");
    expect(urls).toContain(
      "https://www.store4riders.com/guides/post/choosing-a-motorcycle-smart-display"
    );
  });

  it("falls back to static guide posts on cold start when blog endpoints fail while categories succeed", async () => {
    globalThis.fetch = vi.fn(
      defaultResponses({
        "/blog/sitemap": () => jsonResponse({ success: false }, 500),
        "/blog/posts": () => jsonResponse({ success: false }, 500),
      })
    ) as any;

    const entries = await sitemap();
    const urls = entries.map((e) => e.url);

    expect(urls).toContain("https://www.store4riders.com/guides/category/expert-tips");
    expect(urls.some((u) => u.includes("/guides/post/"))).toBe(true);
  });

  it("preserves last-known-good snapshot when paginated fallback fails midway", async () => {
    globalThis.fetch = vi.fn(defaultResponses()) as any;
    await sitemap();

    globalThis.fetch = vi.fn(
      defaultResponses({
        "/products/sitemap": () => jsonResponse({ success: false }, 503),
        "/products?limit=100&page=1": () =>
          jsonResponse({
            success: true,
            data: {
              items: [{ slug: "partial-only-page-1" }],
              totalCount: 200,
              page: 1,
              limit: 100,
              totalPages: 2,
            },
          }),
        "/products?limit=100&page=2": () => jsonResponse({ success: false }, 503),
      })
    ) as any;

    const entries = await sitemap();
    const urls = entries.map((e) => e.url);

    expect(urls).toContain("https://www.store4riders.com/maddog-lycan-auxiliary-light-set");
    expect(urls).not.toContain("https://www.store4riders.com/partial-only-page-1");
  });

  it("does not serve stale snapshot when backend legitimately returns 200 OK with empty array", async () => {
    globalThis.fetch = vi.fn(defaultResponses()) as any;
    await sitemap();

    globalThis.fetch = vi.fn(
      defaultResponses({
        "/products/sitemap": () => jsonResponse({ success: true, data: [] }),
      })
    ) as any;

    const entries = await sitemap();
    const urls = entries.map((e) => e.url);

    expect(urls).not.toContain("https://www.store4riders.com/maddog-lycan-auxiliary-light-set");
  });
});

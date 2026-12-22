import { normalizeHomepageLinkUrl } from "@store4riders/shared-utils";

export interface TouringGearApiQuery {
  category?: string;
  search?: string;
  limit: number;
}

const NON_CATEGORY_ROOT_SEGMENTS = new Set([
  "",
  "products",
  "search",
  "sale",
  "offers",
  "about",
  "about-us",
  "contact",
  "contact-us",
  "cart",
  "checkout",
  "account",
  "login",
  "register",
  "signup",
  "admin",
  "brands",
  "blog",
  "blogs",
  "faq",
  "privacy-policy",
  "terms-and-conditions",
  "refund-policy",
  "shipping-policy",
  "return-policy",
  "wishlist",
  "orders",
  "track-order",
]);

/**
 * Parses the homepage "Best Gear for Touring" See More link into a real
 * backend `/api/v1/products` query so auto-curated slots always match the
 * configured destination category or search instead of unrelated products.
 */
export function parseTouringGearQuery(
  seeMoreLink?: string | null,
  limit: number = 4
): TouringGearApiQuery | null {
  const normalized = normalizeHomepageLinkUrl(seeMoreLink, "/products?q=touring").trim();
  if (!normalized || /^https?:\/\//i.test(normalized)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized.startsWith("/") ? normalized : `/${normalized}`, "http://localhost");
  } catch {
    return null;
  }

  const pathname = parsed.pathname.replace(/\/+$/, "").toLowerCase();
  const segments = pathname.split("/").filter(Boolean);
  const firstSegment = segments[0] || "";

  if (firstSegment === "products" || firstSegment === "search") {
    const category = (parsed.searchParams.get("category") || "").trim().toLowerCase();
    if (category) {
      return { category, limit };
    }
    const search = (parsed.searchParams.get("q") || parsed.searchParams.get("search") || "").trim();
    if (search) {
      return { search, limit };
    }
    return null;
  }

  if (NON_CATEGORY_ROOT_SEGMENTS.has(firstSegment)) {
    return null;
  }

  const leafSlug = segments[segments.length - 1];
  if (!leafSlug) {
    return null;
  }

  return { category: leafSlug, limit };
}

/**
 * Builds URL query string parameters for `/api/v1/products` from a parsed query.
 */
export function buildTouringGearApiQueryString(query: TouringGearApiQuery): string {
  const params = new URLSearchParams();
  if (query.category) {
    params.set("category", query.category);
  } else if (query.search) {
    params.set("search", query.search);
  }
  params.set("limit", String(query.limit));
  return params.toString();
}

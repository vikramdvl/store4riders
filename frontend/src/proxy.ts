import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { jwtVerify } from "jose";
import {
  getCachedUrlRedirectMap,
  normalizeUrlRedirectPath,
} from "@/core/utils/urlRedirects";

const REDIRECT_SKIP_PREFIXES = [
  "/admin",
  "/api",
  "/_next",
  "/login",
  "/register",
  "/cart",
  "/checkout",
  "/account",
];

export async function verifyAccessJwtWithJose(
  token: string | undefined,
  scope: "admin" | "customer"
): Promise<"valid" | "expired" | "missing"> {
  if (!token) return "missing";
  const secretRaw =
    scope === "admin"
      ? process.env.JWT_ADMIN_ACCESS_SECRET
      : process.env.JWT_ACCESS_SECRET;

  if (!secretRaw) {
    // If frontend runtime does not hold JWT signing secrets, decode exp optimistically
    try {
      const parts = token.split(".");
      if (parts.length !== 3) return "expired";
      const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
      if (typeof payload?.exp === "number" && payload.exp * 1000 > Date.now()) {
        return "valid";
      }
      return "expired";
    } catch {
      return "expired";
    }
  }

  try {
    const key = new TextEncoder().encode(secretRaw);
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
    if (payload?.tokenType !== "access") return "expired";
    if (payload?.scope && payload.scope !== scope) return "expired";
    return "valid";
  } catch {
    return "expired";
  }
}

export async function proxy(request: NextRequest) {
  const host = request.headers.get("host") || "";
  const { pathname } = request.nextUrl;

  // Immediate Edge Defense: Block vulnerability scanners and exploit probes
  const lowerPath = pathname.toLowerCase();
  if (
    lowerPath.endsWith(".php") ||
    lowerPath.endsWith(".env") ||
    lowerPath.endsWith(".git") ||
    lowerPath.endsWith(".map") ||
    lowerPath.endsWith(".asp") ||
    lowerPath.endsWith(".aspx") ||
    lowerPath.endsWith(".sql") ||
    lowerPath.startsWith("/wp-") ||
    lowerPath.startsWith("/cgi-bin") ||
    lowerPath.startsWith("/phpmyadmin") ||
    lowerPath.startsWith("/.well-known/appspecific/") ||
    lowerPath.includes("xmlrpc.php")
  ) {
    return new NextResponse("Not Found", { status: 404 });
  }

  // 301 Permanent Redirect: Strip legacy .html (or .html/) extension from old Magento/HTML URLs
  if (/\.html\/*$/i.test(pathname)) {
    const cleanPath = pathname.replace(/\.html\/*$/i, "") || "/";
    const destinationUrl = new URL(`${cleanPath}${request.nextUrl.search}`, request.url);
    return NextResponse.redirect(destinationUrl, 301);
  }

  // Block known bandwidth-hogging crawlers
  const userAgent = (request.headers.get("user-agent") || "").toLowerCase();
  if (
    userAgent.includes("bytespider") ||
    userAgent.includes("ccbot") ||
    userAgent.includes("ahrefsbot") ||
    userAgent.includes("semrushbot") ||
    userAgent.includes("dotbot") ||
    userAgent.includes("mj12bot")
  ) {
    return new NextResponse("Forbidden", { status: 403 });
  }

  const secretPath =
    process.env.ADMIN_SECRET_PATH ||
    process.env.NEXT_PUBLIC_ADMIN_SECRET_PATH ||
    "rider-staff-gate";

  const isLocalhost =
    host.startsWith("localhost") ||
    host.startsWith("127.0.0.1") ||
    host.includes(".local");

  const applySeoHeaders = (res: NextResponse) => {
    const isIndexingAllowed = process.env.NEXT_PUBLIC_ALLOW_INDEXING === "true";
    if (!isIndexingAllowed) {
      res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    }
    return res;
  };

  // Optimistic auth check on protected /admin or /account routes when cookies are present:
  // If access cookie is expired AND refresh cookie is missing, redirect to login preserving return URL.
  // If refresh cookie is present, allow through so client/guard performs silent refresh.
  const isAdminLoginRoute =
    pathname === `/admin/${secretPath}` ||
    pathname.startsWith(`/admin/${secretPath}/`) ||
    pathname === `/${secretPath}` ||
    pathname.startsWith(`/${secretPath}/`);

  if (
    (pathname.startsWith("/admin") || host.startsWith("admin.")) &&
    !isAdminLoginRoute
  ) {
    const adminAccess = request.cookies.get("adminAccessToken")?.value;
    const adminRefresh = request.cookies.get("adminRefreshToken")?.value;
    if (adminAccess && !adminRefresh) {
      const status = await verifyAccessJwtWithJose(adminAccess, "admin");
      if (status === "expired") {
        const loginPath = host.startsWith("admin.")
          ? `/${secretPath}`
          : `/admin/${secretPath}`;
        const loginUrl = new URL(loginPath, request.url);
        loginUrl.searchParams.set("expired", "true");
        loginUrl.searchParams.set("redirect", `${pathname}${request.nextUrl.search}`);
        return NextResponse.redirect(loginUrl);
      }
    }
  } else if (pathname.startsWith("/account")) {
    const userAccess = request.cookies.get("accessToken")?.value;
    const userRefresh = request.cookies.get("refreshToken")?.value;
    if (userAccess && !userRefresh) {
      const status = await verifyAccessJwtWithJose(userAccess, "customer");
      if (status === "expired") {
        const loginUrl = new URL("/login", request.url);
        loginUrl.searchParams.set("expired", "true");
        loginUrl.searchParams.set("redirect", `${pathname}${request.nextUrl.search}`);
        return NextResponse.redirect(loginUrl);
      }
    }
  }

  // 1. Dedicated admin domain (e.g. admin.store4riders.com)
  if (host.startsWith("admin.")) {
    if (pathname === "/") {
      return applySeoHeaders(NextResponse.rewrite(new URL("/admin", request.url)));
    }
    if (pathname === `/${secretPath}`) {
      return applySeoHeaders(
        NextResponse.rewrite(new URL(`/admin/${secretPath}`, request.url))
      );
    }
    return applySeoHeaders(NextResponse.next());
  }

  // 2. Public storefront: block /admin in non-local environments
  if (!isLocalhost && pathname.startsWith("/admin")) {
    return new NextResponse("Not Found", { status: 404 });
  }

  // 3. Dynamic Page Redirects (301/302) for storefront GET/HEAD requests
  if (request.method === "GET" || request.method === "HEAD") {
    const shouldSkipRedirect =
      pathname === "/" ||
      REDIRECT_SKIP_PREFIXES.some(
        (prefix) => lowerPath === prefix || lowerPath.startsWith(`${prefix}/`)
      ) ||
      /\.[a-z0-9]{2,5}$/i.test(lowerPath);

    if (!shouldSkipRedirect) {
      const normalizedPath = normalizeUrlRedirectPath(pathname);
      const redirectMap = await getCachedUrlRedirectMap();
      const matched = redirectMap.get(normalizedPath);
      if (matched && matched.toPath && matched.toPath !== normalizedPath) {
        const destination = /^https?:\/\//i.test(matched.toPath)
          ? matched.toPath
          : new URL(
              matched.toPath.includes("?")
                ? matched.toPath
                : `${matched.toPath}${request.nextUrl.search}`,
              request.url
            );
        return NextResponse.redirect(destination, matched.statusCode || 301);
      }
    }
  }

  return applySeoHeaders(NextResponse.next());
}

export const middleware = proxy;

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icons/|api/).*)"],
};

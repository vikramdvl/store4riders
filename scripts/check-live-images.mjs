/**
 * Read-only post-deploy smoke check for Store4Riders media health.
 *
 * Scans key live SSR pages, checks the enforced CSP img-src policy, and sends
 * HEAD requests for every unique external image URL found in <img> tags.
 * Exits with code 1 if any broken (403/404/5xx/network) or CSP-blocked image is detected.
 *
 * Usage:
 *   node scripts/check-live-images.mjs
 *   SITE_URL=https://www.store4riders.com node scripts/check-live-images.mjs
 */

const SITE_URL = (process.env.SITE_URL || "https://www.store4riders.com").replace(/\/+$/, "");
const PAGES = [
  "/",
  "/maddog-scout-x-auxiliary-light-set",
  "/motorcycle-helmets",
  "/riding-jackets",
  "/riding-gloves",
  "/riding-boots",
  "/motorcycle-accessories-online",
  "/brands",
  "/guides",
  "/sale",
];

function parseImgSrcTokens(cspHeader) {
  if (!cspHeader) return null;
  for (const part of cspHeader.split(";")) {
    const trimmed = part.trim();
    if (trimmed.toLowerCase().startsWith("img-src ")) {
      return trimmed.split(/\s+/).slice(1).map((t) => t.toLowerCase());
    }
  }
  return null;
}

function isAllowedByImgSrc(rawUrl, tokens) {
  if (!tokens) return true;
  if (rawUrl.startsWith("/")) return tokens.includes("'self'");
  const parsed = new URL(rawUrl);
  const scheme = parsed.protocol.toLowerCase();
  const host = parsed.hostname.toLowerCase();
  return tokens.some((tok) => {
    if (tok === "*" || tok === scheme) return true;
    if (!tok.includes("://")) return false;
    const [srcScheme, srcHost] = tok.split("://");
    if (`${srcScheme}:` !== scheme) return false;
    return srcHost.startsWith("*.") ? host.endsWith(srcHost.slice(1)) : host === srcHost;
  });
}

async function checkImage(url) {
  try {
    const res = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(8000) });
    if (res.ok) return { ok: true, status: res.status };
    // Retry once with GET in case a CDN rejects HEAD
    if (res.status === 405 || res.status === 403) {
      const getRes = await fetch(url, { method: "GET", signal: AbortSignal.timeout(8000) });
      return { ok: getRes.ok, status: getRes.status };
    }
    return { ok: false, status: res.status };
  } catch (err) {
    return { ok: false, status: `ERR:${err?.message || "fetch failed"}` };
  }
}

async function main() {
  const seen = new Map();
  const failures = [];

  for (const path of PAGES) {
    const pageUrl = `${SITE_URL}${path}`;
    const res = await fetch(pageUrl, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) {
      failures.push({ type: "PAGE", page: path, status: res.status, url: pageUrl });
      continue;
    }
    const imgSrcTokens = parseImgSrcTokens(res.headers.get("content-security-policy"));
    const html = await res.text();
    const tags = html.match(/<img[^>]+src=["'](https?:\/\/[^"']+)["'][^>]*>/gi) || [];

    for (const tag of tags) {
      const srcMatch = tag.match(/src=["'](https?:\/\/[^"']+)["']/i);
      if (!srcMatch) continue;
      const url = srcMatch[1].replace(/&amp;/g, "&");
      if (url.includes("facebook.com/tr")) continue;

      if (!isAllowedByImgSrc(url, imgSrcTokens)) {
        failures.push({ type: "CSP_BLOCK", page: path, status: "BLOCKED", url });
      }
      if (!seen.has(url)) {
        seen.set(url, path);
      }
    }
  }

  const entries = Array.from(seen.entries());
  const concurrency = 6;
  let cursor = 0;
  let okCount = 0;

  await Promise.all(
    Array.from({ length: Math.min(concurrency, entries.length) }, async () => {
      while (cursor < entries.length) {
        const [url, page] = entries[cursor++];
        const result = await checkImage(url);
        if (result.ok) {
          okCount++;
        } else {
          failures.push({ type: "BROKEN_IMG", page, status: result.status, url });
        }
      }
    })
  );

  console.log(`Checked ${PAGES.length} pages and ${entries.length} unique images: ${okCount} OK, ${failures.length} issue(s).`);
  if (failures.length > 0) {
    for (const f of failures) {
      console.error(`[${f.type}] status=${f.status} page=${f.page} url=${f.url}`);
    }
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Smoke check failed:", err);
  process.exit(1);
});

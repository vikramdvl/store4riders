import { NextRequest } from "next/server";

const IPV4_PATTERN = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const IPV4_WITH_PORT_PATTERN = /^((?:\d{1,3}\.){3}\d{1,3}):\d+$/;
const BRACKETED_IPV6_PATTERN = /^\[([^\]]+)\](?::\d+)?$/;
const IPV6_PATTERN = /^[0-9a-f:]+$/i;

function isValidIpv4(ip: string): boolean {
  if (!IPV4_PATTERN.test(ip)) return false;
  return ip.split(".").every((part) => {
    const n = Number(part);
    return Number.isInteger(n) && n >= 0 && n <= 255;
  });
}

/**
 * Normalizes a single header/runtime IP token into a clean IPv4/IPv6 string or null.
 */
export function normalizeIpCandidate(raw?: string | null): string | null {
  if (!raw) return null;
  let value = raw.trim().replace(/^["']|["']$/g, "");
  if (!value) return null;

  const lower = value.toLowerCase();
  if (lower === "unknown" || lower === "null" || lower === "undefined") {
    return null;
  }

  const bracketMatch = value.match(BRACKETED_IPV6_PATTERN);
  if (bracketMatch) {
    value = bracketMatch[1];
  }

  const zoneIdx = value.indexOf("%");
  if (zoneIdx !== -1) {
    value = value.slice(0, zoneIdx);
  }

  const ipv4PortMatch = value.match(IPV4_WITH_PORT_PATTERN);
  if (ipv4PortMatch) {
    value = ipv4PortMatch[1];
  }

  // Unwrap IPv6-mapped IPv4 (::ffff:203.0.113.5 -> 203.0.113.5)
  if (/^::ffff:/i.test(value)) {
    const mapped = value.slice(7);
    if (isValidIpv4(mapped)) {
      value = mapped;
    }
  }

  const normalized = value.trim().slice(0, 64);
  if (!normalized) return null;
  if (normalized.toLowerCase() === "localhost") return "127.0.0.1";
  if (isValidIpv4(normalized)) return normalized;
  if (normalized.includes(":") && IPV6_PATTERN.test(normalized)) {
    return normalized.toLowerCase();
  }
  return null;
}

export function isLoopbackIp(raw?: string | null): boolean {
  const ip = normalizeIpCandidate(raw);
  if (!ip) return false;
  if (ip === "::1") return true;
  return isValidIpv4(ip) && ip.startsWith("127.");
}

export function isPrivateOrLoopbackIp(raw?: string | null): boolean {
  const ip = normalizeIpCandidate(raw);
  if (!ip) return true;
  if (isLoopbackIp(ip) || ip === "0.0.0.0" || ip === "::") return true;

  if (isValidIpv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    if (a === 10 || a === 0) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    return false;
  }

  const lower = ip.toLowerCase();
  return lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80:");
}

function pickBestCandidate(
  values: Array<string | null | undefined>,
  fallback: { value: string | null }
): string | null {
  for (const raw of values) {
    if (!raw) continue;
    for (const part of raw.split(",")) {
      const normalized = normalizeIpCandidate(part);
      if (!normalized) continue;
      if (!isPrivateOrLoopbackIp(normalized)) {
        return normalized;
      }
      if (!fallback.value) {
        fallback.value = normalized;
      }
    }
  }
  return null;
}

/**
 * Extracts a normalized client IP address from trusted platform/proxy headers.
 * Prefers single-IP CDN/platform headers, skips loopback/private proxy hops (such as
 * 127.0.0.1 or Docker/Nginx bridge IPs) when a public IP is present downstream in
 * X-Forwarded-For, and unwraps ::ffff: IPv4-mapped IPv6 addresses.
 */
export function getClientIp(req: NextRequest): string {
  const fallback: { value: string | null } = { value: null };
  const runtimeIp = (req as { ip?: string }).ip;

  const isProd = process.env.NODE_ENV === "production";
  const hasProxyIpHeaders = Boolean(req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for"));
  // In production behind direct Nginx (without Cloudflare/Vercel), ignore spoofable CDN headers
  // unless their platform request signature header is present.
  const trustCloudflare = !isProd || !hasProxyIpHeaders || Boolean(req.headers.get("cf-ray"));
  const trustVercel = !isProd || !hasProxyIpHeaders || Boolean(req.headers.get("x-vercel-id"));

  const publicIp = pickBestCandidate(
    [
      trustCloudflare ? req.headers.get("cf-connecting-ip") : null,
      trustCloudflare ? req.headers.get("true-client-ip") : null,
      trustVercel ? req.headers.get("x-vercel-forwarded-for") : null,
      !isProd || !hasProxyIpHeaders ? req.headers.get("fly-client-ip") : null,
      !isProd || !hasProxyIpHeaders ? req.headers.get("fastly-client-ip") : null,
      req.headers.get("x-real-ip"),
      req.headers.get("x-forwarded-for"),
      runtimeIp,
    ],
    fallback
  );

  return publicIp || fallback.value || "127.0.0.1";
}

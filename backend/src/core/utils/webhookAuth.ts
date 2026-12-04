import crypto from "crypto";

/**
 * Performs constant-time comparison for webhook secret tokens or signatures.
 */
export function timingSafeTokenCompare(
  actual?: string | null,
  expected?: string | null,
  caseInsensitive = false
): boolean {
  if (!actual || !expected) return false;
  const a = caseInsensitive ? actual.toLowerCase() : actual;
  const b = caseInsensitive ? expected.toLowerCase() : expected;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Reads an HTTP header case-insensitively and trims string/array values.
 */
export function getNormalizedHeader(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string
): string {
  if (!headers || !name) return "";
  const targetLower = name.toLowerCase();
  const direct = headers[name] ?? headers[targetLower];
  let raw = direct;

  if (raw === undefined) {
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === targetLower) {
        raw = v;
        break;
      }
    }
  }

  if (Array.isArray(raw)) {
    return String(raw[0] || "").trim();
  }
  return raw !== undefined && raw !== null ? String(raw).trim() : "";
}

/**
 * Strips common Authorization schemes (Bearer / Token) and returns the raw credential.
 */
export function extractBearerOrRawToken(rawHeader: string): string {
  return String(rawHeader || "")
    .replace(/^(Bearer|Token)\s+/i, "")
    .trim();
}

/**
 * Verifies an HMAC-SHA256 webhook signature (hex or base64) against candidate body payloads.
 */
export function verifyHmacSha256Signature(
  bodyCandidates: string[],
  secret: string,
  signature?: string | null
): boolean {
  const cleanSig = String(signature || "").trim();
  if (!cleanSig || !secret) return false;

  const seen = new Set<string>();
  for (const body of bodyCandidates) {
    if (body === undefined || body === null || seen.has(body)) continue;
    seen.add(body);

    const hexDigest = crypto.createHmac("sha256", secret).update(body).digest("hex");
    if (timingSafeTokenCompare(cleanSig, hexDigest, true)) {
      return true;
    }

    const base64Digest = crypto.createHmac("sha256", secret).update(body).digest("base64");
    if (timingSafeTokenCompare(cleanSig, base64Digest, false)) {
      return true;
    }
  }

  return false;
}

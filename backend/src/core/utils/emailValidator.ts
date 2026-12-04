import dns from "dns";
import { ValidationError } from "../errors/AppError";
import { getCache, setCache } from "../cache/redis";
import { logger } from "./logger";

const MX_CACHE_VALID_TTL_SECONDS = 24 * 60 * 60; // 24 hours
const MX_CACHE_INVALID_TTL_SECONDS = 60 * 60; // 1 hour
const MX_LOOKUP_TIMEOUT_MS = 2500;

const DISPOSABLE_EMAIL_DOMAINS = new Set<string>([
  "10minutemail.com",
  "10minutemail.net",
  "10minutemail.org",
  "20minutemail.com",
  "anonbox.net",
  "burnermail.io",
  "crazymailing.com",
  "discard.email",
  "disposablemail.com",
  "dispostable.com",
  "dropmail.me",
  "emailondeck.com",
  "fakeinbox.com",
  "fakemailgenerator.com",
  "getairmail.com",
  "getnada.com",
  "grr.la",
  "guerrillamail.biz",
  "guerrillamail.com",
  "guerrillamail.de",
  "guerrillamail.info",
  "guerrillamail.net",
  "guerrillamail.org",
  "harakirimail.com",
  "inboxbear.com",
  "incognitomail.org",
  "jetable.org",
  "mailcatch.com",
  "maildrop.cc",
  "mailinator.com",
  "mailinator.net",
  "mailinator.org",
  "mailnesia.com",
  "mintemail.com",
  "moakt.com",
  "mohmal.com",
  "mytemp.email",
  "nada.email",
  "sharklasers.com",
  "spam4.me",
  "spambog.com",
  "spamgourmet.com",
  "temp-mail.io",
  "temp-mail.org",
  "tempail.com",
  "tempmail.com",
  "tempmail.net",
  "tempmailo.com",
  "tempr.email",
  "throwaway.email",
  "throwawaymail.com",
  "trashmail.com",
  "trashmail.me",
  "trashmail.net",
  "yopmail.com",
  "yopmail.fr",
  "yopmail.net",
]);

export type MxRecord = { exchange: string; priority: number };
export type MxResolver = (domain: string) => Promise<MxRecord[]>;

const defaultMxResolver: MxResolver = (domain: string) => dns.promises.resolveMx(domain);

export function extractEmailDomain(email: string): string {
  const trimmed = email.trim().toLowerCase();
  const atIndex = trimmed.lastIndexOf("@");
  if (atIndex <= 0 || atIndex === trimmed.length - 1) return "";
  return trimmed.slice(atIndex + 1);
}

export function isDisposableEmailDomain(domain: string): boolean {
  const normalized = domain.trim().toLowerCase();
  if (!normalized) return false;
  if (DISPOSABLE_EMAIL_DOMAINS.has(normalized)) return true;

  // Check parent domains (e.g. sub.mailinator.com -> mailinator.com)
  const parts = normalized.split(".");
  for (let i = 1; i < parts.length - 1; i++) {
    const parent = parts.slice(i).join(".");
    if (DISPOSABLE_EMAIL_DOMAINS.has(parent)) {
      return true;
    }
  }
  return false;
}

/**
 * Validates that an email address:
 * 1. Has a valid domain structure
 * 2. Is NOT a temporary / disposable email service
 * 3. Resolves to an active mail domain with DNS MX records (cached in Redis)
 */
export async function assertDeliverableEmail(
  email: string,
  options?: { resolveMx?: MxResolver; skipMxCheck?: boolean }
): Promise<void> {
  const trimmed = email.trim().toLowerCase();
  const domain = extractEmailDomain(trimmed);

  if (!domain || !domain.includes(".") || domain.startsWith(".") || domain.endsWith(".") || trimmed.includes("..")) {
    throw new ValidationError("Enter a valid email address (e.g. name@gmail.com).");
  }

  const tld = domain.split(".").pop() || "";
  if (tld.length < 2) {
    throw new ValidationError("Enter a valid email address (e.g. name@gmail.com).");
  }

  if (isDisposableEmailDomain(domain)) {
    throw new ValidationError(
      "Temporary emails aren't allowed. Use a real email like @gmail.com or your company email."
    );
  }

  const isTestEnv = process.env.NODE_ENV === "test" || Boolean(process.env.VITEST);
  if (options?.skipMxCheck || (isTestEnv && !options?.resolveMx)) {
    return;
  }

  const cacheKey = `email_mx_valid:${domain}`;
  try {
    const cached = await getCache<{ valid: boolean }>(cacheKey);
    if (cached !== null && typeof cached?.valid === "boolean") {
      if (!cached.valid) {
        throw new ValidationError(
          "Invalid email domain. Please check for typos (e.g. @gmail.com, @yahoo.com)."
        );
      }
      return;
    }
  } catch (err) {
    if (err instanceof ValidationError) throw err;
  }

  const resolver = options?.resolveMx || defaultMxResolver;
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const records = await Promise.race<MxRecord[]>([
      resolver(domain),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const timeoutErr = new Error("DNS MX lookup timed out") as Error & { code?: string };
          timeoutErr.code = "ETIMEOUT";
          reject(timeoutErr);
        }, MX_LOOKUP_TIMEOUT_MS);
      }),
    ]);

    const hasMx = Array.isArray(records) && records.some((r) => Boolean(r?.exchange?.trim()));
    await setCache(
      cacheKey,
      { valid: hasMx },
      hasMx ? MX_CACHE_VALID_TTL_SECONDS : MX_CACHE_INVALID_TTL_SECONDS
    ).catch(() => {});

    if (!hasMx) {
      throw new ValidationError(
        "Invalid email domain. Please check for typos (e.g. @gmail.com, @yahoo.com)."
      );
    }
  } catch (err: any) {
    if (err instanceof ValidationError) throw err;

    const code = String(err?.code || "");
    const permanentNoDomain = code === "ENOTFOUND" || code === "ENODATA" || code === "ENOTIMP";
    if (permanentNoDomain) {
      await setCache(cacheKey, { valid: false }, MX_CACHE_INVALID_TTL_SECONDS).catch(() => {});
      throw new ValidationError(
        "Invalid email domain. Please check for typos (e.g. @gmail.com, @yahoo.com)."
      );
    }

    // Fail-open on transient DNS timeouts/network hiccups so real users are not blocked
    logger.warn(`DNS MX check skipped for domain ${domain} (${code || err?.message || "unknown"})`);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

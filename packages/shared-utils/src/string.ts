/**
 * Converts a string to a URL-friendly slug.
 * @param text - The text to slugify
 * @returns The slugified string
 */
export const slugify = (text: string): string => {
  return text
    .toString()
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "-") // Replace spaces with -
    .replace(/[^\w\-]+/g, "") // Remove all non-word chars
    .replace(/\-\-+/g, "-") // Replace multiple - with single -
    .replace(/^-+/, "") // Trim - from start of text
    .replace(/-+$/, ""); // Trim - from end of text
};

/**
 * Validates an Indian 10-digit mobile number.
 * - Must be a 10-digit number (or +91 prefixed)
 * - Must start with 6, 7, 8, or 9
 * - Rejects repeating dummy digits (e.g. 7777777777, 9999999999, 0000000000)
 * - Rejects sequential dummy numbers (e.g. 1234567890, 0123456789)
 */
export const validateIndianMobile = (phone: string): { isValid: boolean; error?: string } => {
  if (!phone || typeof phone !== "string" || !phone.trim()) {
    return { isValid: false, error: "Please enter your mobile number" };
  }
  const clean = phone.replace(/\D/g, "").slice(-10);
  if (clean.length !== 10) {
    return { isValid: false, error: "Mobile number must be exactly 10 digits" };
  }
  if (!/^[6-9]/.test(clean)) {
    return { isValid: false, error: "Indian mobile numbers must start with 6, 7, 8, or 9" };
  }
  if (/^(\d)\1{9}$/.test(clean)) {
    return { isValid: false, error: "Repeating dummy numbers (like " + clean + ") are not accepted" };
  }
  if (clean === "1234567890" || clean === "0123456789") {
    return { isValid: false, error: "Sequential dummy numbers are not accepted" };
  }
  return { isValid: true };
};

const PLACEHOLDER_CUSTOMER_EMAILS = new Set([
  "customer@store4riders.com",
  "noreply@store4riders.com",
  "no-reply@store4riders.com",
]);

const STRICT_CUSTOMER_EMAIL_REGEX =
  /^[^\s@,;<>"'()\\]+@[^\s@,;<>"'()\\]+\.[^\s@,;<>"'()\\.]{2,}$/;

/**
 * Validates a single customer email address for courier dispatch and payments.
 * Rejects blank values, placeholder addresses, commas/semicolons, whitespace,
 * malformed domains, and addresses longer than RFC 5321's 254-character limit.
 */
export const validateCustomerEmail = (
  email: unknown
): { isValid: boolean; email: string; error?: string } => {
  if (typeof email !== "string") {
    return { isValid: false, email: "", error: "Please enter a valid email address" };
  }
  const trimmed = email.trim();
  if (!trimmed) {
    return { isValid: false, email: "", error: "Email address is required" };
  }
  if (trimmed.length > 254) {
    return { isValid: false, email: "", error: "Email address is too long (max 254 characters)" };
  }
  if (PLACEHOLDER_CUSTOMER_EMAILS.has(trimmed.toLowerCase())) {
    return {
      isValid: false,
      email: "",
      error: `Placeholder email '${trimmed}' is not allowed. Please use the customer's real email address.`,
    };
  }
  if (!STRICT_CUSTOMER_EMAIL_REGEX.test(trimmed)) {
    return { isValid: false, email: "", error: "Please enter a valid email address" };
  }
  return { isValid: true, email: trimmed };
};

/**
 * Extracts the first valid, non-placeholder customer email from an order object.
 * Skips malformed or placeholder fields so fallback resolution continues cleanly.
 */
export const extractValidCustomerEmail = (order: any): string | undefined => {
  const candidates = [
    order?.guestEmail,
    order?.customerEmail,
    order?.shippingAddress?.email,
    order?.userEmail,
    order?.userId && typeof order.userId === "object" && !Array.isArray(order.userId)
      ? order.userId.email
      : undefined,
  ];
  for (const candidate of candidates) {
    const check = validateCustomerEmail(candidate);
    if (check.isValid) {
      return check.email;
    }
  }
  return undefined;
};

const ALLOWED_BIO_TAGS = new Set([
  "p",
  "br",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "ul",
  "ol",
  "li",
  "h2",
  "h3",
  "h4",
  "span",
  "blockquote",
  "a",
]);

function isSafeBioHref(rawHref: string): boolean {
  const trimmed = rawHref.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  if (trimmed.startsWith("#")) return false;
  return /^(?:https?:\/\/|mailto:)/i.test(trimmed);
}

/**
 * Sanitizes author bio HTML so safe formatting and hyperlinks (<a href="...">)
 * render cleanly while stripping scripts, styles, full-document wrappers, and
 * unsafe attributes/protocols. Plain-text bios pass through unchanged.
 */
export const sanitizeAuthorBioHtml = (rawBio: string): string => {
  if (!rawBio || typeof rawBio !== "string") return "";
  let working = rawBio.trim();
  if (!working) return "";

  // If a full HTML document was pasted (e.g. <!DOCTYPE html>...<body>...</body>), extract body content
  const bodyMatch = working.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch && typeof bodyMatch[1] === "string") {
    working = bodyMatch[1].trim();
  }

  // Remove dangerous/non-content blocks completely
  working = working.replace(
    /<(script|style|iframe|object|embed|applet|noscript|svg|form|head|title)\b[\s\S]*?<\/\1>/gi,
    ""
  );
  working = working.replace(
    /<!DOCTYPE[^>]*>|<(script|style|iframe|object|embed|applet|base|meta|link)\b[^>]*\/?>/gi,
    ""
  );

  // Strip HTML comments
  working = working.replace(/<!--[\s\S]*?-->/g, "");

  // Normalize <h1> to <h2> so it fits author card hierarchy
  working = working.replace(/<(\/?)h1\b[^>]*>/gi, "<$1h2>");

  // Sanitize <a>...</a> pairs first so unsafe links unwrap cleanly without stray </a>
  working = working.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_full, attrs: string, inner: string) => {
    const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const rawHref = hrefMatch ? (hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? "") : "";
    if (!isSafeBioHref(rawHref)) {
      return inner;
    }
    const escapedHref = rawHref.trim().replace(/"/g, "&quot;");
    const isExternal = /^https?:\/\//i.test(rawHref.trim());
    return isExternal
      ? `<a href="${escapedHref}" target="_blank" rel="noopener noreferrer">${inner}</a>`
      : `<a href="${escapedHref}">${inner}</a>`;
  });

  // Filter tags against allowlist and sanitize attributes
  working = working.replace(/<(\/?)([a-zA-Z0-9]+)\b([^>]*)>/g, (_full, slash: string, rawTag: string, attrs: string) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_BIO_TAGS.has(tag)) {
      return "";
    }
    if (slash) {
      return tag === "br" ? "" : `</${tag}>`;
    }
    if (tag === "br") {
      return "<br />";
    }
    if (tag === "a") {
      const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const rawHref = hrefMatch ? (hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? "") : "";
      if (!isSafeBioHref(rawHref)) {
        return "";
      }
      const escapedHref = rawHref.trim().replace(/"/g, "&quot;");
      const isExternal = /^https?:\/\//i.test(rawHref.trim());
      if (isExternal) {
        return `<a href="${escapedHref}" target="_blank" rel="noopener noreferrer">`;
      }
      return `<a href="${escapedHref}">`;
    }
    // Strip all attributes from other allowed tags (removes inline styles, onclick, etc.)
    return `<${tag}>`;
  });

  return working.trim();
};

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  rsquo: "\u2019",
  lsquo: "\u2018",
  rdquo: "\u201D",
  ldquo: "\u201C",
  ndash: "\u2013",
  mdash: "\u2014",
  hellip: "\u2026",
};

const HTML_ENTITY_REGEX = /&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g;

/**
 * Decodes named, decimal, and hexadecimal HTML entities into plain text.
 * Runs up to `maxPasses` (default 2) so double-encoded CMS strings such as
 * `&amp;#039;` decode cleanly without risking unbounded loops.
 */
export const decodeHtmlEntities = (input?: string | null, maxPasses = 2): string => {
  if (!input || typeof input !== "string") return "";
  let current = input;
  const passes = Math.max(1, Math.min(maxPasses, 4));

  for (let i = 0; i < passes; i++) {
    const next = current.replace(HTML_ENTITY_REGEX, (match, entity: string) => {
      if (entity[0] === "#") {
        const isHex = entity[1] === "x" || entity[1] === "X";
        const codePoint = parseInt(entity.slice(isHex ? 2 : 1), isHex ? 16 : 10);
        if (Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff) {
          if (codePoint < 0x20 && codePoint !== 9 && codePoint !== 10 && codePoint !== 13) {
            return match;
          }
          try {
            return String.fromCodePoint(codePoint);
          } catch {
            return match;
          }
        }
        return match;
      }

      const lower = entity.toLowerCase();
      return Object.prototype.hasOwnProperty.call(NAMED_HTML_ENTITIES, lower)
        ? NAMED_HTML_ENTITIES[lower]
        : match;
    });

    if (next === current) break;
    current = next;
  }

  return current;
};

/**
 * Strips HTML tags and decodes common entities into clean plain text
 * (useful for meta descriptions, JSON-LD, and compact admin previews).
 */
export const stripHtmlTags = (html: string): string => {
  if (!html || typeof html !== "string") return "";
  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const source = bodyMatch && typeof bodyMatch[1] === "string" ? bodyMatch[1] : html;
  return decodeHtmlEntities(
    source
      .replace(/<(script|style|head|title)\b[\s\S]*?<\/\1>/gi, "")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();
};

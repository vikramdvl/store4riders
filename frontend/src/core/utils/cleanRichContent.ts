import { isInternalStorefrontHost, normalizeStorefrontHref } from "@store4riders/shared-utils";
import { resolveMagentoMediaUrls, sanitizeTrustedVideoIframes } from "./mediaUrlHelper";

/**
 * Utility to sanitize, clean, and format rich HTML content from Magento / CMS.
 * Ensures:
 * 1. Zero horizontal scrolling on all mobile screens (responsive tables, images, wrapping).
 * 2. Rewriting legacy store4riders.com & .html URLs to internal Next.js routes.
 * 3. External links (e.g. YouTube) safely open in new tabs with target="_blank" rel="noopener noreferrer".
 * 4. Stripping legacy inline typography/colors to enforce Store4Riders brand design.
 */

/**
 * Strips executable markup and unsafe event/URI handlers while preserving trusted YouTube/Vimeo embeds.
 * Shared across both editor paste sanitization and storefront rendering.
 */
export function stripUnsafeRichHtml(html: string): string {
  if (!html) return "";
  let safe = sanitizeTrustedVideoIframes(html);
  safe = safe.replace(/<(script|style|object|embed|applet|base|meta|link)[\s\S]*?<\/\1>/gi, "");
  safe = safe.replace(/<(script|embed|object|base|meta|link)[^>]*\/?>/gi, "");
  // Strip quoted, single-quoted, and unquoted inline event handlers (e.g. onclick="...", onload=alert(1))
  safe = safe.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  // Neutralize javascript:, vbscript:, and data:text/html URIs in href/src/action/formaction attributes
  safe = safe.replace(
    /(\b(?:href|src|action|formaction|xlink:href)\s*=\s*["']?)\s*(?:javascript|vbscript|data\s*:\s*text\/html)\s*:[^"'\s>]*/gi,
    "$1#"
  );
  return safe;
}

/**
 * Detects whether a table represents a 2-column media+explanation feature layout rather than tabular data.
 */
export function isMediaFeatureTableHtml(innerHtml: string, rawAttrs: string = ""): boolean {
  if (/\bs4r-media-table\b/i.test(rawAttrs)) return true;
  return !/<th\b/i.test(innerHtml) && /<(?:img|iframe|video)\b/i.test(innerHtml);
}

/**
 * Preserves table cell span attributes (`colspan`, `rowspan`) while normalizing cell classes.
 */
export function formatTableCellTag(tag: "th" | "td", rawAttrs: string, defaultClass: string): string {
  const attrsStr = String(rawAttrs || "");
  const spanAttrs: string[] = [];
  const colspanMatch = attrsStr.match(/\bcolspan\s*=\s*(?:"(\d+)"|'(\d+)'|(\d+))/i);
  if (colspanMatch) {
    const val = colspanMatch[1] || colspanMatch[2] || colspanMatch[3];
    if (val) spanAttrs.push(`colspan="${val}"`);
  }
  const rowspanMatch = attrsStr.match(/\browspan\s*=\s*(?:"(\d+)"|'(\d+)'|(\d+))/i);
  if (rowspanMatch) {
    const val = rowspanMatch[1] || rowspanMatch[2] || rowspanMatch[3];
    if (val) spanAttrs.push(`rowspan="${val}"`);
  }
  const spanPrefix = spanAttrs.length > 0 ? ` ${spanAttrs.join(" ")}` : "";
  return `<${tag}${spanPrefix} class="${defaultClass}">`;
}

/**
 * Builds the canonical 2-column media + explanation table block (`s4r-media-table`).
 */
export function buildMediaFeatureTableHtml(options?: {
  mediaPrompt?: string;
  title?: string;
  body?: string;
  trailingBreak?: boolean;
}): string {
  const mediaPrompt =
    options?.mediaPrompt ||
    "Click here &amp; use the <strong>Image</strong> or <strong>Video</strong> toolbar button to insert photo/video";
  const title = options?.title || "Feature Highlight Title";
  const body =
    options?.body ||
    "Write a clear explanation about this feature, material, certification, or rider benefit here.";
  const suffix = options?.trailingBreak === false ? "" : "<p><br></p>";

  return `<table class="s4r-media-table w-full my-4 border-collapse border border-slate-200 rounded-lg text-xs sm:text-sm">
  <tbody>
    <tr>
      <td class="border border-slate-200 p-3 align-middle text-center bg-slate-50/60">
        <p class="text-xs text-slate-500">${mediaPrompt}</p>
      </td>
      <td class="border border-slate-200 p-4 align-middle">
        <h3>${title}</h3>
        <p>${body}</p>
      </td>
    </tr>
  </tbody>
</table>${suffix}`;
}


export interface CleanRichContentOptions {
  preserveFaqs?: boolean;
  demoteH1ToH2?: boolean;
}

export interface ExtractedFaqItem {
  question: string;
  answer: string;
}

const FAQ_SECTION_MARKER_RE =
  /(?:<(?:h[1-6]|p|div)[^>]*>(?:\s*<[^>]+>)*\s*(?:Frequently\s*asked\s*questions|faqs?(?:\s*\([^)]*\))?)\s*(?:<\/[^>]+>\s*)*<\/(?:h[1-6]|p|div)>|<(?:h[1-6]|p)[^>]*>(?:<[^>]+>)*\s*(?:Frequently\s*asked\s*questions|faqs?)\b|<(?:p|div|h[1-6])[^>]*>(?:<[^>]+>)*\s*(?:Question|Q\d*)[\s:.]|\bFrequently\s+Asked\s+Questions\b)/i;

/**
 * Extracts embedded FAQ items from legacy product/CMS description HTML and returns
 * the remaining description HTML without the trailing FAQ block.
 * Preserves existing structured FAQs when already populated.
 */
export function extractDescriptionAndFaqs(
  rawHtml: string,
  existingFaqs?: ExtractedFaqItem[] | null
): { descriptionHtml: string; faqs: ExtractedFaqItem[] } {
  const validExisting = Array.isArray(existingFaqs)
    ? existingFaqs
        .filter((f) => f && typeof f.question === "string" && typeof f.answer === "string")
        .map((f) => ({ question: f.question.trim(), answer: f.answer.trim() }))
        .filter((f) => f.question.length > 0 && f.answer.length > 0)
    : [];

  if (!rawHtml || !rawHtml.trim()) {
    return { descriptionHtml: "", faqs: validExisting };
  }

  let normalizedHtml = rawHtml;
  if (/&lt;[a-z\/][\s\S]*?&gt;/i.test(normalizedHtml)) {
    normalizedHtml = normalizedHtml
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, "&");
  }

  const markerMatch = FAQ_SECTION_MARKER_RE.exec(normalizedHtml);
  if (!markerMatch || markerMatch.index === undefined) {
    return { descriptionHtml: normalizedHtml, faqs: validExisting };
  }

  const descriptionHtml = normalizedHtml.slice(0, markerMatch.index).trim();
  if (validExisting.length > 0) {
    return { descriptionHtml, faqs: validExisting };
  }

  const faqHtml = normalizedHtml.slice(markerMatch.index);
  const extracted: ExtractedFaqItem[] = [];
  const seenQuestions = new Set<string>();

  const pushFaq = (rawQuestion: string, rawAnswer: string) => {
    const question = stripHtml(rawQuestion)
      .replace(/^(?:Q\d*|Question\s*\d*)\s*[:.]\s*/i, "")
      .trim();
    const cleanedAnswer = stripUnsafeRichHtml(rawAnswer)
      .replace(/^\s*(?:<strong>\s*)?(?:A\d*|Answer\s*\d*)\s*[:.]\s*(?:<\/strong>\s*)?/i, "")
      .trim();
    const answerText = stripHtml(cleanedAnswer);
    if (!question || !answerText) return;
    const key = question.toLowerCase();
    if (seenQuestions.has(key)) return;
    seenQuestions.add(key);
    extracted.push({ question, answer: cleanedAnswer });
  };

  // 1. Structured .s4r-faq-item blocks
  const itemBlockRe = /<div\b[^>]*class=["'][^"']*\bs4r-faq-item\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/gi;
  let itemMatch: RegExpExecArray | null;
  while ((itemMatch = itemBlockRe.exec(faqHtml)) !== null) {
    const block = itemMatch[1];
    const qMatch = block.match(/<(?:h[2-6]|strong|b)[^>]*>([\s\S]*?)<\/(?:h[2-6]|strong|b)>/i);
    const aMatch = block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    if (qMatch && aMatch) {
      pushFaq(qMatch[1], aMatch[1]);
    }
  }

  // 2. <p><strong>Q...</strong><br/>Answer</p> or <p><strong>Q...</strong></p><p>Answer</p>
  if (extracted.length === 0) {
    const pBlockRe = /<p[^>]*>([\s\S]*?)<\/p>/gi;
    let pMatch: RegExpExecArray | null;
    let pendingQuestion: string | null = null;

    while ((pMatch = pBlockRe.exec(faqHtml)) !== null) {
      const inner = pMatch[1].trim();
      const qBlock = inner.match(/^<(?:strong|b)[^>]*>([\s\S]*?)<\/(?:strong|b)>\s*(?:<br\s*\/?>\s*([\s\S]*))?$/i);
      if (qBlock) {
        const qPlain = stripHtml(qBlock[1]);
        if (/^(?:Frequently\s*asked\s*questions|faqs?)\b/i.test(qPlain)) {
          pendingQuestion = null;
          continue;
        }
        if (/^(?:Q\d*|Question\s*\d*)[:.]/i.test(qPlain) || qPlain.endsWith("?")) {
          const inlineAns = (qBlock[2] || "").trim();
          if (inlineAns) {
            pushFaq(qBlock[1], inlineAns);
            pendingQuestion = null;
          } else {
            pendingQuestion = qBlock[1];
          }
          continue;
        }
      }

      if (pendingQuestion) {
        pushFaq(pendingQuestion, inner);
        pendingQuestion = null;
      }
    }
  }

  // 3. Heading-based FAQs: <h2..h6>Question</h2..h6><p>Answer</p>
  if (extracted.length === 0) {
    const hPairRe = /<h([2-6])[^>]*>([\s\S]*?)<\/h\1>\s*(?:<p[^>]*>([\s\S]*?)<\/p>)/gi;
    let hMatch: RegExpExecArray | null;
    while ((hMatch = hPairRe.exec(faqHtml)) !== null) {
      const qPlain = stripHtml(hMatch[2]);
      if (/^(?:Frequently\s*asked\s*questions|faqs?)\b/i.test(qPlain)) continue;
      pushFaq(hMatch[2], hMatch[3]);
    }
  }

  // 4. Plain-text Q:/A: fallback
  if (extracted.length === 0) {
    const plain = stripHtml(faqHtml);
    const qaRe = /(?:Q\d*|Question\s*\d*)[:.]\s*(.+?)\s*(?:A\d*|Answer\s*\d*)[:.]\s*([\s\S]+?)(?=(?:Q\d*|Question\s*\d*)[:.]|$)/gi;
    let qaMatch: RegExpExecArray | null;
    while ((qaMatch = qaRe.exec(plain)) !== null) {
      pushFaq(qaMatch[1], qaMatch[2]);
    }
  }

  return {
    descriptionHtml: extracted.length > 0 ? descriptionHtml : normalizedHtml,
    faqs: extracted,
  };
}

export function cleanRichContent(rawHtml: string, options: CleanRichContentOptions = {}): string {
  if (!rawHtml) return "";
  let clean = rawHtml
    // Normalize corrupted UTF-8 replacement characters (e.g. 170050 gms -> 1700 ± 50 gms) from legacy CSV imports
    .replace(/(\d)\s*\uFFFD{1,3}\s*(\d)/g, "$1 ± $2")
    .replace(/\uFFFD+/g, " ");

  // 0a. Decode escaped HTML entities if content contains escaped tags (e.g. &lt;p&gt; from CSV export)
  if (/&lt;[a-z\/][\s\S]*?&gt;/i.test(clean)) {
    clean = clean
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&');
  }

  // 0. Security: Preserve only trusted YouTube/Vimeo video iframes and strip all dangerous executable tags/handlers
  clean = stripUnsafeRichHtml(clean);

  // 0b. Demote embedded <h1> tags to <h2> when requested (e.g. product descriptions where title is already <h1>)
  if (options.demoteH1ToH2) {
    clean = clean.replace(/<h1(\b[^>]*)>/gi, "<h2$1>").replace(/<\/h1>/gi, "</h2>");
  }

  // 1. Strip FAQs if accidentally embedded inside category or brand description (skip when rendering full blog articles)
  if (!options.preserveFaqs) {
    const faqSplit = clean.split(/(?:<(?:h[1-6]|p)[^>]*>(?:<[^>]+>)*\s*(?:Frequently\s*asked\s*questions|faqs?)\b|<(?:p|div|h[1-6])[^>]*>(?:<[^>]+>)*\s*(?:Question|Q\d*)[\s:.]|\bFrequently\s+Asked\s+Questions\b)/i);
    if (faqSplit.length > 1) {
      clean = faqSplit[0];
    }
  }

  // 1b. Resolve Magento media directives, legacy domains, and S3 description paths
  clean = resolveMagentoMediaUrls(clean);

  // 1c. Resolve Magento {{store url="..."}} / {{store direct_url="..."}} directives into internal paths
  clean = clean.replace(
    /\{\{store\s+(?:direct_)?url=(?:&quot;|"|'|\\")?([^"'}]+?)(?:&quot;|"|'|\\")?\s*\}\}/gi,
    (_match, path) => {
      const normalized = String(path || "")
        .trim()
        .replace(/^\/+/, "")
        .replace(/\.html$/i, "");
      return normalized ? `/${normalized}` : "/";
    }
  );

  // 1d. Strip raw Magento CMS template directives ({{widget ...}}, {{block ...}}, {{config ...}}, {{customVar ...}})
  // that cannot execute in Next.js and would otherwise render as raw code on guides/product pages
  clean = clean.replace(/<(?:p|div)[^>]*>\s*(?:&nbsp;|\s)*\{\{(?:widget|block|config|customVar)\b[\s\S]*?\}\}(?:&nbsp;|\s)*<\/(?:p|div)>/gi, "");
  clean = clean.replace(/\{\{(?:widget|block|config|customVar)\b[\s\S]*?\}\}/gi, "");
  // 1b. Strip legacy Magento embedded newsletter forms/popups that post to the old site
  clean = clean.replace(/<div[^>]*class=["'][^"']*popup-content-ads[^"']*["'][^>]*>[\s\S]*?<\/form>\s*(?:<\/div>\s*){1,4}/gi, "");
  clean = clean.replace(/<form[^>]*newsletter[^>]*>[\s\S]*?<\/form>/gi, "");
  clean = clean.replace(/<p[^>]*class=["'][^"']*popup-content-desc[^"']*["'][^>]*>[\s\S]*?<\/p>/gi, "");

  // 2. Strip inline typography & legacy colors/widths/justify alignment to enforce uniform left-aligned prose
  clean = clean.replace(/style\s*=\s*(?:"([^"]*)"|'([^']*)')/gi, (_match, doubleStyles, singleStyles) => {
    const styles = doubleStyles ?? singleStyles ?? "";
    const cleanedStyles = styles
      .replace(/font-family:[^;]+;?/gi, "")
      .replace(/font-size:[^;]+;?/gi, "")
      .replace(/line-height:[^;]+;?/gi, "")
      .replace(/color:[^;]+;?/gi, "")
      .replace(/width:[^;]+;?/gi, "")
      .replace(/min-width:[^;]+;?/gi, "")
      .replace(/max-width:[^;]+;?/gi, "")
      .replace(/height:[^;]+;?/gi, "")
      .replace(/white-space:\s*nowrap(?:\s*!important)?;?/gi, "")
      .replace(/text-align:\s*justify(?:\s*!important)?;?/gi, "")
      .trim();
    return cleanedStyles ? `style="${cleanedStyles}"` : "";
  });

  // 2b. Strip legacy align="justify" attributes, Quill justify/Tailwind justify utility classes, and redundant &nbsp; word gaps
  clean = clean.replace(/\s+align\s*=\s*(?:"justify"|'justify'|justify\b)/gi, "");
  clean = clean.replace(/\b(?:ql-align-justify|text-justify)\b/gi, "");
  clean = clean.replace(
    /(<(?:td|th|p|div|li|span)[^>]*>)\s*(?:&nbsp;|&#160;|\u00a0)+\s*(<\/(?:td|th|p|div|li|span)>)/gi,
    "$1__KEEP_NBSP__$2"
  );
  clean = clean.replace(/(?:\s*(?:&nbsp;|&#160;|\u00a0)\s*)+/gi, " ");
  clean = clean.replace(/__KEEP_NBSP__/g, "&nbsp;");

  // 3. Strip legacy attributes like width, height, nowrap, colgroup
  clean = clean.replace(/<colgroup[\s\S]*?<\/colgroup>/gi, "");
  clean = clean.replace(/\s+(?:width|height|nowrap)=["'][^"']*["']/gi, "");
  clean = clean.replace(/\snowrap\b/gi, "");

  // 4. Rewrite old store4riders, staging, local, and .html links to clean internal Next.js paths
  clean = clean.replace(
    /(<a\b[^>]*?)\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+))/gi,
    (_match, prefix, dq, sq, uq) => {
      const rawHref = dq ?? sq ?? uq ?? "";
      const normalizedHref = normalizeStorefrontHref(rawHref);
      return `${prefix}href="${normalizedHref}"`;
    }
  );

  // 4a. Strip target="_blank" from internal links so they navigate smoothly within Next.js App Router
  clean = clean.replace(/<a\b([^>]*?)href=["'](\/[^"']*)["']([^>]*?)>/gi, (_match, before, href, after) => {
    const cleanBefore = before.replace(/\s*target=["'][^"']*["']/gi, "").replace(/\s*rel=["'][^"']*["']/gi, "").trim();
    const cleanAfter = after.replace(/\s*target=["'][^"']*["']/gi, "").replace(/\s*rel=["'][^"']*["']/gi, "").trim();
    const beforePart = cleanBefore ? ` ${cleanBefore}` : "";
    const afterPart = cleanAfter ? ` ${cleanAfter}` : "";
    return `<a${beforePart} href="${href}"${afterPart}>`;
  });

  // Rewrite legacy Magento price bracket category links to active query params
  clean = clean
    .replace(/href=["'][^"']*\/bike-riding-jackets-below-6000["']/gi, 'href="/riding-gear/riding-jackets?maxPrice=6000"')
    .replace(/href=["'][^"']*\/riding-jackets-between-rs-6000-8000["']/gi, 'href="/riding-gear/riding-jackets?minPrice=6000&maxPrice=8000"')
    .replace(/href=["'][^"']*\/bike-jackets-between-8000-10000["']/gi, 'href="/riding-gear/riding-jackets?minPrice=8000&maxPrice=10000"')
    .replace(/href=["'][^"']*\/best-riding-jackets-between-10000-20000["']/gi, 'href="/riding-gear/riding-jackets?minPrice=10000&maxPrice=20000"')
    .replace(/href=["'][^"']*\/premium-mesh-riding-jackets["']/gi, 'href="/riding-gear/riding-jackets?minPrice=20000"')
    .replace(/href=["'][^"']*\/riding-gloves-below-rs-3000["']/gi, 'href="/riding-gear/riding-gloves/short-motorbike-gloves?maxPrice=3000"')
    .replace(/\/guides\/post\/motorcycle-rain-riding-what-to-wear\b/gi, '/guides/post/stay-dry-while-riding-motorcycle-in-rains')
    .replace(/\/guides\/post\/motorcycle-security-touring-theft-prevention\b/gi, '/guides/post/motorcycle-security-while-touring')
    .replace(/\/guides\/post\/motorcycle-touring-with-dslr-camera\b/gi, '/guides/post/carrying-dslr-lenses-drone-motorcycle-tour');

  // External links (e.g. YouTube, third-party sites): ensure target="_blank" and rel="nofollow noopener noreferrer" to protect SEO
  clean = clean.replace(
    /<a\s+(?:[^>]*?\s+)?href=["'](https?:\/\/(?!(?:(?!api\.|cdn\.|server\.)(?:[a-z0-9-]+\.)*store4riders\.com|(?:[a-z0-9-]+\.)*(?:sslip|nip)\.io)(?::\d+)?(?:\/|"|'|\?|#))[^"']+)["']([^>]*)>/gi,
    (_match, url, rest) => {
      const cleanRest = rest.replace(/\s*(?:target|rel)=["'][^"']*["']/gi, "");
      return `<a href="${url}" target="_blank" rel="nofollow noopener noreferrer"${cleanRest}>`;
    }
  );

  // 4b. Ensure hyperlinks in rich content are styled blue instead of red brand color
  clean = clean.replace(/<a\b[^>]*>/gi, (aTag) => {
    return aTag
      .replace(/\bhover:text-brand(?:\/\d+)?\b/gi, 'hover:text-blue-800')
      .replace(/\btext-brand(?:\/\d+)?\b/gi, 'text-blue-600');
  });

  // 5. Force tables to be responsive with smooth scroll container without overflowing page
  // Unwrap paired overflow-wrapper divs around tables without touching unrelated card/container wrappers
  clean = clean.replace(
    /<div\b[^>]*class=["'][^"']*overflow-[^"']*["'][^>]*>\s*(<table\b(?:(?!<table\b)[\s\S])*?<\/table>)\s*<\/div>/gi,
    "$1"
  );

  clean = clean.replace(
    /<table\b([^>]*)>((?:(?!<table\b)[\s\S])*?)<\/table>/gi,
    (_match, rawAttrs, innerHtml) => {
      const attrsStr = String(rawAttrs || "");
      const cls = isMediaFeatureTableHtml(String(innerHtml || ""), attrsStr)
        ? "w-full min-w-full border-collapse s4r-media-table text-xs sm:text-sm text-neutral-800"
        : "w-full min-w-full border-collapse text-xs sm:text-sm text-neutral-800";
      return `<div class="w-full max-w-full overflow-x-auto my-3 rounded-lg border border-neutral-200 shadow-2xs"><table class="${cls}">${innerHtml}</table></div>`;
    }
  );
  clean = clean.replace(
    /<th\b([^>]*)>/gi,
    (_m, attrs) =>
      formatTableCellTag(
        "th",
        String(attrs || ""),
        "border border-neutral-200 bg-neutral-100/90 p-2 text-left font-bold align-top text-xs sm:text-sm"
      )
  );
  clean = clean.replace(
    /<td\b([^>]*)>/gi,
    (_m, attrs) =>
      formatTableCellTag(
        "td",
        String(attrs || ""),
        "border border-neutral-200 p-2 align-top text-xs sm:text-sm"
      )
  );

  // 6. Remove broken Magento product placeholders & hover-duplicate product images, then normalize all <img> tags cleanly
  clean = clean.replace(/<img\b[^>]*Magento_Catalog\/images\/product\/placeholder\/[^>]*>/gi, "");
  clean = clean.replace(/<img\b[^>]*class=["'][^"']*\bhovered-img\b[^"']*["'][^>]*>/gi, "");
  clean = clean.replace(/<img\b([^>]*?)\s*\/?>/gi, (_match, rawAttrs) => {
    let attrs = String(rawAttrs || "").trim().replace(/\/+$/, "").trim();
    const classParts: string[] = [];
    attrs = attrs.replace(/\s*\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/gi, (_m, dq, sq) => {
      const cls = (dq || sq || "").trim();
      if (cls) classParts.push(cls);
      return "";
    });
    attrs = attrs.replace(/\s*\bloading\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "").trim();

    const mergedClasses = [...classParts, "max-w-full h-auto rounded-md shadow-xs my-2"]
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();

    return `<img${attrs ? ` ${attrs}` : ""} class="${mergedClasses}" loading="lazy" />`;
  });

  return clean;
}

/**
 * Strips HTML tags and entities for Google Search bot structured data (JSON-LD FAQPage Schema)
 */
export function stripHtml(str: string): string {
  if (!str) return "";
  return str
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

const MEANINGFUL_RICH_MEDIA_RE = /<(?:img|table|svg|iframe|video)\b/i;

/**
 * Returns true if rich HTML contains visible non-whitespace text or embedded media tags.
 */
export function hasMeaningfulRichHtml(html?: string | null): boolean {
  if (typeof html !== "string") return false;
  const trimmed = html.trim();
  if (!trimmed) return false;
  if (MEANINGFUL_RICH_MEDIA_RE.test(trimmed)) return true;
  const visible = stripHtml(trimmed).replace(/&#160;|\u00a0/gi, " ").trim();
  return visible.length > 0;
}

/**
 * Normalizes rich HTML prior to saving so cleared editors ("<p><br></p>", "<p>&nbsp;</p>") persist as "".
 */
export function normalizeRichHtmlForSave(html?: string | null): string {
  if (!hasMeaningfulRichHtml(html)) return "";
  return String(html).trim();
}

/**
 * Handles clicks inside rich HTML content.
 * Routes internal links via Next.js router, opens external links in a new tab.
 */
export function handleRichTextClick(e: React.MouseEvent<HTMLElement>, router: { push: (url: string) => void }) {
  const target = e.target as HTMLElement;
  const link = target.closest("a");
  if (!link) return;

  const hrefAttr = (link.getAttribute("href") || link.href || "").trim();
  if (!hrefAttr) return;

  // Let browser natively handle mailto/tel protocols
  if (hrefAttr.startsWith("mailto:") || hrefAttr.startsWith("tel:")) {
    return;
  }

  const scrollToHash = (rawHash: string): boolean => {
    const cleanId = decodeURIComponent(rawHash.replace(/^#/, "")).trim();
    if (!cleanId) return false;

    const escaped = typeof CSS !== "undefined" && typeof CSS.escape === "function"
      ? CSS.escape(cleanId)
      : cleanId.replace(/([ #;?%&,.+*~\':"!^$[\]()=>|/@])/g, "\\$1");

    const elem =
      document.querySelector(`[id="${escaped}"]`) ||
      document.querySelector(`[name="${escaped}"]`) ||
      Array.from(document.querySelectorAll("[id], [name]")).find(
        (el) =>
          (el.getAttribute("id") || "").trim().toLowerCase() === cleanId.toLowerCase() ||
          (el.getAttribute("name") || "").trim().toLowerCase() === cleanId.toLowerCase()
      );

    if (elem) {
      const top = elem.getBoundingClientRect().top + window.scrollY - 96;
      window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
      window.history.replaceState(null, "", `#${cleanId}`);
      return true;
    }
    return false;
  };

  // Same-page Table of Contents / anchor link (must run BEFORE new URL(..., origin) so it doesn't resolve to "/#hash")
  if (hrefAttr.startsWith("#")) {
    e.preventDefault();
    scrollToHash(hrefAttr);
    return;
  }

  // Check if it's an internal link or old store4riders/staging link
  const isInternal =
    hrefAttr.startsWith("/") ||
    !hrefAttr.includes("://") ||
    link.hostname === window.location.hostname ||
    isInternalStorefrontHost(link.hostname);

  if (isInternal) {
    e.preventDefault();
    const targetPath = normalizeStorefrontHref(hrefAttr);
    let parsedHash = "";
    let parsedPathname = "";
    try {
      const parsed = new URL(targetPath, window.location.origin);
      parsedPathname = parsed.pathname;
      parsedHash = parsed.hash;
    } catch {
      // fallback to targetPath directly
    }

    if (parsedHash && parsedPathname === window.location.pathname) {
      scrollToHash(parsedHash);
      return;
    }

    if (targetPath.startsWith("#")) {
      scrollToHash(targetPath);
    } else {
      router.push(targetPath || "/");
    }
    return;
  }

  // External link (e.g. YouTube, external sites): ensure opens in new tab securely
  if (!link.getAttribute("target")) {
    link.setAttribute("target", "_blank");
    link.setAttribute("rel", "noopener noreferrer");
  }
}

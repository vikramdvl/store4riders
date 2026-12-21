const IST_OFFSET_MS = 330 * 60 * 1000;

export interface SpecialPriceDateSource {
  specialPriceFromDate?: Date | string | null;
  specialPriceToDate?: Date | string | null;
}

export interface SpecialPriceInput extends SpecialPriceDateSource {
  basePrice?: number | null;
  price?: number | null;
  specialPrice?: number | null;
}

/**
 * Returns the UTC midnight Date representing the current calendar date in IST (UTC+05:30).
 * Aligns MongoDB date-only range comparisons with IST calendar days.
 */
export function getIstTodayUtcMidnight(now: Date = new Date()): Date {
  const istShifted = new Date(now.getTime() + IST_OFFSET_MS);
  return new Date(
    Date.UTC(
      istShifted.getUTCFullYear(),
      istShifted.getUTCMonth(),
      istShifted.getUTCDate(),
      0,
      0,
      0,
      0
    )
  );
}

/**
 * Parses a special price boundary date into epoch milliseconds.
 * Date-only values (and UTC midnight timestamps produced by CSV/date inputs)
 * expand to IST start-of-day (00:00:00.000+05:30) or end-of-day (23:59:59.999+05:30).
 */
export function parseSpecialPriceBoundaryMs(
  val: Date | string | null | undefined,
  boundary: "start" | "end"
): number | null {
  if (val === undefined || val === null || val === "") return null;

  let dateObj: Date | null = null;
  let isDateOnlyMidnight = false;

  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return null;
    dateObj = val;
    isDateOnlyMidnight =
      val.getUTCHours() === 0 &&
      val.getUTCMinutes() === 0 &&
      val.getUTCSeconds() === 0 &&
      val.getUTCMilliseconds() === 0;
  } else if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return null;

    const ddmmyyyy = trimmed.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})$/);
    if (ddmmyyyy) {
      const [, d, m, y] = ddmmyyyy;
      const parsed = new Date(`${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}T00:00:00.000Z`);
      if (Number.isNaN(parsed.getTime())) return null;
      dateObj = parsed;
      isDateOnlyMidnight = true;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const parsed = new Date(`${trimmed}T00:00:00.000Z`);
      if (Number.isNaN(parsed.getTime())) return null;
      dateObj = parsed;
      isDateOnlyMidnight = true;
    } else {
      const parsed = new Date(trimmed);
      if (Number.isNaN(parsed.getTime())) return null;
      dateObj = parsed;
      isDateOnlyMidnight =
        parsed.getUTCHours() === 0 &&
        parsed.getUTCMinutes() === 0 &&
        parsed.getUTCSeconds() === 0 &&
        parsed.getUTCMilliseconds() === 0;
    }
  }

  if (!dateObj) return null;

  if (!isDateOnlyMidnight) {
    return dateObj.getTime();
  }

  const y = dateObj.getUTCFullYear();
  const m = dateObj.getUTCMonth();
  const d = dateObj.getUTCDate();

  if (boundary === "start") {
    return Date.UTC(y, m, d, 0, 0, 0, 0) - IST_OFFSET_MS;
  }
  return Date.UTC(y, m, d, 23, 59, 59, 999) - IST_OFFSET_MS;
}

function hasExplicitDateValue(val: Date | string | null | undefined): boolean {
  if (val === undefined || val === null) return false;
  if (typeof val === "string" && val.trim() === "") return false;
  return true;
}

/**
 * Checks whether a special price schedule window is active at `now`.
 * Missing start/end dates remain open-ended (permanent sale when no end date exists).
 * Inverted date ranges (fromDate > toDate) are treated as inactive.
 */
export function isSpecialPriceDateRangeActive(
  fromDate?: Date | string | null,
  toDate?: Date | string | null,
  now: Date = new Date()
): boolean {
  const fromMs = parseSpecialPriceBoundaryMs(fromDate, "start");
  const toMs = parseSpecialPriceBoundaryMs(toDate, "end");

  if (fromMs !== null && toMs !== null && fromMs > toMs) {
    return false;
  }

  const nowMs = now.getTime();
  if (fromMs !== null && nowMs < fromMs) {
    return false;
  }
  if (toMs !== null && nowMs > toMs) {
    return false;
  }

  return true;
}

const SPECIAL_PRICE_CONFIG_TOKEN_RE =
  /^\s*(?:special_?price(?:_(?:from|to)_date)?|special_(?:from|to)_date)\s*=/i;

/**
 * Removes special_price / special_*_date tokens from a legacy Magento `configurableVariations`
 * string while preserving all other fields (sku, price, qty, color, size, image, altText).
 * When `targetSkusLower` is provided, only entries matching those variant SKUs are stripped.
 */
export function stripSpecialPriceFromConfigurableVariations(
  raw: string,
  targetSkusLower?: Set<string>
): string {
  if (!raw || typeof raw !== "string") return raw;
  return raw
    .split("|")
    .map((group) => {
      if (targetSkusLower && targetSkusLower.size > 0) {
        const skuMatch = group.match(/(?:^|,)\s*sku\s*=\s*([^,|]+)/i);
        const groupSku = skuMatch ? skuMatch[1].trim().toLowerCase() : "";
        if (!groupSku || !targetSkusLower.has(groupSku)) {
          return group;
        }
      }
      return group
        .split(",")
        .filter((token) => !SPECIAL_PRICE_CONFIG_TOKEN_RE.test(token))
        .join(",");
    })
    .filter(Boolean)
    .join("|");
}

/**
 * Returns the active special price if > 0, strictly below positive basePrice,
 * and inside the active [fromDate, toDate] window (with per-field parent fallback dates
 * matching MongoDB's `$ifNull` filter semantics).
 * Returns undefined otherwise.
 */
export function resolveActiveSpecialPrice(
  input: SpecialPriceInput | null | undefined,
  now: Date = new Date(),
  fallbackDates?: SpecialPriceDateSource | null
): number | undefined {
  if (!input) return undefined;
  const sp = Number(input.specialPrice);
  if (!Number.isFinite(sp) || sp <= 0) return undefined;

  const bp = Number(input.basePrice ?? input.price ?? 0);
  if (Number.isFinite(bp) && bp > 0 && sp >= bp) {
    return undefined;
  }

  const effectiveFrom = hasExplicitDateValue(input.specialPriceFromDate)
    ? input.specialPriceFromDate
    : fallbackDates?.specialPriceFromDate;
  const effectiveTo = hasExplicitDateValue(input.specialPriceToDate)
    ? input.specialPriceToDate
    : fallbackDates?.specialPriceToDate;

  return isSpecialPriceDateRangeActive(effectiveFrom, effectiveTo, now) ? sp : undefined;
}

/**
 * Non-mutating clone that strips expired or invalid `specialPrice` values on a product
 * and its variants while keeping `specialPriceFromDate` / `specialPriceToDate` intact.
 * Safe for cached Redis/memory objects and storefront serialization.
 */
export function maskExpiredProductPricing<T>(product: T, now: Date = new Date()): T {
  if (!product || typeof product !== "object") return product;
  const p = product as any;

  const parentDates: SpecialPriceDateSource = {
    specialPriceFromDate: p.specialPriceFromDate,
    specialPriceToDate: p.specialPriceToDate,
  };

  const activeRootSpecial = resolveActiveSpecialPrice(
    {
      basePrice: p.basePrice,
      specialPrice: p.specialPrice,
      specialPriceFromDate: p.specialPriceFromDate,
      specialPriceToDate: p.specialPriceToDate,
    },
    now
  );

  let nextVariants = p.variants;
  let variantsChanged = false;

  if (Array.isArray(p.variants)) {
    nextVariants = p.variants.map((v: any) => {
      if (!v || typeof v !== "object") return v;
      const activeVarSpecial = resolveActiveSpecialPrice(
        {
          basePrice: Number(v.price) > 0 ? v.price : p.basePrice,
          specialPrice: v.specialPrice,
          specialPriceFromDate: v.specialPriceFromDate,
          specialPriceToDate: v.specialPriceToDate,
        },
        now,
        parentDates
      );
      if (v.specialPrice !== activeVarSpecial) {
        variantsChanged = true;
        return { ...v, specialPrice: activeVarSpecial };
      }
      return v;
    });
  }

  if (p.specialPrice === activeRootSpecial && !variantsChanged) {
    return product;
  }

  return {
    ...p,
    specialPrice: activeRootSpecial,
    ...(variantsChanged ? { variants: nextVariants } : {}),
  } as T;
}

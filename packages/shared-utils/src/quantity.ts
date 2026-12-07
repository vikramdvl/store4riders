export interface OrderQuantityBoundsInput {
  /** Available stock (null or undefined means unknown/unbounded unless allowBackorders is false and stock is finite) */
  stock?: number | null;
  /** Minimum quantity per order configured in Admin (defaults to 1 when unset or < 1) */
  minCartQty?: number | null;
  /** Maximum quantity per order configured in Admin (null/undefined/<= 0 means no per-order cap) */
  maxCartQty?: number | null;
  /** Whether backorders are allowed (when true, stock does not cap maxQty) */
  allowBackorders?: boolean;
}

export interface OrderQuantityBounds {
  /** Effective minimum allowed quantity per order (>= 1) */
  minQty: number;
  /** Effective maximum allowed quantity (null means unlimited), capped by both maxCartQty and stock */
  maxQty: number | null;
  /** Admin-configured per-order max limit (null if unset or <= 0) */
  configuredMaxQty: number | null;
}

/**
 * Resolves effective per-order min/max quantity bounds by combining
 * Admin-configured `minCartQty` / `maxCartQty` with available stock.
 */
export function resolveOrderQuantityBounds({
  stock,
  minCartQty,
  maxCartQty,
  allowBackorders = false,
}: OrderQuantityBoundsInput): OrderQuantityBounds {
  const parsedMin = Number(minCartQty);
  const minQty = Number.isFinite(parsedMin) && parsedMin >= 1 ? Math.floor(parsedMin) : 1;

  const parsedMax = Number(maxCartQty);
  const configuredMaxQty =
    Number.isFinite(parsedMax) && parsedMax >= 1 ? Math.floor(parsedMax) : null;

  const effectiveStock =
    !allowBackorders && stock !== null && stock !== undefined && Number.isFinite(Number(stock))
      ? Math.max(0, Math.floor(Number(stock)))
      : null;

  let maxQty: number | null = configuredMaxQty;
  if (effectiveStock !== null) {
    maxQty = maxQty === null ? effectiveStock : Math.min(maxQty, effectiveStock);
  }

  return { minQty, maxQty, configuredMaxQty };
}

/** Magento uses 10000 as an "unlimited" default max_sale_qty sentinel */
const MAGENTO_UNLIMITED_MAX_QTY_SENTINEL = 10000;

/**
 * Returns a concise human-readable per-order limit label, or null if no custom limits are set.
 */
export function formatOrderLimitLabel(
  minCartQty?: number | null,
  maxCartQty?: number | null
): string | null {
  const min = Number(minCartQty);
  const max = Number(maxCartQty);
  const hasMin = Number.isFinite(min) && min > 1;
  const hasMax =
    Number.isFinite(max) && max >= 1 && max < MAGENTO_UNLIMITED_MAX_QTY_SENTINEL;

  if (hasMin && hasMax) return `Order ${Math.floor(min)}–${Math.floor(max)} / order`;
  if (hasMin) return `Min ${Math.floor(min)} / order`;
  if (hasMax) return `Max ${Math.floor(max)} / order`;
  return null;
}

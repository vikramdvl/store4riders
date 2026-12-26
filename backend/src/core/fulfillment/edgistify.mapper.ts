/**
 * @file edgistify.mapper.ts
 * @description Pure mapping, brand-splitting, COD-split, and validation utilities
 * for Edgistify B2C fulfillment integration.
 *
 * All business math is deterministic and penny-exact (Option A: Store4Riders-first
 * for mixed orders — shipping, COD handling fee, and online advance deduct from
 * Store4Riders' own parcel first so Edgistify collects its full balance).
 */
import type {
  IEdgistifyFulfillmentMode,
  IEdgistifySettlementSnapshot,
  IEdgistifySubmittedItem,
} from "@store4riders/shared-types";
import { getBrandLookupTerms } from "../utils/brandQuery";
import { ValidationError } from "../errors/AppError";
import type {
  EdgistifyCancelOrderPayload,
  EdgistifyConfig,
  EdgistifyCreateOrderPayload,
  EdgistifyReturnOrderPayload,
} from "./edgistify.client";

const DEFAULT_EDGISTIFY_BRAND_SLUGS = [
  "rynox",
  "rynox-gear",
  "rynox-gears",
  "cramster",
  "cramster-by-rynox",
];

const EDGISTIFY_ORDER_ID_REGEX = /^[A-Za-z0-9\-/,_]+$/;

export function round2(value: number): number {
  const rounded = Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function floor2(value: number): number {
  const floored = Math.floor((Number(value || 0) + 1e-9) * 100) / 100;
  return floored <= 0 ? 0 : floored;
}

/**
 * Expands configured EDGISTIFY_BRAND_SLUGS through brandQuery aliases so
 * "Rynox", "Rynox Gear", "Rynox Gears", "Cramster", and "Cramster by Rynox" all match accurately.
 */
export function getConfiguredEdgistifyBrandTerms(rawOverride?: string): Set<string> {
  const envRaw =
    rawOverride !== undefined ? rawOverride : process.env.EDGISTIFY_BRAND_SLUGS || "";
  const seeds = envRaw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const source = seeds.length > 0 ? seeds : DEFAULT_EDGISTIFY_BRAND_SLUGS;

  const termSet = new Set<string>();
  for (const seed of source) {
    termSet.add(seed.toLowerCase());
    for (const alias of getBrandLookupTerms(seed)) {
      termSet.add(alias.toLowerCase().trim());
    }
  }
  return termSet;
}

export function isEdgistifyBrand(
  brandCandidates: Array<string | undefined | null>,
  configuredTerms?: Set<string>
): boolean {
  const terms = configuredTerms || getConfiguredEdgistifyBrandTerms();
  for (const candidate of brandCandidates) {
    if (!candidate || typeof candidate !== "string") continue;
    const clean = candidate.trim();
    if (!clean) continue;
    if (terms.has(clean.toLowerCase())) return true;
    const expanded = getBrandLookupTerms(clean);
    if (expanded.some((t) => terms.has(t.toLowerCase().trim()))) {
      return true;
    }
  }
  return false;
}

export interface OrderItemBrandContext {
  brand?: string;
  brandSlug?: string;
  product?: any;
  variant?: any;
}

export interface SplitOrderItemsResult<T = any> {
  mode: IEdgistifyFulfillmentMode;
  edgItems: T[];
  ownItems: T[];
}

export function resolveMatchedVariantForOrderItem(item: any, product: any): any | null {
  if (!product || !Array.isArray(product.variants) || product.variants.length === 0) {
    return null;
  }
  const rawVariantId = String(item?.variantId || "").trim().toLowerCase();
  const rawSku = String(item?.sku || "").trim().toLowerCase();

  return (
    product.variants.find((v: any) => {
      const vId = String(v?.id || v?._id || "").trim().toLowerCase();
      const vSku = String(v?.sku || "").trim().toLowerCase();
      if (rawVariantId && (vId === rawVariantId || vSku === rawVariantId)) return true;
      if (rawSku && vSku === rawSku) return true;
      return false;
    }) || null
  );
}

/**
 * Classifies order items strictly into Edgistify-fulfilled vs Store4Riders-fulfilled lists.
 */
export function splitOrderItemsByBrand<T extends { productId?: string; sku?: string; variantId?: string; brand?: string }>(
  items: T[],
  productsById: Map<string, any>,
  brandsById?: Map<string, { name?: string; slug?: string }>,
  configuredTerms?: Set<string>
): SplitOrderItemsResult<T> {
  const terms = configuredTerms || getConfiguredEdgistifyBrandTerms();
  const edgItems: T[] = [];
  const ownItems: T[] = [];

  for (const item of items || []) {
    const product = item?.productId ? productsById.get(String(item.productId)) : undefined;
    const brandDoc =
      product?.brandId && brandsById ? brandsById.get(String(product.brandId)) : undefined;

    const candidates = [
      item?.brand,
      product?.brand,
      product?.brandSlug,
      brandDoc?.name,
      brandDoc?.slug,
    ];

    if (isEdgistifyBrand(candidates, terms)) {
      edgItems.push(item);
    } else {
      ownItems.push(item);
    }
  }

  let mode: IEdgistifyFulfillmentMode = "internal";
  if (edgItems.length > 0 && ownItems.length === 0) {
    mode = "edgistify";
  } else if (edgItems.length > 0 && ownItems.length > 0) {
    mode = "mixed";
  }

  return { mode, edgItems, ownItems };
}

export function sanitizeEdgistifyOrderId(rawOrderId: string): string {
  const clean = String(rawOrderId || "").trim();
  if (!clean) {
    throw new ValidationError("Edgistify orderId is missing");
  }
  if (!EDGISTIFY_ORDER_ID_REGEX.test(clean)) {
    throw new ValidationError(
      `Invalid Edgistify orderId "${clean}". Only letters, numbers, -, /, ,, and _ are allowed (no spaces or other special characters).`
    );
  }
  return clean;
}

export function extractValidEdgistifyMobile(rawPhone: string | undefined): string {
  const digits = String(rawPhone || "").replace(/\D/g, "").slice(-10);
  if (digits.length !== 10) {
    throw new ValidationError("Customer mobile number must be a valid 10-digit phone number for Edgistify");
  }
  if (/^(\d)\1{9}$/.test(digits) || digits === "1234567890" || digits === "0123456789") {
    throw new ValidationError(`Customer mobile number "${digits}" is an invalid placeholder number`);
  }
  return digits;
}

export function extractValidEdgistifyPincode(rawPincode: string | undefined, label = "Shipping"): string {
  const digits = String(rawPincode || "").replace(/\D/g, "");
  if (digits.length !== 6) {
    throw new ValidationError(`${label} pincode must be a valid 6-digit postal code for Edgistify`);
  }
  return digits;
}

export function mapPaymentModeToEdgistify(paymentMethod: string | undefined): string {
  const normalized = String(paymentMethod || "").trim().toLowerCase();
  if (normalized === "cod") return "COD";
  if (normalized === "payu") return "PayU";
  if (normalized === "ccavenue") return "Prepaid";
  if (normalized === "snapmint") return "Prepaid";
  if (normalized === "upi" || normalized === "gpay") return "Online";
  if (normalized === "cashfree") return "Cashfree Payments";
  return "Prepaid";
}

function allocateProportionalAmounts(weights: number[], totalToAllocate: number): number[] {
  const target = round2(Math.max(0, totalToAllocate));
  const totalWeight = weights.reduce((s, w) => s + Math.max(0, w), 0);
  if (weights.length === 0 || target <= 0 || totalWeight <= 0) {
    return weights.map(() => 0);
  }

  const allocated = weights.map((w) => round2((target * Math.max(0, w)) / totalWeight));
  const sumAllocated = round2(allocated.reduce((s, a) => s + a, 0));
  const diff = round2(target - sumAllocated);
  if (diff !== 0) {
    // Apply rounding remainder to the largest line so totals match to the exact paisa
    let largestIdx = 0;
    for (let i = 1; i < weights.length; i++) {
      if (weights[i] > weights[largestIdx]) largestIdx = i;
    }
    allocated[largestIdx] = round2(Math.max(0, allocated[largestIdx] + diff));
  }
  return allocated;
}

function resolveItemMrp(item: any, product: any, variant: any): number {
  const unitPrice = Number(item?.unitPrice || 0);
  const candidates = [
    Number(item?.mrp || 0),
    Number(product?.msrpPrice || 0),
    Number(variant?.price || 0),
    Number(product?.basePrice || 0),
    unitPrice,
  ];
  for (const c of candidates) {
    if (Number.isFinite(c) && c > 0 && c >= unitPrice) {
      return round2(c);
    }
  }
  return round2(Math.max(0, unitPrice));
}

function buildAddressFields(prefix: "shipping", addr: any): {
  shippingCountry: string;
  shippingAddressLine1: string;
  shippingAddressLine2: string;
  shippingAddressCity: string;
  shippingAddressState: string;
  shippingAddressZipCode: string;
};
function buildAddressFields(prefix: "billing", addr: any): {
  billingCountry: string;
  billingAddressLine1: string;
  billingAddressLine2: string;
  billingAddressCity: string;
  billingAddressState: string;
  billingAddressZipCode: string;
};
function buildAddressFields(prefix: "shipping" | "billing", addr: any) {
  const line1 = String(addr?.addressLine1 || addr?.street || "").trim();
  const line2 = String(addr?.addressLine2 || "").trim();
  const city = String(addr?.city || "").trim();
  const state = String(addr?.state || "").trim();
  const country = String(addr?.country || "India").trim() || "India";
  const label = prefix === "shipping" ? "Shipping" : "Billing";

  if (!line1) throw new ValidationError(`${label} address line 1 is required for Edgistify`);
  if (!city) throw new ValidationError(`${label} city is required for Edgistify`);
  if (!state) throw new ValidationError(`${label} state is required for Edgistify`);
  const zip = extractValidEdgistifyPincode(addr?.pincode, label);

  if (prefix === "shipping") {
    return {
      shippingCountry: country,
      shippingAddressLine1: line1,
      shippingAddressLine2: line2,
      shippingAddressCity: city,
      shippingAddressState: state,
      shippingAddressZipCode: zip,
    };
  }
  return {
    billingCountry: country,
    billingAddressLine1: line1,
    billingAddressLine2: line2,
    billingAddressCity: city,
    billingAddressState: state,
    billingAddressZipCode: zip,
  };
}

export interface BuildCreatePayloadResult {
  mode: IEdgistifyFulfillmentMode;
  payload: EdgistifyCreateOrderPayload;
  submittedItems: IEdgistifySubmittedItem[];
  settlement: IEdgistifySettlementSnapshot;
}

export function buildCreateOrderPayload(params: {
  order: any;
  productsById: Map<string, any>;
  brandsById?: Map<string, { name?: string; slug?: string }>;
  config: Pick<EdgistifyConfig, "marketplaceName" | "slaHours" | "priceIncludesGst">;
  storeGstPricingMode?: "inclusive" | "exclusive";
  externalOrderIdOverride?: string;
  onlyItems?: any[];
  isReplacementOrder?: boolean;
  configuredBrandTerms?: Set<string>;
}): BuildCreatePayloadResult | null {
  const {
    order,
    productsById,
    brandsById,
    config,
    storeGstPricingMode = "inclusive",
    externalOrderIdOverride,
    onlyItems,
    isReplacementOrder = false,
    configuredBrandTerms,
  } = params;

  const sourceItems: any[] = Array.isArray(onlyItems) ? onlyItems : Array.isArray(order?.items) ? order.items : [];
  const split = splitOrderItemsByBrand<any>(sourceItems, productsById, brandsById, configuredBrandTerms);

  if (split.edgItems.length === 0) {
    return null;
  }

  const orderId = sanitizeEdgistifyOrderId(externalOrderIdOverride || order?.orderNumber || "");
  const shippingAddr = order?.shippingAddress || {};
  const billingAddr = order?.billingAddress || shippingAddr;
  const customerName = String(shippingAddr?.fullName || "").trim();
  if (!customerName) {
    throw new ValidationError("Customer name is required for Edgistify");
  }
  const customerMobile = extractValidEdgistifyMobile(shippingAddr?.phone);
  const customerEmail = String(
    order?.customerEmail || order?.guestEmail || shippingAddr?.email || ""
  ).trim();

  const pricing = order?.pricing || {};
  const allOrderItems = Array.isArray(order?.items) ? order.items : sourceItems;
  const isStoreInclusive = storeGstPricingMode !== "exclusive";
  const outputInclusive = Boolean(config.priceIncludesGst);

  const edgGrossSubtotal = round2(
    split.edgItems.reduce((sum, i) => sum + Number(i?.unitPrice || 0) * Number(i?.quantity || 0), 0)
  );
  const ownGrossSubtotal = round2(
    split.ownItems.reduce((sum, i) => sum + Number(i?.unitPrice || 0) * Number(i?.quantity || 0), 0)
  );
  const orderItemsGrossSubtotal = round2(
    allOrderItems.reduce((sum: number, i: any) => sum + Number(i?.unitPrice || 0) * Number(i?.quantity || 0), 0)
  );

  // Coupon discount allocation (proportional across full order items; 0 for free replacement orders)
  const totalCouponDiscount = isReplacementOrder ? 0 : round2(Math.max(0, Number(pricing?.couponDiscount || 0)));
  const allLineWeights = allOrderItems.map(
    (i: any) => Math.max(0, Number(i?.unitPrice || 0) * Number(i?.quantity || 0))
  );
  const edgTotalWeight = edgGrossSubtotal;
  const ownTotalWeight = isReplacementOrder ? 0 : ownGrossSubtotal;

  const isPureEdgistify = split.ownItems.length === 0;
  let edgCouponShare = 0;
  if (totalCouponDiscount > 0 && orderItemsGrossSubtotal > 0) {
    if (isPureEdgistify && !onlyItems) {
      edgCouponShare = Math.min(edgGrossSubtotal, totalCouponDiscount);
    } else {
      const [edgShare] = allocateProportionalAmounts(
        [edgTotalWeight, ownTotalWeight],
        totalCouponDiscount
      );
      edgCouponShare = Math.min(edgGrossSubtotal, edgShare);
    }
  }

  const edgLineWeights = split.edgItems.map(
    (i) => Math.max(0, Number(i?.unitPrice || 0) * Number(i?.quantity || 0))
  );
  const edgLineCouponShares = allocateProportionalAmounts(edgLineWeights, edgCouponShare);
  // Sanity reference to keep variable used cleanly
  void allLineWeights;

  const orderSkus: EdgistifyCreateOrderPayload["orderSkus"] = [];
  const submittedItems: IEdgistifySubmittedItem[] = [];
  let edgAdditionalDiscount = 0;
  let edgTaxOnNet = 0;

  for (let idx = 0; idx < split.edgItems.length; idx++) {
    const item = split.edgItems[idx];
    const product = item?.productId ? productsById.get(String(item.productId)) : undefined;
    const variant = resolveMatchedVariantForOrderItem(item, product);
    const brandDoc =
      product?.brandId && brandsById ? brandsById.get(String(product.brandId)) : undefined;

    const quantity = Math.max(1, Math.floor(Number(item?.quantity || 1)));
    const rawUnitPrice = Number(item?.unitPrice || 0);
    const taxRate = Number.isFinite(Number(item?.taxRate))
      ? Number(item.taxRate)
      : Number(pricing?.taxRate ?? 18);

    const storeSku = String(item?.sku || variant?.sku || product?.sku || "").trim();
    const productSku = String(
      variant?.edgistifySku || product?.edgistifySku || storeSku
    ).trim();
    if (!productSku) {
      throw new ValidationError(`Missing SKU for Edgistify item "${item?.name || item?.productId}"`);
    }

    const mrp = resolveItemMrp(item, product, variant);
    const rawLineCouponShare = edgLineCouponShares[idx] || 0;

    // Convert basePrice and discount into the configured GST basis consistently
    const factor = 1 + taxRate / 100;
    const convertPriceToOutputBasis = (amt: number): number => {
      if (isStoreInclusive === outputInclusive) return round2(amt);
      if (isStoreInclusive && !outputInclusive) return round2(amt / factor);
      return round2(amt * factor);
    };

    const outputBasePrice = convertPriceToOutputBasis(rawUnitPrice);
    const outputLineDiscount = convertPriceToOutputBasis(rawLineCouponShare);
    const perUnitDiscount = floor2(outputLineDiscount / quantity);
    const lineResidualDiscount = round2(Math.max(0, outputLineDiscount - perUnitDiscount * quantity));
    edgAdditionalDiscount = round2(edgAdditionalDiscount + lineResidualDiscount);

    if (!isStoreInclusive) {
      const taxableLine = Math.max(0, rawUnitPrice * quantity - rawLineCouponShare);
      edgTaxOnNet = round2(edgTaxOnNet + (taxableLine * taxRate) / 100);
    }

    orderSkus.push({
      productSku,
      quantity,
      taxRate,
      basePrice: outputBasePrice,
      mrp,
      discount: perUnitDiscount,
    });

    submittedItems.push({
      productId: String(item?.productId || ""),
      ...(item?.variantId ? { variantId: String(item.variantId) } : {}),
      productSku,
      storeSku,
      brand: String(product?.brand || brandDoc?.name || "").trim() || undefined,
      name: String(item?.name || product?.name || productSku),
      quantity,
      cancelledQty: 0,
      returnedQty: 0,
      unitPrice: round2(rawUnitPrice),
      basePrice: outputBasePrice,
      mrp,
      taxRate,
      discount: perUnitDiscount,
    });
  }

  const edgNetAfterCoupon = round2(Math.max(0, edgGrossSubtotal - edgCouponShare));
  const rawOrderShipping = isReplacementOrder ? 0 : round2(Math.max(0, Number(pricing?.shipping || 0)));
  const rawOrderCodFee = isReplacementOrder ? 0 : round2(Math.max(0, Number(pricing?.codHandlingFee || 0)));

  // Client confirmed all Rynox & Cramster products have free shipping — always send 0 to Edgistify.
  // COD handling fee stays with Store4Riders on mixed orders (Option A: Store4Riders-first).
  const edgShippingAmount = 0;
  const edgOtherCharges = isPureEdgistify ? rawOrderCodFee : 0;

  const orderTotal = isReplacementOrder
    ? 0
    : round2(Math.max(0, Number(pricing?.total ?? edgNetAfterCoupon + rawOrderShipping + rawOrderCodFee)));

  const edgPayableTotal = isReplacementOrder
    ? 0
    : isPureEdgistify && !onlyItems
      ? orderTotal
      : round2(edgNetAfterCoupon + (isStoreInclusive ? 0 : edgTaxOnNet) + edgShippingAmount + edgOtherCharges);

  const internalPayableTotal = isReplacementOrder || isPureEdgistify
    ? 0
    : round2(Math.max(0, orderTotal - edgPayableTotal));

  const isCod = !isReplacementOrder && String(order?.paymentMethod || "").trim().toLowerCase() === "cod";
  const onlineAdvance = isCod ? round2(Math.max(0, Number(pricing?.codPartialPaymentAmount || 0))) : 0;
  const totalCodDue = isCod
    ? round2(
        Math.max(
          0,
          pricing?.codAmountToCollect !== undefined
            ? Number(pricing.codAmountToCollect)
            : orderTotal - onlineAdvance
        )
      )
    : 0;

  let codSentToEdgistify = 0;
  let internalCodAmount = 0;
  let onlineAllocatedToEdgistify = 0;
  let paymentMode = isReplacementOrder ? "FOC" : mapPaymentModeToEdgistify(order?.paymentMethod);
  let paymentStatus = isReplacementOrder ? "Paid" : "Paid";

  if (isReplacementOrder) {
    paymentMode = "FOC";
    paymentStatus = "Paid";
  } else if (!isCod) {
    codSentToEdgistify = 0;
    internalCodAmount = 0;
    onlineAllocatedToEdgistify = edgPayableTotal;
    paymentStatus = "Paid";
  } else if (isPureEdgistify) {
    codSentToEdgistify = totalCodDue;
    internalCodAmount = 0;
    onlineAllocatedToEdgistify = round2(Math.max(0, edgPayableTotal - codSentToEdgistify));
    paymentStatus = onlineAdvance > 0 ? "Partially Paid" : "Pending";
  } else {
    // Mixed COD / Partial COD — Option A (Store4Riders-first):
    // Deduct online advance from Store4Riders parcel first so Edgistify collects full Rynox/Cramster share.
    const advanceAppliedToOwn = Math.min(internalPayableTotal, onlineAdvance);
    internalCodAmount = round2(Math.max(0, internalPayableTotal - advanceAppliedToOwn));
    codSentToEdgistify = round2(Math.max(0, totalCodDue - internalCodAmount));
    onlineAllocatedToEdgistify = round2(Math.max(0, edgPayableTotal - codSentToEdgistify));
    paymentStatus = onlineAdvance > 0 ? "Partially Paid" : "Pending";
  }

  const orderDateObj = order?.createdAt ? new Date(order.createdAt) : new Date();
  const orderDateIso = Number.isNaN(orderDateObj.getTime())
    ? new Date().toISOString()
    : orderDateObj.toISOString();

  const payload: EdgistifyCreateOrderPayload = {
    orderId,
    nonIntegratedMarketplace: config.marketplaceName,
    marketplaceOrder: true,
    paymentMode,
    paymentStatus,
    slaInHr: config.slaHours,
    orderClassification: "B2C",
    customerName,
    customerMobile,
    ...(customerEmail ? { customerEmail } : {}),
    orderDate: orderDateIso,
    ...buildAddressFields("shipping", shippingAddr),
    ...buildAddressFields("billing", billingAddr),
    orderSkus,
    shippingAmount: edgShippingAmount,
    otherCharges: edgOtherCharges,
    additionalDiscount: edgAdditionalDiscount,
    CODAmount: codSentToEdgistify,
  };

  const settlement: IEdgistifySettlementSnapshot = {
    edgGrossSubtotal,
    edgCouponShare,
    edgAdditionalDiscount,
    edgShippingAmount,
    edgOtherCharges,
    edgPayableTotal,
    onlineAllocatedToEdgistify,
    codSentToEdgistify,
    internalPayableTotal,
    internalCodAmount,
    totalCodDue,
    gstBasis: outputInclusive ? "inclusive" : "exclusive",
  };

  return {
    mode: isPureEdgistify ? "edgistify" : "mixed",
    payload,
    submittedItems,
    settlement,
  };
}

export interface RequestedLineAction {
  sku?: string;
  productSku?: string;
  productId?: string;
  variantId?: string;
  quantity?: number;
  reason?: string;
}

function findMatchingSubmittedItem(
  submittedItems: IEdgistifySubmittedItem[],
  req: RequestedLineAction
): IEdgistifySubmittedItem | undefined {
  const reqProdSku = String(req.productSku || "").trim().toLowerCase();
  const reqSku = String(req.sku || "").trim().toLowerCase();
  const reqProdId = String(req.productId || "").trim().toLowerCase();
  const reqVarId = String(req.variantId || "").trim().toLowerCase();

  return submittedItems.find((item) => {
    if (reqProdSku && item.productSku.toLowerCase() === reqProdSku) return true;
    if (reqSku && (item.productSku.toLowerCase() === reqSku || item.storeSku.toLowerCase() === reqSku)) {
      return true;
    }
    if (reqProdId && reqVarId) {
      return (
        item.productId.toLowerCase() === reqProdId &&
        String(item.variantId || "").toLowerCase() === reqVarId
      );
    }
    if (reqProdId && !reqVarId) {
      return item.productId.toLowerCase() === reqProdId;
    }
    return false;
  });
}

export function buildCancelOrderPayload(
  externalOrderId: string,
  submittedItems: IEdgistifySubmittedItem[],
  requestedLines: RequestedLineAction[] | undefined,
  defaultReason: string
): {
  payload: EdgistifyCancelOrderPayload;
  deltas: Array<{ productSku: string; quantity: number }>;
} {
  const orderId = sanitizeEdgistifyOrderId(externalOrderId);
  const cleanDefaultReason = String(defaultReason || "").trim();

  const sourceLines: RequestedLineAction[] =
    Array.isArray(requestedLines) && requestedLines.length > 0
      ? requestedLines
      : submittedItems
          .map((item) => ({
            productSku: item.productSku,
            quantity: Math.max(0, item.quantity - item.cancelledQty - item.returnedQty),
            reason: cleanDefaultReason,
          }))
          .filter((l) => l.quantity > 0);

  if (sourceLines.length === 0) {
    throw new ValidationError("No cancellable Edgistify line items remain on this order");
  }

  const aggregated = new Map<string, { qty: number; reason: string; maxRemaining: number }>();
  for (const line of sourceLines) {
    const matched = findMatchingSubmittedItem(submittedItems, line);
    if (!matched) {
      throw new ValidationError(
        `SKU "${line.productSku || line.sku || line.productId}" is not present in the Edgistify order snapshot`
      );
    }
    const remaining = Math.max(0, matched.quantity - matched.cancelledQty - matched.returnedQty);
    const qty = line.quantity !== undefined ? Math.floor(Number(line.quantity)) : remaining;
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new ValidationError(`Cancel quantity for SKU "${matched.productSku}" must be a positive integer`);
    }
    const reason = String(line.reason || cleanDefaultReason).trim();
    if (!reason) {
      throw new ValidationError(`Cancellation reason is required for SKU "${matched.productSku}"`);
    }
    const prev = aggregated.get(matched.productSku);
    const nextQty = (prev?.qty || 0) + qty;
    if (nextQty > remaining) {
      throw new ValidationError(
        `Cannot cancel ${nextQty} unit(s) of "${matched.productSku}" — only ${remaining} remaining on Edgistify order`
      );
    }
    aggregated.set(matched.productSku, { qty: nextQty, reason, maxRemaining: remaining });
  }

  const cancelledSkus: EdgistifyCancelOrderPayload["cancelledSkus"] = [];
  const deltas: Array<{ productSku: string; quantity: number }> = [];
  for (const [productSku, info] of aggregated.entries()) {
    cancelledSkus.push({
      productSku,
      cancelledQuantity: info.qty,
      cancelledReason: info.reason,
    });
    deltas.push({ productSku, quantity: info.qty });
  }

  return { payload: { orderId, cancelledSkus }, deltas };
}

export function buildReturnOrderPayload(
  externalOrderId: string,
  submittedItems: IEdgistifySubmittedItem[],
  requestedLines: RequestedLineAction[] | undefined,
  defaultReason: string
): {
  payload: EdgistifyReturnOrderPayload;
  deltas: Array<{ productSku: string; quantity: number }>;
} {
  const orderId = sanitizeEdgistifyOrderId(externalOrderId);
  const cleanDefaultReason = String(defaultReason || "").trim();

  const sourceLines: RequestedLineAction[] =
    Array.isArray(requestedLines) && requestedLines.length > 0
      ? requestedLines
      : submittedItems
          .map((item) => ({
            productSku: item.productSku,
            quantity: Math.max(0, item.quantity - item.cancelledQty - item.returnedQty),
            reason: cleanDefaultReason,
          }))
          .filter((l) => l.quantity > 0);

  if (sourceLines.length === 0) {
    throw new ValidationError("No returnable Edgistify line items remain on this order");
  }

  const aggregated = new Map<string, { qty: number; reason: string }>();
  for (const line of sourceLines) {
    const matched = findMatchingSubmittedItem(submittedItems, line);
    if (!matched) {
      throw new ValidationError(
        `SKU "${line.productSku || line.sku || line.productId}" is not present in the Edgistify order snapshot`
      );
    }
    const remaining = Math.max(0, matched.quantity - matched.cancelledQty - matched.returnedQty);
    const qty = line.quantity !== undefined ? Math.floor(Number(line.quantity)) : remaining;
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new ValidationError(`Return quantity for SKU "${matched.productSku}" must be a positive integer`);
    }
    const reason = String(line.reason || cleanDefaultReason).trim();
    if (!reason) {
      throw new ValidationError(`Return reason is required for SKU "${matched.productSku}"`);
    }
    const prev = aggregated.get(matched.productSku);
    const nextQty = (prev?.qty || 0) + qty;
    if (nextQty > remaining) {
      throw new ValidationError(
        `Cannot return ${nextQty} unit(s) of "${matched.productSku}" — only ${remaining} remaining on Edgistify order`
      );
    }
    aggregated.set(matched.productSku, { qty: nextQty, reason });
  }

  const returnSkus: EdgistifyReturnOrderPayload["returnSkus"] = [];
  const deltas: Array<{ productSku: string; quantity: number }> = [];
  for (const [productSku, info] of aggregated.entries()) {
    returnSkus.push({
      productSku,
      quantity: info.qty,
      returnReason: info.reason,
    });
    deltas.push({ productSku, quantity: info.qty });
  }

  return { payload: { orderId, returnSkus }, deltas };
}

export function computePostActionSyncStatus(
  submittedItems: IEdgistifySubmittedItem[]
): "synced" | "partially_cancelled" | "cancelled" | "partially_returned" | "returned" {
  const totalOrdered = submittedItems.reduce((s, i) => s + i.quantity, 0);
  const totalCancelled = submittedItems.reduce((s, i) => s + i.cancelledQty, 0);
  const totalReturned = submittedItems.reduce((s, i) => s + i.returnedQty, 0);

  if (totalCancelled === 0 && totalReturned === 0) return "synced";
  if (totalCancelled >= totalOrdered) return "cancelled";
  if (totalReturned >= totalOrdered) return "returned";
  if (totalReturned > 0 && totalCancelled + totalReturned >= totalOrdered) return "returned";
  if (totalReturned > 0) return "partially_returned";
  return "partially_cancelled";
}

export function isOrderAlreadyExistsMessage(message: string | undefined | null): boolean {
  return String(message || "").toLowerCase().includes("order already exists");
}

import { NextRequest } from "next/server";
import {
  createOrderSchema,
  verifyPaymentSchema,
  adminHandleCancelRequestSchema,
  adminHandleReturnSchema,
  exchangePickupSchema,
  exchangeQcSchema,
  exchangeFeeStatusSchema,
  exchangeFeePaySchema,
  exchangeDispatchSchema,
  exchangeRequestItemSchema,
  adminEditOrderItemsSchema,
} from "@store4riders/shared-validation";
import { extractUserFromAuth, extractAdminFromAuth } from "../../core/middlewares/auth";
import { ValidationError } from "../../core/errors/AppError";

/**
 * OrderValidator
 * 
 * Handles extracting JSON payloads from incoming order requests
 * and strictly validating them against Zod schemas.
 */
export class OrderValidator {
  
  /**
   * Validates the payload for creating a new order.
   * 
   * @param {NextRequest} req - The incoming HTTP request.
   * @returns {Promise<{userId: string, data: any}>} The user ID and validated order data.
   */
  static async validateCreate(req: NextRequest) {
    let userId: string | undefined = undefined;
    try {
      userId = extractUserFromAuth(req);
    } catch (e) {
      // Allow guest users without tokens
    }
    const body = await req.json();
    const data = createOrderSchema.parse(body);
    return { userId, data };
  }

  /**
   * Validates the payload for verifying a gateway payment.
   * 
   * @param {NextRequest} req - The incoming HTTP request.
   * @returns {Promise<{userId: string, data: any}>} The user ID and validated payment data.
   */
  static async validateVerify(req: NextRequest) {
    let userId: string | undefined = undefined;
    try {
      userId = extractUserFromAuth(req);
    } catch {
      // Allow guest users without tokens (verified via guestOrderToken)
    }
    const body = await req.json();
    const guestToken =
      (typeof body?.guestToken === "string" && body.guestToken.trim()) ||
      req.headers.get("x-guest-order-token") ||
      undefined;
    const data = verifyPaymentSchema.parse(body);
    return { userId, data, ...(guestToken ? { guestToken } : {}) };
  }

  /**
   * Validates the payload or query parameters for payment reconciliation sync.
   *
   * @param {NextRequest} req - The incoming HTTP request.
   * @returns {Promise<{userId: string | undefined, orderId: string, guestToken?: string}>} The optional user ID and order reference.
   */
  static async validateSyncPayment(req: NextRequest) {
    const { z } = require("zod");
    let userId: string | undefined = undefined;
    try {
      userId = extractUserFromAuth(req);
    } catch {
      // Allow guest checkout reconciliation using order reference + guestOrderToken
    }
    const body = await req.json().catch(() => ({}));
    const rawOrderId = body?.orderId || req.nextUrl?.searchParams?.get("orderId") || "";
    const rawGuestToken =
      (typeof body?.guestToken === "string" && body.guestToken.trim()) ||
      req.nextUrl?.searchParams?.get("guestToken") ||
      req.headers.get("x-guest-order-token") ||
      undefined;
    const parsed = z.object({
      orderId: z.string().trim().min(1, "Order ID or Order Number is required").max(100),
    }).parse({ orderId: rawOrderId });
    return { userId, orderId: parsed.orderId, ...(rawGuestToken ? { guestToken: rawGuestToken } : {}) };
  }

  /**
   * Validates query parameters for read-only retry checkout order summary lookup.
   * Allows guest & logged-in WebViews via signed retryToken/guestToken or authenticated ownership.
   */
  static validateRetrySummary(req: NextRequest) {
    const { z } = require("zod");
    let userId: string | undefined = undefined;
    try {
      userId = extractUserFromAuth(req);
    } catch {
      // Allow unauthenticated retry links authenticated by signed retryToken or guestToken
    }
    const rawOrderId = req.nextUrl?.searchParams?.get("orderId") || "";
    const rawRetryToken =
      req.nextUrl?.searchParams?.get("retryToken") ||
      req.headers.get("x-order-retry-token") ||
      undefined;
    const rawGuestToken =
      req.nextUrl?.searchParams?.get("guestToken") ||
      req.headers.get("x-guest-order-token") ||
      undefined;
    const parsed = z
      .object({
        orderId: z.string().trim().min(1, "Order ID or Order Number is required").max(100),
      })
      .parse({ orderId: rawOrderId });
    return {
      userId,
      orderId: parsed.orderId,
      ...(rawRetryToken?.trim() ? { retryToken: rawRetryToken.trim() } : {}),
      ...(rawGuestToken?.trim() ? { guestToken: rawGuestToken.trim() } : {}),
    };
  }

  /**
   * Extracts the authenticated user's ID.
   * 
   * @param {NextRequest} req - The incoming HTTP request.
   * @returns {string} The authenticated user's ID.
   */
  static extractUserId(req: NextRequest) {
    return extractUserFromAuth(req);
  }

  /**
   * Extracts an authenticated Admin Portal user's ID.
   */
  static extractAdminId(req: NextRequest) {
    return extractAdminFromAuth(req);
  }

  static async validateAdminUpdateStatus(req: NextRequest) {
    const { z } = require("zod");
    const schema = z.object({
      status: z.enum([
        "pending_payment", "confirmed", "processing", "packed", "shipped", 
        "delivered", "cancelled", "failed", "refunded", 
        "return_requested", "return_approved", "return_picked", "returned"
      ])
    });
    const body = await req.json();
    return schema.parse(body);
  }

  static async validateAdminAddNote(req: NextRequest) {
    const { z } = require("zod");
    const schema = z.object({
      text: z.string().min(1, "Note text is required").max(1000)
    });
    const body = await req.json();
    return schema.parse(body);
  }

  static validateAdminGetQuery(req: NextRequest) {
    const { z } = require("zod");
    const searchParams = req.nextUrl.searchParams;
    const schema = z.object({
      page: z.coerce.number().min(1).default(1),
      limit: z.coerce.number().min(1).max(100).default(20),
      status: z.string().optional(),
      paymentMethod: z.string().optional(),
      search: z.string().optional(),
      userId: z.string().optional(),
    });
    
    return schema.parse({
      page: searchParams.get("page") || undefined,
      limit: searchParams.get("limit") || undefined,
      status: searchParams.get("status") || undefined,
      paymentMethod: searchParams.get("paymentMethod") || undefined,
      search: searchParams.get("search") || undefined,
      userId: searchParams.get("userId") || undefined,
    });
  }

  static validateSuggestQuery(req: NextRequest) {
    const { z } = require("zod");
    const q = req.nextUrl.searchParams.get("q") || "";
    return z.object({
      q: z.string().default(""),
    }).parse({ q });
  }

  static validateAdminExportSalesCsvQuery(req: NextRequest) {
    const { z } = require("zod");
    const searchParams = req.nextUrl.searchParams;
    const schema = z.object({
      fromDate: z.string().max(30).optional(),
      toDate: z.string().max(30).optional(),
      status: z.enum(["delivered", "active_sales", "all_placed"]).default("delivered"),
      paymentMethod: z.enum(["prepaid", "cod"]).optional(),
      format: z.enum(["xlsx", "csv"]).default("xlsx"),
    });

    return schema.parse({
      fromDate: searchParams.get("fromDate") || undefined,
      toDate: searchParams.get("toDate") || undefined,
      status: searchParams.get("status") || "delivered",
      paymentMethod: searchParams.get("paymentMethod") || undefined,
      format: searchParams.get("format") || "xlsx",
    });
  }

  static validateAdminExportCancelledFailedCsvQuery(req: NextRequest) {
    const { z } = require("zod");
    const searchParams = req.nextUrl.searchParams;
    const schema = z.object({
      status: z.enum(["cancelled", "failed", "both"]).default("both"),
      fromDate: z.string().max(30).optional(),
      toDate: z.string().max(30).optional(),
      paymentMethod: z.enum(["prepaid", "cod"]).optional(),
      search: z.string().max(120).optional(),
    });

    return schema.parse({
      status: searchParams.get("status") || "both",
      fromDate: searchParams.get("fromDate") || undefined,
      toDate: searchParams.get("toDate") || undefined,
      paymentMethod: searchParams.get("paymentMethod") || undefined,
      search: searchParams.get("search") || undefined,
    });
  }

  static validateAdminRefundsQuery(req: NextRequest) {
    const { z } = require("zod");
    const searchParams = req.nextUrl.searchParams;
    const raw = {
      page: searchParams.get("page") ? Number(searchParams.get("page")) : 1,
      limit: searchParams.get("limit") ? Number(searchParams.get("limit")) : 20,
      search: searchParams.get("search") || undefined,
      gateway: searchParams.get("gateway") || undefined,
      status: searchParams.get("status") || undefined,
    };
    const schema = z.object({
      page: z.number().int().min(1).default(1),
      limit: z.number().int().min(1).max(100).default(20),
      search: z.string().trim().max(120).optional(),
      gateway: z.string().trim().max(40).optional(),
      status: z.string().trim().max(40).optional(),
    });
    return schema.parse(raw);
  }

  static async validateRequestReturn(req: NextRequest) {
    const { z } = require("zod");
    const schema = z.object({
      reason: z
        .string()
        .trim()
        .min(5, "Reason must be at least 5 characters")
        .max(1000, "Reason cannot exceed 1000 characters"),
      images: z.array(z.string().url("Invalid image URL")).max(5).optional(),
      items: z.array(exchangeRequestItemSchema).max(20).optional(),
    });
    const body = await req.json();
    const parsed = schema.parse(body);
    // Sanitize reason to prevent XSS / script injection attacks
    parsed.reason = parsed.reason.replace(/<[^>]*>?/gm, "").replace(/[<>{}$`\\]/g, "").trim();
    if (Array.isArray(parsed.items)) {
      parsed.items = parsed.items.map((item: any) => ({
        ...item,
        ...(item.desiredReplacement
          ? {
              desiredReplacement: String(item.desiredReplacement)
                .replace(/<[^>]*>?/gm, "")
                .replace(/[<>{}$`\\]/g, "")
                .trim(),
            }
          : {}),
      }));
    }
    return parsed;
  }

  static async validateExchangeComplete(req: NextRequest) {
    const { z } = require("zod");
    const schema = z.object({
      exchangeId: z.string().max(100).optional(),
    });
    const body = await req.json().catch(() => ({}));
    return schema.parse(body || {});
  }

  static async validateAdminHandleCancelRequest(req: NextRequest) {
    const body = await req.json().catch(() => ({}));
    const parsed = adminHandleCancelRequestSchema.parse(body || {});
    if (parsed.adminNote) {
      parsed.adminNote = parsed.adminNote.replace(/<[^>]*>?/gm, "").replace(/[<>{}$`\\]/g, "").trim();
    }
    return parsed as { action: "approve" | "reject"; adminNote?: string };
  }

  static async validateAdminHandleReturn(req: NextRequest) {
    const body = await req.json();
    return adminHandleReturnSchema.parse(body);
  }

  static async validateExchangePickup(req: NextRequest) {
    const body = await req.json();
    return exchangePickupSchema.parse(body);
  }

  static async validateExchangeQc(req: NextRequest) {
    const body = await req.json();
    const parsed = exchangeQcSchema.parse(body);
    parsed.qcNotes = parsed.qcNotes.replace(/<[^>]*>?/gm, "").trim();
    return parsed;
  }

  static async validateExchangeFeeStatus(req: NextRequest) {
    const body = await req.json();
    return exchangeFeeStatusSchema.parse(body);
  }

  static async validateExchangeFeePay(req: NextRequest) {
    const body = await req.json();
    return exchangeFeePaySchema.parse(body);
  }

  static async validateExchangeDispatch(req: NextRequest) {
    const body = await req.json();
    return exchangeDispatchSchema.parse(body);
  }

  static async validateAdminRefund(req: NextRequest) {
    const { z } = require("zod");
    const schema = z.object({
      amount: z.coerce.number().positive("Refund amount must be positive").max(10000000).optional(),
      reason: z
        .string()
        .trim()
        .min(3, "Refund reason must be at least 3 characters")
        .max(500, "Refund reason cannot exceed 500 characters"),
      restoreStock: z.boolean().optional(),
    });
    const body = await req.json();
    const parsed = schema.parse(body || {});
    parsed.reason = parsed.reason.replace(/<[^>]*>?/gm, "").replace(/[<>{}$`\\]/g, "").trim();
    if (parsed.reason.length < 3) {
      throw new ValidationError("Refund reason must contain at least 3 valid characters");
    }
    return parsed as { amount?: number; reason: string; restoreStock?: boolean };
  }

  static async validateCustomerCancel(req: NextRequest) {
    const { z } = require("zod");
    const schema = z.object({
      reason: z
        .string()
        .trim()
        .min(3, "Please select or enter a cancellation reason (minimum 3 characters)")
        .max(500, "Cancellation reason cannot exceed 500 characters"),
    });
    const body = await req.json().catch(() => ({}));
    const parsed = schema.parse(body || {});
    parsed.reason = parsed.reason.replace(/<[^>]*>?/gm, "").replace(/[<>{}$`\\]/g, "").trim();
    if (parsed.reason.length < 3) {
      throw new ValidationError("Cancellation reason must contain at least 3 valid characters");
    }
    return parsed as { reason: string };
  }

  static async validateAdminEditItems(req: NextRequest) {
    const body = await req.json();
    const parsed = adminEditOrderItemsSchema.parse(body || {});
    if (parsed.reason) {
      parsed.reason = parsed.reason.replace(/<[^>]*>?/gm, "").replace(/[<>{}$`\\]/g, "").trim();
    }
    return parsed;
  }

  static async validateClientError(req: NextRequest) {
    const { z } = require("zod");
    const schema = z.object({
      step: z.enum(["place_order", "gateway_redirect", "verify_payment", "upi_init", "checkout_error"]),
      paymentMethod: z.string().trim().max(40).optional(),
      orderNumber: z.string().trim().max(80).optional(),
      errorMessage: z.string().trim().min(1).max(300),
      statusCode: z.number().int().min(0).max(599).optional(),
      device: z.enum(["mobile", "desktop", "unknown"]).optional(),
    });
    const body = await req.json().catch(() => ({}));
    const parsed = schema.parse(body || {});
    parsed.errorMessage = parsed.errorMessage.replace(/<[^>]*>?/gm, "").replace(/[<>{}$`\\]/g, "").trim();
    return parsed as {
      step: "place_order" | "gateway_redirect" | "verify_payment" | "upi_init" | "checkout_error";
      paymentMethod?: string;
      orderNumber?: string;
      errorMessage: string;
      statusCode?: number;
      device?: "mobile" | "desktop" | "unknown";
    };
  }

  static async validateEdgistifyCancelOrReturn(req: NextRequest, mode: "cancel" | "return") {
    const { z } = require("zod");
    const lineSchema = z.object({
      sku: z.string().trim().min(1).max(120).optional(),
      productSku: z.string().trim().min(1).max(120).optional(),
      productId: z.string().trim().min(1).max(80).optional(),
      variantId: z.string().trim().min(1).max(120).optional(),
      quantity: z.number().int().min(1).max(999).optional(),
      reason: z.string().trim().min(3).max(500).optional(),
    });
    const schema = z.object({
      reason: z
        .string()
        .trim()
        .min(3, `Please provide a valid ${mode} reason (minimum 3 characters)`)
        .max(500, "Reason cannot exceed 500 characters"),
      lines: z.array(lineSchema).max(100).optional(),
    });
    const body = await req.json().catch(() => ({}));
    const parsed = schema.parse(body || {});
    parsed.reason = parsed.reason.replace(/<[^>]*>?/gm, "").replace(/[<>{}$`\\]/g, "").trim();
    if (parsed.reason.length < 3) {
      throw new ValidationError(`Please provide a valid ${mode} reason (at least 3 characters)`);
    }
    return parsed as {
      reason: string;
      lines?: Array<{
        sku?: string;
        productSku?: string;
        productId?: string;
        variantId?: string;
        quantity?: number;
        reason?: string;
      }>;
    };
  }

  static async validateEdgistifyReplacement(req: NextRequest) {
    const { z } = require("zod");
    const schema = z.object({
      items: z
        .array(
          z.object({
            productId: z.string().trim().min(1).max(80),
            variantId: z.string().trim().min(1).max(120).optional(),
            sku: z.string().trim().min(1).max(120).optional(),
            name: z.string().trim().min(1).max(300).optional(),
            quantity: z.number().int().min(1).max(99),
            unitPrice: z.number().min(0).optional(),
          })
        )
        .min(1, "At least one replacement item is required")
        .max(50),
    });
    const body = await req.json().catch(() => ({}));
    return schema.parse(body || {}) as {
      items: Array<{
        productId: string;
        variantId?: string;
        sku?: string;
        name?: string;
        quantity: number;
        unitPrice?: number;
      }>;
    };
  }

  static async validateEdgistifyInboundOrderStatus(req: NextRequest) {
    const { z } = require("zod");
    const schema = z.object({
      orderId: z.string().trim().min(1, "orderId is required").max(120),
      status: z.string().trim().min(1, "status is required").max(80),
      timestamp: z.union([
        z.string().trim().min(1, "timestamp is required").max(80),
        z.number().finite().positive(),
      ]),
      awb: z.string().trim().max(100).optional(),
      courierName: z.string().trim().max(120).optional(),
      trackingUrl: z
        .string()
        .trim()
        .max(500)
        .refine(
          (val: string) => !val || /^https?:\/\//i.test(val),
          "trackingUrl must start with http:// or https://"
        )
        .optional(),
      remarks: z.string().trim().max(500).optional(),
    });
    const body = await req.json();
    const parsed = schema.parse(body);
    return {
      orderId: parsed.orderId as string,
      status: parsed.status as string,
      timestamp: parsed.timestamp as string | number,
      ...(parsed.awb ? { awb: parsed.awb as string } : {}),
      ...(parsed.courierName ? { courierName: parsed.courierName as string } : {}),
      ...(parsed.trackingUrl ? { trackingUrl: parsed.trackingUrl as string } : {}),
      ...(parsed.remarks
        ? {
            remarks: String(parsed.remarks)
              .replace(/<[^>]*>?/gm, "")
              .trim(),
          }
        : {}),
    };
  }

  static async validateEdgistifyInboundInventory(req: NextRequest) {
    const { z } = require("zod");
    const itemSchema = z.object({
      sku: z.string().trim().min(1, "sku is required").max(120),
      qty: z.number().int("qty must be an integer").min(0, "qty cannot be negative").max(100000),
      rate: z.number().finite().min(0, "rate cannot be negative").max(10_000_000).optional(),
    });
    const batchSchema = z.object({
      items: z.array(itemSchema).min(1, "items must contain at least 1 SKU").max(500),
    });

    const raw = await req.json();
    if (Array.isArray(raw)) {
      return z.array(itemSchema).min(1).max(500).parse(raw) as Array<{
        sku: string;
        qty: number;
        rate?: number;
      }>;
    }
    if (raw && typeof raw === "object" && "items" in raw) {
      return batchSchema.parse(raw).items as Array<{
        sku: string;
        qty: number;
        rate?: number;
      }>;
    }
    return [itemSchema.parse(raw)] as Array<{
      sku: string;
      qty: number;
      rate?: number;
    }>;
  }
}

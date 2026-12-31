import { NextRequest, NextResponse } from "next/server";
/**
 * @file order.route.ts
 * @description Defines API endpoints for Orders and maps them to Controller methods.
 */
import { OrderController } from "./order.controller";
import {
  checkOrderRateLimit,
  checkPaymentSyncRateLimit,
  resolveRateLimitKey,
} from "../../core/middlewares/rateLimiter";
import { getClientIp } from "../../core/utils/clientIp";
import { extractAdminFromAuth } from "../../core/middlewares/auth";

/**
 * @swagger
 * /api/v1/orders/admin:
 *   get:
 *     summary: List all orders (Admin)
 *     tags: [Orders]
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 20 }
 *       - in: query
 *         name: status
 *         schema: { type: string }
 *       - in: query
 *         name: search
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Paginated orders list
 * /api/v1/orders/admin/import-snapmint:
 *   post:
 *     summary: Import successful Snapmint orders from Snapmint portal CSV/XLSX export (Admin)
 *     tags: [Orders]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Orders imported into standard confirmed fulfillment flow
 * /api/v1/orders/edgistify-webhook/order-status:
 *   post:
 *     summary: Inbound webhook for Edgistify to push order status, timestamp, and AWB updates
 *     tags: [Orders]
 *     parameters:
 *       - in: header
 *         name: x-edgistify-api-key
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [orderId, status, timestamp]
 *             properties:
 *               orderId: { type: string }
 *               status: { type: string }
 *               timestamp: { type: string, format: date-time }
 *               awb: { type: string }
 *               courierName: { type: string }
 *               trackingUrl: { type: string }
 *               remarks: { type: string }
 *     responses:
 *       200:
 *         description: Order status and AWB recorded
 *       401:
 *         description: Missing or invalid webhook API key
 *       404:
 *         description: Order not found
 * /api/v1/orders/edgistify-webhook/inventory:
 *   post:
 *     summary: Inbound webhook for Edgistify to push SKU, Qty, and Rate updates (Rynox/Cramster only)
 *     tags: [Orders]
 *     parameters:
 *       - in: header
 *         name: x-edgistify-api-key
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             oneOf:
 *               - type: object
 *                 required: [sku, qty]
 *                 properties:
 *                   sku: { type: string }
 *                   qty: { type: integer }
 *                   rate: { type: number }
 *               - type: object
 *                 required: [items]
 *                 properties:
 *                   items:
 *                     type: array
 *                     items:
 *                       type: object
 *                       required: [sku, qty]
 *                       properties:
 *                         sku: { type: string }
 *                         qty: { type: integer }
 *                         rate: { type: number }
 *     responses:
 *       200:
 *         description: Per-SKU inventory update summary
 *       401:
 *         description: Missing or invalid webhook API key
 * /api/v1/orders/admin/edgistify/settlement-export:
 *   get:
 *     summary: Download Excel (.xlsx) settlement report for Edgistify-fulfilled Rynox/Cramster orders (Admin)
 *     tags: [Orders]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: fromDate
 *         schema: { type: string }
 *       - in: query
 *         name: toDate
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Excel settlement workbook stream
 * /api/v1/orders/admin/{id}/edgistify/push:
 *   post:
 *     summary: Manually push or retry an order's Rynox/Cramster items to Edgistify (Admin)
 *     tags: [Orders]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Push result returned
 * /api/v1/orders/admin/{id}/edgistify/cancel:
 *   post:
 *     summary: Cancel Rynox/Cramster items on Edgistify (partial or full) using submitted SKU snapshot (Admin)
 *     tags: [Orders]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Cancellation accepted by Edgistify
 * /api/v1/orders/admin/{id}/edgistify/return:
 *   post:
 *     summary: Create a return for dispatched/delivered Rynox/Cramster items on Edgistify (Admin)
 *     tags: [Orders]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Return accepted by Edgistify
 * /api/v1/orders/admin/{id}/edgistify/replacement:
 *   post:
 *     summary: Create a unique replacement order (e.g. ORDERID-EX1) on Edgistify (Admin)
 *     tags: [Orders]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       201:
 *         description: Replacement order created on Edgistify
 * /api/v1/orders/admin/{id}/status:
 *   put:
 *     summary: Update order status (Admin)
 *     tags: [Orders]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               status: { type: string }
 *     responses:
 *       200:
 *         description: Order updated
 * /api/v1/orders/admin/{id}/items:
 *   put:
 *     summary: Edit order items, variants/sizes, or quantities during packing (Admin / Logistics)
 *     tags: [Orders]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [items]
 *             properties:
 *               items:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required: [productId, quantity]
 *                   properties:
 *                     productId: { type: string }
 *                     variantId: { type: string }
 *                     quantity: { type: integer, minimum: 1, maximum: 99 }
 *               reason: { type: string }
 *     responses:
 *       200:
 *         description: Order items updated with stock and pricing recalculated
 * /api/v1/orders/admin/{id}/notes:
 *   post:
 *     summary: Add internal note to order (Admin)
 *     tags: [Orders]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               text: { type: string }
 *     responses:
 *       200:
 *         description: Note added
 * /api/v1/orders/admin/{id}/refund:
 *   post:
 *     summary: Initiate a full or partial gateway refund for an order (Admin / Super Admin)
 *     tags: [Orders]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [reason]
 *             properties:
 *               amount: { type: number, description: "Optional partial refund amount in INR; defaults to full remaining balance" }
 *               reason: { type: string }
 *               restoreStock: { type: boolean }
 *     responses:
 *       200:
 *         description: Refund initiated successfully
 * /api/v1/orders/{id}/cancel:
 *   post:
 *     summary: Submit a cancellation request for an order before packing or dispatch (Customer)
 *     tags: [Orders]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [reason]
 *             properties:
 *               reason: { type: string }
 *     responses:
 *       200:
 *         description: Cancellation request submitted for admin review (no auto-cancel, refund, or notification)
 * /api/v1/orders/admin/{id}/cancel-request:
 *   put:
 *     summary: Approve or reject a customer cancellation request (Admin / Order Manager / Customer Care)
 *     tags: [Orders]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [action]
 *             properties:
 *               action: { type: string, enum: [approve, reject] }
 *               adminNote: { type: string }
 *     responses:
 *       200:
 *         description: Cancellation request approved (order cancelled, refund remains manual) or rejected
 * /api/v1/orders/{id}/return:
 *   post:
 *     summary: Submit an exchange request for a delivered order (Customer)
 *     tags: [Orders]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [reason]
 *             properties:
 *               reason: { type: string }
 *               images: { type: array, items: { type: string } }
 *               items:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required: [productId]
 *                   properties:
 *                     orderItemId: { type: string }
 *                     productId: { type: string }
 *                     variantId: { type: string }
 *                     sku: { type: string }
 *                     name: { type: string }
 *                     quantity: { type: integer }
 *                     desiredReplacement: { type: string }
 *     responses:
 *       200:
 *         description: Exchange request submitted
 * /api/v1/orders/admin/{id}/return:
 *   put:
 *     summary: Approve or reject an exchange request with optional Shiprocket/Delhivery/Xpressbees/Manual reverse pickup (Admin)
 *     tags: [Orders]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [action]
 *             properties:
 *               exchangeId: { type: string }
 *               action: { type: string, enum: [approve, reject] }
 *               adminNote: { type: string }
 *               shippingFee: { type: number }
 *               triggerCourier: { type: string, enum: [none, shiprocket, delhivery, xpressbees, manual] }
 *               warehouseId: { type: string }
 *               reverseCourier: { type: string }
 *               reverseAwb: { type: string }
 *               reverseTrackingUrl: { type: string }
 *     responses:
 *       200:
 *         description: Exchange approval or rejection processed
 * /api/v1/orders/admin/{id}/exchange/pickup:
 *   put:
 *     summary: Schedule or update reverse pickup for exchange via Shiprocket, Delhivery, Xpressbees, or Manual AWB (Admin)
 *     tags: [Orders]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [action]
 *             properties:
 *               exchangeId: { type: string }
 *               action: { type: string, enum: [schedule_reverse, mark_picked_up, update_tracking] }
 *               provider: { type: string, enum: [shiprocket, delhivery, xpressbees, manual] }
 *               warehouseId: { type: string }
 *               reverseCourier: { type: string }
 *               reverseAwb: { type: string }
 *               reverseTrackingUrl: { type: string }
 *     responses:
 *       200:
 *         description: Reverse pickup updated
 * /api/v1/orders/admin/{id}/exchange/qc:
 *   post:
 *     summary: Submit warehouse QC inspection result and select Online Pay vs COD shipping fee mode (Admin)
 *     tags: [Orders]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [result, tagsIntact, unusedCondition, packagingIntact, qcNotes]
 *             properties:
 *               exchangeId: { type: string }
 *               result: { type: string, enum: [passed, failed] }
 *               tagsIntact: { type: boolean }
 *               unusedCondition: { type: boolean }
 *               packagingIntact: { type: boolean }
 *               qcNotes: { type: string }
 *               shippingFee: { type: number }
 *               feeCollectionMode: { type: string, enum: [online, cod, waived] }
 *     responses:
 *       200:
 *         description: QC result recorded
 * /api/v1/orders/admin/{id}/exchange/fee:
 *   put:
 *     summary: Switch fee mode to Online Pay (PayU/UPI), Mark Paid Manually, COD on Replacement, or Waive (Admin)
 *     tags: [Orders]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [settlementMode]
 *             properties:
 *               exchangeId: { type: string }
 *               settlementMode: { type: string, enum: [online_pending, paid_manual, cod_on_replacement, waived] }
 *               paymentRef: { type: string }
 *               shippingFee: { type: number }
 *               note: { type: string }
 *     responses:
 *       200:
 *         description: Exchange shipping fee mode updated
 * /api/v1/orders/admin/{id}/exchange/dispatch:
 *   post:
 *     summary: Dispatch replacement product for exchange via Shiprocket, Delhivery, Xpressbees, or Manual (Admin)
 *     tags: [Orders]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [provider]
 *             properties:
 *               exchangeId: { type: string }
 *               provider: { type: string, enum: [shiprocket, delhivery, xpressbees, manual] }
 *               warehouseId: { type: string }
 *               courierName: { type: string }
 *               awb: { type: string }
 *               trackingUrl: { type: string }
 *               replacementVariant: { type: string }
 *               autoAssignAwb: { type: boolean }
 *     responses:
 *       200:
 *         description: Replacement dispatched
 * /api/v1/orders/admin/{id}/exchange/complete:
 *   put:
 *     summary: Mark exchange as completed upon replacement delivery (Admin)
 *     tags: [Orders]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Exchange completed
 * /api/v1/orders/sync-payment:
 *   post:
 *     summary: Reconcile and sync live payment status with the gateway (rate-limited)
 *     tags: [Orders]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [orderId]
 *             properties:
 *               orderId: { type: string }
 *     responses:
 *       200:
 *         description: Live payment status checked and reconciled if captured
 * /api/v1/orders/webhook/{gateway}/s2s:
 *   post:
 *     summary: Dedicated Server-to-Server (S2S) payment, refund, and dispute webhook with optional gateway IP allowlist
 *     tags: [Orders]
 *     parameters:
 *       - in: path
 *         name: gateway
 *         required: true
 *         schema: { type: string, enum: [payu, ccavenue, snapmint] }
 *     responses:
 *       200:
 *         description: S2S webhook processed cleanly
 *       403:
 *         description: Unauthorized source IP when allowlist configured
 * /api/v1/orders/{id}/exchange/fee-pay:
 *   post:
 *     summary: Initialize online payment session (PayU/CCAvenue/UPI) for exchange 2-way shipping fee (Customer)
 *     tags: [Orders]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [paymentMethod]
 *             properties:
 *               exchangeId: { type: string }
 *               paymentMethod: { type: string, enum: [payu, ccavenue, upi] }
 *     responses:
 *       200:
 *         description: Gateway payment payload returned
 *
 * /api/v1/orders/{id}/stream:
 *   get:
 *     summary: Subscribe to instant SSE status & shipment updates for an owned order (Customer)
 *     tags: [Orders]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Server-Sent Events stream emitting order_update events
 *
 * /api/v1/orders/retry-summary:
 *   get:
 *     summary: Fetch non-sensitive retry order summary (items, quantities, pricing, status) for failed/cancelled checkout links without requiring login
 *     tags: [Orders]
 *     parameters:
 *       - in: query
 *         name: orderId
 *         required: true
 *         schema: { type: string }
 *       - in: query
 *         name: retryToken
 *         schema: { type: string }
 *       - in: query
 *         name: guestToken
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Retry order summary (non-PII)
 *       403:
 *         description: Valid retry link or sign-in required
 * /api/v1/orders/client-error:
 *   post:
 *     summary: Record a sanitized customer-side checkout or payment redirect error for Admin diagnostics
 *     tags: [Orders]
 *     responses:
 *       200:
 *         description: Client checkout error recorded
 */
export async function orderRouter(req: NextRequest, routePath: string[]): Promise<NextResponse | null> {
  const method = req.method;
  const pathLen = routePath.length;
  const ip = getClientIp(req);

  if (method === "POST" && pathLen === 0) {
    await checkOrderRateLimit(resolveRateLimitKey(req, ip));
    return await OrderController.create(req);
  }

  if ((method === "POST" || method === "GET") && routePath[0] === "webhook") {
    return await OrderController.webhook(req, routePath);
  }

  if (method === "POST" && pathLen === 2 && routePath[0] === "edgistify-webhook") {
    if (routePath[1] === "order-status") {
      return await OrderController.edgistifyInboundOrderStatusWebhook(req);
    }
    if (routePath[1] === "inventory") {
      return await OrderController.edgistifyInboundInventoryWebhook(req);
    }
  }

  if (method === "POST" && pathLen === 1 && routePath[0] === "sync-payment") {
    await checkPaymentSyncRateLimit(resolveRateLimitKey(req, ip));
    return await OrderController.syncPaymentStatus(req);
  }

  if (method === "POST" && pathLen === 1 && (routePath[0] === "verify" || routePath[0] === "verify-payment")) {
    await checkPaymentSyncRateLimit(resolveRateLimitKey(req, ip));
    return await OrderController.verify(req);
  }

  if (method === "GET" && pathLen === 1 && routePath[0] === "retry-summary") {
    await checkPaymentSyncRateLimit(resolveRateLimitKey(req, ip));
    return await OrderController.retrySummary(req);
  }

  if (method === "POST" && pathLen === 1 && routePath[0] === "client-error") {
    await checkPaymentSyncRateLimit(resolveRateLimitKey(req, ip));
    return await OrderController.reportClientError(req);
  }

  if (method === "GET" && pathLen === 1 && routePath[0] === "me") {
    return await OrderController.myOrders(req);
  }

  // Enforce Admin Portal scope on all /orders/admin* routes
  if (pathLen > 0 && routePath[0] === "admin") {
    extractAdminFromAuth(req);
  }

  if (method === "GET" && pathLen === 1 && routePath[0] === "admin") {
    return await OrderController.adminGetAll(req);
  }

  if (method === "GET" && pathLen === 2 && routePath[0] === "admin" && routePath[1] === "counts") {
    return await OrderController.adminGetCounts(req);
  }

  /**
   * @swagger
   * /api/v1/orders/admin/refunds:
   *   get:
   *     summary: Get paginated refund history logs (Admin/Super Admin only)
   *     tags: [Orders]
   *     parameters:
   *       - in: query
   *         name: page
   *         schema: { type: integer, default: 1 }
   *       - in: query
   *         name: limit
   *         schema: { type: integer, default: 20 }
   *       - in: query
   *         name: search
   *         schema: { type: string }
   *       - in: query
   *         name: gateway
   *         schema: { type: string }
   *       - in: query
   *         name: status
   *         schema: { type: string }
   *     responses:
   *       200:
   *         description: Paginated refund ledger entries
   *       403:
   *         description: Admin access required
   */
  if (method === "GET" && pathLen === 2 && routePath[0] === "admin" && routePath[1] === "refunds") {
    return await OrderController.adminGetRefunds(req);
  }

  if (method === "GET" && pathLen === 2 && routePath[0] === "admin" && routePath[1] === "suggest") {
    return await OrderController.adminSuggest(req);
  }

  if (method === "GET" && pathLen === 2 && routePath[0] === "admin" && routePath[1] === "export-sales-csv") {
    return await OrderController.adminExportSalesCsv(req);
  }

  /**
   * @swagger
   * /api/v1/orders/admin/export-cancelled-failed-csv:
   *   get:
   *     summary: Export Cancelled and/or Failed payment orders as CSV (Admin / Support)
   *     tags: [Admin Orders]
   *     parameters:
   *       - in: query
   *         name: status
   *         schema: { type: string, enum: [cancelled, failed, both], default: both }
   *       - in: query
   *         name: fromDate
   *         schema: { type: string }
   *       - in: query
   *         name: toDate
   *         schema: { type: string }
   *       - in: query
   *         name: paymentMethod
   *         schema: { type: string, enum: [prepaid, cod] }
   *       - in: query
   *         name: search
   *         schema: { type: string }
   *     responses:
   *       200:
   *         description: Streaming UTF-8 CSV file download
   *       403:
   *         description: Staff access required
   */
  if (method === "GET" && pathLen === 2 && routePath[0] === "admin" && routePath[1] === "export-cancelled-failed-csv") {
    return await OrderController.adminExportCancelledFailedCsv(req);
  }

  if (method === "POST" && pathLen === 2 && routePath[0] === "admin" && routePath[1] === "import-snapmint") {
    return await OrderController.adminImportSnapmint(req);
  }

  if (
    method === "GET" &&
    pathLen === 3 &&
    routePath[0] === "admin" &&
    routePath[1] === "edgistify" &&
    routePath[2] === "settlement-export"
  ) {
    return await OrderController.adminEdgistifySettlementExport(req);
  }

  if (method === "POST" && pathLen === 4 && routePath[0] === "admin" && routePath[2] === "edgistify") {
    const orderId = routePath[1];
    const action = routePath[3];
    if (action === "push") {
      return await OrderController.adminEdgistifyPush(req, orderId);
    }
    if (action === "cancel") {
      return await OrderController.adminEdgistifyCancel(req, orderId);
    }
    if (action === "return") {
      return await OrderController.adminEdgistifyReturn(req, orderId);
    }
    if (action === "replacement") {
      return await OrderController.adminEdgistifyReplacement(req, orderId);
    }
  }

  if (method === "GET" && pathLen === 2 && routePath[0] === "admin") {
    return await OrderController.adminGetById(req, routePath[1]);
  }

  if (method === "PUT" && pathLen === 3 && routePath[0] === "admin" && routePath[2] === "status") {
    return await OrderController.adminUpdateStatus(req, routePath[1]);
  }

  if (method === "PUT" && pathLen === 3 && routePath[0] === "admin" && routePath[2] === "items") {
    return await OrderController.adminEditItems(req, routePath[1]);
  }

  if (method === "DELETE" && pathLen === 2 && routePath[0] === "admin") {
    return await OrderController.adminDeleteOrder(req, routePath[1]);
  }

  if (method === "POST" && pathLen === 3 && routePath[0] === "admin" && routePath[2] === "notes") {
    return await OrderController.adminAddNote(req, routePath[1]);
  }

  if (method === "POST" && pathLen === 3 && routePath[0] === "admin" && routePath[2] === "whatsapp-confirm") {
    return await OrderController.adminSendWhatsAppConfirm(req, routePath[1]);
  }

  if (method === "POST" && pathLen === 3 && routePath[0] === "admin" && routePath[2] === "whatsapp-invoice") {
    return await OrderController.adminSendInvoiceWhatsApp(req, routePath[1]);
  }

  if (method === "POST" && pathLen === 3 && routePath[0] === "admin" && routePath[2] === "whatsapp-reply") {
    return await OrderController.adminReplyWhatsApp(req, routePath[1]);
  }

  if (method === "POST" && pathLen === 3 && routePath[0] === "admin" && routePath[2] === "refund") {
    return await OrderController.adminRefundOrder(req, routePath[1]);
  }

  if (method === "PUT" && pathLen === 3 && routePath[0] === "admin" && routePath[2] === "cancel-request") {
    return await OrderController.adminHandleCancelRequest(req, routePath[1]);
  }

  if (method === "PUT" && pathLen === 3 && routePath[0] === "admin" && routePath[2] === "return") {
    return await OrderController.adminHandleReturn(req, routePath[1]);
  }

  if (pathLen === 4 && routePath[0] === "admin" && routePath[2] === "exchange") {
    const orderId = routePath[1];
    const action = routePath[3];
    if (method === "PUT" && action === "pickup") {
      return await OrderController.adminExchangePickup(req, orderId);
    }
    if (method === "POST" && action === "qc") {
      return await OrderController.adminSubmitExchangeQc(req, orderId);
    }
    if (method === "PUT" && action === "fee") {
      return await OrderController.adminSettleExchangeFee(req, orderId);
    }
    if (method === "POST" && action === "dispatch") {
      return await OrderController.adminDispatchReplacement(req, orderId);
    }
    if (method === "PUT" && action === "complete") {
      return await OrderController.adminCompleteExchange(req, orderId);
    }
  }

  if (method === "POST" && pathLen === 3 && routePath[0] !== "admin" && routePath[1] === "exchange" && routePath[2] === "fee-pay") {
    return await OrderController.initiateExchangeFeePayment(req, routePath[0]);
  }

  if (method === "POST" && pathLen === 2 && routePath[0] !== "admin" && routePath[1] === "cancel") {
    return await OrderController.cancelOrder(req, routePath[0]);
  }

  if (method === "POST" && pathLen === 2 && routePath[1] === "return") {
    return await OrderController.requestReturn(req, routePath[0]);
  }

  if (method === "POST" && pathLen === 3 && routePath[0] === "admin" && routePath[2] === "resend-invoice-email") {
    return await OrderController.adminResendInvoiceEmail(req, routePath[1]);
  }

  if (method === "PUT" && pathLen === 3 && routePath[0] === "admin" && routePath[2] === "warehouse") {
    return await OrderController.adminAssignWarehouse(req, routePath[1]);
  }

  if (method === "GET" && pathLen === 2 && routePath[0] !== "admin" && routePath[1] === "stream") {
    return await OrderController.orderLiveStream(req, routePath[0]);
  }

  if (method === "GET" && pathLen === 2 && routePath[1] === "invoice") {
    return await OrderController.generateInvoice(req, routePath[0]);
  }

  if (method === "GET" && pathLen === 1 && routePath[0] !== "admin") {
    return await OrderController.getById(req, routePath[0]);
  }

  return null;
}

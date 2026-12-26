# Edgistify B2C Fulfillment Integration — Spec, Analysis & Implementation Plan

> **Status:** PHASE 2 IMPLEMENTED & UNIT-TEST VERIFIED (Staging API live smoke test pending credentials in `backend/.env`)
> **Rule:** Follow `.agents/rules/SAFE_CHANGE_PROTOCOL.md`, `.agents/rules/CODING_STANDARDS.md`, and `.agents/skills/safe-change-guard/SKILL.md`.
> **Environment Rule:** Staging URL ONLY during development & verification (`https://stagingapp.edgistify.com/api_c`). Do NOT call production (`https://app.edgistify.com/api_c`). Never hardcode credentials, tokens, or URLs in source files or commit `.env`.

---

## 1. Business Rule (Locked)

- **Rynox** (`Rynox Gear`, slug `rynox-gear`, aliases `rynox-gears`, `rynox`) and **Cramster** (`Cramster`, slug `cramster`, alias `cramster-by-rynox`) items are **fulfilled and shipped by Edgistify** — NOT by Store4Riders (`Shiprocket` / `Delhivery` / `Xpressbees`).
- **All other brands** (Axor, SMK, Raida, etc.) stay on Store4Riders' **existing** shipping, cancel, return/exchange, and refund flows unchanged.
- **Mixed carts are allowed:** a single order can contain both Edgistify items and Store4Riders items.
- **Single Edgistify seller account (CLIENT CONFIRMED ✅):** both Rynox and Cramster belong to the same company and map to the same Edgistify seller account (`company_id: 436`, `company_name: Rynox Gears` in staging).
- **Free shipping (CLIENT CONFIRMED ✅):** all Rynox and Cramster products have free shipping — `shippingAmount` is always sent as `0` to Edgistify.
- **GST-inclusive pricing (CLIENT CONFIRMED ✅):** item prices (`orderSkus[].basePrice`) and discounts are sent as **full selling price (GST included)** by default (`EDGISTIFY_PRICE_INCLUDES_GST` defaults to `true`).
- **Admin visibility:** all orders remain tracked in Store4Riders Admin with clear fulfillment badges (`Edgistify` / `Store4Riders` / `Mixed`), sync status, error reason, attempt count, manual Push/Cancel/Return actions, event logs, and Settlement Export (CSV/XLSX).
- **Product & status sync note:** the provided Edgistify API guide does **not** include product/inventory sync or inbound order-status webhooks/GET endpoints. Product SKUs must match Edgistify's catalog SKUs (with optional `edgistifySku` override on our product/variant for future mismatches).

---

## 2. Official Edgistify API Spec (Exact Contract)

- **Staging Base URL:** `https://stagingapp.edgistify.com/api_c` (env: `EDGISTIFY_BASE_URL`)
- **Production Base URL (do NOT call yet):** `https://app.edgistify.com/api_c`
- **Credentials:** stored ONLY in `backend/.env` (`EDGISTIFY_USERNAME`, `EDGISTIFY_PASSWORD`). Never log passwords or bearer tokens.

### 2.1 Login API
- `POST {EDGISTIFY_BASE_URL}/users/login`
- Headers: `Content-Type: application/json`
- Body: `{ "username": "<email>", "password": "<password>" }`
- Success (`200`): `{ "success": true, "data": { "token": "<bearer>", "company_id": 436, "company_name": "Rynox Gears", ... } }`
- Failures (`401`): `{ "success": false, "message": "Invalid credentials" | "Invalid Credentials" }`

### 2.2 B2C Order Create Webhook
- `POST {EDGISTIFY_BASE_URL}/clients/orders/create`
- Headers: `Content-Type: application/json`, `Authorization: Bearer {token}`
- Body: **Single JSON object** (not an array, not wrapped in `orders`).
- Only `orderId` is strictly validated server-side; all other Required fields must still be sent accurately.
- **Order-level fields:**
  - `orderId` (string, required, enforced): unique per seller; only `[A-Za-z0-9\-/,_]` (no spaces or other special chars).
  - `nonIntegratedMarketplace` (string, required): auto-onboarded marketplace name (e.g. `"Magento 2.0"` or `"Store4Riders"` — read from `EDGISTIFY_MARKETPLACE_NAME`).
  - `marketplaceOrder` (boolean, required): `true`.
  - `paymentMode` (string, required): exact value from `Online | COD | EDGEPG | PAYUBIZ | Bank Deposit | Prepaid | FOC | Demand Draft | Cheque | Credit | Cashfree Payments | Cashfree | Cash on Delivery (COD) | PayU | manual | Pinelabs`.
  - `paymentStatus` (string, optional): e.g. `"Paid"`, `"Pending"`, `"Partially Paid"`.
  - `slaInHr` (number, required): hours added to `orderDate` (env: `EDGISTIFY_SLA_HOURS`, e.g. `48`).
  - `orderClassification` (string, optional): `"B2C"`.
  - `customerName` (string, required), `customerMobile` (10-digit string, required), `customerEmail` (string, optional).
  - `orderDate` (ISO datetime, optional).
  - `shippingCountry`, `shippingAddressLine1`, `shippingAddressLine2?`, `shippingAddressCity`, `shippingAddressState`, `shippingAddressZipCode`.
  - `billingCountry`, `billingAddressLine1`, `billingAddressLine2?`, `billingAddressCity`, `billingAddressState`, `billingAddressZipCode`.
  - `orderSkus` (array, required, min 1):
    - `productSku` (string, required): exact match to Edgistify catalog SKU.
    - `quantity` (number, required).
    - `taxRate` (number, required): SKU actual GST rate (e.g. `18`).
    - `basePrice` (number, required): SKU base price *(CONFIRM excl. vs incl. GST — see Section 8)*.
    - `mrp` (number, required): SKU actual MRP.
    - `discount` (number, optional): per-unit discount amount, default `0`.
  - `shippingAmount` (number, optional), `otherCharges` (number, optional), `additionalDiscount` (number, optional), `CODAmount` (number, optional).
- **Responses & HTTP status quirks (CRITICAL — always check `json.success === true`):**
  - Success: `201` `{ "success": true, "message": "Order Created Successfully!" }`
  - Bad `orderId`: `400` `"Except ( - / , _ ), Special Characters and spaces are not allowed in orderId!"`
  - Unknown SKU: **`200`** `success: false`, `"Invalid Product - sku ID: <sku>"`
  - Duplicate `orderId`: **`200`** `success: false`, `"Order Already Exists!"` (treat as idempotent success on retry!)
  - Invalid/expired token: `401` `"E_UNAUTHORIZED_ACCESS: Unauthorized access"`

### 2.3 B2C Order Cancel Webhook
- `POST {EDGISTIFY_BASE_URL}/w/clients/orders/cancelOrder` *(note the `/w/` prefix!)*
- Headers: `Content-Type: application/json`, `Authorization: Bearer {token}`
- Body:
  ```json
  {
    "orderId": "S4R-100123",
    "cancelledSkus": [
      { "productSku": "SKU", "cancelledQuantity": 1, "cancelledReason": "Customer requested cancellation" }
    ]
  }
  ```
- **Stage rules (verified on staging):**
  - Cancellable ONLY in: `CREATED`, `IMPORTED`, `PICKLIST_PRINTED`, `INVOICE_PRINTED`, `LABEL_PRINTED`, `LABEL_INVOICE_PRINTED`, `READY_TO_DISPATCH`.
  - **Partial cancel** allowed ONLY in: `CREATED`, `IMPORTED`, `PICKLIST_PRINTED`.
  - **Full remaining cancel only** in: `INVOICE_PRINTED`, `LABEL_PRINTED`, `LABEL_INVOICE_PRINTED`, `READY_TO_DISPATCH`.
  - Rejected outright after picking/batching/manifesting/dispatch/delivery.
  - Multiple cancel calls allowed if cumulative qty <= ordered qty.
  - Inventory automatically reverses to sellable stock at Edgistify.
- **Responses:**
  - Success: `200` `{ "success": true, "message": "Order Cancelled Successfully" }`
  - All business rejections: **`400`** `{ "success": false, "message": "..." }`
    - `"Order cannot be cancelled at <Status> stage."`
    - `"Order can only be fully cancelled at <Status> stage"`
    - `"Quantity - <n> for product '<name>' being cancelled is more than the actual ordered quantity - <n>."`
    - `"Order Already Cancelled!"`
    - `"product being cancelled is not present in original order!"`
    - `"Invalid Order Id!"`
  - Invalid/expired token: `401` `"E_UNAUTHORIZED_ACCESS: Unauthorized access"`

### 2.4 B2C Order Return Webhook
- `POST {EDGISTIFY_BASE_URL}/clients/orders/returnOrder` *(NO `/w/` prefix)*
- Headers: `Content-Type: application/json`, `Authorization: Bearer {token}`
- Body:
  ```json
  {
    "orderId": "S4R-100123",
    "returnSkus": [
      { "productSku": "SKU", "quantity": 1, "returnReason": "Customer did not like the product" }
    ]
  }
  ```
- **Stage rules (verified on staging):**
  - Returnable ONLY in: `DELIVERED`, `PARTIALLY_RETURNED`, `DISPATCHED`, `PARCEL_PICKED_UP`, `IN_TRANSIT`, `HANDOVER_GENERATED`, `OUT_FOR_DELIVERY`, `UNDELIVERED`.
  - Partial & multiple returns supported (cumulative qty <= dispatched qty).
  - Does **NOT** immediately restore sellable stock (Return Created -> Picked -> Received at WH -> QC Done -> Putback Done).
- **Responses:**
  - Success: `200` `{ "success": true, "message": "Return order created successfully" }`
  - Business rejections: **`200`** `success: false` (`"Invalid Order ID"`, `"Order cannot be returned at <Status> stage"`, `"Product being returned is not present in original order!"`, `"Quantity being returned is more than the actual quantity!"`)
  - Validation error: `400` (`"Required validation error on Return Skus.0.return Reason"`)
  - Invalid/expired token: `401` `"E_UNAUTHORIZED_ACCESS: Unauthorized access"`

---

## 3. Audit of Provided Starter Code (`lib/edgistify/client.ts` & `orders.ts`)

| # | Issue / Gap in Starter Code | Severity | Fix in Our Implementation |
|---|---|---|---|
| 1 | **In-memory `cachedToken` only** — lost across serverless/multi-worker restarts and no **in-flight login deduplication** (parallel calls trigger duplicate logins). | High | Reuse Redis cache (`getCache`/`setCache`/`deleteCache`, same pattern as `ShiprocketProvider.ts`) + in-flight Promise lock. |
| 2 | **401 retry does not clear `cachedToken` first** — if login fails transiently or another worker keeps stale token, stale state persists. | Medium | Explicitly evict token from Redis on `401`, re-login once, retry request once (no infinite loop). |
| 3 | **No trailing-slash normalization** on `EDGISTIFY_BASE_URL` — `https://.../api_c/` + `/users/login` creates `//users/login`. | Medium | Strip trailing slashes before appending endpoint path. |
| 4 | **Error classification missing** — starter returns `{ ok: false, status, message }` for all errors; retry worker wouldn't know whether to retry (timeout/5xx) vs stop (`Invalid Product`, `Order cannot be cancelled`, validation 400). | High | Return typed `{ ok, message, status, retryable, code }` so BullMQ only retries transient failures. |
| 5 | **`res.message.includes("Order Already Exists")` crashes if `message` is undefined** and treats empty/non-JSON responses poorly. | Medium | Null-safe check `String(res.message \|\| "").toLowerCase().includes("order already exists")`. |
| 6 | **Hardcoded `EDG_BRANDS = ["rynox", "cramster"]`** fails to match `"Rynox Gear"`, `"Rynox Gears"`, `"Cramster by Rynox"`, or slug variants stored in this DB (`product.brand` / `product.brandId`). | High | Reuse `backend/src/core/utils/brandQuery.ts` + `brands-metadata.ts` aliases + env `EDGISTIFY_BRAND_SLUGS`. |
| 7 | **Mixed-order & Partial COD bug** — starter computes `codAmount` blindly from `edgItems` without deducting `codPartialPaymentAmount` (online advance) or validating `codAmountToCollect` + `shipping` + `codHandlingFee`. On pure Partial COD it would **overcharge the customer**. | **Critical** | Use explicit split calculator honoring `codPartialPaymentAmount`, `codAmountToCollect`, `couponDiscount`, `shipping`, and `codHandlingFee` (Option A Store4Riders-first vs Option B Proportional — confirm in Section 8). |
| 8 | **Assumes `IOrderItem` has `brand`, `mrp`, `discount`** — in this repo `order.model.ts` does NOT store `brand`, `mrp`, or per-unit `discount`. | **Critical** | Batch-lookup products via `$in` on `productId` (`ProductModel` — no N+1) and snapshot resolved `brand`, `productSku`, `mrp`, `basePrice`, `discount`, `taxRate`, and `settlement` into `order.edgistify`. |
| 9 | **`customerMobile` check doesn't guard dummy numbers or missing fields**, and `customerEmail` can be `undefined` (fine, optional), while `billing`/`shipping` lines need `.trim()`. | Low | Reuse strict 10-digit mobile + 6-digit pincode checks (matching `ShiprocketProvider.ts` style without mock fallbacks). |
| 10 | **Missing `slaInHr` env config & marketplace fallback** — starter defaults to `"Magento 2.0"` and `48`; per `CODING_STANDARDS.md`, read from validated `ENV` with zero hardcoded magic fallbacks. | Medium | Add `EDGISTIFY_*` keys to `backend/src/core/config/env.ts`. |
| 11 | **Wrong directory** — starter is written for Next.js `lib/edgistify/`; this repo is a Turborepo monorepo with a separate `backend/` API server (`backend/src/core/...`). | High | Place under `backend/src/core/fulfillment/` following repo DDD & `CODING_STANDARDS.md`. |
| 12 | **No `submittedItems` snapshot or cumulative qty validation** for cancel/return — later CSV SKU rename or repeated partial cancel/return would fail or exceed ordered qty. | High | Persist `submittedItems[]` (`productSku`, `quantity`, `cancelledQty`, `returnedQty`, `unitPrice`, `mrp`, `taxRate`, `discount`) on `order.edgistify`. |
| 13 | **Return reason not validated** — Edgistify returns `400` if `returnReason` is blank. | Medium | Enforce non-empty `returnReason` in Zod validator & mapper. |
| 14 | **Timeout / AbortError** — starter throws raw unhandled `DOMException` on timeout. | Medium | Catch `AbortError`/`TimeoutError`/network errors and return retryable `EdgResult` with sanitized message (never crash checkout). |
| 15 | **Staging-only guardrail missing** — nothing prevents accidentally pointing at production URL during dev/testing. | Medium | Document staging-only env configuration and optional `EDGISTIFY_ENV=staging` safety check if desired. |

---

## 4. Phase 1 Codebase Analysis (Verified From Live Code)

### 4.1 Tech Stack & Architecture
- **Monorepo:** Turborepo + PNPM workspaces (`backend/`, `frontend/`, `packages/shared-types`, `packages/shared-utils`, `packages/shared-validation`).
- **Backend:** Next.js `16.3.5` App Router pure API server (`backend/src/router.ts`, port `4000`).
- **Database:** MongoDB via Mongoose `8.x` (strict 6-file DDD per module: `model`, `repository`, `service`, `controller`, `validator`, `route`).
- **Cache & Queues:** Redis (`ioredis`) + BullMQ `5.x` (`backend/src/worker.ts` currently runs `emailWorker`, `migrationWorker`, `snapmintWebhookWorker`).
- **Existing Reusable Patterns:**
  - Redis token caching: `backend/src/core/shipping/ShiprocketProvider.ts` (lines 27–71).
  - Outbound webhook retry queue: `backend/src/core/queue/snapmint-webhook.queue.ts` + `snapmint-webhook.worker.ts` (exponential backoff `30s -> 60s -> 120s -> 240s -> 480s`, checks active workers before enqueue).
  - Env validation: `backend/src/core/config/env.ts` (Zod schema).
  - Brand alias matching: `backend/src/core/utils/brandQuery.ts` + `backend/src/modules/brand/data/brands-metadata.ts`.
  - Excel/CSV exports: `exceljs` cursor-based export in `backend/src/modules/order/order.service.ts` (lines 6502–6548).
  - Admin auth middleware: `extractAdminFromAuth(req)` (auto-applied to all `/orders/admin*` in `backend/src/modules/order/order.route.ts` line 438).
  - Transactions: `withTransactionSafe` in `backend/src/core/database/transaction.ts`.
  - Error/Response: `AppError` subclasses + `ApiResponse.success()` / `ApiResponse.paginated()`.

### 4.2 Relevant Models & Exact Fields
- **Order (`backend/src/modules/order/order.model.ts`):**
  - Has `orderNumber` (unique), `userId`, `guestEmail`, `customerEmail`, `status`, `items[]`, `pricing`, `shippingAddress` (**NO separate `billingAddress` field**), `paymentMethod`, `customerGstin`, `businessName`, `warehouseId`, `gatewayOrderId`, `paymentId`, `idempotencyKey`, `notes[]`, `exchangeDetails`, `exchanges[]`, `cancelReason`, `cancelledAt`, `cancelledBy`, `deliveredAt`.
  - `orderItemSchema` (lines 4–22) stores: `productId`, `variantId`, `name`, `sku`, `quantity`, `unitPrice`, `taxRate`, `taxAmount`, `hsnCode`, `image`, `slug`, `weight`/`weightUnit`, `length`/`breadth`/`height`/`dimensionUnit`. **Missing:** `brand`, `mrp`, `perUnitDiscount`, `fulfillmentProvider`.
  - `pricingSchema` (lines 24–39) stores: `subtotal`, `discount`, `couponCode`, `couponDiscount`, `tax`, `taxRate`, `shipping`, `codHandlingFee`, `total`, `codAmountToCollect`, `codPartialPaymentAmount`.
  - **Important:** `order.model.ts` lines 209–296 patch cached Mongoose schema on Next.js hot-reloads — any new `edgistify` sub-schema MUST also be patched there.
- **Product (`backend/src/modules/product/product.model.ts`):**
  - `brand` (String), `brandId` (String, indexed), `sku` (unique, indexed), `basePrice` (selling/regular price), `specialPrice` (+ `specialPriceFromDate` / `specialPriceToDate`), `msrpPrice` (optional MRP), `taxClassName` (e.g. `"GST 18%"`), `hsnCode`, `variants[]` (`sku`, `price`, `specialPrice`, `stock`, `attributes`, `hsnCode`, `status`).
- **Brand (`backend/src/modules/brand/brand.model.ts` & `brands-metadata.ts`):**
  - `name`, `slug` (unique), `aliases[]`, `isActive`, `isDeleted`.
  - Already configured metadata:
    - `Rynox Gear`: slug `rynox-gear`, aliases `["rynox-gears", "rynox"]` (`brands-metadata.ts` lines 131–133).
    - `Cramster`: slug `cramster`, aliases `["cramster-by-rynox"]` (`brands-metadata.ts` lines 1101–1103).
- **How Tax Rate, Price, MRP, Coupon Discount are Computed (`order.service.ts` lines 709, 808–837, 923–950):**
  - `unitPrice` = `resolveActiveSpecialPrice(...) ?? matchedVariant.price / linkedChild.basePrice / product.basePrice`.
  - `isInclusive = settings.gstPricingMode !== "exclusive"` (default `"inclusive"` in `setting.model.ts` line 191).
  - `itemTaxRate = getTaxRateFromClass(product.taxClassName, defaultTaxRate)` (default `18`).
  - `itemTax` = `calculateInclusiveTax(itemTotal, itemTaxRate).taxAmount` (or `calculateTax` if exclusive).
  - **MRP:** `product.msrpPrice` if set & > 0, else regular `matchedVariant?.price ?? product.basePrice` (never less than `unitPrice`).
  - **Coupon discount:** stored at order level as `pricing.couponDiscount` (NOT per-item in `order.items[]`).

### 4.3 ALL 5 Places Where Orders Become `confirmed` (`backend/src/modules/order/order.service.ts`)
1. **`createOrder` — Full COD (no gateway)** — line **1201** (`postCommitConfirmations.push(...)`, dispatched post-commit at lines **1274–1277**).
   - *Note:* Partial COD orders start as `pending_payment` (line 1229) and only confirm after PayU advance succeeds via #2, #3, or #4 below.
2. **`verifyPayment` — Frontend payment verification** — line **1552** (guarded by `PaymentRepository.atomicStatusTransition` at line **1537**).
3. **`handleWebhook` — Gateway S2S webhook (PayU / CCAvenue / Snapmint)** — line **1847** (guarded by `PaymentRepository.atomicStatusTransition` at line **1832**).
4. **`syncPaymentStatus` — Manual/cron reconciliation** — lines **2650** (winner of atomic transition) and **2664** (already captured branch).
5. **`adminImportSnapmintOrders` — Admin CSV/XLSX Snapmint order import** — lines **6927–6957** (dispatched at lines **6951–6952**).

> **Idempotency insight:** Because #2, #3, and #4 can race, we MUST gate Edgistify push via an **atomic DB claim** (`edgistify.syncStatus`: `pending` -> `syncing`) AND only enqueue post-commit (never inside a MongoDB transaction).

### 4.4 Current Shipping Flow (`backend/src/modules/shipping/shipment.service.ts`)
- **`pushOrderToShiprocket`** (line 416) — currently sends **all** `order.items` (lines 548, 579) and `totalAmount: order.pricing.codAmountToCollect || order.pricing.total` (line 567).
- **`createDirectShipment`** (line 704, Delhivery / Xpressbees) — currently sends **all** `order.items` (lines 753, 778) and `totalAmount: order.pricing.codAmountToCollect || order.pricing.total` (line 766).
- **`createManualShipment`** (line 903) — manual AWB entry.
- **`createExchangeReverseShipment`** (line 1552) & **`createExchangeReplacementShipment`** (line 1697) — exchange logistics (must exclude Edgistify items!).
- **`cancelShipment`** (line 2361) — cancels provider shipment.
- **Required Phase 2 change:** Before creating any Store4Riders forward/exchange shipment, classify items via the single shared `resolveOrderFulfillmentSplit(order)` helper:
  - `edgistify` only -> **block** Shiprocket/Delhivery/Xpressbees creation with clear `AppError("This order contains only Rynox/Cramster items fulfilled by Edgistify.")`.
  - `mixed` -> filter `items` & package `skuList` to **`ownItems` only**, and use **`ownItems` COD share** (not full order total).
  - `internal` only -> **100% unchanged**.

### 4.5 Current Cancel, Return/Exchange & Refund Flows
- **Customer Cancel (`OrderService.cancelOrderByCustomer`, lines 3106–3440):**
  - Only allows `confirmed` / `processing`; rejects `packed`, `shipped`, `delivered`, `cancelled`, `refunded`.
  - Currently cancels the **entire** order atomically (line 3200), restores all stock (line 3218), and auto-refunds online payments (lines 3248–3384).
  - **Phase 2 guard:** If the order has a synced Edgistify fulfillment, call Edgistify `cancelOrder` **BEFORE** marking our DB cancelled or issuing a refund! If Edgistify rejects (e.g., already picked/manifested/dispatched), abort cancellation + refund and surface the exact Edgistify message.
- **Admin Status Update (`OrderService.adminUpdateStatus`, lines 3771–3863):**
  - When transitioning active -> `cancelled`, guard/sync with Edgistify before restoring stock or cancelling.
- **Refund (`OrderService.requestRefund`, lines 2805–2960):**
  - Uses exclusive payment lock (`withPaymentRefundLock`) before calling gateway `initiateRefund`.
  - Must respect Edgistify acceptance: never auto-refund Edgistify-portion if Edgistify rejected cancel/return.
- **Exchange (`OrderService.requestReturn` lines 4069–4197, `adminHandleReturn` lines 4199–4320):**
  - Store4Riders customer-facing flow is **exchange-based** (structured `exchanges[].items[]` per line item).
  - On admin approval: route `edgItems` to Edgistify `returnOrder` (and optional replacement via `create` with unique `${orderId}-EX${n}`); keep `ownItems` on existing Shiprocket/Delhivery reverse pickup.
- **Return Module (`backend/src/modules/return/return.service.ts`):**
  - Separate QC-based return model (`ReturnModel`). On QC approval (`original_source`), calls `OrderService.requestRefund` with `restoreStock: !courierDispute`.
  - Note: Edgistify restores inventory **after** QC + Putback — so Store4Riders must **not** double-restore stock on Edgistify-fulfilled items.

### 4.6 CSV / Bulk Upload SKU Change Behavior (Verified)
- **Bulk CSV Update (`product.service.ts` lines 2888–3301 & `product.repository.ts` lines 279–439):**
  - Supports `old_sku` -> `sku` rename; does **not** create duplicates on missing SKU (reports row error).
  - Gaps: no cross-catalog duplicate `newSku` check on variant rename, risky fallback when `old_sku` misses (lines 3260–3264), no `previousSkus[]` audit history.
- **Full CSV Migration Worker (`backend/src/core/queue/migration.worker.ts` lines 310–350):**
  - Matches ONLY by `sku`; ignores `old_sku`. Changing a SKU in a full migration CSV **creates a new product and leaves the old one active**.
- **Protection guarantee:** Because `order.edgistify.submittedItems[]` snapshots the exact `productSku` sent at order creation time, future SKU renames in CSV will **never break** cancel/return calls on existing orders. Phase 2B will safely add `old_sku` rename support, `previousSkus[]`, `edgistifySku` override, duplicate `newSku` check, and archive-not-delete dry-run preview.

---

## 5. Scenario Matrix (All Cases Covered)

| Scenario | Edgistify API Call | Store4Riders Shipping | Refund / COD / Settlement |
|---|---|---|---|
| **Own-brand only** (Prepaid or COD) | None | 100% unchanged | 100% unchanged |
| **Rynox/Cramster only — Prepaid** | `POST /clients/orders/create` (`CODAmount: 0`, `paymentStatus: "Paid"`) | **Blocked** (badge: `Fulfilled by Edgistify`) | Store4Riders collected online -> settlement shows payable to Rynox/Cramster |
| **Rynox/Cramster only — Full COD** | `POST /clients/orders/create` (`CODAmount: total`, `paymentMode: "COD"`, `paymentStatus: "Pending"`) | **Blocked** | Edgistify collects cash -> settlement shows collected by Edgistify |
| **Rynox/Cramster only — Partial COD** | `POST /clients/orders/create` (`CODAmount: codAmountToCollect`, `paymentStatus: "Partially Paid"`) | **Blocked** | Online advance in Store4Riders + cash collected by Edgistify |
| **Mixed — Prepaid** | `create` with **only `edgItems`** (`CODAmount: 0`) | **Only `ownItems`** shipped | Store4Riders collected online; settlement tracks Edgistify share |
| **Mixed — Full COD** | `create` with **only `edgItems`** (`CODAmount: edgShare`) | **Only `ownItems`** (`codAmount: ownShare`) | Each parcel collects only its own share (never double-charged!) |
| **Mixed — Partial COD** | **Auto-split & auto-push** (Option A: Store4Riders-first — advance/shipping/COD fee deducted from `ownItems` first, remainder from `edgItems` if needed) | **Only `ownItems`** (`codAmount: ownShare`) | Exact split saved in `order.edgistify.settlement` |
| **Full cancel (both)** | `POST /w/clients/orders/cancelOrder` (all `submittedItems`) | Cancel own shipment if un-dispatched | Only mark cancelled & refund **if Edgistify accepts** |
| **Cancel Rynox/Cramster only** | `cancelOrder` (only that SKU) | Own shipment untouched | Track `cancelledQty`; adjust settlement |
| **Cancel Own item only** | None | Cancel own item | Edgistify untouched |
| **Edgistify rejects cancel** (already picked/dispatched) | Returns `400` `success: false` | Do NOT cancel/refund | Surface exact Edgistify message + flag order for manual review |
| **Exchange (both)** | `returnOrder` for `edgItems` (on admin approval) | Reverse pickup for `ownItems` | Separate tracking per item |
| **Exchange Rynox/Cramster only** | `returnOrder` (+ optional replacement `create` as `${orderId}-EX1`) | None | Do NOT double-restore Store4Riders stock |
| **Exchange Own item only** | None | Existing flow unchanged | Unchanged |
| **Duplicate payment callback** | Atomic claim (`syncStatus: "syncing"`) + `"Order Already Exists!"` treated as `ok: true` | Unchanged | Exactly 1 order created at Edgistify |
| **Timeout / 5xx / network error** | Saved as `failed`, `attempts++`, queued in BullMQ retry worker | Checkout **never fails** | Safe exponential-backoff retry |
| **Expired token (`401`)** | Evict Redis token, re-login once (deduped), retry once | Unchanged | Never logs token/password |

---

## 6. File-by-File Plan (Phase 2 — After Approval)

### New Files (DRY, Modular, Zero Duplication)
1. `backend/src/core/fulfillment/edgistify.client.ts`
   - Typed `EdgResult` (`ok`, `message`, `status`, `retryable`, `code`).
   - Redis-cached login token (`edgistify:auth_token`) + in-flight Promise dedup.
   - Single shared `request()` helper: trailing-slash normalization, `AbortSignal.timeout(15_000)`, `json.success === true` check, single `401` evict+relogin+retry, zero secret/token logging.
   - Staging-only guard when `EDGISTIFY_ALLOW_PRODUCTION !== "true"`.
   - Methods: `login()`, `createOrder()`, `cancelOrder()` (`/w/` path), `returnOrder()`.
2. `backend/src/core/fulfillment/edgistify.mapper.ts`
   - `isEdgistifyBrand()` (reuses `brandQuery.ts` + `brands-metadata.ts` + `EDGISTIFY_BRAND_SLUGS`).
   - `resolveOrderFulfillmentSplit(order)` — single `$in` product lookup; returns `{ mode: "internal" | "edgistify" | "mixed", edgItems, ownItems, productsById }`.
   - `sanitizeEdgistifyOrderId()`, `extractValidMobile()`, `computeEdgistifyCodSplit()`, `buildCreateOrderPayload()`, `buildCancelOrderPayload()`, `buildReturnOrderPayload()`.
3. `backend/src/core/fulfillment/edgistify.service.ts`
   - `pushOrder(orderId, options)` — atomic `syncing` claim, snapshots `submittedItems[]` & `settlement`, treats `"Order Already Exists!"` as synced, non-blocking error capture.
   - `cancelOrder(orderId, lines, reason)` — uses `submittedItems[]` snapshot, validates remaining qty, only marks cancelled if `ok: true`.
   - `returnOrder(orderId, lines, reason)` — enforces non-empty `returnReason`, tracks `returnedQty`, supports replacement order IDs (`-EX1`).
   - `exportSettlementReport(fromDate, toDate, format)` — CSV/XLSX using existing `exceljs` pattern.
4. `backend/src/core/queue/edgistify-webhook.queue.ts` & `backend/src/core/queue/edgistify-webhook.worker.ts`
   - Mirrors `snapmint-webhook.queue.ts` / `worker.ts`; exponential backoff; retries **only** `retryable: true` failures.
   - Register worker in `backend/src/worker.ts`.
5. Unit tests (Vitest):
   - `backend/src/core/fulfillment/__tests__/edgistify.client.test.ts`
   - `backend/src/core/fulfillment/__tests__/edgistify.mapper.test.ts`
   - `backend/src/core/fulfillment/__tests__/edgistify.service.test.ts`

### Minimal Additive Edits to Existing Files
1. `backend/src/core/config/env.ts` — add optional `EDGISTIFY_ENABLED`, `EDGISTIFY_AUTO_SYNC`, `EDGISTIFY_BASE_URL`, `EDGISTIFY_USERNAME`, `EDGISTIFY_PASSWORD`, `EDGISTIFY_MARKETPLACE_NAME`, `EDGISTIFY_BRAND_SLUGS`, `EDGISTIFY_SLA_HOURS`, `EDGISTIFY_ALLOW_PRODUCTION`.
2. `packages/shared-types/src/order.types.ts` — add optional `edgistify?: IOrderEdgistifySync` on `IOrder`.
3. `packages/shared-types/src/product.types.ts` & `backend/src/modules/product/product.model.ts` — add optional `edgistifySku?: string` and `previousSkus?: string[]` (Phase 2B CSV safety).
4. `backend/src/modules/order/order.model.ts` — add `edgistify` sub-schema + hot-reload schema patch (lines 209–296).
5. `backend/src/modules/order/order.service.ts` —
   - Post-commit non-blocking `EdgistifyService.enqueueOrPush(orderId)` at all 5 confirmation sites (lines 1275, 1566, 1861, 2673, 6951) ONLY when `EDGISTIFY_ENABLED=true` & `EDGISTIFY_AUTO_SYNC=true`.
   - Guard `cancelOrderByCustomer`, `adminUpdateStatus(..., "cancelled")`, and `adminHandleReturn` so Edgistify accepts before DB cancel/refund completes.
6. `backend/src/modules/shipping/shipment.service.ts` —
   - In `pushOrderToShiprocket`, `createDirectShipment`, `createManualShipment`, `createExchangeReverseShipment`, `createExchangeReplacementShipment`: block `edgistify`-only orders; filter `ownItems` + `ownCodAmount` on `mixed` orders.
7. `backend/src/modules/order/order.validator.ts`, `order.controller.ts`, `order.route.ts` (+ Swagger JSDoc) — admin-only endpoints (already protected by `extractAdminFromAuth`):
   - `POST /api/v1/orders/admin/:id/edgistify/push`
   - `POST /api/v1/orders/admin/:id/edgistify/cancel`
   - `POST /api/v1/orders/admin/:id/edgistify/return`
   - `GET /api/v1/orders/admin/edgistify/settlement-export`
8. `backend/src/worker.ts` — start & gracefully close `edgistifyWebhookWorker`.
9. *(Optional Phase 3)* Admin UI panel on Order detail page showing fulfillment badge (`Edgistify` / `Store4Riders` / `Mixed`), sync status, error, attempts, Push / Cancel / Return buttons, mixed COD split preview, and Settlement Export button.

---

## 7. Security & Env Config

Add to `backend/.env` only (never commit):
```env
EDGISTIFY_ENABLED=false
EDGISTIFY_AUTO_SYNC=false
EDGISTIFY_BASE_URL=https://stagingapp.edgistify.com/api_c
EDGISTIFY_USERNAME=<from Edgistify staging guide>
EDGISTIFY_PASSWORD=<from Edgistify staging guide>
EDGISTIFY_MARKETPLACE_NAME=Magento 2.0
EDGISTIFY_BRAND_SLUGS=rynox,rynox-gear,rynox-gears,cramster,cramster-by-rynox
EDGISTIFY_SLA_HOURS=48
EDGISTIFY_PRICE_INCLUDES_GST=true
EDGISTIFY_ALLOW_PRODUCTION=false
```

---

## 8. Client Confirmations & Remaining Open Questions

1. **Same seller account (Rynox + Cramster):** **CONFIRMED ✅** — both brands belong to the same company and go to the same Edgistify account.
2. **Free shipping on Rynox & Cramster:** **CONFIRMED ✅** — all Rynox & Cramster products have free shipping (`shippingAmount: 0` always).
3. **`basePrice` GST basis:** **CONFIRMED ✅** — send **full selling price (GST included)** (`EDGISTIFY_PRICE_INCLUDES_GST` defaults to `true`; can override to `false` via env if Edgistify ever requests tax-exclusive).
4. **Auto-routing (no manual Admin confirmation):** **CONFIRMED ✅** — code automatically splits & routes Rynox/Cramster items on order confirmation (`EDGISTIFY_AUTO_SYNC` defaults to `true`).
5. **COD handling fee / Mixed COD split:** **PENDING (client checking with team)** — currently defaults to **Option A (Store4Riders-first)** where COD handling fee and online advance adjust against Store4Riders' parcel first on mixed orders, and pure Rynox/Cramster orders send `otherCharges: codHandlingFee` with exact remaining `CODAmount`.
6. **`nonIntegratedMarketplace` value:** Env-driven via `EDGISTIFY_MARKETPLACE_NAME` (`"Magento 2.0"` or `"Store4Riders"` — easy to swap in `.env` with zero code change).
7. **Tracking updates & product/stock sync:** Requested from Edgistify team (not included in current API guide).
8. **Existing data safety:** Zero existing orders or products were deleted or migrated.

---

## 9. Phase 2 Verification Checklist

Unit & integration tests (Vitest, mocked HTTP — never call production):
- [x] Edgistify-only cart (Prepaid, Full COD, Partial COD + ₹200 fee, `shippingAmount: 0`)
- [x] Own-brand-only cart (Edgistify never called; shipping unchanged)
- [x] Mixed cart (Prepaid, Full COD, Partial COD — Shiprocket/Delhivery receives `ownItems` only; Edgistify receives `edgItems` only; COD totals sum exactly to order COD due)
- [x] Duplicate payment callback (atomic claim + `"Order Already Exists!"` idempotency)
- [x] API timeout & 5xx error (checkout still succeeds; `syncStatus: "failed"`, `attempts` incremented, retryable flag set)
- [x] Non-retryable business error (`HTTP 200` + `success: false` `"Invalid Product"`, NOT blindly retried)
- [x] Expired token (`401` evicts Redis cache, single re-login with concurrent dedup, single retry)
- [x] Rejected cancel (`HTTP 400` at dispatched stage — DB order NOT cancelled, refund NOT issued, exact message returned)
- [x] Partial cancel & partial return (respects `submittedItems` snapshot even if product SKU is renamed later; blocks over-quantity; enforces non-empty `returnReason`)
- [x] Zero secret/token leaks in logger output
- [x] Staging-only URL guard blocks production URL when `EDGISTIFY_ALLOW_PRODUCTION !== "true"`
- [x] `tsc --noEmit` across `backend/` + existing order/shipping/exchange/CSV test suites pass
- [x] Live staging smoke test (verified on `https://stagingapp.edgistify.com/api_c`, order `S4R-SMOKE-1798269224937` created & cancelled): login, create (`201`), duplicate (`200` `Order Already Exists!`), invalid SKU (`200` `success:false`), invalid `orderId` (`400`), return-before-dispatch (`200` `success:false`), cancel (`200`), double-cancel (`400`). *(Note: Return success requires a dispatched/delivered staging order.)*

---

## 10. Inbound Webhooks Specification (Edgistify → Store4Riders)

Share this section directly with the Edgistify team so they can push **Order Status / AWB** and **Inventory (SKU, Qty, Rate)** updates to Store4Riders.com.

### Authentication & Env Config
Set on Store4Riders backend `.env` (never commit):
```env
EDGISTIFY_WEBHOOK_SECRET=<generate-strong-random-secret>
EDGISTIFY_SYNC_PRICE=true    # Client confirmed "rate" is MRP / full selling price (GST included)
```
Edgistify must send the shared secret on every request using **either** header:
- `x-edgistify-api-key: <EDGISTIFY_WEBHOOK_SECRET>` *(recommended)*
- `Authorization: Bearer <EDGISTIFY_WEBHOOK_SECRET>`

Fail-closed: returns `503` if secret is unset in env, `401` if missing or invalid.

---

### A. Order Status & AWB Update Webhook
- **Endpoint:** `POST https://www.store4riders.com/api/v1/orders/edgistify-webhook/order-status`
- **Headers:** `Content-Type: application/json`, `x-edgistify-api-key: <secret>`

**Request Body:**
| Field | Type | Required | Description |
|---|---|---|---|
| `orderId` | string | Yes | Order ID originally sent to Edgistify (e.g. `OD-S4R-2612100195`) |
| `status` | string | Yes | Current Edgistify order/courier status (e.g. `PACKED`, `READY_TO_DISPATCH`, `DISPATCHED`, `IN_TRANSIT`, `OUT_FOR_DELIVERY`, `DELIVERED`, `CANCELLED`, `PARTIALLY_RETURNED`, `RETURNED`) |
| `timestamp` | ISO string or epoch ms | Yes | Event timestamp |
| `awb` | string | No | Waybill / AWB tracking number |
| `courierName` | string | No | Carrier name (e.g. `Delhivery`, `Bluedart`) |
| `trackingUrl` | string (`http`/`https`) | No | Public courier tracking URL |
| `remarks` | string | No | Optional note/reason |

**Example cURL:**
```bash
curl -X POST 'https://www.store4riders.com/api/v1/orders/edgistify-webhook/order-status' \
  -H 'Content-Type: application/json' \
  -H 'x-edgistify-api-key: <secret>' \
  -d '{
    "orderId": "OD-S4R-2612100195",
    "status": "DISPATCHED",
    "timestamp": "2026-12-26T10:30:00.000Z",
    "awb": "AWB987654321",
    "courierName": "Delhivery",
    "trackingUrl": "https://www.delhivery.com/track/package/AWB987654321"
  }'
```

**Success Response (`200`):**
```json
{
  "success": true,
  "data": {
    "ok": true,
    "orderNumber": "OD-S4R-2612100195",
    "fulfillmentMode": "edgistify",
    "externalStatus": "DISPATCHED",
    "orderStatus": "shipped",
    "syncStatus": "synced",
    "awb": "AWB987654321"
  },
  "message": "Order status updated successfully"
}
```

**Behavior & Safety:**
- **Pure `edgistify` orders:** Automatically transitions main `order.status` (`packed` → `shipped` → `delivered`, or `cancelled` / `returned`) without regressing terminal states (`cancelled`/`returned`/`refunded`). Records `cancelledAt` and `cancelledBy: "edgistify-webhook"` when cancelled via webhook.
- **Mixed orders:** Updates `edgistify.*` status & AWB metadata only — never closes the main order prematurely while Store4Riders' own parcel is still open.
- **Replacement orders (`-EX1`, `-EX2`):** Updates only the matching `replacementOrders[]` entry without modifying the parent order's status or AWB.
- **IST timestamps & out-of-order safety:** ISO strings with `Z` or `+05:30` are parsed directly; naive timestamps (e.g. `"2026-12-26 17:15:00"`) are interpreted explicitly as **IST (`Asia/Kolkata`, `+05:30`)**. All Admin UI displays and settlement Excel dates/times are formatted in **IST**. Out-of-order events older than the latest recorded timestamp are logged for audit (`staleIgnored: true`) without regressing status.
- **Idempotent:** Replaying the exact same `(status, awb, timestamp)` returns `200` with `duplicate: true`.
- **Event history cap:** `edgistify.events[]` is capped at the latest 50 events.

---

### B. Inventory Update Webhook (`SKU`, `Qty`, `Rate`)
- **Endpoint:** `POST https://www.store4riders.com/api/v1/orders/edgistify-webhook/inventory`
- **Headers:** `Content-Type: application/json`, `x-edgistify-api-key: <secret>`

Accepts a **single object**, `{ "items": [...] }`, or a **JSON array** (up to 500 SKUs per request).

**Item Fields:**
| Field | Type | Required | Description |
|---|---|---|---|
| `sku` | string | Yes | Exact Edgistify catalog SKU with `/` (matches `variants.edgistifySku`, `variants.sku`, `edgistifySku`, or `sku`) |
| `qty` | integer (`>= 0`) | Yes | Available sellable stock quantity |
| `rate` | number (`>= 0`) | No | Selling price (INR). Applied to `basePrice`/variant `price` only when `EDGISTIFY_SYNC_PRICE=true` and `rate > 0` |

**Example cURL (Batch):**
```bash
curl -X POST 'https://www.store4riders.com/api/v1/orders/edgistify-webhook/inventory' \
  -H 'Content-Type: application/json' \
  -H 'x-edgistify-api-key: <secret>' \
  -d '{
    "items": [
      { "sku": "CR-TLB-GRAB-BK/BK-JC-75L", "qty": 12, "rate": 3799 },
      { "sku": "CR-FW-FLUX-MID-BK/BK-EB-10", "qty": 5, "rate": 5999 }
    ]
  }'
```

**Success Response (`200`):**
```json
{
  "success": true,
  "data": {
    "processed": 2,
    "updated": 2,
    "notFound": 0,
    "rejected": 0,
    "priceSyncEnabled": false,
    "results": [
      { "sku": "CR-TLB-GRAB-BK/BK-JC-75L", "status": "updated", "target": "product", "qty": 12 },
      { "sku": "CR-FW-FLUX-MID-BK/BK-EB-10", "status": "updated", "target": "variant", "qty": 5 }
    ]
  },
  "message": "Inventory update processed"
}
```

**Behavior & Safety:**
- Strictly scoped to **Rynox & Cramster** products only (any other brand SKU is rejected per item).
- Automatically recalculates parent product total `qty` and `stockStatus`, clears Redis product cache, and reindexes Meilisearch.
- Unknown SKUs do not fail the rest of the batch (reported as `status: "not_found"`).

**Common Error Statuses (both webhooks):**
- `400` — Invalid/missing required fields or non-Edgistify order
- `401` — Missing or invalid `x-edgistify-api-key` / Bearer token
- `404` — Order not found (order-status webhook)
- `503` — `EDGISTIFY_WEBHOOK_SECRET` not configured on server

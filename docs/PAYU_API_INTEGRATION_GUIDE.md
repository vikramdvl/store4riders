# PayU Hosted Checkout API & Integration Guide (`v1`)

> **Note:** Local developer reference saved from PayU `v1` Hosted Checkout documentation (`docs.payu.in`). Keep untracked / do not push unnecessary vendor docs if excluded from release commits.

## Table of Contents
1. [Overview & Endpoints (`v1`)](#1-overview--endpoints-v1)
2. [Request Parameters (`_payment`)](#2-request-parameters-_payment)
3. [SHA-512 Hash Formulas (Forward & Reverse)](#3-sha-512-hash-formulas-forward--reverse)
4. [Response Handling & Sample Payloads](#4-response-handling--sample-payloads)
5. [Verify Payment API (`verify_payment`)](#5-verify-payment-api-verify_payment)
6. [Testing & Go-Live Checklist](#6-testing--go-live-checklist)
7. [Debugging & Common Issues](#7-debugging--common-issues)

---

## 1. Overview & Endpoints (`v1`)

Store4Riders uses **PayU Hosted Checkout (Web Redirect, `v1`)** with server-side `PAYU_MERCHANT_KEY` and `PAYU_SALT` (never expose `PAYU_SALT` on the client).

| Environment | Hosted Checkout (`_payment`) | Verify Payment API (`postservice.php?form=2`) |
|---|---|---|
| **Test** | `https://test.payu.in/_payment` | `https://test.payu.in/merchant/postservice.php?form=2` *(fallback: `postservice?form=2`)* |
| **Production** | `https://secure.payu.in/_payment` | `https://info.payu.in/merchant/postservice.php?form=2` |

> **NPCI UPI Collect Mandate:** If PayU Hosted Checkout is opened inside an Android/iOS WebView, the app must handle UPI intent deeplink URLs (`WebView for Mobile Apps`). Standard mobile/desktop browsers handle redirects directly.

---

## 2. Request Parameters (`_payment`)

Submit via real browser HTML `<form method="POST" action="...">` (`application/x-www-form-urlencoded`), **never** via server-side fetch/XHR.

| Parameter | Requirement | Notes |
|---|---|---|
| `key` | Mandatory | Merchant Key (`PAYU_MERCHANT_KEY`). |
| `txnid` | Mandatory | Unique per payment attempt (alphanumeric + `-`/`_`, **max 25 chars**). Always generate a new `txnid` on retry. |
| `amount` | Mandatory | Server-computed 2-decimal string (e.g. `"500.00"`). |
| `productinfo` | Mandatory | Brief product/order description. |
| `firstname` | Mandatory | Customer first name. |
| `email` | Mandatory | Customer email address. |
| `phone` | Mandatory | Customer phone number. |
| `surl` | Mandatory | Public HTTPS success callback URL (`POST`). |
| `furl` | Mandatory | Public HTTPS failure callback URL (`POST`). |
| `curl` | Optional | Public HTTPS cancel callback URL (`POST`). |
| `hash` | Mandatory | Server-side SHA-512 lowercase hex digest. |
| `lastname` | Optional | Customer last name. |
| `address1`, `address2`, `city`, `state`, `country`, `zipcode` | Optional | Billing address fields for fraud detection & Cardless EMI (`zipcode` max **20 chars**, mandatory for Cardless EMI). |
| `udf1` .. `udf5` | Optional | User-defined merchant metadata (max **255 chars**). Empty strings still occupy pipe slots in hashes. |
| `enforced_payment`, `drop_category`, `custom_note`, `note_category` | Optional | Payment mode filtering / page notes. |

### Character Limits (`_payment`)
- `txnid`: `25`, `productinfo`: `100`, `firstname`: `60` (Prod) / `20` (Test), `lastname`: `20`, `email`: `50`, `phone`: `50`, `address1`/`address2`: `100`, `city`/`state`/`country`: `50`, `zipcode`: `20`, `udf1`–`udf5`: `255`.

---

## 3. SHA-512 Hash Formulas (Forward & Reverse)

### Forward Request Hash (Server-side)
```text
sha512(key|txnid|amount|productinfo|firstname|email|udf1|udf2|udf3|udf4|udf5||||||salt)
```
- Must use the **exact** string values submitted in the `<form>` (`amount` with 2 decimals, same `productinfo`, `firstname`, `email`).
- Unused `udf` positions remain empty (`|`), keeping exact pipe count.

### Reverse Response Hash (Verification — Constant-Time Compare)
1. **With UDFs:**
   ```text
   sha512(SALT|status||||||udf5|udf4|udf3|udf2|udf1|email|firstname|productinfo|amount|txnid|key)
   ```
2. **Without UDFs:**
   ```text
   sha512(SALT|status|||||||||||email|firstname|productinfo|amount|txnid|key)
   ```
3. **With `additional_charges` / `additionalCharges`:**
   ```text
   sha512(additional_charges|SALT|status||||||udf5|udf4|udf3|udf2|udf1|email|firstname|productinfo|amount|txnid|key)
   ```
4. **With `splitInfo`:**
   ```text
   sha512(SALT|status|splitInfo||||||udf5|udf4|udf3|udf2|udf1|email|firstname|productinfo|amount|txnid|key)
   ```
5. **With combined `splitInfo` + `additional_charges`:**
   ```text
   sha512(additional_charges|SALT|status|splitInfo||||||udf5|udf4|udf3|udf2|udf1|email|firstname|productinfo|amount|txnid|key)
   ```
6. **Web Checkout Pro Edge Variants:**
   - Try `unmappedstatus` if different from `status`, `firstname + lastname`, `net_amount_debit`, 6 vs 7 empty pipes after `status`, and if hash still mismatches, fall back to **`verify_payment` S2S API** before deciding outcome.

---

## 4. Response Handling & Sample Payloads

PayU POSTs `application/x-www-form-urlencoded` to `surl` / `furl` / S2S webhook with fields:
- `mihpayid` (PayU transaction ID), `txnid`, `status` (`success`, `failure`, `pending`), `unmappedstatus` (`captured`, `failed`, `userCancelled`, `pending`, etc.), `mode` (`NB`, `CC`, `UPI`, `CASH`, `BNPL`), `amount`, `net_amount_debit`, `discount`, `bank_ref_num` / `bank_ref_no`, `bankcode`, `error`, `error_Message`, `field1`..`field9`, `splitInfo`, `hash`.
- **NEFT / RTGS Pending:** Remains `pending` until bank batch settlement completes; reconcile via S2S webhook or `verify_payment`.
- **User Cancellations (`UPI` / `BNPL`):** `status=failure&unmappedstatus=userCancelled` (`error=E1206` or `field9=cancelled by user`).

---

## 5. Verify Payment API (`verify_payment`)

- **Method:** `POST` (`application/x-www-form-urlencoded`)
- **Fields:**
  - `key`: Merchant Key
  - `command`: `verify_payment`
  - `var1`: `<txnid>`
  - `hash`: `sha512(key|command|var1|salt)`
- **Other Integration APIs Listed in PayU Docs (`APIs used for Integration`):**
  - `_payment` (Collect Payment — Hosted Checkout)
  - `get_checkout_details` (Pre-EMI / Cardless EMI eligibility)
  - `getEmiAmountAccordingToInterest` (EMI interest calculation)
  - `eligibleBins` / `POST /issuing-bank/v1/bin/binEligibility` (Credit card EMI BIN check)
  - `verify_payment` (Server-side reconciliation)
  - `cancel_refund_transaction` (Refunds — `var1=mihpayid`, `var2=refundToken` **max 23 chars**, `var3=amount`, optional `var5=refundWebhookUrl`, `hash=sha512(key|cancel_refund_transaction|var1|salt)`; treat `error_code=102` as success and read `request_id` or `txn_update_id`)
  - `check_action_status` / `check_action_status_txnid` (`var1=request_id`, `hash=sha512(key|command|var1|salt)`; refund states: `QUEUED`, `SUCCESS`, `FAILURE`, `IN PROGRESS`, `REQUESTED`, `od_hit`)
- **Refund Status Callback (Dashboard Webhook):** Sends JSON with `merchantTxnId`, `mihpayid`, `request_id`, `token`, `amt`, `action="refund"`, `status="success"|"failure"`, `bank_arn` (no `hash` field).
- **Refund ARN Callback (24–72 business hrs):** Bulk JSON map keyed by `txnid` (`{ "<txnid>": [{ PayuID, RequestID, RefundToken, Amount, Status, bank_ref_no, bank_arn }] }`).
- **Dashboard Webhooks (`Developers -> Webhooks -> Create Webhook`):**
  - **Type:** `Payment` | **Events:** `Successful`, `Failed`, `Refund`, `Dispute`
  - **Webhook IP Allowlist (`PAYU_WEBHOOK_ALLOWED_IPS`):**
    - **Test:** `180.179.174.1,3.6.73.183,3.6.83.44`
    - **Production:** `3.7.89.1,3.7.89.2,3.7.89.3,52.140.8.88,52.140.8.89,52.140.8.64`

---

## 6. Testing & Go-Live Checklist

1. **Test Credentials (`PAYU_MODE=test`):**
   - **Test Card (Success):** `5123456789012346`, any future expiry (e.g. `12/2030`), CVV `123`, 3DS OTP `123456`.
   - **Test Card (Fail):** `5123456789012340`.
   - **Test UPI:** `anything@payu` or `9999999999@payu`.
2. **Verify Three Channels:** `surl`/`furl` redirects, S2S Webhook (`POST /api/v1/orders/webhook/payu/s2s`), and `verify_payment` reconciliation.
3. **Go Live:** Switch `PAYU_MODE=live` and update `PAYU_MERCHANT_KEY` + `PAYU_SALT` together; test 1 small real transaction and confirm S2S webhook + reverse hash + `verify_payment`.

---

## 7. Debugging & Common Issues

| Symptom | Likely Cause | Fix |
|---|---|---|
| **Checksum failed / Invalid hash** | Wrong pipe count, `amount` mismatch (`500` vs `500.00`), wrong key/salt or test/live mismatch | Use `.toFixed(2)` identically in hash + form; check `PAYU_MODE` matches credentials |
| **Duplicate `txnid`** | Reused `txnid` after failed attempt | Generate new unique `txnid` (<= 25 chars) per attempt |
| **`surl`/`furl` 400/403 or missed** | CSRF/Auth blocking callback, wrong `APP_BASE_URL`, or JSON-only parser | Exempt callback routes from CSRF/auth; parse `application/x-www-form-urlencoded` |
| **Callback received, order not updated** | Reverse hash variant mismatch (`additional_charges`, `splitInfo`, Web Checkout Pro) | Check reverse-hash variants and fall back to `verify_payment` |

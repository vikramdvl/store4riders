# CCAvenue API & Integration Guide

> **Note:** Local developer reference saved from CCAvenue M.A.R.S documentation. Keep untracked / do not push unnecessary vendor docs if excluded from release commits.

## Table of Contents
1. [API Implementation Guide](#1-api-implementation-guide)
   - [Overview](#overview)
   - [API Authentication](#api-authentication)
   - [Encryption of Request for API Calls](#encryption-of-request-for-api-calls)
   - [Decryption of Response for API Calls](#decryption-of-response-for-api-calls)
   - [Supported API Calls](#supported-api-calls)
   - [API Error Codes (`status = 1`)](#api-error-codes-status--1)
   - [API Failure Reason Codes (`51001`–`51336`)](#api-failure-reason-codes-5100151336)
2. [Integration Document — Testing & Production Environment](#2-integration-document--testing--production-environment)
   - [Environments & URLs](#environments--urls)
   - [Integration Methods](#integration-methods)
   - [Vault Feature for Storing Cards](#vault-feature-for-storing-cards)
   - [Checkout Response Parameters](#checkout-response-parameters)
   - [Checkout Error Codes (`10002`–`31034`)](#checkout-error-codes-1000231034)
   - [Integration Kits](#integration-kits)
   - [Best Practices for Transaction Integrity](#best-practices-for-transaction-integrity)

---

## 1. API Implementation Guide

### Overview
The CCAvenue API enables secure server-to-server interaction with the CCAvenue payment gateway, returning **XML**, **JSON**, or **String** responses (including errors). You need an active CCAvenue account to initiate API calls.

### API Authentication
- Merchants must log in to their **CCAvenue M.A.R.S** account to obtain API credentials.
- Merchants **must register/whitelist the public IP address** from which API calls are initiated; API calls only succeed after CCAvenue registers that IP.
- Under **Settings → API Keys**, copy:
  1. **Merchant ID**
  2. **Access Code**
  3. **Encryption / Working Key**

### Encryption of Request for API Calls
`enc_request` must be AES-encrypted using the same method as real-time transactions. The encryption key is mapped to the `access_code`.

| Name | Requirement | Description |
|---|---|---|
| `enc_request` | Required | AES-encrypted request payload. |
| `access_code` | Required | Application access code (must be sent with every request). |
| `command` | Required | API command name (e.g., `confirmOrder`, `refundOrder`, `orderStatusTracker`). |
| `request_type` | Required | Request payload format: `XML`, `JSON`, or `STRING`. |
| `response_type` | Optional | Response format (`XML`, `JSON`, or `STRING`). Defaults to `request_type` if omitted. |
| `version` | Required | API version; current value is `1.1`. |

**Example:**
```text
enc_request=63957FB55DD6E7B968A7588763E08B240878046EF2F520C44BBC63FB9CCE726209A4734877F5904445591304ABB2F5E598B951E39EAFB9A24584B00590ADB077ADE5E8C444EAC5A250B1EA96F68D22E44EA2515401C2CD753DBA91BD0E7DFE7341BE1E7B7550&access_code=8JXENNSSBEZCU8KQ&command=confirmOrder&request_type=XML&response_type=XML&version=1.1
```

### Decryption of Response for API Calls
| Name | Description |
|---|---|
| `enc_response` | AES-encrypted response in `response_type` format. |
| `enc_error_code` | Present when `status` is `1`. Refer to error tables below. |
| `status` | `0` = success (decrypt `enc_response`). `1` = error (`enc_response` is plain text error message; do **not** decrypt). |

**Examples:**
- **Successful:** `status=0&enc_response=63957FB55DD6E7B968A7588763E08B24...`
- **Error:** `status=1&enc_response=Access_code: Invalid Parameter&enc_error_code=51407`

### Supported API Calls
- **Confirm:** Confirms pending orders so they settle into the merchant account. Orders older than 5 days are auto-cancelled and cannot be confirmed.
- **Cancel:** Cancels pending orders and refunds original card/bank account. Orders older than 5 days are auto-cancelled.
- **Refund:** Refunds previously executed (captured) orders/transactions back to original credit/debit card or net banking account.
- **Status:** Checks transaction/order status when callback status was not received or for extra parameter verification.
- **Order Lookup:** Searches transactions/orders using filter criteria.
- **Pending Orders:** Lists transactions awaiting confirmation or cancellation (auto-cancelled after 5 days).
- **Update Merchant Param:** Adds merchant params post-transaction if omitted initially.
- **Update Billing Details:** Updates customer billing details against an order.

### API Error Codes (`status = 1`)

| Error Code | Short Description | Long Description | Message |
|---|---|---|---|
| `51401` | Invalid Parameter | `request_type: Invalid Parameter` | Ensure that `request_type` parameter is not invalid. |
| `51402` | Missing Parameter | `Command: Required parameter missing` | Ensure that `Command` parameter is not blank. |
| `51403` | Missing Parameter | `access_code: Required Parameter is Missing` | Ensure that `access_code` parameter is not blank. |
| `51404` | Invalid Parameter | `Request Type: Invalid Parameter` | Ensure that Request Type parameter value is only `XML`/`JSON`/`STRING`. |
| `51405` | Invalid Parameter | `Response Type: Invalid Parameter` | Ensure that Response Type parameter value is only `XML`/`JSON`/`STRING`. |
| `51406` | Invalid Parameter | `Command: Invalid Parameter` | Ensure that `Command` parameter is not invalid. |
| `51407` | `access_code: Invalid Parameter` | `API Call: Invalid Parameter` | You are not allowed to perform this operation. |
| `51408` | Missing Parameter | `enc_request: Required parameter missing` | Ensure that `enc_request` parameter is not blank. |
| `51410` | Invalid Parameters | `Command Name: Invalid Parameter` | Ensure that the command name is not invalid. Please refer API document for valid command. |
| `51411` | Invalid Parameters | `JSON request format: Invalid Parameter` | Ensure that the JSON request format is not invalid. |
| `51412` | Invalid Parameter | `XML request format: Invalid Parameter` | Ensure that the XML request format is not invalid. |
| `51413` | Invalid Parameter | `STRING request format: Invalid Parameter` | Ensure that the STRING request format is not invalid. |
| `51421` | Invalid Parameter | `API Call: Invalid Parameter` | Please use only supported version for the API call. |
| `-1` | Invalid Parameter | `enc_request: Invalid Request` | Ensure that Request parameter is not invalid. |

### API Failure Reason Codes (`51001`–`51336`)

| Error Code | Long Description | Message | Applicable To |
|---|---|---|---|
| `51001` | Reference Number: Required parameter missing | Ensure that the Reference Number parameter is not blank. | Confirm, Cancel, Refund, Status, UpdateBillingDetails, UpdateMerchantParams, InvoiceLookUp |
| `51002` | Reference Number: Invalid Parameter | Ensure that the Reference Number parameter is numeric. | Confirm, Cancel, Refund, Status, OrderLookUp, UpdateBillingDetails, UpdateMerchantParams, InvoiceLookUp, GetPendingOrders |
| `51003` | Reference Number: Invalid Parameter | Ensure that the Reference Number parameter does not exceed 25 characters. | Confirm, Cancel, Refund, Status, OrderLookUp, UpdateBillingDetails, UpdateMerchantParams, InvoiceLookUp, GetPendingOrders |
| `51004` | Order Number: Invalid Parameter | Ensure that reference no/order number is mandatory. | Status |
| `51006` | Start/From Date: Required parameter missing | Ensure that start/from date is provided. | OrderLookUp |
| `51007` | Start/From Date: Invalid Parameter | Ensure that Start/From date is in `dd-mm-yyyy` format. | OrderLookUp |
| `51008` | End/To Date: Invalid Parameter | Ensure that End/To date is in `dd-mm-yyyy` format. | OrderLookUp |
| `51009` | Mobile number: Required parameter missing | Ensure that Mobile Number parameter is not blank. | GenerateQuickInvoice, GenerateRecurringInvoice, GenerateInvoice, Order Lookup |
| `51010` | Mobile number: Invalid Parameter | Ensure that Mobile number parameter contains 10 digits. | InvoiceLookUp, GenerateQuickInvoice, GenerateRecurringInvoice, GenerateInvoice, GetPendingOrders, OrderLookUp |
| `51011` | Email id: Required parameter missing | Ensure that Email id is provided. | GenerateQuickInvoice, GenerateRecurringInvoice |
| `51012` | Email id: Invalid Parameter | Ensure that only letters, numbers, hyphen, dot, one `@` and underscore are provided for Email id parameter. | InvoiceLookUp, GenerateQuickInvoice, GenerateRecurringInvoice, GetPendingOrders, Order Lookup |
| `51013` | Email id: Invalid Parameter | Ensure that Email id parameter does not exceed 70 characters. | InvoiceLookUp, GenerateQuickInvoice, GenerateRecurringInvoice, GetPendingOrders |
| `51014` | Amount: Required parameter missing | Ensure that Amount parameter is not blank. | GenerateQuickInvoice, GenerateRecurringInvoice, GenerateInvoice, Refund Order |
| `51015` | Amount: Invalid Parameter | Ensure that the Amount parameter is in Decimal. | Confirm, Cancel, Refund, OrderLookUp, InvoiceLookUp |
| `51017` | Order Number: Invalid Parameter | Ensure only letters, numbers, hyphen and underscore are provided for Order Number parameter. | Status, GetPendingOrders, OrderLookUp |
| `51018` | Order Number: Invalid Parameter | Ensure that Order Number parameter does not exceed 30 characters. | Status, GetPendingOrders, OrderLookUp |
| `51020` | Minimum amount: Invalid Parameter | Ensure that Minimum amount parameter has Decimal value. | Order Lookup |
| `51022` | Maximum amount: Invalid Parameter | Ensure that Maximum amount parameter has Decimal value. | Order Lookup |
| `51024` | Page Number: Invalid Parameter | Ensure that Page Number parameter is greater than zero. | Order Lookup |
| `51026` | Invoice id: Invalid Parameter | Ensure that invoice id parameter is numeric. | Invoice Lookup |
| `51028` | Invoice Number: Invalid Parameter | Ensure that only letters, number hyphen and underscore are provided for invoice Number parameter. | Order Lookup |
| `51029` | Invoice Number: Invalid Parameter | Ensure that Invoice number parameter does not exceed 30 characters. | Invoice Lookup |
| `51031` | Invoice type: Invalid Parameter | Ensure that values for invoice type parameter are `TASK`/`ITEM`. | InvoiceLookUp |
| `51032` | Currency: Required parameter missing | Ensure that Currency parameter is not blank. | GenerateQuickInvoice, GenerateRecurringInvoice, GenerateInvoice |
| `51033` | Currency: Invalid Parameter | Ensure that Currency is assigned to the merchant. | GenerateQuickInvoice, GenerateRecurringInvoice, GenerateInvoice |
| `51034` | Valid for: Required parameter missing | Ensure that `valid for` parameter is not blank. | GenerateQuickInvoice, GenerateRecurringInvoice, GenerateInvoice |
| `51035` | Valid for: Invalid Parameter | Ensure that `valid for` parameter is Numeric. | GenerateQuickInvoice, GenerateRecurringInvoice, GenerateInvoice |
| `51036` | Valid for: Invalid Parameter | Ensure that `valid for` parameter does not exceed 4 digits. | GenerateQuickInvoice, GenerateRecurringInvoice, GenerateInvoice |
| `51037` | Valid type: Required parameter missing | Ensure that valid type parameter value is not blank. | GenerateQuickInvoice, GenerateRecurringInvoice, GenerateInvoice |
| `51038` | Valid type: Invalid Parameter | Ensure that values for valid type parameter are `days`/`hours`/`minutes`. | GenerateQuickInvoice, GenerateRecurringInvoice, GenerateInvoice |
| `51039` | Bill delivery type: Required parameter missing | Ensure that bill delivery Type parameter is not blank. | GenerateQuickInvoice |
| `51040` | Bill delivery type: Invalid Parameter | Ensure that value for bill delivery type parameter is `SMS`/`EMAIL`. | GenerateQuickInvoice |
| `51041`–`51058` | Billing Details Validation (`Name`, `Address`, `City`, `Zip/PIN`, `State`, `Country`) | Required/character/length validation rules for billing fields. | UpdateBillingDetails, GenerateQuickInvoice, GenerateRecurringInvoice, PendingOrder |
| `51059`–`51064` | Customer ID & Card ID Validation | Numeric / max 25 digits. | GetCustomerPaymentOptions, DeleteCustomerPaymentOption, DeleteCustomer |
| `51065`–`51067` | Merchant Params Validation | Required, alphanumeric/comma/hyphen/backslash/dot, max 100 chars. | UpdateMerchantParams |
| `51068`–`51073` | Bill ID & Merchant Reference Number Validation | Numeric/alphanumeric rules, max 25 chars. | UpdateInvoiceReferenceNumber, InvoiceLookUp, GenerateRecurringInvoice, GenerateInvoice |
| `51074`–`51084` | Invoice SMS / Email / File Attachment Rules | Content/subject/desc limits, allowed extensions (`doc`, `jpg`, `jpeg`, `docx`, `pdf`, `png`), max 1MB. | GenerateQuickInvoice, GenerateRecurringInvoice, GenerateInvoice |
| `51085` | Refund Reference Number: Required parameter missing | Ensure that `refund reference no` parameter is not blank. | Refund |
| `51086` | Refund Reference Number: Invalid Parameter | Ensure that Only letters and numbers are provided for refund Reference Number parameter. | Refund |
| `51087` | Refund reference number: Invalid Parameter | Ensure that Refund reference number parameter does not exceed 100 characters. | Refund orders |
| `51088`–`51169` | Recurring & Line-Item Invoice Parameters | Frequency, occurrences, task/item rates, taxes, discounts, due dates. | GenerateRecurringInvoice, GenerateInvoice |
| `51205` | Order List: Invalid Parameter | Please provide at least one order list. | Confirm, Cancel |
| `51206` | Order List: Invalid Parameter | Ensure that Reference Number parameter is not repeated. | Confirm, Cancel |
| `51301` | Order List: Invalid Parameter | `'Order is already confirmed:' + {Tracking Id} + '#.'` | Confirm |
| `51302` | Order List: Invalid Parameter | `'Order is already Cancelled:' + {Tracking Id} + '#.'` | Cancel |
| `51303` | Order List: Invalid Parameter | `'Invalid order status:' + {Tracking Id} + '#.'` | Confirm, Cancel |
| `51304` | Order List: Invalid Parameter | `'Invalid order/tracking id :' + {Tracking Id} + '#.'` | Confirm, Cancel |
| `51305` | Order List: Invalid Parameter | `'Pending Risk Mitigation:' + {Tracking Id} + '#.'` | Confirm, Cancel |
| `51306` | Order List: Invalid Parameter | `'Order Amt Mismatch:' + {Tracking Id} + '#.'` | Confirm, Cancel |
| `51307` | Order List: Invalid Parameter | Pending risk mitigation. | Confirm, Cancel |
| `51308` | Order List: Invalid Parameter | No record was found for the given criteria. | Refund, Status, OrderLookUp |
| `51309` | Reference number: Invalid Parameter | Ensure that merchant reference number parameter is not repeated. | Refund |
| `51310` | Reference number: Invalid Parameter | Refund not allowed. | Refund |
| `51311` | Reference number: Invalid Parameter | Multiple refunds are not allowed for the gateway. | Refund |
| `51312` | Reference number: Invalid Parameter | Cannot initiate refund request for the given order. | Refund |
| `51313` | Order List: Invalid Parameter | No records found. | Order Status, OrderLookUp |
| `51314` | Reference number: Invalid Parameter | Refund limit exceeds. | Refund |
| `51315` | Reference number: Invalid Parameter | `This is a disputed order. You can refund only up to {Currency}{Refund amount limit}.` | Refund |
| `51316`–`51327` | Record / Status / Tax / Currency / Customer Validation | UpdateBillingDetails, UpdateMerchantParams, Invoice, DeleteCustomer validation errors. | UpdateBillingDetails, UpdateMerchantParams, Invoice, OrderLookup, DeleteCustomer |
| `51328` | Reference number: Invalid Parameter | Multiple refunds not allowed. | RefundOrder |
| `51336` | Customer Card Id: Invalid Parameter | Card Not Present. | DeleteCustomer payment option |

---

## 2. Integration Document — Testing & Production Environment

### Environments & URLs
CCAvenue test and production environments are separate. Transactions initiated on the test environment are not financially processed.

- **CCAvenue Test URL:** `https://test.ccavenue.com`
- **CCAvenue Production URL:** `https://secure.ccavenue.com`
- Credentials location: **CCAvenue M.A.R.S → Settings → API Keys** (`Merchant ID`, `Access Code`, `Encryption / Working Key`).

### Integration Methods
1. **CCAvenue Billing Page (Non-Seamless):** Hosted billing/checkout page by CCAvenue.
2. **CCAvenue iFrame Checkout:** Pre-configured embedded form handling PCI compliance and saved cards.
3. **Custom Checkout Form:** Merchant-built checkout form posting encrypted payloads to CCAvenue.

### Vault Feature for Storing Cards
Available in seamless and non-seamless implementations by passing `customer_identifier`.

| Name | Description | Type (Length) |
|---|---|---|
| `customer_identifier` | Unique identifier (`Email ID`, `Customer ID`, or `Mobile number`) | Alphanumeric, `@` and `.` allowed (70) |

### Checkout Response Parameters

| Name | Description | Type (Length) |
|---|---|---|
| `order_id` | Merchant order identifier (must be unique per request) | Alphanumeric (40) |
| `tracking_id` | Unique payment reference generated by CCAvenue | Numeric (12) |
| `bank_ref_no` | Bank transaction reference number | Alphanumeric |
| `order_status` | `Success`, `Failure`, `Aborted`, `Invalid` | Alphabets (15) |
| `failure_message` | Reason for failure | Alphanumeric |
| `payment_mode` | `Credit Card`, `EMI`, `Net banking`, `Debit Card`, `Cash Card`, `Wallet`, `IVRS`, `UPI` | Alphabets |
| `card_name` | Card/Bank name (Visa, Mastercard, Amex, ICICI, HDFC, SBI, etc.) | Alphanumeric |
| `status_code` | Bank authorization code | Numeric (3) |
| `status_message` | Bank authorization status message | Alphanumeric (150) |
| `currency` | `INR`, `USD`, `SGD`, `GBP`, `EUR` | Alphabets (3) |
| `amount` | Order amount | Numeric (12, 2) |
| `billing_name`, `billing_address`, `billing_city`, `billing_state`, `billing_zip`, `billing_country`, `billing_tel`, `billing_email`, `billing_notes` | Customer billing info | String |
| `delivery_name`, `delivery_address`, `delivery_city`, `delivery_state`, `delivery_zip`, `delivery_country`, `delivery_tel` | Shipping info | String |
| `merchant_param1`..`merchant_param5` | Extra merchant metadata | Alphanumeric (100 each) |
| `vault` | `Y` if card saved, else `N` | Character (1) |
| `offer_type`, `offer_code`, `discount_value` | Promotion/discount metadata | String / Numeric |
| `retry` | `Y` = Retry transaction, `N` = First attempt | Character (1) |
| `response_code` | Bank response type code | Numeric (5) |
| `mer_amount` | Encrypted request amount echoed back | Numeric (12, 2) |
| `sub_account_id` | Sub-account ID | Alphanumeric (20) |
| `eci_value` | 3D Secure ECI value | Numeric (2) |
| `si_created`, `si_status`, `si_ref_no`, `si_sub_ref_no`, `si_mer_ref_no`, `si_error_desc` | Standing Instruction (SI) subscription fields | String |
| `bene_account`, `bene_name`, `bene_ifsc`, `bene_bank`, `bene_branch` | NEFT beneficiary fields (NEFT only) | String |
| `inv_mer_reference_no` | Invoice merchant reference (Invoice only) | Alphanumeric (100) |
| `trans_date` | Completion timestamp (`dd/MM/yyyy HH:mm:ss`) | DateTime |
| `trans_fee`, `service_tax` | Optional fees/tax | Numeric (12, 2) |
| `bin_supported` | `D` (Domestic), `I` (International), `B` (Both) | Alphabet (1) |
| `bin_country` | Card issuing country | Alphabets (255) |
| `customer_card_id` | Vault card reference ID | Numeric (12, 2) |

### Checkout Error Codes (`10002`–`31034`)

| Error Code | Short Message | Long Message | Resolution |
|---|---|---|---|
| `10002` | Authentication Failed | Merchant Authentication failed | Wrong `merchant_id`, wrong `access_code`, or unregistered origin/redirect URL. |
| `10003` | No Payment Option | No Payment Option | Ensure payment options are enabled on the merchant account. |
| `10004` | UPI Limit Exceeded | Amount exceeds Rs. 1,00,000 for UPI | Keep UPI transaction amount `<= 100000`. |
| `21001`–`21032` | Missing Parameter | Required parameter missing (`order_id`, `currency`, `amount`, billing/delivery/card/EMI/OTP fields) | Ensure the corresponding required parameter is not blank. |
| `31001`–`31032` | Invalid Parameter | Invalid parameter format (`order_id`, `currency`, `amount`, billing/delivery/card/EMI/OTP fields) | Ensure parameter format and allowed characters match CCAvenue spec. |
| `31034` | Invalid Parameter | Selected EMI facility not valid for entered card | Bank does not allow EMI on the entered card. |

### Integration Kits
Download from CCAvenue M.A.R.S **Resources → Web Integration Kit** (`dashboard.ccavenue.com/resources/integrationKit.do`) for Node.js, PHP, Python, JSP, ASP.NET, Ruby on Rails, or Perl.

### Best Practices for Transaction Integrity
1. **Use a unique `order_id` (and `tid` within 24h)** for each transaction attempt — CCAvenue does not enforce `order_id` uniqueness itself.
2. **Store the `order_id` before redirecting** to CCAvenue so `Order Status Tracker` (`orderStatusTracker`) can reconcile dropped/missing callbacks.
3. **Verify `currency`, `amount`, and `order_id`** in the decrypted response against your database record before confirming the order.
4. **Validate SSL certificates** when connecting to CCAvenue servers.
5. **Store `access_code` and `working_key` securely** on the server only (never expose in client-side code/views) and rotate keys periodically.
6. **Use Order Status Tracker (`orderStatusTracker`)** to confirm ambiguous transactions.
7. **PCI DSS compliance:** Never store CVV; encrypt card details if storing via seamless integration.
8. **Strong Admin Passwords:** Use complex passwords (min 8 chars, mixed case, numbers, symbols) for M.A.R.S login.

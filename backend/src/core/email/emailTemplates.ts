import fs from "fs";
import path from "path";
import { ENV } from "../config/env";

let cachedInlineLogoBase64: string | null | undefined;

export function getInlineBrandLogoBase64(): string | null {
  if (cachedInlineLogoBase64 !== undefined) return cachedInlineLogoBase64;
  const candidates = [
    path.resolve(process.cwd(), "public", "Store4riders-Logo.jpg"),
    path.resolve(process.cwd(), "frontend", "public", "Store4riders-Logo.jpg"),
    path.resolve(process.cwd(), "..", "frontend", "public", "Store4riders-Logo.jpg"),
  ];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        cachedInlineLogoBase64 = fs.readFileSync(candidate).toString("base64");
        return cachedInlineLogoBase64;
      }
    } catch {}
  }
  cachedInlineLogoBase64 = null;
  return null;
}

/**
 * Store4Riders Centralized Transactional Email Templates
 * Premium motorcycle riding gear branding, mobile responsive, clean typography.
 */

function getEmailBrandUrls() {
  const rawFrontend = (ENV.FRONTEND_URL || "").trim().replace(/\/+$/, "");
  const isIpStaging = /\d+\.\d+\.\d+\.\d+|sslip\.io|nip\.io/i.test(rawFrontend);
  const isPublicHttps =
    rawFrontend.startsWith("https://") &&
    !rawFrontend.includes("localhost") &&
    !rawFrontend.includes("127.0.0.1");
  const siteUrl = rawFrontend || "https://store4riders.com";
  const logoUrl =
    (process.env.EMAIL_LOGO_URL || "").trim() ||
    (isPublicHttps && !isIpStaging
      ? `${siteUrl}/Store4riders-Logo.jpg`
      : "https://store4riders-media.s3.ap-south-1.amazonaws.com/branding/Store4riders-Logo.jpg");
  return { siteUrl, logoUrl };
}

export const EmailSubjects = {
  orderConfirmed: (orderNumber: string) =>
    `Order Confirmed: #${orderNumber} — Official Tax Invoice Attached | Store4Riders`,
  orderConfirmedOnline: (orderNumber: string) =>
    `Order Confirmed: #${orderNumber} | Store4Riders`,
  orderConfirmedCod: (orderNumber: string) =>
    `Order Confirmed (Cash on Delivery): #${orderNumber} — Tax Invoice Attached | Store4Riders`,
  orderConfirmedCodSummary: (orderNumber: string) =>
    `Order Confirmed (Cash on Delivery): #${orderNumber} | Store4Riders`,
  shipmentDispatched: (orderNumber: string, awb?: string, invoiceAttached?: boolean) =>
    `Your Gear Has Shipped! Order #${orderNumber}${awb ? ` (AWB: ${awb})` : ""}${invoiceAttached ? " — Official Tax Invoice Attached" : ""} | Store4Riders`,
  orderDelivered: (orderNumber: string) =>
    `Chequered flag! Order #${orderNumber} Delivered | Store4Riders`,
  orderCancelled: (orderNumber: string) =>
    `Order Cancelled: #${orderNumber} | Store4Riders`,
  destinationHubReached: (orderNumber: string, city: string) =>
    `Almost at your pit stop! Order #${orderNumber} reached ${city} hub | Store4Riders`,
  abandonedCart: () =>
    `Did you leave something behind? | Store4Riders`,
  serviceReviewRequest: (orderNumber: string) =>
    `How was your ride with us? Review Order #${orderNumber} | Store4Riders`,
  productReviewRequest: (orderNumber: string, productName: string, itemCount?: number) =>
    itemCount && itemCount > 1
      ? `How is your new gear treating you? Review Order #${orderNumber} | Store4Riders`
      : `How is your ${productName} treating you? Order #${orderNumber} | Store4Riders`,
  paymentFailed: (orderNumber: string) =>
    `Hit a pothole? Payment Failed for Order #${orderNumber} | Store4Riders`,
  refundProcessed: (orderNumber: string) =>
    `Refund Initiated: Order #${orderNumber} | Store4Riders`,
  exchangeRequested: (orderNumber: string) =>
    `Exchange Request Received: Order #${orderNumber} | Store4Riders`,
  exchangeDispatched: (orderNumber: string, awb?: string) =>
    `Replacement Gear Dispatched: Order #${orderNumber}${awb ? ` (AWB: ${awb})` : ""} | Store4Riders`,
  resendInvoice: (orderNumber: string) =>
    `Tax Invoice for Order #${orderNumber} | Store4Riders`,
  newsletterWelcome: () =>
    `Welcome to Store4Riders | Riding Gear Drops & Exclusive Offers`,
  newsletterCampaign: (subject: string) => subject,
};

export interface OrderEmailData {
  orderNumber: string;
  customerName?: string;
  items?: Array<{
    name: string;
    variantName?: string;
    sku?: string;
    quantity: number;
    price?: number;
    unitPrice?: number;
  }>;
  pricing?: {
    subtotal?: number;
    shipping?: number;
    tax?: number;
    discount?: number;
    couponCode?: string;
    codHandlingFee?: number;
    total: number;
    codPartialPaymentAmount?: number;
    codAmountToCollect?: number;
  };
  shippingAddress?: {
    fullName?: string;
    addressLine1?: string;
    addressLine2?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    phone?: string;
  };
  paymentMethod?: string;
  invoiceUrl?: string;
  invoiceAttached?: boolean;
  logoSrcOverride?: string;
  returnWindowDays?: number;
}

function escapeEmailHtml(val?: string | null): string {
  if (!val) return "";
  return String(val)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export const emailWrapper = (content: string, options?: { logoSrcOverride?: string }): string => {
  const { siteUrl, logoUrl } = getEmailBrandUrls();
  const resolvedLogoSrc = options?.logoSrcOverride || logoUrl;
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>Store4Riders Notification</title>
</head>
<body bgcolor="#f1f5f9" style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b; -webkit-font-smoothing: antialiased;">
  <table width="100%" cellpadding="0" cellspacing="0" bgcolor="#f1f5f9" style="background-color: #f1f5f9; padding: 30px 15px;">
    <tr>
      <td align="center">
        <table width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="max-width: 600px; background-color: #ffffff; border-radius: 10px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05); border: 1px solid #e2e8f0;">
          <!-- Header with Official Store4Riders Logo on matching dark surface (prevents white flash) -->
          <tr>
            <td bgcolor="#161616" style="background-color: #161616; padding: 20px 30px; text-align: center; border-bottom: 3px solid #AB1509;">
              <a href="${siteUrl}" target="_blank" style="text-decoration: none; display: inline-block; background-color: #161616;">
                <img 
                  src="${resolvedLogoSrc}" 
                  alt="Store4Riders" 
                  width="180" 
                  height="49"
                  style="display: block; width: 180px; max-width: 100%; height: auto; margin: 0 auto; border: 0; color: #ffffff; font-size: 18px; font-weight: 800; letter-spacing: 0.5px; background-color: #161616;"
                />
              </a>
              <p style="margin: 8px 0 0 0; font-size: 10px; text-transform: uppercase; letter-spacing: 2px; color: #94a3b8; font-weight: 600;">
                Motorcycle Riding Gear &amp; Accessories
              </p>
            </td>
          </tr>

          <!-- Main Content Body -->
          <tr>
            <td style="padding: 30px 30px 20px 30px;">
              ${content}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 20px 30px; text-align: center; font-size: 12px; color: #64748b; line-height: 1.6;">
              <p style="margin: 0 0 8px 0; font-weight: 600; color: #334155;">
                Store4Riders Customer Care
              </p>
              <p style="margin: 0 0 8px 0;">
                Questions about your order? Reach us at <a href="mailto:support@store4riders.com" style="color: #AB1509; text-decoration: none; font-weight: 600;">support@store4riders.com</a>
              </p>
              <p style="margin: 0; font-size: 11px; color: #94a3b8;">
                &copy; ${new Date().getFullYear()} Store4Riders. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`;
};

/**
 * 1. Order Confirmation & Official Tax Invoice Template (Direct PDF Attachment Notice)
 */
export function renderOrderConfirmedEmail(data: OrderEmailData): string {
  const isCod = String(data.paymentMethod || "").toLowerCase() === "cod";
  const advancePaid = isCod ? (data.pricing?.codPartialPaymentAmount || 0) : data.pricing?.total;
  const balanceDue = isCod
    ? (data.pricing?.codAmountToCollect !== undefined
        ? data.pricing.codAmountToCollect
        : Math.max(0, (data.pricing?.total || 0) - (advancePaid || 0)))
    : 0;

  const returnDays = data.returnWindowDays;
  const policyNotice = typeof returnDays === "number" && returnDays > 0
    ? `Store4Riders operates under an official ${returnDays}-Day Size & Gear Exchange Policy. (No monetary returns/refunds).`
    : typeof returnDays === "number" && returnDays === 0
      ? `This order is under a Final Sale policy. Size exchanges are not applicable.`
      : `Store4Riders operates under an official Size & Gear Exchange Policy.`;

  const itemsHtml = (data.items || []).map((item) => `
    <tr>
      <td style="padding: 10px 0; border-bottom: 1px solid #f1f5f9; font-size: 13px; color: #1e293b;">
        <strong>${escapeEmailHtml(item.name)}</strong>
        ${item.variantName ? `<br><span style="font-size: 11px; color: #64748b;">${escapeEmailHtml(item.variantName)}</span>` : ""}
        ${item.sku ? `<br><span style="font-size: 10px; color: #94a3b8;">SKU: ${escapeEmailHtml(item.sku)}</span>` : ""}
      </td>
      <td style="padding: 10px 0; border-bottom: 1px solid #f1f5f9; font-size: 13px; color: #64748b; text-align: center;">
        ${item.quantity}
      </td>
      <td style="padding: 10px 0; border-bottom: 1px solid #f1f5f9; font-size: 13px; font-weight: 600; color: #1e293b; text-align: right;">
        ₹${((Number(item.price ?? item.unitPrice) || 0) * (Number(item.quantity) || 1)).toFixed(2)}
      </td>
    </tr>
  `).join("");

  const subtotalVal = typeof data.pricing?.subtotal === "number" ? data.pricing.subtotal : undefined;
  const discountVal = Number(data.pricing?.discount || 0);
  const shippingVal = typeof data.pricing?.shipping === "number" ? data.pricing.shipping : undefined;
  const codHandlingVal = Number(data.pricing?.codHandlingFee || 0);
  const taxVal = Number(data.pricing?.tax || 0);
  const totalVal = Number(data.pricing?.total || 0);

  const content = `
    <h2 style="margin: 0 0 10px 0; font-size: 20px; font-weight: 700; color: #0f172a;">
      Order Confirmed! 🎉
    </h2>
    <p style="margin: 0 0 20px 0; font-size: 14px; color: #475569; line-height: 1.5;">
      Hello <strong>${escapeEmailHtml(data.customerName || data.shippingAddress?.fullName || "Rider")}</strong>,<br>
      Thank you for shopping at Store4Riders. We have received your order <strong>#${escapeEmailHtml(data.orderNumber)}</strong> and it is being prepared for dispatch.
    </p>

    ${data.invoiceAttached !== false ? `
    <!-- Attached PDF Highlight Banner -->
    <div style="background-color: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 14px 18px; margin-bottom: 24px;">
      <table width="100%" cellpadding="0" cellspacing="0">
        <tr>
          <td width="32" valign="middle">
            <span style="font-size: 24px;">📎</span>
          </td>
          <td valign="middle" style="font-size: 13px; color: #991b1b; line-height: 1.4;">
            <strong>Official GST Tax Invoice Attached:</strong><br>
            Your Tax Invoice (PDF) has been attached directly to this email for your accounting and records. You can view or save it directly from your email app.
          </td>
        </tr>
      </table>
    </div>
    ` : ""}

    <!-- Order Items Table -->
    <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom: 20px;">
      <thead>
        <tr style="border-bottom: 2px solid #e2e8f0;">
          <th style="padding: 8px 0; text-align: left; font-size: 12px; text-transform: uppercase; color: #64748b;">Item</th>
          <th style="padding: 8px 0; text-align: center; font-size: 12px; text-transform: uppercase; color: #64748b;">Qty</th>
          <th style="padding: 8px 0; text-align: right; font-size: 12px; text-transform: uppercase; color: #64748b;">Price</th>
        </tr>
      </thead>
      <tbody>
        ${itemsHtml}
      </tbody>
    </table>

    <!-- Pricing Summary Card -->
    <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin-bottom: 24px;">
      <table width="100%" cellpadding="0" cellspacing="0" style="font-size: 13px;">
        ${subtotalVal !== undefined ? `
        <tr>
          <td style="padding: 4px 0; color: #64748b;">Subtotal:</td>
          <td style="padding: 4px 0; font-weight: 600; color: #334155; text-align: right;">₹${subtotalVal.toFixed(2)}</td>
        </tr>
        ` : ""}
        ${discountVal > 0 ? `
        <tr>
          <td style="padding: 4px 0; color: #15803d;">Discount${data.pricing?.couponCode ? ` (${escapeEmailHtml(data.pricing.couponCode)})` : ""}:</td>
          <td style="padding: 4px 0; font-weight: 600; color: #15803d; text-align: right;">-₹${discountVal.toFixed(2)}</td>
        </tr>
        ` : ""}
        ${shippingVal !== undefined ? `
        <tr>
          <td style="padding: 4px 0; color: #64748b;">Shipping:</td>
          <td style="padding: 4px 0; font-weight: 600; color: ${shippingVal === 0 ? "#15803d" : "#334155"}; text-align: right;">${shippingVal === 0 ? "FREE" : `₹${shippingVal.toFixed(2)}`}</td>
        </tr>
        ` : ""}
        ${codHandlingVal > 0 ? `
        <tr>
          <td style="padding: 4px 0; color: #64748b;">COD Handling Fee:</td>
          <td style="padding: 4px 0; font-weight: 600; color: #334155; text-align: right;">₹${codHandlingVal.toFixed(2)}</td>
        </tr>
        ` : ""}
        ${taxVal > 0 ? `
        <tr>
          <td style="padding: 4px 0; color: #64748b;">GST / Tax:</td>
          <td style="padding: 4px 0; font-weight: 600; color: #334155; text-align: right;">₹${taxVal.toFixed(2)}</td>
        </tr>
        ` : ""}
        <tr style="border-top: 1px solid #e2e8f0;">
          <td style="padding: 8px 0 4px 0; color: #0f172a; font-weight: 700;">Order Total:</td>
          <td style="padding: 8px 0 4px 0; font-weight: 800; color: #0f172a; text-align: right;">₹${totalVal.toFixed(2)}</td>
        </tr>
        <tr>
          <td style="padding: 4px 0; color: #64748b;">Payment Method:</td>
          <td style="padding: 4px 0; font-weight: 600; color: #0f172a; text-align: right;">${isCod ? "Cash on Delivery (COD)" : escapeEmailHtml((data.paymentMethod || "Online Payment").toUpperCase())}</td>
        </tr>
        ${isCod ? `
          <tr>
            <td style="padding: 4px 0; color: #15803d; font-weight: 600;">Advance Paid Online:</td>
            <td style="padding: 4px 0; font-weight: 700; color: #15803d; text-align: right;">₹${(advancePaid || 0).toFixed(2)}</td>
          </tr>
          <tr style="border-top: 1px dashed #cbd5e1;">
            <td style="padding: 8px 0 4px 0; color: #b91c1c; font-weight: 700;">Balance Due on Delivery:</td>
            <td style="padding: 8px 0 4px 0; font-weight: 800; color: #b91c1c; font-size: 14px; text-align: right;">₹${balanceDue.toFixed(2)}</td>
          </tr>
        ` : `
          <tr>
            <td style="padding: 4px 0; color: #15803d; font-weight: 600;">Payment Status:</td>
            <td style="padding: 4px 0; font-weight: 700; color: #15803d; text-align: right;">Paid Online</td>
          </tr>
        `}
      </table>
    </div>

    <!-- Shipping Address Summary -->
    ${data.shippingAddress ? `
      <div style="margin-bottom: 24px; font-size: 13px; color: #475569; line-height: 1.5;">
        <strong style="color: #0f172a;">Shipping To:</strong><br>
        ${escapeEmailHtml(data.shippingAddress.fullName)}<br>
        ${escapeEmailHtml(data.shippingAddress.addressLine1)}${data.shippingAddress.addressLine2 ? `, ${escapeEmailHtml(data.shippingAddress.addressLine2)}` : ""}<br>
        ${escapeEmailHtml(data.shippingAddress.city)}, ${escapeEmailHtml(data.shippingAddress.state)}${data.shippingAddress.postalCode ? ` - ${escapeEmailHtml(data.shippingAddress.postalCode)}` : ""}<br>
        ${data.shippingAddress.phone ? `Phone: ${escapeEmailHtml(data.shippingAddress.phone)}` : ""}
      </div>
    ` : ""}

    <!-- Exchange Policy Notice -->
    <p style="margin: 0; padding-top: 12px; border-top: 1px solid #f1f5f9; font-size: 11px; color: #64748b; line-height: 1.5;">
      * ${policyNotice}
    </p>
  `;

  return emailWrapper(content, { logoSrcOverride: data.logoSrcOverride });
}

/**
 * 2. Shipment Dispatched & Live Tracking Email
 */
export function renderShipmentDispatchedEmail(data: {
  orderNumber: string;
  customerName?: string;
  courierName: string;
  trackingAwb: string;
  trackingUrl?: string;
  itemsCount?: number;
  invoiceAttached?: boolean;
  logoSrcOverride?: string;
}): string {
  const content = `
    <h2 style="margin: 0 0 10px 0; font-size: 20px; font-weight: 700; color: #0f172a;">
      Your Gear Is On The Way! 🏍️📦
    </h2>
    <p style="margin: 0 0 20px 0; font-size: 14px; color: #475569; line-height: 1.5;">
      Hello <strong>${escapeEmailHtml(data.customerName || "Rider")}</strong>,<br>
      Your Store4Riders parcel for Order <strong>#${escapeEmailHtml(data.orderNumber)}</strong> has been handed over to our courier partner.
    </p>

    ${data.invoiceAttached ? `
    <!-- Attached PDF Highlight Banner -->
    <div style="background-color: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 14px 18px; margin-bottom: 24px;">
      <table width="100%" cellpadding="0" cellspacing="0">
        <tr>
          <td width="32" valign="middle">
            <span style="font-size: 24px;">📎</span>
          </td>
          <td valign="middle" style="font-size: 13px; color: #991b1b; line-height: 1.4;">
            <strong>Official GST Tax Invoice Attached:</strong><br>
            Your Tax Invoice (PDF) has been attached directly to this email for your accounting and records. You can view or save it directly from your email app.
          </td>
        </tr>
      </table>
    </div>
    ` : ""}

    <!-- Tracking Card -->
    <div style="background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 20px; margin-bottom: 24px; text-align: center;">
      <p style="margin: 0 0 4px 0; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; color: #64748b;">Courier Partner</p>
      <h3 style="margin: 0 0 12px 0; font-size: 18px; color: #0f172a;">${escapeEmailHtml(data.courierName)}</h3>
      
      <p style="margin: 0 0 4px 0; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; color: #64748b;">Tracking AWB Number</p>
      <p style="margin: 0 0 20px 0; font-size: 20px; font-weight: 800; color: #AB1509; letter-spacing: 1px; font-family: monospace;">
        ${escapeEmailHtml(data.trackingAwb)}
      </p>

      ${data.trackingUrl ? `
        <a href="${escapeEmailHtml(data.trackingUrl)}" target="_blank" style="background-color: #AB1509; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: 700; font-size: 13px; display: inline-block;">
          Track Parcel Live &rarr;
        </a>
      ` : ""}
    </div>

    <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.5;">
      Please ensure someone is available at the delivery address to receive the parcel. For Cash on Delivery orders, keep the exact cash amount ready.
    </p>
  `;

  return emailWrapper(content, { logoSrcOverride: data.logoSrcOverride });
}

export const GOOGLE_REVIEW_URL = "https://g.page/r/CXxXGZlUKbXUEB0/review";

function getFirstName(fullName?: string): string {
  return String(fullName || "").trim().split(/\s+/)[0] || "Rider";
}

/**
 * 3. Payment Failed Alert (Matches client WhatsApp copy + Direct Retry Link)
 */
export function renderPaymentFailedEmail(data: {
  orderNumber: string;
  customerName?: string;
  totalAmount?: string;
  reason?: string;
  retryUrl: string;
}): string {
  const firstName = escapeEmailHtml(getFirstName(data.customerName));
  const safeOrderNum = escapeEmailHtml(data.orderNumber);
  const safeAmount = data.totalAmount ? ` of <strong>₹${escapeEmailHtml(data.totalAmount)}</strong>` : "";
  const safeReason = escapeEmailHtml(
    data.reason || "Payment was not completed by customer or bank server timed out."
  );
  const safeRetryUrl = escapeEmailHtml(data.retryUrl);

  const content = `
    <h2 style="margin: 0 0 10px 0; font-size: 20px; font-weight: 700; color: #b91c1c;">
      Hit a pothole, ${firstName}? 🛠️
    </h2>
    <p style="margin: 0 0 16px 0; font-size: 14px; color: #475569; line-height: 1.6;">
      Your payment${safeAmount} for order <strong>#${safeOrderNum}</strong> was unsuccessful, but we&apos;ve saved your cart so you don&apos;t lose your gear.
    </p>

    <div style="background-color: #fff1f2; border: 1px solid #fecdd3; border-radius: 8px; padding: 14px 16px; margin-bottom: 22px; font-size: 13px; color: #9f1239;">
      <strong>Reason:</strong> ${safeReason}
    </div>

    <div style="text-align: center; margin-bottom: 22px;">
      <a href="${safeRetryUrl}" target="_blank" style="background-color: #AB1509; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: 700; font-size: 14px; display: inline-block;">
        Retry Your Payment
      </a>
    </div>

    <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.6;">
      Need assistance? Contact us.<br>
      Team Store4Riders<br>
      <em>ATGATT - All The Gear All The Time!</em>
    </p>
  `;

  return emailWrapper(content);
}

/**
 * 3b. Order Delivered Email (Exact match with client WhatsApp order_delivered guidelines)
 */
export function renderOrderDeliveredEmail(data: {
  orderNumber: string;
  customerName?: string;
  orderUrl: string;
}): string {
  const firstName = escapeEmailHtml(getFirstName(data.customerName));
  const safeOrderNum = escapeEmailHtml(data.orderNumber);
  const safeOrderUrl = escapeEmailHtml(data.orderUrl);

  const content = `
    <h2 style="margin: 0 0 12px 0; font-size: 20px; font-weight: 700; color: #15803d;">
      Chequered flag! 🏁
    </h2>
    <p style="margin: 0 0 14px 0; font-size: 14px; color: #475569; line-height: 1.6;">
      Hey <strong>${firstName}</strong>, your order <strong>#${safeOrderNum}</strong> has been delivered to your garage!
    </p>
    <div style="background-color: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 16px; margin: 16px 0 20px 0; font-size: 13px; color: #78350f; line-height: 1.6;">
      <p style="margin: 0 0 8px 0; font-weight: 700;">To protect you from fraud, please follow these guidelines:</p>
      <ol style="margin: 0; padding-left: 18px;">
        <li style="margin-bottom: 8px;">Before opening, check that the red security stickers on the top and bottom of the box are intact. If the parcel is tampered, unsealed, damaged or torn, do not open it and contact us right away.</li>
        <li style="margin-bottom: 8px;">Record an uncut unboxing video, even if the package looks perfect. Show all sides of the sealed box, the shipping label clearly, the box being opened and the product inside. Without this video, we cannot consider any claim for a wrong or damaged product.</li>
        <li>Try the fit without removing any stickers or tags. Once they are removed, a size exchange is not possible.</li>
      </ol>
    </div>
    <div style="text-align: center; margin: 22px 0 16px 0;">
      <a href="${safeOrderUrl}" target="_blank" style="background-color: #AB1509; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: 700; font-size: 14px; display: inline-block;">
        View Order / Request Exchange
      </a>
    </div>
    <p style="margin: 0; font-size: 13px; color: #475569; line-height: 1.6;">
      Gear up and ride safe, always! 🏍️<br>
      &mdash; Store4Riders.com<br>
      <em style="color: #64748b; font-size: 12px;">ATGATT - All The Gear All The Time!</em>
    </p>
  `;

  return emailWrapper(content);
}

/**
 * 3c. Order Reached Destination Hub Email (Exact match with client WhatsApp template)
 */
export function renderDestinationHubEmail(data: {
  orderNumber: string;
  customerName?: string;
  city: string;
  trackingUrl?: string;
}): string {
  const firstName = escapeEmailHtml(getFirstName(data.customerName));
  const safeOrderNum = escapeEmailHtml(data.orderNumber);
  const safeCity = escapeEmailHtml(data.city || "your city");
  const safeTrackingUrl = data.trackingUrl ? escapeEmailHtml(data.trackingUrl) : "";

  const content = `
    <h2 style="margin: 0 0 12px 0; font-size: 20px; font-weight: 700; color: #0f172a;">
      Almost at your pit stop!
    </h2>
    <p style="margin: 0 0 14px 0; font-size: 14px; color: #475569; line-height: 1.6;">
      Hey <strong>${firstName}</strong>, order <strong>#${safeOrderNum}</strong> has reached the <strong>${safeCity}</strong> delivery hub and will be with you soon.
    </p>
    <div style="background-color: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 16px; margin: 16px 0 20px 0; font-size: 13px; color: #78350f; line-height: 1.6;">
      <p style="margin: 0 0 8px 0; font-weight: 700;">To protect you from fraud, please follow these guidelines:</p>
      <ul style="margin: 0; padding-left: 18px;">
        <li style="margin-bottom: 8px;">Check that the red security stickers on the top and bottom of the box are intact. Do not accept a parcel that is tampered, unsealed, damaged or torn.</li>
        <li style="margin-bottom: 8px;">Record an uncut unboxing video, even if the package looks perfect. Show all sides of the sealed box, the shipping label clearly, the box being opened and the product inside. Without this video, we cannot consider any claim for a wrong or damaged product.</li>
        <li>Try the fit without removing any stickers or tags. Once they are removed, a size exchange is not possible.</li>
      </ul>
    </div>
    ${safeTrackingUrl ? `
      <div style="text-align: center; margin: 22px 0 16px 0;">
        <a href="${safeTrackingUrl}" target="_blank" style="background-color: #AB1509; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: 700; font-size: 14px; display: inline-block;">
          Track Shipment Live
        </a>
      </div>
    ` : ""}
    <p style="margin: 0; font-size: 13px; color: #475569; line-height: 1.6;">
      Ride safe!<br>
      Team Store4Riders.com<br>
      <em style="color: #64748b; font-size: 12px;">ATGATT - All The Gear All The Time!</em>
    </p>
  `;

  return emailWrapper(content);
}

/**
 * 3d. Abandoned Cart Reminder Email (Exact match with client WhatsApp template)
 */
export function renderAbandonedCartEmail(data: {
  customerName?: string;
  itemsSummary: string;
  cartUrl: string;
}): string {
  const firstName = escapeEmailHtml(getFirstName(data.customerName));
  const safeItems = escapeEmailHtml(data.itemsSummary);
  const safeCartUrl = escapeEmailHtml(data.cartUrl);

  const content = `
    <h2 style="margin: 0 0 12px 0; font-size: 20px; font-weight: 700; color: #0f172a;">
      Did you leave something behind? 🚦
    </h2>
    <p style="margin: 0 0 16px 0; font-size: 14px; color: #475569; line-height: 1.6;">
      Hey <strong>${firstName}</strong>, your riding gear is still sitting in your cart. Gear like <strong>${safeItems}</strong> moves fast &mdash; Get yours before stock runs out!
    </p>
    <div style="text-align: center; margin: 22px 0 16px 0;">
      <a href="${safeCartUrl}" target="_blank" style="background-color: #AB1509; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: 700; font-size: 14px; display: inline-block;">
        Finish Your Order
      </a>
    </div>
    <p style="margin: 0; font-size: 13px; color: #475569; line-height: 1.6;">
      Ride safe!<br>
      Team Store4Riders.com<br>
      <em style="color: #64748b; font-size: 12px;">ATGATT - All The Gear All The Time!</em>
    </p>
  `;

  return emailWrapper(content);
}

/**
 * 3e. Service Review Request (Google) Email (Exact match with client WhatsApp template)
 */
export function renderServiceReviewRequestEmail(data: {
  orderNumber: string;
  customerName?: string;
  googleReviewUrl?: string;
}): string {
  const firstName = escapeEmailHtml(getFirstName(data.customerName));
  const safeOrderNum = escapeEmailHtml(data.orderNumber);
  const safeUrl = escapeEmailHtml(data.googleReviewUrl || GOOGLE_REVIEW_URL);

  const content = `
    <h2 style="margin: 0 0 12px 0; font-size: 20px; font-weight: 700; color: #0f172a;">
      How was your ride with us?
    </h2>
    <p style="margin: 0 0 12px 0; font-size: 14px; color: #475569; line-height: 1.6;">
      Hey <strong>${firstName}</strong>, thanks for getting your riding gear from Store4Riders.com with order <strong>#${safeOrderNum}</strong>. We hope it was a smooth experience.
    </p>
    <p style="margin: 0 0 12px 0; font-size: 14px; color: #475569; line-height: 1.6;">
      It would be a great help if you could share your honest review of our service on Google. It takes just a minute:
    </p>
    <p style="margin: 0 0 16px 0; font-size: 14px; color: #475569; line-height: 1.6;">
      Simply tap &ldquo;Review on Google&rdquo;, sign in with your Google account and post your review.
    </p>
    <div style="text-align: center; margin: 22px 0 16px 0;">
      <a href="${safeUrl}" target="_blank" style="background-color: #AB1509; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: 700; font-size: 14px; display: inline-block;">
        Review on Google
      </a>
    </div>
    <p style="margin: 0; font-size: 13px; color: #475569; line-height: 1.6;">
      Thanks in advance. Happy riding!<br>
      Team Store4Riders.com<br>
      <em style="color: #64748b; font-size: 12px;">ATGATT - All The Gear All The Time!</em>
    </p>
  `;

  return emailWrapper(content);
}

/**
 * 3f. Product Review Request (Website) Email (Exact match with client WhatsApp template;
 * renders dedicated "Review This Product" buttons for every unreviewed item on multi-item orders)
 */
export function renderProductReviewRequestEmail(data: {
  orderNumber: string;
  customerName?: string;
  productName: string;
  productReviewUrl: string;
  items?: Array<{ name: string; productReviewUrl: string }>;
}): string {
  const firstName = escapeEmailHtml(getFirstName(data.customerName));
  const safeOrderNum = escapeEmailHtml(data.orderNumber);
  const reviewItems =
    Array.isArray(data.items) && data.items.length > 0
      ? data.items.filter((it) => it?.name && it?.productReviewUrl)
      : [{ name: data.productName, productReviewUrl: data.productReviewUrl }];
  const isMulti = reviewItems.length > 1;

  const bodyHtml = isMulti
    ? `
      <p style="margin: 0 0 16px 0; font-size: 14px; color: #475569; line-height: 1.6;">
        Hey <strong>${firstName}</strong>, you have had some time with your new riding gear from order <strong>#${safeOrderNum}</strong>. How is the fit, comfort and quality on the road?
      </p>
      <div style="margin: 16px 0 20px 0;">
        ${reviewItems
          .map(
            (item) => `
          <div style="border: 1px solid #e2e8f0; background-color: #f8fafc; border-radius: 8px; padding: 14px 16px; margin-bottom: 10px;">
            <p style="margin: 0 0 10px 0; font-size: 14px; font-weight: 700; color: #0f172a; line-height: 1.4;">
              ${escapeEmailHtml(item.name)}
            </p>
            <a href="${escapeEmailHtml(item.productReviewUrl)}" target="_blank" style="background-color: #AB1509; color: #ffffff; padding: 9px 18px; text-decoration: none; border-radius: 6px; font-weight: 700; font-size: 13px; display: inline-block;">
              Review This Product
            </a>
          </div>
        `
          )
          .join("")}
      </div>
    `
    : `
      <p style="margin: 0 0 12px 0; font-size: 14px; color: #475569; line-height: 1.6;">
        Hey <strong>${firstName}</strong>, you have had some time with the <strong>${escapeEmailHtml(reviewItems[0].name)}</strong> from order <strong>#${safeOrderNum}</strong>. How is the fit, comfort and quality on the road?
      </p>
      <div style="text-align: center; margin: 22px 0 16px 0;">
        <a href="${escapeEmailHtml(reviewItems[0].productReviewUrl)}" target="_blank" style="background-color: #AB1509; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: 700; font-size: 14px; display: inline-block;">
          Share Your Product Review
        </a>
      </div>
    `;

  const content = `
    <h2 style="margin: 0 0 12px 0; font-size: 20px; font-weight: 700; color: #0f172a;">
      How is your new gear treating you?
    </h2>
    ${bodyHtml}
    <p style="margin: 0 0 14px 0; font-size: 13px; color: #475569; line-height: 1.6;">
      Your feedback helps fellow riders pick the right gear.
    </p>
    <p style="margin: 0; font-size: 13px; color: #475569; line-height: 1.6;">
      Ride safe!<br>
      Team Store4Riders.com<br>
      <em style="color: #64748b; font-size: 12px;">ATGATT - All The Gear All The Time!</em>
    </p>
  `;

  return emailWrapper(content);
}

/**
 * 3g. Order Cancelled Email (Exact match with client WhatsApp order_cancelled template)
 */
export function renderOrderCancelledEmail(data: {
  orderNumber: string;
  customerName?: string;
  itemsSummary: string;
  reason?: string;
  refundNote?: string;
  shopUrl?: string;
}): string {
  const firstName = escapeEmailHtml(getFirstName(data.customerName));
  const safeOrderNum = escapeEmailHtml(data.orderNumber);
  const safeItems = escapeEmailHtml(data.itemsSummary || "your riding gear");
  const safeReason = escapeEmailHtml(data.reason || "Cancelled upon request");
  const safeRefundNote = escapeEmailHtml(
    data.refundNote ||
      "If any online payment was made, your refund will be processed to your original payment method within 1–5 business days."
  );
  const safeShopUrl = data.shopUrl ? escapeEmailHtml(data.shopUrl) : "";

  const content = `
    <h2 style="margin: 0 0 12px 0; font-size: 20px; font-weight: 700; color: #b91c1c;">
      Order Cancelled ❌
    </h2>
    <p style="margin: 0 0 14px 0; font-size: 14px; color: #475569; line-height: 1.6;">
      Hey <strong>${firstName}</strong>, your order <strong>#${safeOrderNum}</strong> for <strong>${safeItems}</strong> has been cancelled.
    </p>
    <div style="background-color: #fff1f2; border: 1px solid #fecdd3; border-radius: 8px; padding: 14px 16px; margin: 16px 0 18px 0; font-size: 13px; color: #9f1239;">
      <strong>Reason:</strong> ${safeReason}
    </div>
    <p style="margin: 0 0 18px 0; font-size: 13px; color: #475569; line-height: 1.6;">
      ${safeRefundNote}
    </p>
    ${safeShopUrl ? `
      <div style="text-align: center; margin: 22px 0 16px 0;">
        <a href="${safeShopUrl}" target="_blank" style="background-color: #AB1509; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: 700; font-size: 14px; display: inline-block;">
          Visit Store4Riders
        </a>
      </div>
    ` : ""}
    <p style="margin: 0; font-size: 13px; color: #475569; line-height: 1.6;">
      Need help or want to re-order? Visit Store4Riders.com.<br>
      Team Store4Riders.com<br>
      <em style="color: #64748b; font-size: 12px;">ATGATT - All The Gear All The Time!</em>
    </p>
  `;

  return emailWrapper(content);
}

/**
 * 4. Refund Processed Confirmation
 */
export function renderRefundProcessedEmail(data: {
  orderNumber: string;
  customerName?: string;
  amount: number;
  refundRefId: string;
}): string {
  const content = `
    <h2 style="margin: 0 0 10px 0; font-size: 20px; font-weight: 700; color: #15803d;">
      Refund Initiated Successfully ✅
    </h2>
    <p style="margin: 0 0 20px 0; font-size: 14px; color: #475569; line-height: 1.5;">
      Hello <strong>${data.customerName || "Rider"}</strong>,<br>
      A refund of <strong>₹${data.amount.toFixed(2)}</strong> has been initiated for Order <strong>#${data.orderNumber}</strong>.
    </p>

    <div style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 16px; margin-bottom: 20px; font-size: 13px; color: #166534;">
      <p style="margin: 0 0 6px 0;"><strong>Refund Reference (Bank ARN):</strong> ${data.refundRefId}</p>
      <p style="margin: 0;"><strong>Estimated Credit Time:</strong> 1 to 5 business days per RBI TAT guidelines.</p>
    </div>

    <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.5;">
      The amount will credit back directly to your original payment source (UPI account, Credit/Debit card, or Net Banking).
    </p>
  `;

  return emailWrapper(content);
}

/**
 * Strips dangerous tags/attributes from admin-authored newsletter HTML while keeping safe formatting.
 */
function sanitizeNewsletterHtml(html: string): string {
  return String(html || "")
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, "")
    .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "");
}

function buildUnsubscribeFooter(email: string, unsubscribeToken?: string): string {
  const { siteUrl } = getEmailBrandUrls();
  if (unsubscribeToken) {
    const unsubUrl = `${siteUrl}/newsletter/unsubscribe?email=${encodeURIComponent(email)}&token=${encodeURIComponent(unsubscribeToken)}`;
    return `
    <p style="margin: 0; font-size: 11px; color: #94a3b8; text-align: center; line-height: 1.5;">
      You received this email because you subscribed at Store4Riders.
      <a href="${unsubUrl}" target="_blank" style="color: #64748b; text-decoration: underline;">Unsubscribe</a>
    </p>`;
  }
  return `
    <p style="margin: 0; font-size: 11px; color: #94a3b8; text-align: center; line-height: 1.5;">
      You received this confirmation because you subscribed at Store4Riders. To unsubscribe at any time, contact <a href="mailto:support@store4riders.com" style="color: #64748b; text-decoration: underline;">support@store4riders.com</a>.
    </p>`;
}

/**
 * 5. Newsletter Subscription Welcome Email
 */
export function renderNewsletterWelcomeEmail(email: string, unsubscribeToken?: string): string {
  const { siteUrl } = getEmailBrandUrls();
  const content = `
    <h2 style="margin: 0 0 10px 0; font-size: 20px; font-weight: 700; color: #0f172a;">
      Welcome to Store4Riders
    </h2>
    <p style="margin: 0 0 16px 0; font-size: 14px; color: #475569; line-height: 1.6;">
      Hello,<br>
      Thank you for subscribing to Store4Riders. Your email address (<strong>${escapeEmailHtml(email)}</strong>) is now registered for priority updates:
    </p>

    <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 18px; margin-bottom: 24px;">
      <ul style="margin: 0; padding-left: 18px; font-size: 13px; color: #334155; line-height: 1.8;">
        <li><strong>New Gear Launches:</strong> Early access to ECE 22.06 helmets, CE-certified riding jackets, boots &amp; gloves.</li>
        <li><strong>Subscriber Offers:</strong> Seasonal promotions and exclusive member coupon codes.</li>
        <li><strong>Rider Guides:</strong> Gear sizing advice, care tips, and touring essentials.</li>
      </ul>
    </div>

    <div style="text-align: center; margin-bottom: 24px;">
      <a href="${siteUrl}/products" target="_blank" style="background-color: #AB1509; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: 700; font-size: 14px; display: inline-block;">
        Explore Riding Gear &rarr;
      </a>
    </div>

    ${buildUnsubscribeFooter(email, unsubscribeToken)}
  `;

  return emailWrapper(content);
}

const CAMPAIGN_BADGE_MAP: Record<string, { label: string; bg: string; border: string; text: string }> = {
  new_arrival: { label: "NEW ARRIVALS", bg: "#FEF2F2", border: "#FECACA", text: "#AB1509" },
  promo: { label: "EXCLUSIVE OFFER", bg: "#FFF7ED", border: "#FED7AA", text: "#C2410C" },
  guide: { label: "RIDER GUIDE", bg: "#EFF6FF", border: "#BFDBFE", text: "#1D4ED8" },
  announcement: { label: "STORE4RIDERS DISPATCH", bg: "#F8FAFC", border: "#CBD5E1", text: "#334155" },
};

/**
 * 5b. Newsletter Broadcast Campaign Email (Enterprise Responsive Layout)
 */
export function renderNewsletterCampaignEmail(data: {
  email: string;
  unsubscribeToken?: string;
  category?: string;
  headline: string;
  bodyHtml: string;
  ctaText?: string;
  ctaUrl?: string;
  badgeText?: string;
  accentColor?: string;
  heroImageUrl?: string;
  promoCode?: string;
}): string {
  const { siteUrl } = getEmailBrandUrls();
  const safeBody = sanitizeNewsletterHtml(data.bodyHtml);
  const accent = /^#[0-9a-fA-F]{6}$/.test((data.accentColor || "").trim())
    ? (data.accentColor || "").trim()
    : "#AB1509";
  const rawCtaUrl = (data.ctaUrl || "").trim();
  const resolvedCtaUrl = rawCtaUrl
    ? rawCtaUrl.startsWith("/")
      ? `${siteUrl}${rawCtaUrl}`
      : /^https?:\/\//i.test(rawCtaUrl)
        ? rawCtaUrl
        : `${siteUrl}/products`
    : "";

  const badge = CAMPAIGN_BADGE_MAP[data.category || "announcement"] || CAMPAIGN_BADGE_MAP.announcement;
  const resolvedBadgeLabel = (data.badgeText || "").trim() || badge.label;

  const rawHero = (data.heroImageUrl || "").trim();
  const safeHeroUrl =
    /^https?:\/\//i.test(rawHero) || rawHero.startsWith("/")
      ? rawHero.startsWith("/")
        ? `${siteUrl}${rawHero}`
        : rawHero
      : "";

  const heroBlock = safeHeroUrl
    ? `
    <div style="margin: 0 0 20px 0; border-radius: 8px; overflow: hidden; border: 1px solid #e2e8f0;">
      <img src="${escapeEmailHtml(safeHeroUrl)}" alt="${escapeEmailHtml(data.headline)}" width="540" style="display: block; width: 100%; max-width: 100%; height: auto; border: 0;" />
    </div>`
    : "";

  const promoClean = (data.promoCode || "").trim();
  const promoBlock = promoClean
    ? `
    <table width="100%" cellpadding="0" cellspacing="0" bgcolor="#fef2f2" style="background-color: #fef2f2; border: 1px dashed ${accent}; border-radius: 8px; margin: 18px 0;">
      <tr>
        <td align="center" style="padding: 14px 16px;">
          <p style="margin: 0 0 4px 0; font-size: 11px; text-transform: uppercase; letter-spacing: 1.2px; color: #64748b; font-weight: 700;">
            Use Promo Code at Checkout
          </p>
          <p style="margin: 0; font-size: 20px; font-weight: 800; letter-spacing: 1.5px; color: ${accent};">
            ${escapeEmailHtml(promoClean)}
          </p>
        </td>
      </tr>
    </table>`
    : "";

  const ctaBlock =
    data.ctaText && resolvedCtaUrl
      ? `
    <table width="100%" cellpadding="0" cellspacing="0" style="margin: 24px 0 20px 0;">
      <tr>
        <td align="center">
          <a href="${escapeEmailHtml(resolvedCtaUrl)}" target="_blank" style="background-color: ${accent}; color: #ffffff; padding: 14px 32px; text-decoration: none; border-radius: 8px; font-weight: 700; font-size: 14px; letter-spacing: 0.3px; display: inline-block;">
            ${escapeEmailHtml(data.ctaText)} &rarr;
          </a>
        </td>
      </tr>
    </table>`
      : "";

  const content = `
    <!-- Quick Category Nav Strip -->
    <table width="100%" cellpadding="0" cellspacing="0" style="border-bottom: 1px solid #e2e8f0; margin-bottom: 20px;">
      <tr>
        <td align="center" style="padding: 0 0 14px 0; font-size: 11px; font-weight: 700; letter-spacing: 0.6px; text-transform: uppercase;">
          <a href="${siteUrl}/motorcycle-helmets" target="_blank" style="color: #334155; text-decoration: none; padding: 0 8px;">Helmets</a>
          <span style="color: #cbd5e1;">|</span>
          <a href="${siteUrl}/riding-gear/riding-jackets" target="_blank" style="color: #334155; text-decoration: none; padding: 0 8px;">Jackets</a>
          <span style="color: #cbd5e1;">|</span>
          <a href="${siteUrl}/riding-gear/riding-gloves" target="_blank" style="color: #334155; text-decoration: none; padding: 0 8px;">Gloves</a>
          <span style="color: #cbd5e1;">|</span>
          <a href="${siteUrl}/riding-gear/motorcycle-riding-boots" target="_blank" style="color: #334155; text-decoration: none; padding: 0 8px;">Boots</a>
          <span style="color: #cbd5e1;">|</span>
          <a href="${siteUrl}/products?onSale=true" target="_blank" style="color: ${accent}; text-decoration: none; padding: 0 8px;">Sale</a>
        </td>
      </tr>
    </table>

    ${heroBlock}
    <div style="margin-bottom: 14px;">
      <span style="display: inline-block; background-color: ${badge.bg}; border: 1px solid ${badge.border}; color: ${accent}; font-size: 10px; font-weight: 800; letter-spacing: 1.4px; text-transform: uppercase; padding: 5px 11px; border-radius: 999px;">
        ${escapeEmailHtml(resolvedBadgeLabel)}
      </span>
    </div>

    <h2 style="margin: 0 0 12px 0; font-size: 24px; font-weight: 800; color: #0f172a; line-height: 1.28; letter-spacing: -0.3px;">
      ${escapeEmailHtml(data.headline)}
    </h2>
    <div style="width: 44px; height: 3px; background-color: ${accent}; border-radius: 2px; margin-bottom: 20px;"></div>

    <div style="font-size: 15px; color: #334155; line-height: 1.7; margin-bottom: 16px;">
      ${safeBody}
    </div>

    ${promoBlock}
    ${ctaBlock}

    <!-- Store4Riders Trust Strip -->
    <table width="100%" cellpadding="0" cellspacing="0" bgcolor="#f8fafc" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin: 20px 0 14px 0;">
      <tr>
        <td width="33%" align="center" style="padding: 12px 6px; font-size: 11px; font-weight: 700; color: #334155; border-right: 1px solid #e2e8f0;">
          100% Genuine Gear
        </td>
        <td width="34%" align="center" style="padding: 12px 6px; font-size: 11px; font-weight: 700; color: #334155; border-right: 1px solid #e2e8f0;">
          COD &amp; EMI Available
        </td>
        <td width="33%" align="center" style="padding: 12px 6px; font-size: 11px; font-weight: 700; color: #334155;">
          Pan-India Dispatch
        </td>
      </tr>
    </table>

    <!-- Social & Store Links -->
    <p style="margin: 0 0 12px 0; font-size: 11px; color: #64748b; text-align: center;">
      Follow Store4Riders:
      <a href="https://www.instagram.com/store4riders/" target="_blank" style="color: #334155; font-weight: 600; text-decoration: none; margin: 0 6px;">Instagram</a> &bull;
      <a href="https://www.facebook.com/store4riders/" target="_blank" style="color: #334155; font-weight: 600; text-decoration: none; margin: 0 6px;">Facebook</a>
    </p>

    ${buildUnsubscribeFooter(data.email, data.unsubscribeToken)}
  `;

  return emailWrapper(content);
}

/**
 * 6. Support Ticket Confirmation Email
 */
export function renderSupportTicketReceivedEmail(data: {
  customerName: string;
  ticketId: string;
  subject: string;
  orderNumber?: string;
}): string {
  const content = `
    <h2 style="margin: 0 0 10px 0; font-size: 20px; font-weight: 700; color: #0f172a;">
      Support Request Received
    </h2>
    <p style="margin: 0 0 18px 0; font-size: 14px; color: #475569; line-height: 1.6;">
      Hello <strong>${escapeEmailHtml(data.customerName)}</strong>,<br>
      Thank you for contacting Store4Riders Customer Care. We have logged your support request and our team will respond shortly.
    </p>

    <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #AB1509; border-radius: 8px; padding: 16px; margin-bottom: 20px; font-size: 13px; color: #334155; line-height: 1.6;">
      <p style="margin: 0 0 4px 0; font-size: 15px; font-weight: 700; color: #0f172a;">Ticket ID: ${escapeEmailHtml(data.ticketId)}</p>
      <p style="margin: 0 0 4px 0;"><strong>Subject:</strong> ${escapeEmailHtml(data.subject)}</p>
      ${data.orderNumber ? `<p style="margin: 0;"><strong>Related Order:</strong> #${escapeEmailHtml(data.orderNumber)}</p>` : ""}
    </div>

    <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.5;">
      Please keep your Ticket ID handy for any follow-up on this request.
    </p>
  `;

  return emailWrapper(content);
}

/**
 * 7. Generic Branded Order / Exchange Transactional Notice Email
 */
export function renderTransactionalNoticeEmail(data: {
  title: string;
  customerName?: string;
  paragraphs: string[];
  highlightBox?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  tone?: "neutral" | "success" | "warning" | "danger";
}): string {
  const toneStyles = {
    neutral: "background-color: #f8fafc; border: 1px solid #e2e8f0; color: #334155;",
    success: "background-color: #f0fdf4; border: 1px solid #bbf7d0; color: #166534;",
    warning: "background-color: #fffbeb; border: 1px solid #fde68a; color: #92400e;",
    danger: "background-color: #fff1f2; border: 1px solid #fecdd3; color: #9f1239;",
  }[data.tone || "neutral"];

  const paragraphsHtml = data.paragraphs
    .map((p) => `<p style="margin: 0 0 12px 0; font-size: 14px; color: #475569; line-height: 1.6;">${escapeEmailHtml(p)}</p>`)
    .join("");

  const content = `
    <h2 style="margin: 0 0 12px 0; font-size: 20px; font-weight: 700; color: #0f172a;">
      ${escapeEmailHtml(data.title)}
    </h2>
    <p style="margin: 0 0 14px 0; font-size: 14px; color: #475569; line-height: 1.6;">
      Hello <strong>${escapeEmailHtml(data.customerName || "Customer")}</strong>,
    </p>
    ${paragraphsHtml}
    ${data.highlightBox ? `
      <div style="${toneStyles} border-radius: 8px; padding: 14px 16px; margin: 16px 0 20px 0; font-size: 13px; line-height: 1.6;">
        ${escapeEmailHtml(data.highlightBox)}
      </div>
    ` : ""}
    ${data.ctaLabel && data.ctaUrl ? `
      <div style="text-align: center; margin: 22px 0 8px 0;">
        <a href="${escapeEmailHtml(data.ctaUrl)}" target="_blank" style="background-color: #AB1509; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: 700; font-size: 14px; display: inline-block;">
          ${escapeEmailHtml(data.ctaLabel)}
        </a>
      </div>
    ` : ""}
  `;

  return emailWrapper(content);
}

/**
 * 8. Registration OTP Verification Email
 */
export function renderRegistrationOtpEmail(data: {
  email: string;
  otp: string;
  expiryMinutes: number;
  logoSrcOverride?: string;
}): string {
  const safeEmail = escapeEmailHtml(data.email);
  const safeOtp = escapeEmailHtml(data.otp);
  const content = `
    <h2 style="margin: 0 0 10px 0; font-size: 20px; font-weight: 700; color: #0f172a;">
      Verify Your Email Address
    </h2>
    <p style="margin: 0 0 20px 0; font-size: 14px; color: #475569; line-height: 1.6;">
      Use the 6-digit verification code below to finish creating your Store4Riders account for <strong>${safeEmail}</strong>:
    </p>

    <div style="text-align: center; margin: 22px 0; padding: 18px 20px; background-color: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 8px;">
      <span style="display: inline-block; font-family: 'Courier New', Courier, monospace; font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #0f172a;">
        ${safeOtp}
      </span>
    </div>

    <p style="margin: 0 0 16px 0; font-size: 13px; color: #475569; line-height: 1.5;">
      This verification code expires in <strong>${data.expiryMinutes} minutes</strong> and can only be used once.
    </p>

    <div style="background-color: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 12px 14px; font-size: 12px; color: #92400e; line-height: 1.5;">
      <strong>Security Note:</strong> Never share this code with anyone. Store4Riders will never call or message you asking for your OTP.
    </div>
  `;

  return emailWrapper(content, { logoSrcOverride: data.logoSrcOverride });
}

/**
 * 9. Password Reset Email
 */
export function renderPasswordResetEmail(data: {
  customerName?: string;
  email: string;
  resetUrl: string;
  expiryMinutes?: number;
  logoSrcOverride?: string;
}): string {
  const safeName = escapeEmailHtml(data.customerName || "Rider");
  const safeEmail = escapeEmailHtml(data.email);
  const safeUrl = escapeEmailHtml(data.resetUrl);
  const ttl = data.expiryMinutes || 60;

  const content = `
    <h2 style="margin: 0 0 10px 0; font-size: 20px; font-weight: 700; color: #0f172a;">
      Reset Your Password
    </h2>
    <p style="margin: 0 0 18px 0; font-size: 14px; color: #475569; line-height: 1.6;">
      Hello <strong>${safeName}</strong>,<br>
      We received a request to reset the password for your Store4Riders account (<strong>${safeEmail}</strong>). Click the button below to set a new password:
    </p>

    <div style="text-align: center; margin: 26px 0;">
      <a href="${safeUrl}" target="_blank" style="display: inline-block; background-color: #AB1509; color: #ffffff; font-size: 14px; font-weight: 700; text-decoration: none; padding: 13px 30px; border-radius: 6px; letter-spacing: 0.3px;">
        Set New Password
      </a>
    </div>

    <p style="margin: 0 0 8px 0; font-size: 12px; color: #64748b; line-height: 1.5;">
      If the button doesn&apos;t work, copy and paste this link into your browser:
    </p>
    <p style="word-break: break-all; font-size: 11px; color: #AB1509; background-color: #f8fafc; padding: 10px 12px; border-radius: 6px; border: 1px solid #e2e8f0; margin: 0 0 18px 0;">
      <a href="${safeUrl}" style="color: #AB1509; text-decoration: underline;">${safeUrl}</a>
    </p>

    <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.5;">
      This link will expire in <strong>${ttl} minutes</strong>. If you did not request a password reset, you can safely ignore this email.
    </p>
  `;

  return emailWrapper(content, { logoSrcOverride: data.logoSrcOverride });
}

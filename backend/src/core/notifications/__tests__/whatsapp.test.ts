import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  normalizeWhatsAppPhone,
  sendAuthOtpWhatsApp,
  sendExchangeUpdateWhatsApp,
  sendOrderConfirmedWhatsApp,
  sendOrderDeliveredWhatsApp,
  sendOrderShippedWhatsApp,
  sendPaymentFailedWhatsApp,
  sendInvoicePdfWhatsApp,
  sendWhatsAppTemplate,
} from "../whatsapp";

describe("WhatsApp Template Notification Service", () => {
  const originalEnv = { ...process.env };
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    delete process.env.WHATSAPP_PROVIDER;
    delete process.env.WHATSAPP_META_PHONE_NUMBER_ID;
    delete process.env.WHATSAPP_META_ACCESS_TOKEN;
    delete process.env.WHATSAPP_AISENSY_API_KEY;
    delete process.env.WHATSAPP_TEMPLATE_ORDER_CONFIRMED;
    delete process.env.WHATSAPP_TEMPLATE_LANGUAGE;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.unstubAllGlobals();
  });

  it("normalizes Indian mobile numbers cleanly and rejects invalid ones", () => {
    expect(normalizeWhatsAppPhone("9876543210")).toBe("919876543210");
    expect(normalizeWhatsAppPhone("09876543210")).toBe("919876543210");
    expect(normalizeWhatsAppPhone("+91 98765-43210")).toBe("919876543210");
    expect(normalizeWhatsAppPhone("12345")).toBeNull();
  });

  it("skips cleanly with zero mock behavior when WHATSAPP_PROVIDER is unset", async () => {
    const res = await sendWhatsAppTemplate({
      phone: "9876543210",
      templateName: "order_confirmed",
      templateParams: ["Vikram", "#OD-1", "INR 1000.00", "Helmet x1"],
    });
    expect(res).toEqual({
      sent: false,
      skipped: true,
      reason: "WHATSAPP_PROVIDER is not configured",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends Meta Cloud API template message when configured via env", async () => {
    process.env.WHATSAPP_PROVIDER = "meta";
    process.env.WHATSAPP_META_PHONE_NUMBER_ID = "1234567890";
    process.env.WHATSAPP_META_ACCESS_TOKEN = "meta-live-token";
    process.env.WHATSAPP_TEMPLATE_ORDER_CONFIRMED = "order_confirmed";
    process.env.WHATSAPP_TEMPLATE_LANGUAGE = "en";

    fetchMock.mockResolvedValue({ ok: true, status: 200 });

    const res = await sendOrderConfirmedWhatsApp({
      orderNumber: "OD-S4R-100",
      items: [{ name: "Rynox Jacket", quantity: 1 }],
      pricing: { total: 8500 },
      shippingAddress: { fullName: "Vikram Kumar", phone: "9876543210" },
    });

    expect(res).toEqual({ sent: true, provider: "meta" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("https://graph.facebook.com/v21.0/1234567890/messages");
    const parsedBody = JSON.parse(init.body);
    expect(parsedBody.to).toBe("919876543210");
    expect(parsedBody.template.name).toBe("order_confirmed");
    expect(parsedBody.template.components[0].parameters.map((p: any) => p.text)).toEqual([
      "Vikram",
      "OD-S4R-100",
      "Rynox Jacket x1",
      "8500",
    ]);
  });

  it("sends AiSensy campaign template message when configured via env", async () => {
    process.env.WHATSAPP_PROVIDER = "aisensy";
    process.env.WHATSAPP_AISENSY_API_KEY = "aisensy-live-key";
    process.env.WHATSAPP_TEMPLATE_ORDER_CONFIRMED = "order_confirmed_v1";

    fetchMock.mockResolvedValue({ ok: true, status: 200 });

    const res = await sendOrderConfirmedWhatsApp({
      orderNumber: "OD-S4R-101",
      items: [{ name: "Axor Helmet", quantity: 2 }],
      pricing: { total: 9600 },
      shippingAddress: { fullName: "Vikram", phone: "+91 9876543210" },
    });

    expect(res).toEqual({ sent: true, provider: "aisensy" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://backend.aisensy.com/campaign/t1/api/v2");
    const parsedBody = JSON.parse(init.body);
    expect(parsedBody.apiKey).toBe("aisensy-live-key");
    expect(parsedBody.campaignName).toBe("order_confirmed_v1");
    expect(parsedBody.destination).toBe("919876543210");
    expect(parsedBody.templateParams).toEqual([
      "Vikram",
      "OD-S4R-101",
      "Axor Helmet x2",
      "9600",
    ]);
  });

  it("sends shipped, delivered, exchange update, auth OTP, and payment failed templates when configured via env", async () => {
    process.env.WHATSAPP_PROVIDER = "aisensy";
    process.env.WHATSAPP_AISENSY_API_KEY = "aisensy-live-key";
    process.env.WHATSAPP_TEMPLATE_ORDER_SHIPPED = "order_dispatched";
    process.env.WHATSAPP_TEMPLATE_ORDER_DELIVERED = "order_delivered";
    process.env.WHATSAPP_TEMPLATE_EXCHANGE_UPDATE = "exchange_update_v1";
    process.env.WHATSAPP_TEMPLATE_PAYMENT_FAILED = "payment_failed";
    process.env.WHATSAPP_TEMPLATE_AUTH_OTP = "login_otp";

    fetchMock.mockResolvedValue({ ok: true, status: 200 });

    const order = {
      orderNumber: "OD-S4R-202",
      pricing: { total: 4200 },
      shippingAddress: { fullName: "Vikram Kumar", phone: "9876543210" },
    };

    const shipRes = await sendOrderShippedWhatsApp(order, {
      courierName: "Delhivery",
      awb: "DLV123456",
      trackingUrl: "https://www.delhivery.com/track/package/DLV123456",
    });
    const delivRes = await sendOrderDeliveredWhatsApp(order);
    const exRes = await sendExchangeUpdateWhatsApp(order, {
      stageLabel: "Replacement Dispatched",
      details: "Delhivery AWB DLV999",
    });
    const failRes = await sendPaymentFailedWhatsApp(order, "Bank declined");
    const otpRes = await sendAuthOtpWhatsApp("9876543210", "482910");

    expect(shipRes.sent).toBe(true);
    expect(delivRes.sent).toBe(true);
    expect(exRes.sent).toBe(true);
    expect(failRes.sent).toBe(true);
    expect(otpRes.sent).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it("sends invoice PDF document media attachment via AiSensy", async () => {
    process.env.WHATSAPP_PROVIDER = "aisensy";
    process.env.WHATSAPP_AISENSY_API_KEY = "aisensy-live-key";
    process.env.WHATSAPP_TEMPLATE_INVOICE_PDF = "invoice_pdf";

    fetchMock.mockResolvedValue({ ok: true, status: 200 });

    const res = await sendInvoicePdfWhatsApp(
      {
        orderNumber: "OD-S4R-303",
        pricing: { total: 1899 },
        shippingAddress: { fullName: "Rahul Sharma", phone: "9876543210" },
      },
      "https://store4riders-media.s3.ap-south-1.amazonaws.com/invoices/inv-303.pdf"
    );

    expect(res).toEqual({ sent: true, provider: "aisensy" });
    const parsedBody = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(parsedBody.campaignName).toBe("invoice_pdf");
    expect(parsedBody.templateParams).toEqual(["Rahul", "OD-S4R-303", "1899"]);
    expect(parsedBody.media).toEqual({
      url: "https://store4riders-media.s3.ap-south-1.amazonaws.com/invoices/inv-303.pdf",
      filename: "Store4Riders_Invoice_OD-S4R-303.pdf",
    });
  });
});

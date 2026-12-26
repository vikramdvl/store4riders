import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  normalizeWhatsAppPhone,
  sendAbandonedCartWhatsApp,
  sendAuthOtpWhatsApp,
  sendExchangeUpdateWhatsApp,
  sendOrderCancelledWhatsApp,
  sendOrderCancelledWhatsAppOnce,
  sendOrderConfirmedWhatsApp,
  sendOrderDeliveredWhatsApp,
  sendOrderDeliveredWhatsAppOnce,
  sendOrderShippedWhatsAppOnce,
  sendOrderReachedDestinationHubWhatsApp,
  sendOrderShippedWhatsApp,
  sendOrderVerificationWhatsApp,
  sendPaymentFailedWhatsApp,
  sendProductReviewRequestWhatsApp,
  sendServiceReviewRequestWhatsApp,
  resolveReviewableOrderItems,
  sendInvoicePdfWhatsApp,
  sendWhatsAppTemplate,
} from "../whatsapp";
import { ProductModel } from "../../../modules/product/product.model";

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
      "Rynox Jacket (Qty: 1)",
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
      "Axor Helmet (Qty: 2)",
      "9600",
    ]);
  });

  it("includes Color, Size (including category-specific keys), and Qty from ProductModel when order items only store productId/variantId/sku", async () => {
    process.env.WHATSAPP_PROVIDER = "aisensy";
    process.env.WHATSAPP_AISENSY_API_KEY = "aisensy-live-key";
    process.env.WHATSAPP_TEMPLATE_ORDER_CONFIRMED = "order_confirmed";
    process.env.WHATSAPP_TEMPLATE_ORDER_VERIFICATION = "order_verification_check";

    const execMock = vi.fn().mockResolvedValue([
      {
        _id: "507f1f77bcf86cd799439011",
        sku: "AXOR-APEX",
        configurableVariationLabels: "helmet_size=Size,color=Color",
        variants: [
          {
            id: "v1",
            sku: "AXOR-APEX-BLK-L",
            attributes: { color: "Matte Black", helmet_size: "L" },
          },
        ],
      },
      {
        _id: "507f1f77bcf86cd799439022",
        sku: "TCX-BOOT",
        configurableVariationLabels: "eu_size_for_boots=EU Size for boots,color=Color",
        variants: [
          {
            id: "v2",
            sku: "TCX-BOOT-42",
            attributes: { color: "Black/Red", eu_size_for_boots: "42" },
          },
        ],
      },
    ]);
    const leanMock = vi.fn().mockReturnValue({ exec: execMock });
    const selectMock = vi.fn().mockReturnValue({ lean: leanMock });
    const findSpy = vi.spyOn(ProductModel, "find").mockReturnValue({ select: selectMock } as any);

    fetchMock.mockResolvedValue({ ok: true, status: 200 });

    const order = {
      orderNumber: "OD-S4R-777",
      items: [
        {
          productId: "507f1f77bcf86cd799439011",
          variantId: "AXOR-APEX-BLK-L",
          sku: "AXOR-APEX-BLK-L",
          name: "Axor Apex Hunter Helmet",
          quantity: 1,
        },
        {
          productId: "507f1f77bcf86cd799439022",
          variantId: "TCX-BOOT-42",
          sku: "TCX-BOOT-42",
          name: "TCX Street 3 Boots",
          quantity: 2,
        },
      ],
      pricing: { total: 17499 },
      shippingAddress: { fullName: "Vikram Kumar", phone: "9876543210" },
    };

    const confirmedRes = await sendOrderConfirmedWhatsApp(order);
    const verifyRes = await sendOrderVerificationWhatsApp(order);

    findSpy.mockRestore();

    expect(confirmedRes).toEqual({ sent: true, provider: "aisensy" });
    expect(verifyRes).toEqual({ sent: true, provider: "aisensy" });

    const confirmedBody = JSON.parse(fetchMock.mock.calls[0][1].body);
    const verifyBody = JSON.parse(fetchMock.mock.calls[1][1].body);
    const expectedSummary =
      "Axor Apex Hunter Helmet (Color: Matte Black, Size: L, Qty: 1), TCX Street 3 Boots (Color: Black/Red, Size: 42, Qty: 2)";
    expect(confirmedBody.templateParams).toEqual(["Vikram", "OD-S4R-777", expectedSummary, "17499"]);
    expect(verifyBody.templateParams).toEqual(["Vikram", "OD-S4R-777", expectedSummary, "17499"]);
  });

  it("formats inline attributes, secondary options (e.g. visor tint/pack), and Map attributes cleanly", async () => {
    process.env.WHATSAPP_PROVIDER = "aisensy";
    process.env.WHATSAPP_AISENSY_API_KEY = "aisensy-live-key";
    process.env.WHATSAPP_TEMPLATE_ORDER_CONFIRMED = "order_confirmed";

    fetchMock.mockResolvedValue({ ok: true, status: 200 });

    const res = await sendOrderConfirmedWhatsApp({
      orderNumber: "OD-S4R-888",
      items: [
        {
          name: "MT Thunder 4 Visor",
          quantity: 1,
          selectedAttributes: { color: "Iridium Blue", visor_tint: "Mirror" },
        },
        {
          name: "Viaterra Claw Tailbag",
          quantity: 3,
          attributes: new Map([
            ["color", "Black"],
            ["size", "72L"],
          ]),
        },
      ],
      pricing: { total: 12000 },
      shippingAddress: { fullName: "Arjun Rao", phone: "9876543210" },
    });

    expect(res).toEqual({ sent: true, provider: "aisensy" });
    const parsedBody = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(parsedBody.templateParams).toEqual([
      "Arjun",
      "OD-S4R-888",
      "MT Thunder 4 Visor (Color: Iridium Blue, Visor Tint: Mirror, Qty: 1), Viaterra Claw Tailbag (Color: Black, Size: 72L, Qty: 3)",
      "12000",
    ]);
  });

  it("handles 4+ items, same product in multiple variants, junk/NaN edge cases, and enforces WhatsApp length safety", async () => {
    process.env.WHATSAPP_PROVIDER = "aisensy";
    process.env.WHATSAPP_AISENSY_API_KEY = "aisensy-live-key";
    process.env.WHATSAPP_TEMPLATE_ORDER_CONFIRMED = "order_confirmed";

    fetchMock.mockResolvedValue({ ok: true, status: 200 });

    // 1. 4 items within character budget should all appear
    const res4 = await sendOrderConfirmedWhatsApp({
      orderNumber: "OD-S4R-400",
      items: [
        { name: "Helmet A", quantity: 1, selectedAttributes: { color: "Black", size: "M" } },
        { name: "Helmet A", quantity: 2, selectedAttributes: { color: "Black", size: "L" } },
        { name: "Chain Lube", quantity: "invalid-qty" as any, selectedAttributes: { color: "Standard", size: "None" } },
        { name: "   \n  ", quantity: 0 },
      ],
      pricing: { total: 5000 },
      shippingAddress: { fullName: "Vikram", phone: "9876543210" },
    });

    expect(res4.sent).toBe(true);
    const body4 = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body4.templateParams[2]).toBe(
      "Helmet A (Color: Black, Size: M, Qty: 1), Helmet A (Color: Black, Size: L, Qty: 2), Chain Lube (Qty: 1), Item (Qty: 1)"
    );

    // 2. Very large multi-item order must cap cleanly below WhatsApp's 1024-char limit with +N more
    const manyItems = Array.from({ length: 18 }, (_, i) => ({
      name: `Alpinestars Touring Pro Riding Jacket Edition ${i + 1}`,
      quantity: 1,
      selectedAttributes: { color: "Fluorescent Yellow", size: "XXL" },
    }));

    const resLarge = await sendOrderConfirmedWhatsApp({
      orderNumber: "OD-S4R-999",
      items: manyItems,
      pricing: { total: 99000 },
      shippingAddress: { fullName: "Vikram", phone: "9876543210" },
    });

    expect(resLarge.sent).toBe(true);
    const bodyLarge = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(bodyLarge.templateParams[2].length).toBeLessThanOrEqual(900);
    expect(bodyLarge.templateParams[2]).toMatch(/\+\d+ more$/);
  });

  it("falls back gracefully without crashing when ProductModel lookup fails", async () => {
    process.env.WHATSAPP_PROVIDER = "aisensy";
    process.env.WHATSAPP_AISENSY_API_KEY = "aisensy-live-key";
    process.env.WHATSAPP_TEMPLATE_ORDER_CONFIRMED = "order_confirmed";

    const execMock = vi.fn().mockRejectedValue(new Error("DB timeout"));
    const leanMock = vi.fn().mockReturnValue({ exec: execMock });
    const selectMock = vi.fn().mockReturnValue({ lean: leanMock });
    const findSpy = vi.spyOn(ProductModel, "find").mockReturnValue({ select: selectMock } as any);

    fetchMock.mockResolvedValue({ ok: true, status: 200 });

    const res = await sendOrderConfirmedWhatsApp({
      orderNumber: "OD-S4R-500",
      items: [
        {
          productId: "507f1f77bcf86cd799439011",
          variantId: "SKU-1",
          name: "Rynox Gloves",
          quantity: 2,
        },
      ],
      pricing: { total: 3500 },
      shippingAddress: { fullName: "Vikram", phone: "9876543210" },
    });

    findSpy.mockRestore();
    expect(res).toEqual({ sent: true, provider: "aisensy" });
    const parsedBody = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(parsedBody.templateParams[2]).toBe("Rynox Gloves (Qty: 2)");
  });

  it("includes order-specific retryUrl in sendPaymentFailedWhatsApp", async () => {
    process.env.WHATSAPP_PROVIDER = "aisensy";
    process.env.WHATSAPP_AISENSY_API_KEY = "aisensy-live-key";
    process.env.WHATSAPP_TEMPLATE_PAYMENT_FAILED = "payment_failed";
    process.env.FRONTEND_URL = "https://www.store4riders.com/";

    fetchMock.mockResolvedValue({ ok: true, status: 200 });

    const res = await sendPaymentFailedWhatsApp(
      {
        orderNumber: "OD-S4R-FAIL1",
        pricing: { total: 4999 },
        shippingAddress: { fullName: "Rohan Mehta", phone: "9876543210" },
      },
      "Bank declined"
    );

    expect(res).toEqual({ sent: true, provider: "aisensy" });
    const parsedBody = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(parsedBody.templateParams).toEqual([
      "Rohan",
      "4999",
      "OD-S4R-FAIL1",
      "https://www.store4riders.com/checkout?failed=true&orderId=OD-S4R-FAIL1",
    ]);
  });

  it("sends abandoned_cart_reminder with customer first name, cart URL, and Color/Size/Qty from cart items", async () => {
    process.env.WHATSAPP_PROVIDER = "aisensy";
    process.env.WHATSAPP_AISENSY_API_KEY = "aisensy-live-key";
    process.env.WHATSAPP_TEMPLATE_ABANDONED_CART = "abandoned_cart_reminder";
    process.env.FRONTEND_URL = "https://www.store4riders.com";

    fetchMock.mockResolvedValue({ ok: true, status: 200 });

    const res = await sendAbandonedCartWhatsApp(
      {
        items: [
          {
            productId: "p1",
            quantity: 2,
            product: {
              name: "Axor Apex Helmet",
              selectedColor: "Matte Black",
              selectedSize: "L",
            },
          },
        ],
      },
      { firstName: "Vikram", lastName: "Kumar", phone: "9876543210" }
    );

    expect(res).toEqual({ sent: true, provider: "aisensy" });
    const parsedBody = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(parsedBody.campaignName).toBe("abandoned_cart_reminder");
    expect(parsedBody.templateParams).toEqual([
      "Vikram",
      "Axor Apex Helmet (Color: Matte Black, Size: L, Qty: 2)",
      "https://www.store4riders.com/cart",
    ]);

    const emptyRes = await sendAbandonedCartWhatsApp({ items: [] }, { firstName: "Vikram", phone: "9876543210" });
    expect(emptyRes).toEqual({ sent: false, skipped: true, reason: "Cart is empty" });
  });

  it("sends order_reached_destination_hub with customer first name, order number, and destination city", async () => {
    process.env.WHATSAPP_PROVIDER = "aisensy";
    process.env.WHATSAPP_AISENSY_API_KEY = "aisensy-live-key";
    process.env.WHATSAPP_TEMPLATE_DESTINATION_HUB = "order_reached_destination_hub";

    fetchMock.mockResolvedValue({ ok: true, status: 200 });

    const res = await sendOrderReachedDestinationHubWhatsApp({
      orderNumber: "OD-S4R-HUB1",
      shippingAddress: { fullName: "Vikram Kumar", phone: "9876543210", city: "Pune" },
    });

    expect(res).toEqual({ sent: true, provider: "aisensy" });
    const parsedBody = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(parsedBody.campaignName).toBe("order_reached_destination_hub");
    expect(parsedBody.templateParams).toEqual(["Vikram", "OD-S4R-HUB1", "Pune"]);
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

  describe("sendOrderDeliveredWhatsAppOnce", () => {
    it("skips when deliveredWaSentAt is already set or template env is missing", async () => {
      const sendSpy = vi.fn().mockResolvedValue({ sent: true, provider: "aisensy" });
      process.env.WHATSAPP_PROVIDER = "aisensy";
      process.env.WHATSAPP_TEMPLATE_ORDER_DELIVERED = "order_delivered";

      const alreadySent = await sendOrderDeliveredWhatsAppOnce(
        { _id: "65f1234567890abcdef12345", orderNumber: "OD-DEL-1", deliveredWaSentAt: new Date() },
        undefined,
        sendSpy
      );
      expect(alreadySent).toEqual({
        sent: false,
        skipped: true,
        reason: "Order delivered WhatsApp already sent",
      });
      expect(sendSpy).not.toHaveBeenCalled();

      delete process.env.WHATSAPP_TEMPLATE_ORDER_DELIVERED;
      const missingEnv = await sendOrderDeliveredWhatsAppOnce(
        { _id: "65f1234567890abcdef12345", orderNumber: "OD-DEL-1" },
        undefined,
        sendSpy
      );
      expect(missingEnv).toEqual({
        sent: false,
        skipped: true,
        reason: "WHATSAPP_TEMPLATE_ORDER_DELIVERED is not configured",
      });
      expect(sendSpy).not.toHaveBeenCalled();
    });

    it("claims atomically via DB timestamp, skips concurrent duplicates, and releases claim on transient failure", async () => {
      const { OrderModel } = await import("../../../modules/order/order.model");
      process.env.WHATSAPP_PROVIDER = "aisensy";
      process.env.WHATSAPP_TEMPLATE_ORDER_DELIVERED = "order_delivered";

      const orderId = "65f1234567890abcdef12345";
      const claimSpy = vi.spyOn(OrderModel, "findOneAndUpdate").mockReturnValueOnce({
        lean: () => ({ exec: vi.fn().mockResolvedValue({ _id: orderId }) }),
      } as any);
      const releaseSpy = vi.spyOn(OrderModel, "updateOne").mockReturnValue({
        exec: vi.fn().mockResolvedValue({ acknowledged: true }),
      } as any);
      const sendSpy = vi.fn().mockResolvedValueOnce({ sent: true, provider: "aisensy" });

      const firstRes = await sendOrderDeliveredWhatsAppOnce(
        { _id: orderId, orderNumber: "OD-DEL-2", shippingAddress: { fullName: "Vikram", phone: "9876543210" } },
        undefined,
        sendSpy
      );
      expect(firstRes).toEqual({ sent: true, provider: "aisensy" });
      expect(claimSpy).toHaveBeenCalledWith(
        {
          _id: orderId,
          $or: [{ deliveredWaSentAt: { $exists: false } }, { deliveredWaSentAt: null }],
        },
        { $set: { deliveredWaSentAt: expect.any(Date) } },
        { new: true }
      );
      expect(sendSpy).toHaveBeenCalledTimes(1);
      expect(releaseSpy).not.toHaveBeenCalled();

      // Second concurrent call loses atomic claim -> skips sending
      claimSpy.mockReturnValueOnce({
        lean: () => ({ exec: vi.fn().mockResolvedValue(null) }),
      } as any);
      const dupRes = await sendOrderDeliveredWhatsAppOnce(
        { _id: orderId, orderNumber: "OD-DEL-2" },
        undefined,
        sendSpy
      );
      expect(dupRes).toEqual({
        sent: false,
        skipped: true,
        reason: "Order delivered WhatsApp already sent",
      });
      expect(sendSpy).toHaveBeenCalledTimes(1);

      // Transient non-skipped failure releases the claim so a retry can send
      claimSpy.mockReturnValueOnce({
        lean: () => ({ exec: vi.fn().mockResolvedValue({ _id: orderId }) }),
      } as any);
      sendSpy.mockResolvedValueOnce({ sent: false, skipped: false, reason: "HTTP 502" });
      const failRes = await sendOrderDeliveredWhatsAppOnce(
        { _id: orderId, orderNumber: "OD-DEL-2" },
        undefined,
        sendSpy
      );
      expect(failRes).toEqual({ sent: false, skipped: false, reason: "HTTP 502" });
      expect(releaseSpy).toHaveBeenCalledWith(
        { _id: orderId },
        { $unset: { deliveredWaSentAt: 1 } }
      );

      claimSpy.mockRestore();
      releaseSpy.mockRestore();
    });

    it("sendOrderShippedWhatsAppOnce claims shippedWaSentAt atomically, skips duplicates, and releases claim on failure", async () => {
      const { OrderModel } = await import("../../../modules/order/order.model");
      const orderId = "65f1234567890abcdef99999";
      const claimSpy = vi.spyOn(OrderModel, "findOneAndUpdate").mockReturnValue({
        lean: () => ({ exec: vi.fn().mockResolvedValue({ _id: orderId }) }),
      } as any);
      const releaseSpy = vi.spyOn(OrderModel, "updateOne").mockReturnValue({
        exec: vi.fn().mockResolvedValue({ modifiedCount: 1 }),
      } as any);
      const sendSpy = vi.fn().mockResolvedValue({ sent: true, provider: "aisensy" });

      const firstRes = await sendOrderShippedWhatsAppOnce(
        { _id: orderId, orderNumber: "OD-SHP-1" },
        { courierName: "Delhivery", awb: "DLV999" },
        undefined,
        sendSpy
      );
      expect(firstRes).toEqual({ sent: true, provider: "aisensy" });
      expect(claimSpy).toHaveBeenCalledWith(
        {
          _id: orderId,
          $or: [{ shippedWaSentAt: { $exists: false } }, { shippedWaSentAt: null }],
        },
        { $set: { shippedWaSentAt: expect.any(Date) } },
        { new: true }
      );

      // Duplicate call loses atomic claim -> skips
      claimSpy.mockReturnValueOnce({
        lean: () => ({ exec: vi.fn().mockResolvedValue(null) }),
      } as any);
      const dupRes = await sendOrderShippedWhatsAppOnce(
        { _id: orderId, orderNumber: "OD-SHP-1" },
        { courierName: "Delhivery", awb: "DLV999" },
        undefined,
        sendSpy
      );
      expect(dupRes).toEqual({
        sent: false,
        skipped: true,
        reason: "Order shipped WhatsApp already sent",
      });
      expect(sendSpy).toHaveBeenCalledTimes(1);

      // Transient non-skipped failure releases claim for retry
      claimSpy.mockReturnValueOnce({
        lean: () => ({ exec: vi.fn().mockResolvedValue({ _id: orderId }) }),
      } as any);
      sendSpy.mockResolvedValueOnce({ sent: false, skipped: false, reason: "HTTP 502" });
      const failRes = await sendOrderShippedWhatsAppOnce(
        { _id: orderId, orderNumber: "OD-SHP-1" },
        { courierName: "Delhivery", awb: "DLV999" },
        undefined,
        sendSpy
      );
      expect(failRes).toEqual({ sent: false, skipped: false, reason: "HTTP 502" });
      expect(releaseSpy).toHaveBeenCalledWith(
        { _id: orderId },
        { $unset: { shippedWaSentAt: 1 } }
      );

      claimSpy.mockRestore();
      releaseSpy.mockRestore();
    });
  });

  describe("post-delivery review request templates", () => {
    it("sends service_review_request with sequential [firstName, orderNumber] and skips when unconfigured", async () => {
      const skipped = await sendServiceReviewRequestWhatsApp({
        orderNumber: "OD-S4R-REV1",
        shippingAddress: { fullName: "Rahul Sharma", phone: "9876543210" },
      });
      expect(skipped.skipped).toBe(true);
      expect(fetchMock).not.toHaveBeenCalled();

      process.env.WHATSAPP_PROVIDER = "aisensy";
      process.env.WHATSAPP_AISENSY_API_KEY = "aisensy-live-key";
      process.env.WHATSAPP_TEMPLATE_SERVICE_REVIEW = "service_review_request";
      fetchMock.mockResolvedValue({ ok: true, status: 200 });

      const res = await sendServiceReviewRequestWhatsApp({
        orderNumber: "OD-S4R-REV1",
        shippingAddress: { fullName: "Rahul Sharma", phone: "9876543210" },
      });
      expect(res).toEqual({ sent: true, provider: "aisensy" });
      const parsedBody = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(parsedBody.campaignName).toBe("service_review_request");
      expect(parsedBody.templateParams).toEqual(["Rahul", "OD-S4R-REV1"]);
    });

    it("sends product_review_request with sequential [firstName, productName, orderNumber, canonicalUrl#customer-reviews]", async () => {
      process.env.WHATSAPP_PROVIDER = "aisensy";
      process.env.WHATSAPP_AISENSY_API_KEY = "aisensy-live-key";
      process.env.WHATSAPP_TEMPLATE_PRODUCT_REVIEW = "product_review_request";
      process.env.FRONTEND_URL = "https://store4riders.com/";
      fetchMock.mockResolvedValue({ ok: true, status: 200 });

      const res = await sendProductReviewRequestWhatsApp(
        {
          orderNumber: "OD-S4R-REV2",
          shippingAddress: { fullName: "Vikram Kumar", phone: "9876543210" },
          items: [
            { productId: "p1", name: "Axor Apex Helmet", slug: "/axor-apex-helmet/" },
            { productId: "p2", name: "Rynox Air GT Jacket", slug: "rynox-air-gt-jacket" },
          ],
        },
        undefined,
        { excludeProductIds: new Set(["p1"]) }
      );

      expect(res).toEqual({ sent: true, provider: "aisensy" });
      const parsedBody = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(parsedBody.campaignName).toBe("product_review_request");
      expect(parsedBody.templateParams).toEqual([
        "Vikram",
        "Rynox Air GT Jacket",
        "OD-S4R-REV2",
        "https://store4riders.com/rynox-air-gt-jacket#customer-reviews",
      ]);
    });

    it("resolves missing product slug from ProductModel and skips cleanly when no valid slug exists", async () => {
      process.env.WHATSAPP_PROVIDER = "aisensy";
      process.env.WHATSAPP_AISENSY_API_KEY = "aisensy-live-key";
      process.env.WHATSAPP_TEMPLATE_PRODUCT_REVIEW = "product_review_request";
      process.env.FRONTEND_URL = "https://store4riders.com";
      fetchMock.mockResolvedValue({ ok: true, status: 200 });

      const findSpy = vi.spyOn(ProductModel, "find").mockReturnValueOnce({
        select: () => ({
          lean: () => ({
            exec: vi.fn().mockResolvedValue([
              { _id: "65f1234567890abcdef99999", name: "MT Thunder 4 Helmet", slug: "mt-thunder-4-helmet" },
            ]),
          }),
        }),
      } as any);

      const res = await sendProductReviewRequestWhatsApp({
        orderNumber: "OD-S4R-REV3",
        shippingAddress: { fullName: "Aman Verma", phone: "9876543210" },
        items: [{ productId: "65f1234567890abcdef99999", name: "MT Thunder 4 Helmet" }],
      });
      expect(res).toEqual({ sent: true, provider: "aisensy" });
      const parsedBody = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(parsedBody.templateParams[3]).toBe("https://store4riders.com/mt-thunder-4-helmet#customer-reviews");

      findSpy.mockReturnValueOnce({
        select: () => ({
          lean: () => ({ exec: vi.fn().mockResolvedValue([]) }),
        }),
      } as any);
      const skippedNoSlug = await sendProductReviewRequestWhatsApp({
        orderNumber: "OD-S4R-REV4",
        shippingAddress: { fullName: "Aman Verma", phone: "9876543210" },
        items: [{ productId: "65f1234567890abcdef88888", name: "Deleted Gear" }],
      });
      expect(skippedNoSlug).toEqual({
        sent: false,
        skipped: true,
        reason: "No reviewable product with a valid slug found",
      });

      findSpy.mockRestore();
    });

    it("truncates product names longer than 100 chars cleanly", async () => {
      process.env.WHATSAPP_PROVIDER = "aisensy";
      process.env.WHATSAPP_AISENSY_API_KEY = "aisensy-live-key";
      process.env.WHATSAPP_TEMPLATE_PRODUCT_REVIEW = "product_review_request";
      fetchMock.mockResolvedValue({ ok: true, status: 200 });

      const longName = "Super Ultra Touring Waterproof All-Weather Adventure Motorcycle Riding Jacket With CE Level 2 Armor Pro Edition";
      await sendProductReviewRequestWhatsApp({
        orderNumber: "OD-S4R-REV5",
        shippingAddress: { fullName: "Ravi", phone: "9876543210" },
        items: [{ productId: "p9", name: longName, slug: "touring-jacket" }],
      });
      const parsedBody = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(parsedBody.templateParams[1].length).toBeLessThanOrEqual(100);
      expect(parsedBody.templateParams[1].endsWith("...")).toBe(true);
    });

    it("skips archived/draft products and bogus slugs when resolving product review URL", async () => {
      process.env.WHATSAPP_PROVIDER = "aisensy";
      process.env.WHATSAPP_AISENSY_API_KEY = "aisensy-live-key";
      process.env.WHATSAPP_TEMPLATE_PRODUCT_REVIEW = "product_review_request";
      process.env.FRONTEND_URL = "https://store4riders.com";
      fetchMock.mockResolvedValue({ ok: true, status: 200 });

      const findSpy = vi.spyOn(ProductModel, "find").mockReturnValueOnce({
        select: () => ({
          lean: () => ({
            exec: vi.fn().mockResolvedValue([
              { _id: "65f1234567890abcdef11111", name: "Archived Helmet", slug: "archived-helmet", status: "archived" },
              { _id: "65f1234567890abcdef22222", name: "Live Jacket", slug: "live-jacket?ref=old#top", status: "published" },
            ]),
          }),
        }),
      } as any);

      const res = await sendProductReviewRequestWhatsApp({
        orderNumber: "OD-S4R-REV6",
        shippingAddress: { fullName: "Aman", phone: "9876543210" },
        items: [
          { productId: "65f1234567890abcdef11111", name: "Archived Helmet", slug: "archived-helmet" },
          { productId: "bad-id", name: "Bad Slug Item", slug: "undefined" },
          { productId: "65f1234567890abcdef22222", name: "Live Jacket", slug: "live-jacket?ref=old#top" },
        ],
      });

      expect(res).toEqual({ sent: true, provider: "aisensy" });
      const parsedBody = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(parsedBody.templateParams[1]).toBe("Live Jacket");
      expect(parsedBody.templateParams[3]).toBe("https://store4riders.com/live-jacket#customer-reviews");

      findSpy.mockRestore();
    });

    it("resolveReviewableOrderItems returns all unique live unreviewed products and deduplicates variants", async () => {
      const items = await resolveReviewableOrderItems(
        {
          items: [
            { productId: "p1", name: "Axor Helmet - Black M", slug: "axor-helmet" },
            { productId: "p1", name: "Axor Helmet - Red L", slug: "axor-helmet" },
            { productId: "p2", name: "Rynox Gloves", slug: "rynox-gloves" },
            { productId: "p3", name: "Already Reviewed Boots", slug: "boots" },
          ],
        },
        new Set(["p3"])
      );
      expect(items).toEqual([
        { productId: "p1", name: "Axor Helmet - Black M", slug: "axor-helmet" },
        { productId: "p2", name: "Rynox Gloves", slug: "rynox-gloves" },
      ]);
    });
  });

  describe("order_cancelled template and atomic dedup", () => {
    it("sends sequential [firstName, orderNumber, itemsSummary, reason] and skips when unconfigured", async () => {
      const skipped = await sendOrderCancelledWhatsApp({
        orderNumber: "OD-CXL-1",
        items: [{ name: "Axor Helmet", quantity: 1 }],
        shippingAddress: { fullName: "Rahul Sharma", phone: "9876543210" },
      });
      expect(skipped.skipped).toBe(true);
      expect(fetchMock).not.toHaveBeenCalled();

      process.env.WHATSAPP_PROVIDER = "aisensy";
      process.env.WHATSAPP_AISENSY_API_KEY = "aisensy-live-key";
      process.env.WHATSAPP_TEMPLATE_ORDER_CANCELLED = "order_cancelled";
      fetchMock.mockResolvedValue({ ok: true, status: 200 });

      const res = await sendOrderCancelledWhatsApp(
        {
          orderNumber: "OD-CXL-1",
          items: [{ name: "Axor Helmet", quantity: 1, selectedAttributes: { Color: "Black", Size: "L" } }],
          shippingAddress: { fullName: "Rahul Sharma", phone: "9876543210" },
        },
        "Changed size preference"
      );
      expect(res).toEqual({ sent: true, provider: "aisensy" });
      const parsedBody = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(parsedBody.campaignName).toBe("order_cancelled");
      expect(parsedBody.templateParams).toEqual([
        "Rahul",
        "OD-CXL-1",
        "Axor Helmet (Color: Black, Size: L, Qty: 1)",
        "Changed size preference",
      ]);
    });

    it("claims atomically on cancelledWaSentAt and releases on transient failure", async () => {
      const { OrderModel } = await import("../../../modules/order/order.model");
      process.env.WHATSAPP_PROVIDER = "aisensy";
      process.env.WHATSAPP_TEMPLATE_ORDER_CANCELLED = "order_cancelled";

      const orderId = "65f1234567890abcdef54321";
      const claimSpy = vi.spyOn(OrderModel, "findOneAndUpdate").mockReturnValueOnce({
        lean: () => ({ exec: vi.fn().mockResolvedValue({ _id: orderId }) }),
      } as any);
      const releaseSpy = vi.spyOn(OrderModel, "updateOne").mockReturnValue({
        exec: vi.fn().mockResolvedValue({ acknowledged: true }),
      } as any);
      const sendSpy = vi.fn().mockResolvedValueOnce({ sent: false, skipped: false, reason: "HTTP 502" });

      const res = await sendOrderCancelledWhatsAppOnce(
        { _id: orderId, orderNumber: "OD-CXL-2", shippingAddress: { fullName: "Vikram", phone: "9876543210" } },
        "Out of stock",
        undefined,
        sendSpy
      );
      expect(res).toEqual({ sent: false, skipped: false, reason: "HTTP 502" });
      expect(claimSpy).toHaveBeenCalledWith(
        {
          _id: orderId,
          $or: [{ cancelledWaSentAt: { $exists: false } }, { cancelledWaSentAt: null }],
        },
        { $set: { cancelledWaSentAt: expect.any(Date) } },
        { new: true }
      );
      expect(releaseSpy).toHaveBeenCalledWith(
        { _id: orderId },
        { $unset: { cancelledWaSentAt: 1 } }
      );

      claimSpy.mockRestore();
      releaseSpy.mockRestore();
    });
  });
});

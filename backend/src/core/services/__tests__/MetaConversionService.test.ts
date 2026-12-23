import crypto from "crypto";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { MetaConversionService } from "../MetaConversionService";

const sha256 = (v: string) => crypto.createHash("sha256").update(v.trim().toLowerCase()).digest("hex");

describe("MetaConversionService", () => {
  const originalEnv = process.env;
  const originalFetch = global.fetch;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      FB_PIXEL_ID: "709784930980372",
      FB_ACCESS_TOKEN: "test_token_123",
      NEXT_PUBLIC_SITE_URL: "https://www.store4riders.com",
    };
  });

  afterEach(() => {
    process.env = originalEnv;
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("sends SKU content_ids, pricing.total, unitPrice, event_id, and hashed address fields on trackPurchase", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ events_received: 1 }),
    });
    global.fetch = fetchMock as any;

    await MetaConversionService.trackPurchase(
      {
        _id: "67a1b2c3d4e5f67890123456",
        orderNumber: "S4R-2026-1001",
        items: [
          {
            productId: "67a1b2c3d4e5f67890123456",
            sku: "HGBAH-S-Black/Red",
            quantity: 2,
            unitPrice: 5498,
          },
        ],
        pricing: {
          currency: "INR",
          total: 10996,
        },
        shippingAddress: {
          fullName: "Vikram Kumar",
          email: "Vikram@Example.com",
          phone: "+91 98765-43210",
          city: "Pune",
          state: "Maharashtra",
          pincode: "411001",
          country: "India",
        },
      },
      "203.0.113.10",
      "Mozilla/5.0"
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("/709784930980372/events?access_token=test_token_123");

    const body = JSON.parse(init.body);
    const event = body.data[0];
    expect(event.event_name).toBe("Purchase");
    expect(event.event_id).toBe("S4R-2026-1001");
    expect(event.event_source_url).toBe("https://www.store4riders.com");
    expect(event.custom_data).toEqual({
      currency: "INR",
      value: 10996,
      content_type: "product",
      content_ids: ["HGBAH-S-Black/Red"],
      contents: [{ id: "HGBAH-S-Black/Red", quantity: 2, item_price: 5498 }],
      order_id: "S4R-2026-1001",
    });
    expect(event.user_data).toMatchObject({
      em: [sha256("vikram@example.com")],
      ph: [sha256("919876543210")],
      fn: [sha256("vikram")],
      ln: [sha256("kumar")],
      ct: [sha256("pune")],
      st: [sha256("maharashtra")],
      zp: [sha256("411001")],
      country: [sha256("in")],
      client_ip_address: "203.0.113.10",
      client_user_agent: "Mozilla/5.0",
    });
  });

  it("includes fbp and fbc unhashed when passed via sendEvent", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ events_received: 1 }),
    });
    global.fetch = fetchMock as any;

    const ok = await MetaConversionService.sendEvent({
      eventName: "Purchase",
      eventId: "S4R-2026-1002",
      userData: {
        email: "a@b.com",
        fbp: "fb.1.1700000000.123456789",
        fbc: "fb.1.1700000000.AbCdEf",
      },
      customData: {
        currency: "INR",
        value: 1200,
        content_ids: ["SKU-1"],
      },
    });

    expect(ok).toBe(true);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.data[0].user_data.fbp).toBe("fb.1.1700000000.123456789");
    expect(body.data[0].user_data.fbc).toBe("fb.1.1700000000.AbCdEf");
  });

  it("falls back to totalAmount/productId/price gracefully and never throws on network errors", async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error("timeout")) as any;

    await expect(
      MetaConversionService.trackPurchase({
        _id: "67a1b2c3d4e5f67890123999",
        totalAmount: 999,
        items: [{ productId: "67a1b2c3d4e5f67890123999", quantity: 1, price: 999 }],
      })
    ).resolves.toBeUndefined();
  });

  it("skips dispatch safely when FB_ACCESS_TOKEN is not configured", async () => {
    delete process.env.FB_ACCESS_TOKEN;
    const fetchMock = vi.fn();
    global.fetch = fetchMock as any;

    const ok = await MetaConversionService.sendEvent({
      eventName: "Purchase",
      eventId: "S4R-SKIP",
      userData: {},
    });

    expect(ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

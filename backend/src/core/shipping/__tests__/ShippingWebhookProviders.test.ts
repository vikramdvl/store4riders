import crypto from "crypto";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { ShiprocketProvider } from "../ShiprocketProvider";
import { DelhiveryProvider } from "../DelhiveryProvider";
import { XpressbeesProvider } from "../XpressbeesProvider";
import * as shippingApiClient from "../shippingApiClient";
import { WarehouseRepository } from "../../../modules/warehouse/warehouse.repository";
import { shippingRouter } from "../../../modules/shipping/shipping.route";
import { ShipmentService } from "../../../modules/shipping/shipment.service";
import { ENV } from "../../config/env";

describe("Shipping Webhook Auth, Aliases & Edge Cases", () => {
  const prevShiprocketSecret = process.env.SHIPROCKET_WEBHOOK_SECRET;
  const prevDelhiveryToken = process.env.DELHIVERY_WEBHOOK_TOKEN;
  const prevXpressbeesToken = process.env.XPRESSBEES_WEBHOOK_TOKEN;
  const prevEnvSr = ENV.SHIPROCKET_WEBHOOK_SECRET;
  const prevEnvDlv = ENV.DELHIVERY_WEBHOOK_TOKEN;
  const prevEnvXb = ENV.XPRESSBEES_WEBHOOK_TOKEN;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env.SHIPROCKET_WEBHOOK_SECRET = prevShiprocketSecret;
    process.env.DELHIVERY_WEBHOOK_TOKEN = prevDelhiveryToken;
    process.env.XPRESSBEES_WEBHOOK_TOKEN = prevXpressbeesToken;
    (ENV as any).SHIPROCKET_WEBHOOK_SECRET = prevEnvSr;
    (ENV as any).DELHIVERY_WEBHOOK_TOKEN = prevEnvDlv;
    (ENV as any).XPRESSBEES_WEBHOOK_TOKEN = prevEnvXb;
  });

  describe("ShiprocketProvider.verifyWebhookSignature", () => {
    it("accepts native Shiprocket dashboard static x-api-key token case-insensitively on header names", () => {
      const secret = "sr_live_token_98765";
      (ENV as any).SHIPROCKET_WEBHOOK_SECRET = secret;
      const provider = new ShiprocketProvider();

      expect(
        provider.verifyWebhookSignature({ awb: "AWB1" }, { "X-Api-Key": secret })
      ).toBe(true);
      expect(
        provider.verifyWebhookSignature({ awb: "AWB1" }, { "x-api-key": "SR_LIVE_TOKEN_98765" })
      ).toBe(false);
      expect(
        provider.verifyWebhookSignature({ awb: "AWB1" }, {})
      ).toBe(false);
    });

    it("accepts HMAC-SHA256 hex or base64 signatures computed over exact rawBody", () => {
      const secret = "sr_hmac_secret";
      (ENV as any).SHIPROCKET_WEBHOOK_SECRET = secret;
      const provider = new ShiprocketProvider();
      const rawBody = '{ "awb": "123456",  "current_status": "Delivered" }';
      const parsedPayload = JSON.parse(rawBody);

      const hexSig = crypto.createHmac("sha256", secret).update(rawBody).digest("hex").toUpperCase();
      const b64Sig = crypto.createHmac("sha256", secret).update(rawBody).digest("base64");

      expect(
        provider.verifyWebhookSignature(parsedPayload, { "x-api-hmac-sha256": hexSig }, rawBody)
      ).toBe(true);
      expect(
        provider.verifyWebhookSignature(parsedPayload, { "x-shiprocket-signature": b64Sig }, rawBody)
      ).toBe(true);
      expect(
        provider.verifyWebhookSignature(parsedPayload, { "x-api-hmac-sha256": "deadbeef" }, rawBody)
      ).toBe(false);
    });
  });

  describe("DelhiveryProvider & XpressbeesProvider token checks", () => {
    it("accepts Bearer, Token, or custom headers and rejects invalid tokens", () => {
      (ENV as any).DELHIVERY_WEBHOOK_TOKEN = "dlv_secret_123";
      (ENV as any).XPRESSBEES_WEBHOOK_TOKEN = "xb_secret_456";

      const dlv = new DelhiveryProvider();
      expect(dlv.verifyWebhookSignature({}, { Authorization: "Bearer dlv_secret_123" })).toBe(true);
      expect(dlv.verifyWebhookSignature({}, { authorization: "Token dlv_secret_123" })).toBe(true);
      expect(dlv.verifyWebhookSignature({}, { "x-delhivery-token": "dlv_secret_123" })).toBe(true);
      expect(dlv.verifyWebhookSignature({}, { authorization: "Bearer wrong" })).toBe(false);

      const xb = new XpressbeesProvider();
      expect(xb.verifyWebhookSignature({}, { Authorization: "Bearer xb_secret_456" })).toBe(true);
      expect(xb.verifyWebhookSignature({}, { "x-xpressbees-token": "xb_secret_456" })).toBe(true);
      expect(xb.verifyWebhookSignature({}, { "x-api-key": "xb_secret_456" })).toBe(true);
      expect(xb.verifyWebhookSignature({}, { "x-api-key": "wrong" })).toBe(false);

      const xbRaw = '{"awb_number":"XB11","status":"Delivered"}';
      const xbHmac = crypto.createHmac("sha256", "xb_secret_456").update(xbRaw).digest("hex");
      expect(xb.verifyWebhookSignature(JSON.parse(xbRaw), { "X-Xpressbees-Signature": xbHmac }, xbRaw)).toBe(true);
      expect(xb.verifyWebhookSignature(JSON.parse(xbRaw), { "X-Xpressbees-Signature": "forged_sig" }, xbRaw)).toBe(false);
    });
  });

  describe("shippingRouter & ShippingController.handleWebhook neutral courier alias", () => {
    it("routes keyword-safe /webhooks/courier alias to shiprocket with exact rawBody and handles empty/GET pings", async () => {
      const handleSpy = vi.spyOn(ShipmentService, "handleWebhook").mockResolvedValue(undefined);

      const rawJson = '{ "awb": "AWB99", "current_status": "Delivered" }';
      const postReq = new NextRequest("https://api.store4riders.com/api/v1/shipments/webhooks/courier", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-key": "my_sr_tok" },
        body: rawJson,
      });

      const postRes = await shippingRouter(postReq, ["webhooks", "courier"]);
      expect(postRes.status).toBe(200);
      expect(handleSpy).toHaveBeenCalledWith(
        "shiprocket",
        { awb: "AWB99", current_status: "Delivered" },
        expect.objectContaining({ "x-api-key": "my_sr_tok" }),
        rawJson
      );

      // Dashboard Save verification GET & empty POST ping return 200 OK cleanly
      const getReq = new NextRequest("https://api.store4riders.com/api/v1/shipments/webhooks/courier", {
        method: "GET",
      });
      const getRes = await shippingRouter(getReq, ["webhooks", "courier"]);
      expect(getRes.status).toBe(200);

      const emptyPostReq = new NextRequest("https://api.store4riders.com/api/v1/shipments/webhooks/courier", {
        method: "POST",
        body: "",
      });
      const emptyPostRes = await shippingRouter(emptyPostReq, ["webhooks", "courier"]);
      expect(emptyPostRes.status).toBe(200);
      expect(handleSpy).toHaveBeenCalledWith("shiprocket", {}, expect.any(Object), "");
    });
  });

  describe("Courier order_items HSN pass-through", () => {
    it("includes trimmed hsn only when hsnCode is non-empty in ShiprocketProvider.createShipment", async () => {
      const provider = new ShiprocketProvider();
      vi.spyOn(provider as any, "getAuthToken").mockResolvedValue("sr_tok");
      vi.spyOn(WarehouseRepository, "findDefault").mockResolvedValue({
        shiprocketLocationId: "Store4Riders-BLR",
      } as any);
      const postSpy = vi.spyOn(shippingApiClient, "shippingPost").mockResolvedValue({
        data: { shipment_id: 901, order_id: 902 },
      } as any);

      await provider.createShipment({
        orderId: "ord_1",
        orderNumber: "OD-1001",
        paymentMethod: "prepaid",
        totalAmount: 5500,
        email: "rider@store4riders.com",
        length: 30,
        breadth: 25,
        height: 25,
        weight: 1.5,
        shippingAddress: {
          fullName: "Vikram Kumar",
          phone: "9876543210",
          addressLine1: "12 MG Road Indiranagar",
          city: "Bengaluru",
          state: "Karnataka",
          pincode: "560001",
          country: "India",
        },
        items: [
          { name: "Axor Helmet", sku: "AXOR-M", quantity: 1, unitPrice: 5000, hsnCode: " 65061090 " },
          { name: "Keychain", sku: "KEY-1", quantity: 1, unitPrice: 500, hsnCode: "   " },
        ],
      });

      expect(postSpy).toHaveBeenCalledTimes(1);
      const sentPayload = postSpy.mock.calls[0][1] as any;
      expect(sentPayload.billing_email).toBe("rider@store4riders.com");
      expect(sentPayload.order_items).toEqual([
        { name: "Axor Helmet", sku: "AXOR-M", units: 1, selling_price: 5000, hsn: "65061090" },
        { name: "Keychain", sku: "KEY-1", units: 1, selling_price: 500 },
      ]);
      expect(sentPayload.order_items[1]).not.toHaveProperty("hsn");
    });

    it("rejects missing or invalid customer email in ShiprocketProvider.createShipment and createReverseShipment", async () => {
      const provider = new ShiprocketProvider();
      vi.spyOn(provider as any, "getAuthToken").mockResolvedValue("sr_tok");
      vi.spyOn(WarehouseRepository, "findDefault").mockResolvedValue({
        shiprocketLocationId: "Store4Riders-BLR",
        addressLine1: "Warehouse Road 1",
        city: "Bengaluru",
        state: "Karnataka",
        pincode: "560001",
        phone: "9876543211",
        email: "ops@store4riders.com",
      } as any);
      const postSpy = vi.spyOn(shippingApiClient, "shippingPost");

      const baseInput = {
        orderId: "ord_email_check",
        orderNumber: "OD-1002",
        paymentMethod: "prepaid" as const,
        totalAmount: 1500,
        length: 20,
        breadth: 15,
        height: 10,
        weight: 0.5,
        shippingAddress: {
          fullName: "Maloy Kumar",
          phone: "7004862763",
          addressLine1: "AT- PAWRAH, College Road",
          city: "Ghatshila",
          state: "Jharkhand",
          pincode: "832303",
          country: "India",
        },
        items: [{ name: "Chain", sku: "CHN-1", quantity: 1, unitPrice: 1500 }],
      };

      await expect(provider.createShipment({ ...baseInput, email: "" })).rejects.toThrow(
        /email address is required/i
      );
      await expect(provider.createShipment({ ...baseInput, email: "not-an-email" })).rejects.toThrow(
        /valid email address/i
      );
      await expect(provider.createShipment({ ...baseInput, email: "customer@store4riders.com" })).rejects.toThrow(
        /placeholder email/i
      );
      await expect(provider.createShipment({ ...baseInput, email: "a@b.com,c@d.com" })).rejects.toThrow(
        /valid email address/i
      );
      await expect(provider.createShipment({ ...baseInput, email: `${"a".repeat(250)}@b.com` })).rejects.toThrow(
        /too long/i
      );
      await expect(provider.createReverseShipment({ ...baseInput, email: "   " })).rejects.toThrow(
        /email address is required/i
      );
      expect(postSpy).not.toHaveBeenCalled();

      postSpy.mockResolvedValueOnce({ data: { shipment_id: 905, order_id: 906 } } as any);
      await provider.createReverseShipment({ ...baseInput, email: "  maloy@example.com  " });
      expect((postSpy.mock.calls[0][1] as any).pickup_email).toBe("maloy@example.com");
      expect((postSpy.mock.calls[0][1] as any).order_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
  });

  describe("Tracking parsing across Shiprocket, Delhivery, and Xpressbees", () => {
    it("handles Xpressbees object response.data.data.history and Delhivery Scan status safely", async () => {
      (ENV as any).XPRESSBEES_API_KEY = "xb_test_key";
      (ENV as any).DELHIVERY_API_KEY = "dlv_test_key";

      const getSpy = vi.spyOn(shippingApiClient, "shippingGet");

      getSpy.mockResolvedValueOnce({
        data: {
          data: {
            current_status: "In Transit",
            expected_delivery: "2026-12-15",
            history: [
              { status: "Manifested", location: "Pune", timestamp: "2026-12-11T08:00:00Z", remark: "Manifested" },
              { status: "In Transit", location: "Mumbai", timestamp: "2026-12-12T10:00:00Z", remark: "Reached Hub" },
            ],
          },
        },
      } as any);

      const xb = new XpressbeesProvider();
      const xbTrack = await xb.getTrackingInfo("XB12345");
      expect(xbTrack.success).toBe(true);
      expect(xbTrack.currentStatus).toBe("In Transit");
      expect(xbTrack.events).toHaveLength(2);
      expect(xbTrack.events[0].location).toBe("Mumbai");

      getSpy.mockResolvedValueOnce({
        data: {
          ShipmentData: [
            {
              Shipment: {
                Status: { Status: "Out for Delivery" },
                ExpectedDeliveryDate: "2026-12-13",
                Scans: [
                  { ScanDetail: { ScanType: "UD", Scan: "In Transit", ScannedLocation: "Hub A", ScanDateTime: "2026-12-11T10:00:00Z", Instructions: "In transit" } },
                  { ScanDetail: { ScanType: "UD", Scan: "Out for Delivery", ScannedLocation: "Hub B", ScanDateTime: "2026-12-12T09:00:00Z", Instructions: "OFD" } },
                ],
              },
            },
          ],
        },
      } as any);

      const dlv = new DelhiveryProvider();
      const dlvTrack = await dlv.getTrackingInfo("DLV12345");
      expect(dlvTrack.success).toBe(true);
      expect(dlvTrack.currentStatus).toBe("Out for Delivery");
      expect(dlvTrack.events[0].providerStatus).toBe("Out for Delivery");
      expect(dlvTrack.events[0].location).toBe("Hub B");
    });
  });

  describe("ShiprocketProvider.cancelShipment", () => {
    it("cancels both AWB and Shiprocket order when both are provided", async () => {
      const provider = new ShiprocketProvider();
      vi.spyOn(provider as any, "getAuthToken").mockResolvedValue("sr_tok");
      const postSpy = vi.spyOn(shippingApiClient, "shippingPost").mockResolvedValue({ data: { message: "ok" } } as any);

      const res = await provider.cancelShipment("555", "AWB123", "999001");
      expect(res).toBe(true);
      expect(postSpy).toHaveBeenNthCalledWith(
        1,
        expect.stringContaining("/orders/cancel/shipment/awbs"),
        { awbs: ["AWB123"] },
        expect.any(Object)
      );
      expect(postSpy).toHaveBeenNthCalledWith(
        2,
        expect.stringContaining("/orders/cancel"),
        { ids: [999001] },
        expect.any(Object)
      );
    });

    it("cancels Shiprocket order via /orders/cancel when AWB is not yet assigned", async () => {
      const provider = new ShiprocketProvider();
      vi.spyOn(provider as any, "getAuthToken").mockResolvedValue("sr_tok");
      const postSpy = vi.spyOn(shippingApiClient, "shippingPost").mockResolvedValue({ data: { message: "ok" } } as any);

      const res = await provider.cancelShipment("555", "", "999002");
      expect(res).toBe(true);
      expect(postSpy).toHaveBeenCalledTimes(1);
      expect(postSpy).toHaveBeenCalledWith(
        expect.stringContaining("/orders/cancel"),
        { ids: [999002] },
        expect.any(Object)
      );
    });

    it("treats already-cancelled Shiprocket response as idempotent success", async () => {
      const provider = new ShiprocketProvider();
      vi.spyOn(provider as any, "getAuthToken").mockResolvedValue("sr_tok");
      vi.spyOn(shippingApiClient, "shippingPost").mockRejectedValueOnce({
        response: { data: { message: "Order is already cancelled" } },
      });

      const res = await provider.cancelShipment("555", "", "999003");
      expect(res).toBe(true);
    });

    it("falls back to live getOrderDetails when AWB cancel fails for an already-cancelled Shiprocket order", async () => {
      const provider = new ShiprocketProvider();
      vi.spyOn(provider as any, "getAuthToken").mockResolvedValue("sr_tok");
      vi.spyOn(shippingApiClient, "shippingPost").mockRejectedValueOnce({
        response: { data: { message: "Shipment cannot be cancelled" } },
      });
      vi.spyOn(provider, "getOrderDetails").mockResolvedValue({
        id: 999004,
        status: "CANCELED",
        status_code: 5,
      });

      const res = await provider.cancelShipment("555", "AWB999", "999004");
      expect(res).toBe(true);
    });

    it("surfaces Shiprocket rejection error when order is still active (e.g. Out for Pickup)", async () => {
      const provider = new ShiprocketProvider();
      vi.spyOn(provider as any, "getAuthToken").mockResolvedValue("sr_tok");
      vi.spyOn(shippingApiClient, "shippingPost").mockRejectedValueOnce({
        response: { data: { message: "Shipment is out for pickup and cannot be cancelled" } },
      });
      vi.spyOn(provider, "getOrderDetails").mockResolvedValue({
        id: 999005,
        status: "OUT FOR PICKUP",
        status_code: 19,
      });

      await expect(provider.cancelShipment("555", "AWB888", "999005")).rejects.toThrow(
        /out for pickup/i
      );
    });

    it("throws 400 AppError when neither AWB nor providerOrderId is available", async () => {
      const provider = new ShiprocketProvider();
      vi.spyOn(provider as any, "getAuthToken").mockResolvedValue("sr_tok");

      await expect(provider.cancelShipment("", "", "")).rejects.toThrow(
        /No Shiprocket AWB or Order ID/i
      );
    });

    it("resolves order_id via getShipmentDetails when only shipmentId is passed", async () => {
      const provider = new ShiprocketProvider();
      vi.spyOn(provider as any, "getAuthToken").mockResolvedValue("sr_tok");
      vi.spyOn(provider, "getShipmentDetails").mockResolvedValue({
        id: 777,
        order_id: 888999,
      });
      const postSpy = vi.spyOn(shippingApiClient, "shippingPost").mockResolvedValue({ data: { message: "ok" } } as any);

      const res = await provider.cancelShipment("777", "", "");
      expect(res).toBe(true);
      expect(postSpy).toHaveBeenCalledWith(
        expect.stringContaining("/orders/cancel"),
        { ids: [888999] },
        expect.any(Object)
      );
    });

    it("treats Delhivery and Xpressbees already-cancelled responses as idempotent success", async () => {
      const dlv = new DelhiveryProvider();
      vi.spyOn(shippingApiClient, "shippingPost").mockRejectedValueOnce({
        response: { data: { rmk: "Waybill is already cancelled" } },
      });
      await expect(dlv.cancelShipment("", "DLV111")).resolves.toBe(true);

      const xb = new XpressbeesProvider();
      vi.spyOn(shippingApiClient, "shippingPost").mockResolvedValueOnce({
        data: { status: false, message: "Shipment already cancelled" },
      } as any);
      await expect(xb.cancelShipment("", "XB111")).resolves.toBe(true);
    });
  });
});

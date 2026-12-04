import crypto from "crypto";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { ShiprocketProvider } from "../ShiprocketProvider";
import { DelhiveryProvider } from "../DelhiveryProvider";
import { XpressbeesProvider } from "../XpressbeesProvider";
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
});

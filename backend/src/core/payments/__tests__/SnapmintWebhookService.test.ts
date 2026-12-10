import { describe, it, expect, vi, beforeEach } from "vitest";
import { SnapmintWebhookService } from "../SnapmintWebhookService";

const mockFindPayment = vi.fn();
const mockFindOrder = vi.fn();
const mockEnqueueRetry = vi.fn();
const mockUpdateShipment = vi.fn();

vi.mock("../../config/env", () => ({
  ENV: {
    SNAPMINT_MODE: "test",
    SNAPMINT_WEBHOOK_TOKEN: "v3FRYZjL",
  },
}));

vi.mock("../../queue/snapmint-webhook.queue", () => ({
  enqueueSnapmintWebhookRetry: (...args: any[]) => mockEnqueueRetry(...args),
}));

vi.mock("../../../modules/shipping/shipment.model", () => ({
  ShipmentModel: {
    findByIdAndUpdate: (...args: any[]) => mockUpdateShipment(...args),
  },
}));

vi.mock("../../../modules/payment/payment.model", () => ({
  PaymentModel: {
    findOne: (...args: any[]) => ({
      sort: () => ({
        select: () => ({
          lean: () => ({
            exec: () => mockFindPayment(...args),
          }),
        }),
      }),
    }),
  },
}));

vi.mock("../../../modules/order/order.model", () => ({
  OrderModel: {
    findById: (...args: any[]) => ({
      select: () => ({
        lean: () => ({
          exec: () => mockFindOrder(...args),
        }),
      }),
    }),
  },
}));

describe("SnapmintWebhookService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFindPayment.mockResolvedValue({
      gatewayPaymentId: "orderid_001",
      gatewayOrderId: "ORD-100012345",
      status: "captured",
    });
  });

  it("formats dates in YYYY-MM-DD HH:mm:ss IST", () => {
    // 2026-09-05 09:00:00 UTC === 2026-09-05 14:30:00 IST
    const formatted = SnapmintWebhookService.formatSnapmintDate(new Date("2026-09-05T09:00:00.000Z"));
    expect(formatted).toBe("2026-09-05 14:30:00");
    expect(SnapmintWebhookService.formatSnapmintDate(null)).toBe("");
  });

  it("sends Pick-up Done snapshot to staging URL with token header", async () => {
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ status: "success", message: "Details captured successfully" }),
    } as any);

    const shipment: any = {
      _id: "ship_1",
      orderId: "ord_1",
      shipmentType: "forward",
      provider: "shiprocket",
      courierName: "Delhivery",
      awb: "AWB123456",
      trackingUrl: "https://shiprocket.co/tracking/AWB123456",
      status: "PICKED_UP",
      estimatedDeliveryDate: new Date("2026-09-12T00:00:00+05:30"),
      save: vi.fn().mockResolvedValue(true),
    };

    const order: any = {
      _id: "ord_1",
      orderNumber: "100012345",
      paymentMethod: "snapmint",
    };

    const res = await SnapmintWebhookService.notifyOrderTrackingStatus(shipment, order);

    expect(res.sent).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, options] = fetchSpy.mock.calls[0]!;
    expect(url).toBe("https://sandboxapi.snapmint.com/v1/ecommerce/order_tracking_status");
    expect((options!.headers as any).token).toBe("v3FRYZjL");

    const body = JSON.parse(options!.body as string);
    expect(body).toMatchObject({
      order_id: "orderid_001",
      merchant_order_id: "100012345",
      order_status: "Pick-up Done",
      status: "success",
      awb_no: "AWB123456",
      tracking_url: "https://shiprocket.co/tracking/AWB123456",
      shipping_provider: "Shiprocket",
      courier_name: "Delhivery",
      expected_delivery_date: "2026-09-12 00:00:00",
      delivered_date: "",
      first_attempt_date: "",
      attempt_count: 0,
    });
    expect(body.pickup_date).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect(shipment.save).toHaveBeenCalled();

    fetchSpy.mockRestore();
  });

  it("increments attempt_count and preserves first_attempt_date on Undelivered -> Delivered", async () => {
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ status: "success", message: "Details captured successfully" }),
    } as any);

    const shipment: any = {
      _id: "ship_2",
      orderId: "ord_1",
      shipmentType: "forward",
      provider: "delhivery",
      courierName: "Delhivery",
      awb: "DLV999",
      status: "NDR",
      pickupDate: new Date("2026-09-05T14:30:00+05:30"),
      attemptCount: 0,
      save: vi.fn().mockResolvedValue(true),
    };
    const order: any = { _id: "ord_1", orderNumber: "100012345", paymentMethod: "snapmint" };

    await SnapmintWebhookService.notifyOrderTrackingStatus(shipment, order);
    const firstBody = JSON.parse(fetchSpy.mock.calls[0]![1]!.body as string);
    expect(firstBody.order_status).toBe("Undelivered");
    expect(firstBody.attempt_count).toBe(1);
    expect(firstBody.first_attempt_date).not.toBe("");
    const savedFirstAttempt = firstBody.first_attempt_date;

    shipment.status = "DELIVERED";
    await SnapmintWebhookService.notifyOrderTrackingStatus(shipment, order);
    const secondBody = JSON.parse(fetchSpy.mock.calls[1]![1]!.body as string);
    expect(secondBody.order_status).toBe("Delivered");
    expect(secondBody.attempt_count).toBe(2);
    expect(secondBody.first_attempt_date).toBe(savedFirstAttempt);
    expect(secondBody.delivered_date).not.toBe("");
    expect(shipment.snapmintFinalStatusSent).toBe(true);

    // Subsequent call after final status must be blocked
    const thirdRes = await SnapmintWebhookService.notifyOrderTrackingStatus(shipment, order);
    expect(thirdRes.sent).toBe(false);
    expect(thirdRes.reason).toBe("FINAL_STATUS_ALREADY_SENT");
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    fetchSpy.mockRestore();
  });

  it("skips non-Snapmint orders without calling fetch", async () => {
    const fetchSpy = vi.spyOn(global, "fetch");
    const shipment: any = {
      orderId: "ord_payu",
      shipmentType: "forward",
      awb: "AWB1",
      status: "PICKED_UP",
    };
    const res = await SnapmintWebhookService.notifyOrderTrackingStatus(shipment, {
      _id: "ord_payu",
      paymentMethod: "payu",
    });
    expect(res.sent).toBe(false);
    expect(res.reason).toBe("NOT_SNAPMINT_OR_MISSING_ID");
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("sends invoice_generated webhook with public HTTPS PDF URL", async () => {
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ status: "success", message: "Details captured successfully" }),
    } as any);

    const res = await SnapmintWebhookService.notifyInvoiceGenerated(
      { _id: "ord_1", orderNumber: "100012345", paymentMethod: "snapmint" },
      "https://store4riders-bucket.s3.ap-south-2.amazonaws.com/invoices/INV_100012345.pdf"
    );

    expect(res.sent).toBe(true);
    const [url, options] = fetchSpy.mock.calls[0]!;
    expect(url).toBe("https://sandboxapi.snapmint.com/v1/ecommerce/invoice_generated");
    expect((options!.headers as any).token).toBe("v3FRYZjL");
    expect(JSON.parse(options!.body as string)).toEqual({
      status: "success",
      order_id: "orderid_001",
      invoice_url: "https://store4riders-bucket.s3.ap-south-2.amazonaws.com/invoices/INV_100012345.pdf",
    });

    fetchSpy.mockRestore();
  });

  it("maps Destroyed, Misrouted, and Disposed Off statuses accurately", () => {
    expect(SnapmintWebhookService.mapShipmentStatus("DESTROYED")).toEqual({
      orderStatus: "Destroyed",
      isFinal: true,
    });
    expect(SnapmintWebhookService.mapShipmentStatus("MISROUTED")).toEqual({
      orderStatus: "Misrouted",
      isFinal: false,
    });
    expect(SnapmintWebhookService.mapShipmentStatus("DISPOSED_OFF")).toEqual({
      orderStatus: "Disposed Off",
      isFinal: true,
    });
  });

  it("enqueues BullMQ retry on 5xx failure and skips retry on 400 bad request", async () => {
    mockEnqueueRetry.mockResolvedValue({ queued: true });
    const fetchSpy = vi
      .spyOn(global, "fetch")
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        json: async () => ({ message: "Service Unavailable" }),
      } as any)
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: async () => ({ message: "Invalid payload" }),
      } as any);

    const shipment: any = {
      _id: "ship_retry",
      orderId: "ord_1",
      shipmentType: "forward",
      provider: "shiprocket",
      courierName: "Delhivery",
      awb: "AWB555",
      status: "DELIVERED",
      save: vi.fn().mockResolvedValue(true),
    };
    const order: any = { _id: "ord_1", orderNumber: "100012345", paymentMethod: "snapmint" };

    const firstRes = await SnapmintWebhookService.notifyOrderTrackingStatus(shipment, order);
    expect(firstRes.sent).toBe(false);
    expect(mockEnqueueRetry).toHaveBeenCalledTimes(1);
    expect(mockEnqueueRetry).toHaveBeenCalledWith(
      expect.objectContaining({
        shipmentId: "ship_retry",
        isFinal: true,
      })
    );

    const secondRes = await SnapmintWebhookService.notifyInvoiceGenerated(
      order,
      "https://store4riders-bucket.s3.ap-south-2.amazonaws.com/invoices/INV_1.pdf"
    );
    expect(secondRes.sent).toBe(false);
    expect(mockEnqueueRetry).toHaveBeenCalledTimes(1); // Not called for 400

    fetchSpy.mockRestore();
  });

  it("deliverQueuedWebhook throws on 5xx and marks snapmintFinalStatusSent on success", async () => {
    mockUpdateShipment.mockResolvedValue(true);
    const fetchSpy = vi
      .spyOn(global, "fetch")
      .mockResolvedValueOnce({
        ok: false,
        status: 502,
        json: async () => ({}),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ status: "success" }),
      } as any);

    const jobData = {
      url: "https://sandboxapi.snapmint.com/v1/ecommerce/order_tracking_status",
      payload: { order_id: "orderid_001", order_status: "Delivered" },
      context: "order_tracking_status (Delivered)",
      shipmentId: "ship_retry",
      isFinal: true,
    };

    await expect(SnapmintWebhookService.deliverQueuedWebhook(jobData)).rejects.toThrow(
      /retryable failure/
    );

    await expect(SnapmintWebhookService.deliverQueuedWebhook(jobData)).resolves.toBeUndefined();
    expect(mockUpdateShipment).toHaveBeenCalledWith("ship_retry", { snapmintFinalStatusSent: true });

    fetchSpy.mockRestore();
  });
});

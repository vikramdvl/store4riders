import { describe, it, expect, vi, beforeEach } from "vitest";
import { ShipmentService } from "../shipment.service";
import { ShipmentModel } from "../shipment.model";
import { OrderModel } from "../../order/order.model";
import { PaymentModel } from "../../payment/payment.model";
import { ProductModel } from "../../product/product.model";
import { WarehouseRepository } from "../../warehouse/warehouse.repository";
import { WarehouseModel } from "../../warehouse/warehouse.model";
import { SettingRepository } from "../../settings/setting.repository";
import { ShippingProviderFactory } from "../../../core/shipping/ShippingProviderFactory";
import { PincodeService } from "../../pincode/pincode.service";
import { getCache, setCache } from "../../../core/cache/redis";
import { ENV } from "../../../core/config/env";
import { AppError, NotFoundError, ValidationError } from "../../../core/errors/AppError";

vi.mock("../shipment.model");
vi.mock("../models/shipping-tracking-event.model");
vi.mock("../../order/order.model");
vi.mock("../../payment/payment.model");
vi.mock("../../product/product.model");
vi.mock("../../warehouse/warehouse.repository");
vi.mock("../../settings/setting.repository");
vi.mock("../../../core/shipping/ShippingProviderFactory");
vi.mock("../../../core/cache/redis", () => ({
  redisClient: null,
  isRedisConnected: false,
  getCache: vi.fn().mockResolvedValue(null),
  setCache: vi.fn().mockResolvedValue(true),
  deleteCache: vi.fn().mockResolvedValue(true),
  clearProductCaches: vi.fn().mockResolvedValue(undefined),
}));

describe("ShipmentService - Deep Edge Case & Robustness Suite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (PaymentModel.find as any).mockReturnValue({
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([]),
    });
  });

  // ---------------------------------------------------------------------------
  // EDGE CASE 1: IDEMPOTENCY & DUPLICATE DISPATCH PREVENTION
  // ---------------------------------------------------------------------------
  describe("Edge Case 1: Double-Click / Idempotent Dispatch Prevention", () => {
    it("prevents double-booking if admin clicks 'Push to Shiprocket' twice", async () => {
      const mockOrder = { _id: "order_dup_1", orderNumber: "ORD-999" };
      (OrderModel.findById as any).mockResolvedValue(mockOrder);

      // Existing shipment is found
      const existingShipment = {
        _id: "ship_existing",
        orderId: "order_dup_1",
        provider: "shiprocket",
        providerShipmentId: "sr_99999",
      };
      (ShipmentModel.findOne as any).mockResolvedValue(existingShipment);

      const result = await ShipmentService.pushOrderToShiprocket("order_dup_1");

      expect(result.shipment).toBe(existingShipment);
      expect(result.message).toContain("already pushed");
      // Must NOT invoke Shiprocket API again
      expect(ShippingProviderFactory.create).not.toHaveBeenCalled();
    });
  });

  // ---------------------------------------------------------------------------
  // EDGE CASE 2: MISSING PRODUCT WEIGHTS IN DATABASE
  // ---------------------------------------------------------------------------
  describe("Edge Case 2: Products Without Weight in Database", () => {
    it("safely falls back to 0.5kg per item when product weight is missing or null", async () => {
      const mockOrder = {
        _id: "order_no_wt",
        orderNumber: "ORD-NOWT",
        paymentMethod: "prepaid",
        status: "confirmed",
        pricing: { total: 2000, shipping: 0 },
        shippingAddress: {
          fullName: "Rider X",
          phone: "9999999999",
          addressLine1: "Street 1",
          city: "Kolkata",
          state: "WB",
          pincode: "700001",
        },
        items: [
          { productId: "p_missing_1", name: "Balaclava", quantity: 2, unitPrice: 500 },
          { productId: "p_missing_2", name: "Keyring", quantity: 1, unitPrice: 1000 },
        ],
        notes: [],
        save: vi.fn().mockResolvedValue(true),
      };

      (OrderModel.findById as any).mockResolvedValue(mockOrder);
      (ShipmentModel.findOne as any).mockResolvedValue(null);

      // DB returns items with undefined weight
      (ProductModel.find as any).mockReturnValue({
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockReturnValue({
            exec: vi.fn().mockResolvedValue([
              { _id: "p_missing_1", weight: null },
              { _id: "p_missing_2" },
            ]),
          }),
        }),
      });

      (WarehouseRepository.findDefault as any).mockResolvedValue({
        shiprocketLocationId: "Kolkata_Hub",
      });

      const mockProvider = {
        createShipment: vi.fn().mockResolvedValue({
          success: true,
          shipmentId: "sr_123",
        }),
      };
      (ShippingProviderFactory.create as any).mockReturnValue(mockProvider);

      const mockShipmentInstance = { save: vi.fn().mockResolvedValue(true) };
      (ShipmentModel as any).mockImplementation(() => mockShipmentInstance);

      await ShipmentService.pushOrderToShiprocket("order_no_wt");

      // 2 * 0.5 + 1 * 0.5 = 1.5kg
      expect(mockProvider.createShipment).toHaveBeenCalledWith(
        expect.objectContaining({ weight: 1.5 })
      );
    });
  });

  // ---------------------------------------------------------------------------
  // EDGE CASE 3: COD VS PREPAID CHARGES INTEGRITY
  // ---------------------------------------------------------------------------
  describe("Edge Case 3: Financial Integrity (COD vs Prepaid)", () => {
    it("ensures Prepaid orders have cod_amount strictly set to 0", async () => {
      const mockOrder = {
        _id: "order_prepaid",
        orderNumber: "ORD-PREPAID",
        paymentMethod: "prepaid",
        status: "confirmed",
        pricing: { total: 5000, shipping: 0 },
        shippingAddress: { fullName: "A", phone: "1", addressLine1: "X", city: "C", state: "S", pincode: "111111" },
        items: [{ productId: "p1", name: "Gloves", quantity: 1, unitPrice: 5000 }],
        notes: [],
        save: vi.fn().mockResolvedValue(true),
      };

      (OrderModel.findById as any).mockResolvedValue(mockOrder);
      (ShipmentModel.findOne as any).mockResolvedValue(null);
      (ProductModel.find as any).mockReturnValue({
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockReturnValue({
            exec: vi.fn().mockResolvedValue([{ _id: "p1", weight: 0.8 }]),
          }),
        }),
      });
      (WarehouseRepository.findDefault as any).mockResolvedValue({ shiprocketLocationId: "Hub" });

      const mockProvider = {
        createShipment: vi.fn().mockResolvedValue({ success: true, shipmentId: "sr_prep" }),
      };
      (ShippingProviderFactory.create as any).mockReturnValue(mockProvider);
      (ShipmentModel as any).mockImplementation(() => ({ save: vi.fn().mockResolvedValue(true) }));

      await ShipmentService.pushOrderToShiprocket("order_prepaid");

      expect(mockProvider.createShipment).toHaveBeenCalledWith(
        expect.objectContaining({
          paymentMethod: "prepaid",
          totalAmount: 5000,
        })
      );
    });

    it("uses codAmountToCollect if order has partial online payment for COD", async () => {
      const mockOrder = {
        _id: "order_cod_part",
        orderNumber: "ORD-COD-PART",
        paymentMethod: "cod",
        status: "confirmed",
        pricing: {
          total: 10000,
          codPartialPaymentAmount: 2000,
          codAmountToCollect: 8000,
          shipping: 0,
        },
        shippingAddress: { fullName: "B", phone: "2", addressLine1: "Y", city: "C", state: "S", pincode: "222222" },
        items: [{ productId: "p2", name: "Boots", quantity: 1, unitPrice: 10000 }],
        notes: [],
        save: vi.fn().mockResolvedValue(true),
      };

      (OrderModel.findById as any).mockResolvedValue(mockOrder);
      (ShipmentModel.findOne as any).mockResolvedValue(null);
      (ProductModel.find as any).mockReturnValue({
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockReturnValue({
            exec: vi.fn().mockResolvedValue([{ _id: "p2", weight: 2.5 }]),
          }),
        }),
      });
      (WarehouseRepository.findDefault as any).mockResolvedValue({ shiprocketLocationId: "Hub" });

      const mockProvider = {
        createShipment: vi.fn().mockResolvedValue({ success: true, shipmentId: "sr_cod" }),
      };
      (ShippingProviderFactory.create as any).mockReturnValue(mockProvider);
      (ShipmentModel as any).mockImplementation(() => ({ save: vi.fn().mockResolvedValue(true) }));

      await ShipmentService.pushOrderToShiprocket("order_cod_part");

      expect(mockProvider.createShipment).toHaveBeenCalledWith(
        expect.objectContaining({
          paymentMethod: "cod",
          totalAmount: 8000, // Strictly remaining balance, NOT full 10,000!
        })
      );
    });
  });

  // ---------------------------------------------------------------------------
  // EDGE CASE 4: ADDRESS LINE 2 / STREET FALLBACK
  // ---------------------------------------------------------------------------
  describe("Edge Case 4: Address Normalization (Legacy Street vs AddressLine1)", () => {
    it("correctly maps street to addressLine1 if addressLine1 is missing", async () => {
      const mockOrder = {
        _id: "order_legacy_addr",
        orderNumber: "ORD-LEGACY",
        paymentMethod: "prepaid",
        status: "confirmed",
        pricing: { total: 1000, shipping: 0 },
        shippingAddress: {
          fullName: "Old User",
          phone: "9191919191",
          street: "45 Old Road", // No addressLine1
          city: "Pune",
          state: "MH",
          pincode: "411001",
        },
        items: [{ productId: "p3", name: "Stickers", quantity: 1, unitPrice: 1000 }],
        notes: [],
        save: vi.fn().mockResolvedValue(true),
      };

      (OrderModel.findById as any).mockResolvedValue(mockOrder);
      (ShipmentModel.findOne as any).mockResolvedValue(null);
      (ProductModel.find as any).mockReturnValue({
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue([]) }),
        }),
      });
      (WarehouseRepository.findDefault as any).mockResolvedValue({ shiprocketLocationId: "Hub" });

      const mockProvider = {
        createShipment: vi.fn().mockResolvedValue({ success: true, shipmentId: "sr_legacy" }),
      };
      (ShippingProviderFactory.create as any).mockReturnValue(mockProvider);
      (ShipmentModel as any).mockImplementation(() => ({ save: vi.fn().mockResolvedValue(true) }));

      await ShipmentService.pushOrderToShiprocket("order_legacy_addr");

      expect(mockProvider.createShipment).toHaveBeenCalledWith(
        expect.objectContaining({
          shippingAddress: expect.objectContaining({
            addressLine1: "45 Old Road",
          }),
        })
      );
    });
  });

  // ---------------------------------------------------------------------------
  // EDGE CASE 5: WEBHOOK SECURITY & TAMPERING PREVENTION
  // ---------------------------------------------------------------------------
  describe("Edge Case 5: Rogue Webhook Signature Rejection", () => {
    it("rejects webhooks with invalid signatures with AppError(401)", async () => {
      const mockProvider = {
        verifyWebhookSignature: vi.fn().mockReturnValue(false), // Signature failed
      };
      (ShippingProviderFactory.create as any).mockReturnValue(mockProvider);

      await expect(
        ShipmentService.handleWebhook("shiprocket", { awb: "123" }, { "x-sig": "fake" })
      ).rejects.toThrow(AppError);
    });
  });

  // ---------------------------------------------------------------------------
  // EDGE CASE 6: RTO (RETURN TO ORIGIN) AND NDR TRANSITIONS
  // ---------------------------------------------------------------------------
  describe("Edge Case 6: RTO & Undelivered Webhook Transitions", () => {
    it("transitions shipment to RTO_INITIATED without marking order delivered", async () => {
      const mockProvider = {
        verifyWebhookSignature: vi.fn().mockReturnValue(true),
      };
      (ShippingProviderFactory.create as any).mockReturnValue(mockProvider);

      const mockShipment = {
        orderId: "order_rto",
        awb: "1428909999",
        status: "IN_TRANSIT",
        save: vi.fn().mockResolvedValue(true),
      };
      (ShipmentModel.findOne as any).mockResolvedValue(mockShipment);

      await ShipmentService.handleWebhook("shiprocket", {
        awb: "1428909999",
        current_status: "RTO Initiated",
      }, {});

      expect(mockShipment.status).toBe("RTO_INITIATED");
      expect(mockShipment.save).toHaveBeenCalled();
      // Order must NEVER be marked delivered when RTO happens!
      expect(OrderModel.findByIdAndUpdate).not.toHaveBeenCalledWith("order_rto", { status: "delivered" });
    });
  });

  // ---------------------------------------------------------------------------
  // EDGE CASE 7: LIVE TRACKING SYNC
  // ---------------------------------------------------------------------------
  describe("Edge Case 7: Real-Time Tracking Sync with Courier Partner", () => {
    it("synchronizes live tracking and updates status to IN_TRANSIT", async () => {
      const mockShipment = {
        _id: "ship_1",
        orderId: "order_1",
        awb: "142890123984",
        provider: "delhivery",
        status: "AWB_ASSIGNED",
        save: vi.fn().mockResolvedValue(true),
      };
      (ShipmentModel.findById as any).mockResolvedValue(mockShipment);

      const mockProvider = {
        getTrackingInfo: vi.fn().mockResolvedValue({
          success: true,
          currentStatus: "In Transit - Reached Hub",
        }),
      };
      (ShippingProviderFactory.create as any).mockReturnValue(mockProvider);

      const result = await ShipmentService.syncTracking("ship_1");

      expect(result.status).toBe("IN_TRANSIT");
      expect(result.providerStatus).toBe("In Transit - Reached Hub");
      expect(mockShipment.save).toHaveBeenCalled();
    });

    it("throws 400 when attempting to sync tracking on a shipment without an AWB", async () => {
      const mockShipment = {
        _id: "ship_no_awb",
        awb: null,
      };
      (ShipmentModel.findById as any).mockResolvedValue(mockShipment);

      await expect(ShipmentService.syncTracking("ship_no_awb")).rejects.toThrow(AppError);
    });
  });

  // ---------------------------------------------------------------------------
  // EDGE CASE 8: SCOPED ITEM-LEVEL EXCHANGE REVERSE & REPLACEMENT SHIPMENTS
  // ---------------------------------------------------------------------------
  describe("Edge Case 8: Item-Level Scoped Exchange Shipments", () => {
    it("sends only the exchanged item (not all 4 order items) to courier for reverse pickup", async () => {
      const mockOrder = {
        _id: "order_multi_items",
        orderNumber: "OD-S4R-MULTI",
        paymentMethod: "prepaid",
        pricing: { total: 12000 },
        shippingAddress: {
          fullName: "Rider Multi",
          phone: "9876543210",
          addressLine1: "12 MG Road",
          city: "Pune",
          state: "Maharashtra",
          pincode: "411001",
          country: "India",
        },
        items: [
          { _id: "i1", productId: "p1", name: "Axor Helmet", sku: "AXR-L", quantity: 1, unitPrice: 5000 },
          { _id: "i2", productId: "p2", name: "Rynox Jacket", sku: "RYN-XL", quantity: 1, unitPrice: 5500 },
          { _id: "i3", productId: "p3", name: "Viaterra Gloves", sku: "VIA-M", quantity: 1, unitPrice: 1500 },
        ],
      };

      (OrderModel.findById as any).mockResolvedValue(mockOrder);
      (ProductModel.find as any).mockReturnValue({
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockReturnValue({
            exec: vi.fn().mockResolvedValue([{ _id: "p3", weight: 0.3 }]),
          }),
        }),
      });
      (WarehouseRepository.findDefault as any).mockResolvedValue({
        _id: "wh_1",
        name: "Pune Hub",
        shiprocketLocationId: "Pune_Hub",
        pincode: "411001",
      });

      const mockProvider = {
        createReverseShipment: vi.fn().mockResolvedValue({
          success: true,
          shipmentId: "sr_rev_1",
          awb: "REV-VIA-1",
          courierName: "Shiprocket Reverse",
        }),
      };
      (ShippingProviderFactory.create as any).mockReturnValue(mockProvider);
      (ShipmentModel as any).mockImplementation(() => ({ save: vi.fn().mockResolvedValue(true) }));

      await ShipmentService.createExchangeReverseShipment({
        orderId: "order_multi_items",
        provider: "shiprocket",
        exchangeItems: [{ orderItemId: "i3", productId: "p3", sku: "VIA-M", name: "Viaterra Gloves", quantity: 1 }],
      });

      expect(mockProvider.createReverseShipment).toHaveBeenCalledWith(
        expect.objectContaining({
          items: [
            expect.objectContaining({
              name: "Viaterra Gloves",
              sku: "VIA-M",
              quantity: 1,
              unitPrice: 1500,
            }),
          ],
          weight: 0.3,
        })
      );
    });
  });

  // ---------------------------------------------------------------------------
  // EDGE CASE 9: MULTI-PRODUCT MIXED CART WEIGHT & PRESET BOX DIMENSIONS
  // ---------------------------------------------------------------------------
  describe("Edge Case 9: Mixed 4-Product Cart (Variant Weight + Warehouse Presets)", () => {
    it("resolves variant weights across mixed units and fits into matching warehouse box preset", async () => {
      const mockOrder = {
        _id: "order_4_items",
        orderNumber: "OD-S4R-4ITEMS",
        paymentMethod: "prepaid",
        status: "confirmed",
        pricing: { total: 15000, shipping: 0 },
        shippingAddress: {
          fullName: "Rider Four",
          phone: "9876543210",
          addressLine1: "45 MG Road",
          city: "Pune",
          state: "Maharashtra",
          pincode: "411001",
          country: "India",
        },
        items: [
          { productId: "p_helmet", variantId: "v_xl", sku: "AXR-XL", name: "Axor Helmet", quantity: 1, unitPrice: 5000 },
          { productId: "p_jacket", sku: "RYN-JKT", name: "Rynox Jacket", quantity: 1, unitPrice: 7000 },
          { productId: "p_lube", sku: "LUBE-400", name: "Chain Lube", quantity: 1, unitPrice: 500 },
          { productId: "p_light", sku: "LIGHT-1", name: "Fog Light", quantity: 1, unitPrice: 2500 },
        ],
        notes: [],
        save: vi.fn().mockResolvedValue(true),
      };

      (OrderModel.findById as any).mockResolvedValue(mockOrder);
      (ShipmentModel.findOne as any).mockResolvedValue(null);
      (ProductModel.find as any).mockReturnValue({
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockReturnValue({
            exec: vi.fn().mockResolvedValue([
              {
                _id: "p_helmet",
                weight: 1.4,
                weightUnit: "kg",
                length: 35,
                breadth: 28,
                height: 28,
                variants: [{ id: "v_xl", sku: "AXR-XL", weight: 1.6, weightUnit: "kg" }],
              },
              { _id: "p_jacket", weight: 1.8, weightUnit: "kg", length: 40, breadth: 32, height: 12 },
              { _id: "p_lube", weight: 400, weightUnit: "ml", length: 18, breadth: 7, height: 7 },
              { _id: "p_light", weight: 600, weightUnit: "g", length: 15, breadth: 12, height: 10 },
            ]),
          }),
        }),
      });
      (SettingRepository.getSettings as any).mockResolvedValue({
        packagePresets: [
          { name: "Small Box", length: 15, breadth: 15, height: 10 },
          { name: "Large Box", length: 40, breadth: 30, height: 30 },
          { name: "Jumbo Carton", length: 50, breadth: 40, height: 38 },
        ],
      });
      (WarehouseRepository.findDefault as any).mockResolvedValue({ shiprocketLocationId: "Pune_Hub" });

      const mockProvider = {
        createShipment: vi.fn().mockResolvedValue({ success: true, shipmentId: "sr_4items" }),
      };
      (ShippingProviderFactory.create as any).mockReturnValue(mockProvider);
      (ShipmentModel as any).mockImplementation(() => ({ save: vi.fn().mockResolvedValue(true) }));

      await ShipmentService.pushOrderToShiprocket("order_4_items");

      // 1.6 (variant!) + 1.8 + 0.4 + 0.6 = 4.4 kg; dimensions come from product catalog specs (40x32x40)
      expect(mockProvider.createShipment).toHaveBeenCalledWith(
        expect.objectContaining({
          weight: 4.4,
          length: 40,
          breadth: 32,
          height: 40,
        })
      );
    });
  });

  describe("Edge Case 6: Unsettled Payment Dispatch Guard", () => {
    it("blocks Shiprocket dispatch when PaymentModel has only uncaptured payments even if order.status is confirmed", async () => {
      (OrderModel.findById as any).mockResolvedValue({
        _id: "order_unpaid_gw",
        orderNumber: "OD-S4R-2611100020",
        status: "confirmed",
        paymentMethod: "payu",
      });
      (PaymentModel.find as any).mockReturnValue({
        select: vi.fn().mockReturnThis(),
        lean: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([{ status: "created" }]),
      });

      await expect(
        ShipmentService.pushOrderToShiprocket("order_unpaid_gw")
      ).rejects.toThrow(/gateway payment is not captured yet/i);
      expect(ShippingProviderFactory.create).not.toHaveBeenCalled();
    });

    it.each(["pending_payment", "failed", "cancelled", "refunded"])(
      "blocks Shiprocket dispatch when order.status is %s",
      async (blockedStatus) => {
        (OrderModel.findById as any).mockResolvedValue({
          _id: `order_${blockedStatus}`,
          orderNumber: `OD-${blockedStatus}`,
          status: blockedStatus,
          paymentMethod: "payu",
        });

        await expect(
          ShipmentService.pushOrderToShiprocket(`order_${blockedStatus}`)
        ).rejects.toThrow(/Only confirmed or paid orders can be packed and dispatched/i);
        expect(ShippingProviderFactory.create).not.toHaveBeenCalled();
      }
    );
  });

  describe("Edge Case 10: Courier Webhook Payload Variants & Safe Warehouse Regex", () => {
    it("processes Delhivery nested Shipment Push API payload and updates delivery status", async () => {
      (ShippingProviderFactory.create as any).mockReturnValue({
        verifyWebhookSignature: vi.fn().mockReturnValue(true),
      });

      const mockOrder = { _id: "ord_dlv_1", orderNumber: "OD-DLV-1", status: "shipped" };
      const mockShipment = {
        _id: "ship_dlv_1",
        orderId: "ord_dlv_1",
        awb: "142890111222",
        status: "IN_TRANSIT",
        save: vi.fn().mockResolvedValue(true),
      };
      (OrderModel.findOne as any).mockResolvedValue(mockOrder);
      (ShipmentModel.findOne as any).mockResolvedValue(mockShipment);

      await ShipmentService.handleWebhook(
        "delhivery",
        {
          Shipment: {
            AWB: "142890111222",
            ReferenceNo: "OD-DLV-1",
            Status: { Status: "Delivered", StatusLocation: "Pune" },
          },
        },
        {}
      );

      expect(mockShipment.status).toBe("DELIVERED");
      expect(mockShipment.save).toHaveBeenCalled();
      expect(OrderModel.findByIdAndUpdate).toHaveBeenCalledWith(
        "ord_dlv_1",
        expect.objectContaining({ status: "delivered" })
      );
    });

    it("handles Xpressbees wrapped data payload and regex-special pickup warehouse names safely", async () => {
      (ShippingProviderFactory.create as any).mockReturnValue({
        verifyWebhookSignature: vi.fn().mockReturnValue(true),
      });

      const mockShipment = {
        _id: "ship_xb_1",
        orderId: "ord_xb_1",
        awb: "XB99887766",
        status: "AWB_ASSIGNED",
        save: vi.fn().mockResolvedValue(true),
      };
      const mockOrderXb = {
        _id: "ord_xb_1",
        orderNumber: "OD-XB-1",
        notes: [] as any[],
        save: vi.fn().mockResolvedValue(true),
      };
      (OrderModel.findOne as any).mockResolvedValue(null);
      (OrderModel.findById as any).mockResolvedValue(mockOrderXb);
      (ShipmentModel.findOne as any).mockResolvedValue(mockShipment);
      const findWarehouseSpy = vi.spyOn(WarehouseModel, "findOne").mockReturnValueOnce({
        lean: vi.fn().mockResolvedValue({
          _id: "wh_pune_regex",
          name: "Pune Hub [West]+(Main)",
          state: "Maharashtra",
          pincode: "411001",
        }),
      } as any);

      try {
        await expect(
          ShipmentService.handleWebhook(
            "xpressbees",
            {
              data: {
                awb_number: "XB99887766",
                order_number: "OD-XB-1",
                status: "in transit",
                pickup_location: "Pune Hub [West]+(Main)",
              },
            },
            {}
          )
        ).resolves.not.toThrow();

        expect(mockShipment.status).toBe("IN_TRANSIT");
        expect(mockShipment.warehouseId).toBe("wh_pune_regex");
        expect(mockShipment.save).toHaveBeenCalled();

        const queryArg: any = findWarehouseSpy.mock.calls[0]?.[0];
        const nameRegex: RegExp = queryArg.$or.find((clause: any) => clause.name instanceof RegExp)?.name;
        expect(nameRegex.test("Pune Hub [West]+(Main)")).toBe(true);
        expect(nameRegex.test("Pune Hub W+(Main)")).toBe(false);
      } finally {
        findWarehouseSpy.mockRestore();
      }
    });

    it("does not regress terminal DELIVERED shipment or append duplicate warehouse notes on repeat webhooks", async () => {
      (ShippingProviderFactory.create as any).mockReturnValue({
        verifyWebhookSignature: vi.fn().mockReturnValue(true),
      });

      const existingNote = {
        text: "Dispatch warehouse synced from SHIPROCKET Dashboard: Pune Hub (Maharashtra - 411001)",
        author: "system",
        timestamp: new Date(),
      };
      const mockShipment = {
        _id: "ship_del_1",
        orderId: "ord_del_1",
        awb: "AWB_DEL_1",
        status: "DELIVERED",
        save: vi.fn().mockResolvedValue(true),
      };
      const mockOrder = {
        _id: "ord_del_1",
        orderNumber: "OD-DEL-1",
        status: "delivered",
        warehouseId: "wh_pune",
        notes: [existingNote],
        save: vi.fn().mockResolvedValue(true),
      };
      (OrderModel.findOne as any).mockResolvedValue(mockOrder);
      (ShipmentModel.findOne as any).mockResolvedValue(mockShipment);
      const findWarehouseSpy = vi.spyOn(WarehouseModel, "findOne").mockReturnValueOnce({
        lean: vi.fn().mockResolvedValue({
          _id: "wh_pune",
          name: "Pune Hub",
          state: "Maharashtra",
          pincode: "411001",
        }),
      } as any);

      try {
        await ShipmentService.handleWebhook(
          "shiprocket",
          { awb: "AWB_DEL_1", order_id: "OD-DEL-1", current_status: "In Transit", pickup_location: "Pune Hub" },
          {}
        );
        expect(mockShipment.status).toBe("DELIVERED");
        expect(OrderModel.findByIdAndUpdate).not.toHaveBeenCalled();
        expect(mockOrder.notes).toHaveLength(1);
        expect(mockOrder.save).not.toHaveBeenCalled();
      } finally {
        findWarehouseSpy.mockRestore();
      }
    });

    it("prioritizes RTO statuses (RTO IN TRANSIT / RTO DELIVERED) over Delivered/In Transit when customer refuses at doorstep", async () => {
      (ShippingProviderFactory.create as any).mockReturnValue({
        verifyWebhookSignature: vi.fn().mockReturnValue(true),
      });

      const mockOrder = {
        _id: "ord_rto_1",
        orderNumber: "OD-RTO-1",
        status: "shipped",
        notes: [] as any[],
      };
      const mockShipment = {
        _id: "ship_rto_1",
        orderId: "ord_rto_1",
        awb: "AWB_RTO_1",
        status: "OUT_FOR_DELIVERY",
        save: vi.fn().mockResolvedValue(true),
      };
      (OrderModel.findOne as any).mockResolvedValue(mockOrder);
      (ShipmentModel.findOne as any).mockResolvedValue(mockShipment);

      await ShipmentService.handleWebhook(
        "shiprocket",
        { awb: "AWB_RTO_1", order_id: "OD-RTO-1", current_status: "RTO In Transit" },
        {}
      );
      expect(mockShipment.status).toBe("RTO_IN_TRANSIT");
      expect(OrderModel.findByIdAndUpdate).not.toHaveBeenCalledWith(
        "ord_rto_1",
        expect.objectContaining({ status: "delivered" })
      );

      await ShipmentService.handleWebhook(
        "shiprocket",
        { awb: "AWB_RTO_1", order_id: "OD-RTO-1", current_status: "RTO Delivered" },
        {}
      );
      expect(mockShipment.status).toBe("RTO_DELIVERED");
      expect(OrderModel.findByIdAndUpdate).toHaveBeenCalledWith(
        "ord_rto_1",
        expect.objectContaining({
          $push: expect.objectContaining({
            notes: expect.objectContaining({
              text: expect.stringContaining("RTO delivered back to warehouse"),
            }),
          }),
        })
      );
      expect(OrderModel.findByIdAndUpdate).not.toHaveBeenCalledWith(
        "ord_rto_1",
        expect.objectContaining({ status: "delivered" })
      );
    });
  });

  describe("Edge Case 11: Parallel Pincode Serviceability, Weight-Agnostic Cache & Timeout Budget", () => {
    it("reuses weight-agnostic pin cache across Step 1 weight and OrderService 0.5kg check without calling external couriers", async () => {
      const prevEmail = ENV.SHIPROCKET_EMAIL;
      const prevPass = ENV.SHIPROCKET_PASSWORD;
      (ENV as any).SHIPROCKET_EMAIL = "ops@store4riders.com";
      (ENV as any).SHIPROCKET_PASSWORD = "live_password";

      vi.mocked(getCache).mockImplementation(async (key: string) => {
        if (key === "shipping:serviceability:pin:560001:cod_false") {
          return { serviceable: true, codAvailable: true, estimatedDays: 2, provider: "shiprocket" };
        }
        return null;
      });

      try {
        const res = await ShipmentService.checkServiceability("560001", 0.5, false);
        expect(res).toEqual({
          serviceable: true,
          codAvailable: true,
          estimatedDays: 2,
          provider: "shiprocket",
        });
        expect(ShippingProviderFactory.getAllProviders).not.toHaveBeenCalled();
      } finally {
        (ENV as any).SHIPROCKET_EMAIL = prevEmail;
        (ENV as any).SHIPROCKET_PASSWORD = prevPass;
        vi.mocked(getCache).mockResolvedValue(null);
      }
    });

    it("short-circuits immediately when fastest courier confirms without waiting for slower providers", async () => {
      const prevEmail = ENV.SHIPROCKET_EMAIL;
      const prevPass = ENV.SHIPROCKET_PASSWORD;
      (ENV as any).SHIPROCKET_EMAIL = "ops@store4riders.com";
      (ENV as any).SHIPROCKET_PASSWORD = "live_password";
      vi.mocked(getCache).mockResolvedValue(null);

      (ShippingProviderFactory.getAllProviders as any).mockReturnValue([
        {
          checkServiceability: vi.fn().mockResolvedValue({
            serviceable: true,
            codAvailable: true,
            estimatedDays: 3,
            provider: "shiprocket",
          }),
        },
        { checkServiceability: vi.fn().mockImplementation(() => new Promise(() => {})) },
        { checkServiceability: vi.fn().mockImplementation(() => new Promise(() => {})) },
      ]);

      try {
        const res = await ShipmentService.checkServiceability("411001", 0.5, false);
        expect(res.serviceable).toBe(true);
        expect(res.provider).toBe("shiprocket");
        expect(setCache).toHaveBeenCalledWith(
          "shipping:serviceability:pin:411001:cod_false",
          expect.objectContaining({ serviceable: true, provider: "shiprocket" }),
          86400
        );
      } finally {
        (ENV as any).SHIPROCKET_EMAIL = prevEmail;
        (ENV as any).SHIPROCKET_PASSWORD = prevPass;
      }
    });

    it("falls back cleanly to 19,586 postal DB within 2.5s budget when all external couriers stall", async () => {
      vi.useFakeTimers();
      const prevEmail = ENV.SHIPROCKET_EMAIL;
      const prevPass = ENV.SHIPROCKET_PASSWORD;
      (ENV as any).SHIPROCKET_EMAIL = "ops@store4riders.com";
      (ENV as any).SHIPROCKET_PASSWORD = "live_password";
      vi.mocked(getCache).mockResolvedValue(null);

      (ShippingProviderFactory.getAllProviders as any).mockReturnValue([
        { checkServiceability: vi.fn().mockImplementation(() => new Promise(() => {})) },
      ]);
      const pinSpy = vi.spyOn(PincodeService, "findByPincodeOrNull").mockResolvedValue({
        pincode: "110001",
        district: "Central Delhi",
        state: "Delhi",
      } as any);

      try {
        const promise = ShipmentService.checkServiceability("110001", 0.5, true);
        await vi.advanceTimersByTimeAsync(2600);
        const res = await promise;

        expect(res.serviceable).toBe(true);
        expect(res.provider).toBe("standard");
        expect(res.district).toBe("Central Delhi");
      } finally {
        pinSpy.mockRestore();
        (ENV as any).SHIPROCKET_EMAIL = prevEmail;
        (ENV as any).SHIPROCKET_PASSWORD = prevPass;
        vi.useRealTimers();
      }
    });
  });

  describe("Edge Case 12: Multi-Courier Status Normalization (NDR / OutForDelivery / Picked / RTO)", () => {
    it("normalizes Xpressbees OutForDelivery, Shiprocket Undelivered (NDR), Picked Up, and RTO precedence accurately", async () => {
      expect(ShipmentService.normalizeCourierStatus("Undelivered")).toBe("NDR");
      expect(ShipmentService.normalizeCourierStatus("OutForDelivery")).toBe("OUT_FOR_DELIVERY");
      expect(ShipmentService.normalizeCourierStatus("Picked Up")).toBe("PICKED_UP");
      expect(ShipmentService.normalizeCourierStatus("Manifested")).toBe("READY_TO_SHIP");
      expect(ShipmentService.normalizeCourierStatus("RTO Delivered")).toBe("RTO_DELIVERED");
      expect(ShipmentService.normalizeCourierStatus("Delivered")).toBe("DELIVERED");

      (ShippingProviderFactory.create as any).mockReturnValue({
        verifyWebhookSignature: vi.fn().mockReturnValue(true),
      });

      const mockOrder = { _id: "ord_multi_1", orderNumber: "OD-MULTI-1", status: "packed" };
      const mockShipment = {
        _id: "ship_multi_1",
        orderId: "ord_multi_1",
        awb: "XB_MULTI_1",
        status: "READY_TO_SHIP",
        save: vi.fn().mockResolvedValue(true),
      };
      (OrderModel.findOne as any).mockResolvedValue(mockOrder);
      (ShipmentModel.findOne as any).mockResolvedValue(mockShipment);

      await ShipmentService.handleWebhook(
        "xpressbees",
        { data: { awb_number: "XB_MULTI_1", order_number: "OD-MULTI-1", status: "OutForDelivery" } },
        {}
      );
      expect(mockShipment.status).toBe("OUT_FOR_DELIVERY");
      expect(OrderModel.findByIdAndUpdate).toHaveBeenCalledWith("ord_multi_1", { status: "shipped" });

      vi.clearAllMocks();
      (ShippingProviderFactory.create as any).mockReturnValue({
        verifyWebhookSignature: vi.fn().mockReturnValue(true),
      });
      (OrderModel.findOne as any).mockResolvedValue({ ...mockOrder, status: "shipped" });
      (ShipmentModel.findOne as any).mockResolvedValue(mockShipment);

      await ShipmentService.handleWebhook(
        "shiprocket",
        { awb: "XB_MULTI_1", order_id: "OD-MULTI-1", current_status: "Undelivered" },
        {}
      );
      expect(mockShipment.status).toBe("NDR");
      expect(OrderModel.findByIdAndUpdate).not.toHaveBeenCalledWith(
        "ord_multi_1",
        expect.objectContaining({ status: "delivered" })
      );
    });

    it("persists real courier ETD (estimatedDeliveryDate) from Shiprocket, Delhivery, and Xpressbees webhooks", async () => {
      (ShippingProviderFactory.create as any).mockReturnValue({
        verifyWebhookSignature: vi.fn().mockReturnValue(true),
      });

      const mockOrder = { _id: "ord_etd_1", orderNumber: "OD-ETD-1", status: "packed" };
      const mockShipment: any = {
        _id: "ship_etd_1",
        orderId: "ord_etd_1",
        awb: "AWB_ETD_1",
        status: "AWB_ASSIGNED",
        save: vi.fn().mockResolvedValue(true),
      };
      (OrderModel.findOne as any).mockResolvedValue(mockOrder);
      (ShipmentModel.findOne as any).mockResolvedValue(mockShipment);

      await ShipmentService.handleWebhook(
        "shiprocket",
        {
          awb: "AWB_ETD_1",
          order_id: "OD-ETD-1",
          current_status: "In Transit",
          etd: "2026-12-09T18:00:00.000Z",
        },
        {}
      );
      expect(mockShipment.estimatedDeliveryDate).toEqual(new Date("2026-12-09T18:00:00.000Z"));
      expect(mockShipment.save).toHaveBeenCalled();

      await ShipmentService.handleWebhook(
        "delhivery",
        {
          Shipment: {
            AWB: "AWB_ETD_1",
            ReferenceNo: "OD-ETD-1",
            ExpectedDeliveryDate: "2026-12-10T12:00:00.000Z",
            Status: { Status: "Out for Delivery" },
          },
        },
        {}
      );
      expect(mockShipment.status).toBe("OUT_FOR_DELIVERY");
      expect(mockShipment.estimatedDeliveryDate).toEqual(new Date("2026-12-10T12:00:00.000Z"));
    });

    it("preserves original order.deliveredAt and does not reset active exchange status when courier delivers webhook arrives", async () => {
      (ShippingProviderFactory.create as any).mockReturnValue({
        verifyWebhookSignature: vi.fn().mockReturnValue(true),
      });

      const originalDeliveredAt = new Date("2026-12-01T10:00:00.000Z");
      const mockOrder = {
        _id: "ord_preserve_del_1",
        orderNumber: "OD-PRES-1",
        status: "return_requested",
        deliveredAt: originalDeliveredAt,
      };
      const mockShipment: any = {
        _id: "ship_preserve_1",
        orderId: "ord_preserve_del_1",
        awb: "AWB_PRES_1",
        status: "OUT_FOR_DELIVERY",
        save: vi.fn().mockResolvedValue(true),
      };
      (OrderModel.findOne as any).mockResolvedValue(mockOrder);
      (ShipmentModel.findOne as any).mockResolvedValue(mockShipment);

      await ShipmentService.handleWebhook(
        "shiprocket",
        { awb: "AWB_PRES_1", order_id: "OD-PRES-1", current_status: "Delivered" },
        {}
      );

      expect(mockShipment.status).toBe("DELIVERED");
      const updateCall = (OrderModel.findByIdAndUpdate as any).mock.calls[0]?.[1];
      expect(updateCall.deliveredAt).toBeUndefined();
      expect(updateCall.status).toBeUndefined();
    });
  });
});


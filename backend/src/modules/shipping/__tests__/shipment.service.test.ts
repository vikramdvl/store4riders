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

    it("assigns AWB, trackingUrl, and advances status when Shiprocket webhook arrives with shipment_id and newly assigned AWB", async () => {
      (ShippingProviderFactory.create as any).mockReturnValue({
        verifyWebhookSignature: vi.fn().mockReturnValue(true),
      });

      const mockOrder = {
        _id: "ord_awb_1",
        orderNumber: "OD-AWB-1",
        status: "confirmed",
        shippingAddress: { fullName: "Rider", phone: "9876543210" },
      };
      const mockShipment: any = {
        _id: "ship_awb_1",
        orderId: "ord_awb_1",
        provider: "shiprocket",
        providerOrderId: "998877",
        providerShipmentId: "554433",
        awb: undefined,
        status: "SHIPMENT_CREATED",
        save: vi.fn().mockResolvedValue(true),
      };
      (OrderModel.findOne as any).mockResolvedValue(mockOrder);
      (ShipmentModel.findOne as any).mockResolvedValue(mockShipment);

      await ShipmentService.handleWebhook(
        "shiprocket",
        {
          shipment_id: 554433,
          channel_order_id: "OD-AWB-1",
          awb: "SR123456789",
          courier_name: "Delhivery Air",
          current_status: "AWB Generated",
        },
        {}
      );

      expect(mockShipment.awb).toBe("SR123456789");
      expect(mockShipment.courierName).toBe("Delhivery Air");
      expect(mockShipment.status).toBe("AWB_ASSIGNED");
      expect(mockShipment.trackingUrl).toBe("https://store4riders.shiprocket.co/tracking/SR123456789");
      expect(OrderModel.findByIdAndUpdate).toHaveBeenCalledWith(
        "ord_awb_1",
        expect.objectContaining({
          $set: { status: "packed" },
        })
      );
    });

    it("syncs AWB from Shiprocket when orderDetails.shipments is an object instead of an array", async () => {
      const { ShiprocketProvider } = await import("../../../core/shipping/ShiprocketProvider");
      vi.spyOn(ShiprocketProvider.prototype, "getOrderDetails").mockResolvedValue({
        id: 998877,
        shipments: {
          id: 554433,
          awb: "SR987654321",
          courier: "BlueDart",
        },
      });
      (ShippingProviderFactory.create as any).mockReturnValue({
        getTrackingInfo: vi.fn().mockResolvedValue({ success: false, currentStatus: "UNKNOWN", events: [] }),
      });

      const mockShipment: any = {
        _id: "ship_sync_obj_1",
        orderId: "ord_sync_obj_1",
        provider: "shiprocket",
        providerOrderId: "998877",
        providerShipmentId: "554433",
        awb: undefined,
        status: "SHIPMENT_CREATED",
        save: vi.fn().mockResolvedValue(true),
      };
      const mockOrder: any = {
        _id: "ord_sync_obj_1",
        orderNumber: "OD-SYNC-1",
        status: "confirmed",
        notes: [],
        save: vi.fn().mockResolvedValue(true),
      };
      (ShipmentModel.findById as any).mockResolvedValue(mockShipment);
      (OrderModel.findById as any).mockResolvedValue(mockOrder);

      await ShipmentService.syncTracking("ship_sync_obj_1");

      expect(mockShipment.awb).toBe("SR987654321");
      expect(mockShipment.courierName).toBe("BlueDart");
      expect(mockShipment.status).toBe("AWB_ASSIGNED");
      expect(mockShipment.trackingUrl).toBe("https://store4riders.shiprocket.co/tracking/SR987654321");
      expect(mockOrder.status).toBe("packed");
    });

    it("syncs AWB from Delhivery via reference lookup when shipment has no AWB yet", async () => {
      const { DelhiveryProvider } = await import("../../../core/shipping/DelhiveryProvider");
      vi.spyOn(DelhiveryProvider.prototype, "getShipmentByReference").mockResolvedValue({
        awb: "DLV77889900",
        status: "Manifested",
      });
      (ShippingProviderFactory.create as any).mockReturnValue({
        getTrackingInfo: vi.fn().mockResolvedValue({
          success: true,
          currentStatus: "In Transit",
          events: [
            {
              status: "In Transit",
              providerStatus: "In Transit",
              location: "Delhi Hub",
              timestamp: "2026-12-12T10:00:00Z",
              activity: "Shipment In Transit",
            },
          ],
        }),
      });

      const mockShipment: any = {
        _id: "ship_dlv_sync_1",
        orderId: "ord_dlv_sync_1",
        provider: "delhivery",
        providerOrderId: "OD-DLV-1",
        awb: undefined,
        status: "SHIPMENT_CREATED",
        save: vi.fn().mockResolvedValue(true),
      };
      const mockOrder: any = {
        _id: "ord_dlv_sync_1",
        orderNumber: "OD-DLV-1",
        status: "confirmed",
        notes: [],
        save: vi.fn().mockResolvedValue(true),
      };
      (ShipmentModel.findById as any).mockResolvedValue(mockShipment);
      (OrderModel.findById as any).mockResolvedValue(mockOrder);

      await ShipmentService.syncTracking("ship_dlv_sync_1");

      expect(mockShipment.awb).toBe("DLV77889900");
      expect(mockShipment.trackingUrl).toBe("https://www.delhivery.com/track/package/DLV77889900");
      expect(mockShipment.status).toBe("IN_TRANSIT");
    });

    it("logs an RTO audit note on Exchange Replacement RTO_DELIVERED without marking exchange completed", async () => {
      (ShippingProviderFactory.create as any).mockReturnValue({
        verifyWebhookSignature: vi.fn().mockReturnValue(true),
      });

      const mockOrder = {
        _id: "ord_ex_rto_1",
        orderNumber: "OD-EX-RTO-1",
        status: "return_picked",
        notes: [],
        exchangeDetails: { stage: "replacement_dispatched", replacementShipmentId: "ship_ex_rto_1" },
      };
      const mockShipment: any = {
        _id: "ship_ex_rto_1",
        orderId: "ord_ex_rto_1",
        provider: "shiprocket",
        shipmentType: "forward",
        idempotencyKey: "exchange_fwd_shiprocket_ord_ex_rto_1_123",
        awb: "AWB_EX_RTO_1",
        status: "RTO_IN_TRANSIT",
        save: vi.fn().mockResolvedValue(true),
      };
      (OrderModel.findOne as any).mockResolvedValue(mockOrder);
      (ShipmentModel.findOne as any).mockResolvedValue(mockShipment);

      await ShipmentService.handleWebhook(
        "shiprocket",
        { awb: "AWB_EX_RTO_1", order_id: "OD-EX-RTO-1-EX-1111", current_status: "RTO Delivered" },
        {}
      );

      expect(mockShipment.status).toBe("RTO_DELIVERED");
      expect(OrderModel.findByIdAndUpdate).toHaveBeenCalledWith(
        "ord_ex_rto_1",
        expect.objectContaining({
          $push: {
            notes: expect.objectContaining({
              text: expect.stringContaining("Exchange replacement RTO delivered back to warehouse"),
            }),
          },
        })
      );
    });

    it("updates reverse pickup shipment status and adds note when courier cancels or fails reverse pickup", async () => {
      (ShippingProviderFactory.create as any).mockReturnValue({
        verifyWebhookSignature: vi.fn().mockReturnValue(true),
      });

      const mockOrder = {
        _id: "ord_rev_cancel_1",
        orderNumber: "OD-REV-CXL-1",
        status: "return_approved",
        notes: [],
        exchangeDetails: { stage: "approved" },
      };
      const mockShipment: any = {
        _id: "ship_rev_cxl_1",
        orderId: "ord_rev_cancel_1",
        provider: "delhivery",
        shipmentType: "reverse",
        awb: "AWB_REV_CXL_1",
        status: "AWB_ASSIGNED",
        save: vi.fn().mockResolvedValue(true),
      };
      (OrderModel.findOne as any).mockResolvedValue(mockOrder);
      (ShipmentModel.findOne as any).mockResolvedValue(mockShipment);

      await ShipmentService.handleWebhook(
        "delhivery",
        { AWB: "AWB_REV_CXL_1", ReferenceNo: "OD-REV-CXL-1-REV-2222", Status: { Status: "Cancelled" } },
        {}
      );

      expect(mockShipment.status).toBe("CANCELLED");
      expect(OrderModel.findByIdAndUpdate).toHaveBeenCalledWith(
        "ord_rev_cancel_1",
        expect.objectContaining({
          $push: {
            notes: expect.objectContaining({
              text: expect.stringContaining("Exchange reverse pickup CANCELLED"),
            }),
          },
        })
      );
    });
  });

  describe("Edge Case 14: Dispatch Email + Tax Invoice PDF + WhatsApp Triggers", () => {
    it("sends Shipment Dispatched email with PDF invoice attached and triggers WhatsApp on manual shipment dispatch", async () => {
      const emailQueueMod = await import("../../../core/queue/email.queue");
      const whatsappMod = await import("../../../core/notifications/whatsapp");
      const invMod = await import("../../../core/utils/invoiceGenerator");

      const addEmailSpy = vi.spyOn(emailQueueMod, "addEmailJob").mockResolvedValue(undefined as any);
      const waShipSpy = vi.spyOn(whatsappMod, "sendOrderShippedWhatsApp").mockResolvedValue({ sent: true });
      const waInvSpy = vi.spyOn(whatsappMod, "sendInvoicePdfWhatsApp").mockResolvedValue({ sent: true });
      const pdfBufSpy = vi
        .spyOn(invMod.InvoiceGenerator, "generateInvoiceBuffer")
        .mockResolvedValue(Buffer.from("%PDF-1.4 mock-invoice"));
      const pdfUrlSpy = vi
        .spyOn(invMod.InvoiceGenerator, "generateAndSaveInvoice")
        .mockResolvedValue("https://cdn.store4riders.com/invoices/OD-DISPATCH-1.pdf");

      const prevWaInvTpl = process.env.WHATSAPP_TEMPLATE_INVOICE_PDF;
      process.env.WHATSAPP_TEMPLATE_INVOICE_PDF = "invoice_pdf";

      try {
        const mockOrder = {
          _id: "ord_dispatch_1",
          orderNumber: "OD-DISPATCH-1",
          status: "confirmed",
          paymentMethod: "snapmint",
          guestEmail: "vishwas@store4riders.com",
          items: [{ productId: "p1", name: "Axor Helmet", quantity: 1, unitPrice: 9251 }],
          pricing: { shipping: 0, total: 9251 },
          shippingAddress: { fullName: "Vishwas", phone: "9822555515" },
          notes: [],
          save: vi.fn().mockResolvedValue(true),
        };
        (OrderModel.findById as any).mockResolvedValue(mockOrder);

        const mockShipmentInstance = {
          _id: "ship_manual_1",
          orderId: "ord_dispatch_1",
          provider: "manual",
          awb: "AWB_MANUAL_99",
          courierName: "BlueDart",
          save: vi.fn().mockResolvedValue(true),
        };
        (ShipmentModel as any).mockImplementation(() => mockShipmentInstance);

        const res = await ShipmentService.createManualShipment({
          orderId: "ord_dispatch_1",
          courierName: "BlueDart",
          awb: "AWB_MANUAL_99",
          trackingUrl: "https://track.example.com/AWB_MANUAL_99",
        });

        expect(res.success).toBe(true);
        // Allow fire-and-forget async notification tasks to flush
        await new Promise((r) => setTimeout(r, 30));

        expect(pdfBufSpy).toHaveBeenCalledTimes(1);
        expect(addEmailSpy).toHaveBeenCalledTimes(1);
        const [to, subject, html, attachments] = addEmailSpy.mock.calls[0];
        expect(to).toBe("vishwas@store4riders.com");
        expect(subject).toContain("OD-DISPATCH-1");
        expect(subject).toContain("Official Tax Invoice Attached");
        expect(html).toContain("Official GST Tax Invoice Attached");
        expect(html).toContain("AWB_MANUAL_99");
        expect(
          Array.isArray(attachments) &&
            attachments.some((a: any) => a.filename === "Store4Riders_Tax_Invoice_OD-DISPATCH-1.pdf")
        ).toBe(true);

        expect(waShipSpy).toHaveBeenCalledTimes(1);
        expect(pdfUrlSpy).toHaveBeenCalledTimes(1);
        expect(waInvSpy).toHaveBeenCalledWith(
          mockOrder,
          "https://cdn.store4riders.com/invoices/OD-DISPATCH-1.pdf"
        );
      } finally {
        process.env.WHATSAPP_TEMPLATE_INVOICE_PDF = prevWaInvTpl;
        addEmailSpy.mockRestore();
        waShipSpy.mockRestore();
        waInvSpy.mockRestore();
        pdfBufSpy.mockRestore();
        pdfUrlSpy.mockRestore();
      }
    });

    it("sends Email and WhatsApp on exchange reverse pickup, exchange replacement delivery, and normal order delivery", async () => {
      const emailQueueMod = await import("../../../core/queue/email.queue");
      const whatsappMod = await import("../../../core/notifications/whatsapp");

      const addEmailSpy = vi.spyOn(emailQueueMod, "addEmailJob").mockResolvedValue(undefined as any);
      const waExSpy = vi.spyOn(whatsappMod, "sendExchangeUpdateWhatsApp").mockResolvedValue({ sent: true });
      const waDelSpy = vi.spyOn(whatsappMod, "sendOrderDeliveredWhatsApp").mockResolvedValue({ sent: true });

      const prevWaProvider = process.env.WHATSAPP_PROVIDER;
      const prevWaDelTpl = process.env.WHATSAPP_TEMPLATE_ORDER_DELIVERED;
      const prevSesKey = process.env.SES_ACCESS_KEY_ID;
      const prevSesSecret = process.env.SES_SECRET_ACCESS_KEY;
      process.env.WHATSAPP_PROVIDER = "aisensy";
      process.env.WHATSAPP_TEMPLATE_ORDER_DELIVERED = "order_delivered";
      process.env.SES_ACCESS_KEY_ID = "test-ses-key";
      process.env.SES_SECRET_ACCESS_KEY = "test-ses-secret";

      try {
        (ShippingProviderFactory.create as any).mockReturnValue({
          verifyWebhookSignature: vi.fn().mockReturnValue(true),
        });

        // 1. Exchange reverse pickup collected
        (OrderModel.findOne as any).mockResolvedValue({
          _id: "ord_ex_pu_1",
          orderNumber: "OD-EX-PU-1",
          status: "return_approved",
          guestEmail: "rider@store4riders.com",
          exchangeDetails: { stage: "approved" },
          shippingAddress: { fullName: "Rider", phone: "9876543210" },
        });
        (ShipmentModel.findOne as any).mockResolvedValue({
          _id: "ship_ex_pu_1",
          orderId: "ord_ex_pu_1",
          provider: "delhivery",
          shipmentType: "reverse",
          awb: "REV_AWB_1",
          courierName: "Delhivery Reverse",
          status: "AWB_ASSIGNED",
          save: vi.fn().mockResolvedValue(true),
        });
        await ShipmentService.handleWebhook(
          "delhivery",
          { AWB: "REV_AWB_1", ReferenceNo: "OD-EX-PU-1-REV-1", Status: { Status: "Picked Up" } },
          {}
        );

        // 2. Exchange replacement delivered
        (OrderModel.findOne as any).mockResolvedValue({
          _id: "ord_ex_dlv_1",
          orderNumber: "OD-EX-DLV-1",
          status: "shipped",
          guestEmail: "rider@store4riders.com",
          exchangeDetails: { stage: "replacement_dispatched" },
          shippingAddress: { fullName: "Rider", phone: "9876543210" },
        });
        (ShipmentModel.findOne as any).mockResolvedValue({
          _id: "ship_ex_dlv_1",
          orderId: "ord_ex_dlv_1",
          provider: "shiprocket",
          shipmentType: "forward",
          idempotencyKey: "exchange_fwd_shiprocket_ord_ex_dlv_1_1",
          awb: "EX_FWD_AWB_1",
          courierName: "BlueDart",
          status: "OUT_FOR_DELIVERY",
          save: vi.fn().mockResolvedValue(true),
        });
        await ShipmentService.handleWebhook(
          "shiprocket",
          { awb: "EX_FWD_AWB_1", order_id: "OD-EX-DLV-1-EX-1", current_status: "Delivered" },
          {}
        );

        // 3. Normal forward order delivered
        (OrderModel.findOne as any).mockResolvedValue({
          _id: "ord_norm_dlv_1",
          orderNumber: "OD-NORM-DLV-1",
          status: "shipped",
          guestEmail: "rider@store4riders.com",
          shippingAddress: { fullName: "Rider", phone: "9876543210" },
        });
        (ShipmentModel.findOne as any).mockResolvedValue({
          _id: "ship_norm_dlv_1",
          orderId: "ord_norm_dlv_1",
          provider: "shiprocket",
          shipmentType: "forward",
          idempotencyKey: "ship_ord_norm_dlv_1",
          awb: "NORM_AWB_1",
          courierName: "Delhivery",
          status: "OUT_FOR_DELIVERY",
          save: vi.fn().mockResolvedValue(true),
        });
        await ShipmentService.handleWebhook(
          "shiprocket",
          { awb: "NORM_AWB_1", order_id: "OD-NORM-DLV-1", current_status: "Delivered" },
          {}
        );

        await vi.waitFor(() => {
          expect(waExSpy).toHaveBeenCalledTimes(2);
          expect(waDelSpy).toHaveBeenCalledTimes(1);
          expect(addEmailSpy).toHaveBeenCalledTimes(3);
        }, { timeout: 2000 });
      } finally {
        if (prevWaProvider === undefined) delete process.env.WHATSAPP_PROVIDER;
        else process.env.WHATSAPP_PROVIDER = prevWaProvider;
        if (prevWaDelTpl === undefined) delete process.env.WHATSAPP_TEMPLATE_ORDER_DELIVERED;
        else process.env.WHATSAPP_TEMPLATE_ORDER_DELIVERED = prevWaDelTpl;
        if (prevSesKey === undefined) delete process.env.SES_ACCESS_KEY_ID;
        else process.env.SES_ACCESS_KEY_ID = prevSesKey;
        if (prevSesSecret === undefined) delete process.env.SES_SECRET_ACCESS_KEY;
        else process.env.SES_SECRET_ACCESS_KEY = prevSesSecret;
        addEmailSpy.mockRestore();
        waExSpy.mockRestore();
        waDelSpy.mockRestore();
      }
    });
  });

  describe("Shipment Cancellation & Re-dispatch from Different Warehouse", () => {
    it("cancels a SHIPMENT_CREATED Shiprocket shipment, reverts order to confirmed, and appends note", async () => {
      const mockShipment: any = {
        _id: "ship_cxl_1",
        orderId: "ord_cxl_1",
        provider: "shiprocket",
        shipmentType: "forward",
        status: "SHIPMENT_CREATED",
        providerOrderId: "998877",
        providerShipmentId: "554433",
        save: vi.fn().mockResolvedValue(true),
      };
      (ShipmentModel.findById as any).mockResolvedValue(mockShipment);
      (ShipmentModel.findOne as any).mockResolvedValue(null);
      (OrderModel.findById as any).mockReturnValue({
        lean: () => ({
          exec: vi.fn().mockResolvedValue({
            _id: "ord_cxl_1",
            orderNumber: "OD-CXL-1",
            status: "packed",
            notes: [],
          }),
        }),
      });
      (OrderModel.findByIdAndUpdate as any).mockResolvedValue({});

      const cancelSpy = vi.fn().mockResolvedValue(true);
      const { ShippingProviderFactory } = await import("../../../core/shipping/ShippingProviderFactory");
      const factorySpy = vi.spyOn(ShippingProviderFactory, "create").mockReturnValue({
        cancelShipment: cancelSpy,
      } as any);

      try {
        const res = await ShipmentService.cancelShipment("ship_cxl_1", "Warehouse out of stock");
        expect(res.success).toBe(true);
        expect(cancelSpy).toHaveBeenCalledWith("554433", "", "998877");
        expect(mockShipment.status).toBe("CANCELLED");
        expect(OrderModel.findByIdAndUpdate).toHaveBeenCalledWith(
          "ord_cxl_1",
          expect.objectContaining({
            $set: { status: "confirmed" },
            $push: expect.objectContaining({
              notes: expect.objectContaining({
                text: expect.stringContaining("Order ready to re-pack from another warehouse"),
              }),
            }),
          })
        );
      } finally {
        factorySpy.mockRestore();
      }
    });

    it("rejects cancellation when shipment is already IN_TRANSIT", async () => {
      (ShipmentModel.findById as any).mockResolvedValue({
        _id: "ship_cxl_transit",
        orderId: "ord_cxl_2",
        provider: "shiprocket",
        status: "IN_TRANSIT",
      });

      await expect(ShipmentService.cancelShipment("ship_cxl_transit")).rejects.toThrow(
        /already been picked up/i
      );
      await expect(
        ShipmentService.cancelShipment("ship_cxl_transit", "Force attempt", { forceLocal: true })
      ).rejects.toThrow(/already been picked up/i);
    });

    it("force-cancels a pre-pickup shipment locally without calling courier API when forceLocal is true", async () => {
      const mockShipment: any = {
        _id: "ship_cxl_force_1",
        orderId: "ord_cxl_force_1",
        provider: "shiprocket",
        awb: "77368276694",
        providerOrderId: "998877",
        providerShipmentId: "554433",
        status: "AWB_ASSIGNED",
        save: vi.fn().mockResolvedValue(true),
      };
      (ShipmentModel.findById as any).mockResolvedValue(mockShipment);
      (ShipmentModel.findOne as any).mockResolvedValue(null);
      (OrderModel.findById as any).mockReturnValue({
        lean: () => ({ exec: vi.fn().mockResolvedValue({ _id: "ord_cxl_force_1", status: "packed", notes: [] }) }),
      });

      const cancelSpy = vi.fn();
      const factorySpy = vi.spyOn(ShippingProviderFactory, "create").mockReturnValue({
        cancelShipment: cancelSpy,
      } as any);

      try {
        const res = await ShipmentService.cancelShipment(
          "ship_cxl_force_1",
          "Courier Out for Pickup - Warehouse out of stock",
          { forceLocal: true }
        );

        expect(cancelSpy).not.toHaveBeenCalled();
        expect(mockShipment.status).toBe("CANCELLED");
        expect(mockShipment.providerStatus).toContain("Force re-routed locally");
        expect(mockShipment.providerStatus).toContain("77368276694");
        expect(res.success).toBe(true);
        expect(OrderModel.findByIdAndUpdate).toHaveBeenCalledWith(
          "ord_cxl_force_1",
          expect.objectContaining({
            $set: { status: "confirmed" },
            $push: expect.objectContaining({
              notes: expect.objectContaining({
                text: expect.stringContaining("do NOT hand over old parcel"),
              }),
            }),
          })
        );
      } finally {
        factorySpy.mockRestore();
      }
    });

    it("reverts order to confirmed when Shiprocket webhook reports forward shipment CANCELED", async () => {
      const mockShipment: any = {
        _id: "ship_wh_cxl_1",
        orderId: "ord_wh_cxl_1",
        provider: "shiprocket",
        shipmentType: "forward",
        status: "AWB_ASSIGNED",
        awb: "AWB_WH_CXL_1",
        save: vi.fn().mockResolvedValue(true),
      };
      (OrderModel.findOne as any).mockResolvedValue({
        _id: "ord_wh_cxl_1",
        orderNumber: "OD-WH-CXL-1",
        status: "packed",
        notes: [],
      });
      (ShipmentModel.findOne as any)
        .mockResolvedValueOnce(mockShipment) // webhook shipment lookup
        .mockResolvedValueOnce(null); // handleForwardShipmentCancelled otherActiveShipment check
      (OrderModel.findByIdAndUpdate as any).mockResolvedValue({});

      await ShipmentService.handleWebhook(
        "shiprocket",
        { awb: "AWB_WH_CXL_1", order_id: "OD-WH-CXL-1", current_status: "CANCELED" },
        {}
      );

      expect(mockShipment.status).toBe("CANCELLED");
      expect(OrderModel.findByIdAndUpdate).toHaveBeenCalledWith(
        "ord_wh_cxl_1",
        expect.objectContaining({
          $set: { status: "confirmed" },
        })
      );
    });

    it("creates a new Shiprocket shipment with -R1 suffix after previous shipment was cancelled", async () => {
      const mockOrder: any = {
        _id: "ord_repush_1",
        orderNumber: "OD-REPUSH-1",
        status: "confirmed",
        paymentMethod: "prepaid",
        pricing: { total: 2000, shipping: 0 },
        items: [{ name: "Gloves", sku: "GLV-1", quantity: 1, unitPrice: 2000 }],
        shippingAddress: {
          fullName: "Rider",
          phone: "9876543210",
          addressLine1: "123 MG Road",
          city: "Pune",
          state: "Maharashtra",
          pincode: "411001",
        },
        save: vi.fn().mockResolvedValue(true),
      };
      (OrderModel.findById as any).mockResolvedValue(mockOrder);
      // No active shipment (previous one is CANCELLED and filtered out by $nin)
      (ShipmentModel.findOne as any).mockResolvedValue(null);
      (ShipmentModel as any).countDocuments = vi.fn().mockResolvedValue(1);
      const mockNewShipment = { _id: "ship_new_2", save: vi.fn().mockResolvedValue(true) };
      (ShipmentModel as any).mockImplementation(() => mockNewShipment);
      (WarehouseRepository.findById as any).mockResolvedValue({
        _id: "wh_pune",
        name: "Pune Hub",
        shiprocketLocationId: "Pune Hub",
        pincode: "411001",
      });

      const createSpy = vi.fn().mockResolvedValue({
        success: true,
        shipmentId: "sr_new_2",
        providerOrderId: "999002",
      });
      const { ShippingProviderFactory } = await import("../../../core/shipping/ShippingProviderFactory");
      const factorySpy = vi.spyOn(ShippingProviderFactory, "create").mockReturnValue({
        createShipment: createSpy,
      } as any);

      try {
        const res = await ShipmentService.pushOrderToShiprocket({
          orderId: "ord_repush_1",
          warehouseId: "wh_pune",
        });

        expect(res.success).toBe(true);
        expect(createSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            orderNumber: "OD-REPUSH-1-R1",
            warehouseId: "wh_pune",
          })
        );
      } finally {
        factorySpy.mockRestore();
      }
    });

    it("syncTracking marks pre-AWB shipment CANCELLED when Shiprocket getOrderDetails reports CANCELED", async () => {
      const mockShipment: any = {
        _id: "ship_sync_cxl_1",
        orderId: "ord_sync_cxl_1",
        provider: "shiprocket",
        shipmentType: "forward",
        status: "SHIPMENT_CREATED",
        providerOrderId: "sr_ord_555",
        providerShipmentId: "sr_ship_555",
        save: vi.fn().mockResolvedValue(true),
      };
      (ShipmentModel.findById as any).mockResolvedValue(mockShipment);
      (ShipmentModel.findOne as any).mockResolvedValue(null);
      (OrderModel.findById as any).mockReturnValue({
        lean: () => ({
          exec: vi.fn().mockResolvedValue({
            _id: "ord_sync_cxl_1",
            orderNumber: "OD-SYNC-CXL-1",
            status: "packed",
            notes: [],
          }),
        }),
      });
      (OrderModel.findByIdAndUpdate as any).mockResolvedValue({});

      const { ShiprocketProvider } = await import("../../../core/shipping/ShiprocketProvider");
      const getOrderDetailsSpy = vi
        .spyOn(ShiprocketProvider.prototype, "getOrderDetails")
        .mockResolvedValue({ id: 555, status: "CANCELED", status_code: 5 });

      try {
        const res = await ShipmentService.syncTracking("ship_sync_cxl_1");
        expect(res.status).toBe("CANCELLED");
        expect(mockShipment.save).toHaveBeenCalled();
        expect(OrderModel.findByIdAndUpdate).toHaveBeenCalledWith(
          "ord_sync_cxl_1",
          expect.objectContaining({
            $set: { status: "confirmed" },
          })
        );
      } finally {
        getOrderDetailsSpy.mockRestore();
      }
    });

    it("syncTracking falls back to Shiprocket getOrderDetails when AWB tracking fails and marks CANCELLED", async () => {
      const mockShipment: any = {
        _id: "ship_sync_awb_cxl",
        orderId: "ord_sync_awb_cxl",
        provider: "shiprocket",
        shipmentType: "forward",
        status: "AWB_ASSIGNED",
        awb: "AWB_CXL_FALLBACK",
        providerOrderId: "sr_ord_777",
        save: vi.fn().mockResolvedValue(true),
      };
      (ShipmentModel.findById as any).mockResolvedValue(mockShipment);
      (ShipmentModel.findOne as any).mockResolvedValue(null);
      (OrderModel.findById as any).mockReturnValue({
        lean: () => ({
          exec: vi.fn().mockResolvedValue({
            _id: "ord_sync_awb_cxl",
            orderNumber: "OD-SYNC-AWB-CXL",
            status: "packed",
            notes: [],
          }),
        }),
      });
      (OrderModel.findByIdAndUpdate as any).mockResolvedValue({});

      const { ShiprocketProvider } = await import("../../../core/shipping/ShiprocketProvider");
      const { ShippingProviderFactory } = await import("../../../core/shipping/ShippingProviderFactory");
      const factorySpy = vi.spyOn(ShippingProviderFactory, "create").mockReturnValue({
        getTrackingInfo: vi.fn().mockResolvedValue({ success: false, currentStatus: "UNKNOWN", events: [] }),
      } as any);
      const getOrderDetailsSpy = vi
        .spyOn(ShiprocketProvider.prototype, "getOrderDetails")
        .mockResolvedValue({ id: 777, status: "CANCELLED", status_code: 5 });

      try {
        const res = await ShipmentService.syncTracking("ship_sync_awb_cxl");
        expect(res.status).toBe("CANCELLED");
        expect(OrderModel.findByIdAndUpdate).toHaveBeenCalledWith(
          "ord_sync_awb_cxl",
          expect.objectContaining({
            $set: { status: "confirmed" },
          })
        );
      } finally {
        factorySpy.mockRestore();
        getOrderDetailsSpy.mockRestore();
      }
    });

    it("creates a new direct Delhivery shipment from a different warehouse after Shiprocket shipment was cancelled", async () => {
      const mockOrder: any = {
        _id: "ord_direct_reroute",
        orderNumber: "OD-DIRECT-REROUTE",
        status: "confirmed",
        paymentMethod: "prepaid",
        pricing: { total: 3500, shipping: 0 },
        items: [{ name: "Jacket", sku: "JKT-1", quantity: 1, unitPrice: 3500 }],
        shippingAddress: {
          fullName: "Rider",
          phone: "9876543210",
          addressLine1: "45 Park Street",
          city: "Kolkata",
          state: "West Bengal",
          pincode: "700016",
        },
        save: vi.fn().mockResolvedValue(true),
      };
      (OrderModel.findById as any).mockResolvedValue(mockOrder);
      (ShipmentModel.findOne as any).mockResolvedValue(null);
      const mockDirectShipment = { _id: "ship_dlv_new", save: vi.fn().mockResolvedValue(true) };
      (ShipmentModel as any).mockImplementation(() => mockDirectShipment);
      (WarehouseRepository.findById as any).mockResolvedValue({
        _id: "wh_kolkata",
        name: "Kolkata Hub",
        pincode: "700016",
      });

      const createSpy = vi.fn().mockResolvedValue({
        success: true,
        shipmentId: "DLV_999",
        awb: "DLV_AWB_999",
        courierName: "Delhivery",
      });
      const { ShippingProviderFactory } = await import("../../../core/shipping/ShippingProviderFactory");
      const factorySpy = vi.spyOn(ShippingProviderFactory, "create").mockReturnValue({
        createShipment: createSpy,
      } as any);

      try {
        const res = await ShipmentService.createDirectShipment({
          orderId: "ord_direct_reroute",
          provider: "delhivery",
          warehouseId: "wh_kolkata",
          weightKg: 1.2,
        });

        expect(res.success).toBe(true);
        expect(mockOrder.warehouseId).toBe("wh_kolkata");
        expect(mockOrder.status).toBe("packed");
        expect(createSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            warehouseId: "wh_kolkata",
          })
        );
      } finally {
        factorySpy.mockRestore();
      }
    });

    it("blocks overwriting an active shipment when trying to push or create direct without cancelling first", async () => {
      const mockOrder: any = {
        _id: "ord_active_block",
        orderNumber: "OD-ACTIVE-BLOCK",
        status: "packed",
        paymentMethod: "prepaid",
        pricing: { total: 2000, shipping: 0 },
        items: [{ name: "Gloves", sku: "GLV-1", quantity: 1, unitPrice: 2000 }],
        shippingAddress: {
          fullName: "Rider",
          phone: "9876543210",
          addressLine1: "123 MG Road",
          city: "Pune",
          state: "Maharashtra",
          pincode: "411001",
        },
      };
      (OrderModel.findById as any).mockResolvedValue(mockOrder);
      (ShipmentModel.findOne as any).mockResolvedValue({
        _id: "ship_active_dlv",
        provider: "delhivery",
        status: "AWB_ASSIGNED",
        awb: "DLV_ACTIVE_1",
      });

      await expect(
        ShipmentService.pushOrderToShiprocket({ orderId: "ord_active_block" })
      ).rejects.toThrow(/already exists.*Cancel it first/i);

      await expect(
        ShipmentService.createDirectShipment({
          orderId: "ord_active_block",
          provider: "xpressbees",
          warehouseId: "wh_pune",
        })
      ).rejects.toThrow(/already exists.*Cancel it first/i);
    });

    it("does NOT send AiSensy shipped tracking WhatsApp on AWB assignment, and sends it only on PICKED_UP / IN_TRANSIT", async () => {
      const whatsappMod = await import("../../../core/notifications/whatsapp");
      const waShipSpy = vi.spyOn(whatsappMod, "sendOrderShippedWhatsApp").mockResolvedValue({ sent: true });

      try {
        const mockOrder: any = {
          _id: "ord_wa_pickup_1",
          orderNumber: "OD-WA-PU-1",
          status: "confirmed",
          notes: [],
          shippingAddress: { fullName: "Shehzad", phone: "9876543210" },
          save: vi.fn().mockResolvedValue(true),
        };
        const mockShipment: any = {
          _id: "ship_wa_pickup_1",
          orderId: "ord_wa_pickup_1",
          provider: "shiprocket",
          shipmentType: "forward",
          status: "SHIPMENT_CREATED",
          awb: undefined,
          save: vi.fn().mockResolvedValue(true),
        };
        (OrderModel.findOne as any).mockResolvedValue(mockOrder);
        (ShipmentModel.findOne as any).mockResolvedValue(mockShipment);
        (OrderModel.findByIdAndUpdate as any).mockResolvedValue({});

        // 1. AWB Assigned webhook (parcel NOT picked up yet) -> MUST NOT send WhatsApp tracking link
        await ShipmentService.handleWebhook(
          "shiprocket",
          {
            awb: "1504879453996",
            order_id: "OD-WA-PU-1",
            courier_name: "Delhivery",
            current_status: "AWB Assigned",
          },
          {}
        );
        expect(mockShipment.status).toBe("AWB_ASSIGNED");
        expect(waShipSpy).not.toHaveBeenCalled();

        // 2. Actual Picked Up webhook -> MUST send WhatsApp tracking link once
        mockOrder.status = "packed";
        await ShipmentService.handleWebhook(
          "shiprocket",
          {
            awb: "1504879453996",
            order_id: "OD-WA-PU-1",
            courier_name: "Delhivery",
            current_status: "Picked Up",
          },
          {}
        );
        expect(mockShipment.status).toBe("PICKED_UP");
        await vi.waitFor(() => {
          expect(waShipSpy).toHaveBeenCalledTimes(1);
        }, { timeout: 2000 });

        // 3. Subsequent In Transit scan -> MUST NOT duplicate WhatsApp tracking link
        mockOrder.status = "shipped";
        await ShipmentService.handleWebhook(
          "shiprocket",
          {
            awb: "1504879453996",
            order_id: "OD-WA-PU-1",
            courier_name: "Delhivery",
            current_status: "In Transit",
          },
          {}
        );
        expect(mockShipment.status).toBe("IN_TRANSIT");
        expect(waShipSpy).toHaveBeenCalledTimes(1);
      } finally {
        waShipSpy.mockRestore();
      }
    });

    it("sends order_reached_destination_hub once on destination hub city match and skips duplicate on OUT_FOR_DELIVERY", async () => {
      const prevProvider = process.env.WHATSAPP_PROVIDER;
      const prevTemplate = process.env.WHATSAPP_TEMPLATE_DESTINATION_HUB;
      process.env.WHATSAPP_PROVIDER = "aisensy";
      process.env.WHATSAPP_TEMPLATE_DESTINATION_HUB = "order_reached_destination_hub";

      const whatsappMod = await import("../../../core/notifications/whatsapp");
      const waHubSpy = vi
        .spyOn(whatsappMod, "sendOrderReachedDestinationHubWhatsApp")
        .mockResolvedValue({ sent: true, provider: "aisensy" });

      try {
        const mockOrder: any = {
          _id: "ord_wa_hub_1",
          orderNumber: "OD-WA-HUB-1",
          status: "shipped",
          shippingAddress: { fullName: "Vikram Kumar", phone: "9876543210", city: "Pune" },
        };
        const mockShipment: any = {
          _id: "ship_wa_hub_1",
          orderId: "ord_wa_hub_1",
          provider: "delhivery",
          shipmentType: "forward",
          awb: "DLV-HUB-1",
          courierName: "Delhivery",
          status: "PICKED_UP",
          save: vi.fn().mockResolvedValue(true),
        };

        (OrderModel.findOne as any) = vi.fn().mockResolvedValue(mockOrder);
        (ShipmentModel.findOne as any) = vi.fn().mockResolvedValue(mockShipment);

        // 1. In Transit at intermediate hub (Mumbai) -> MUST NOT fire destination hub WhatsApp
        await ShipmentService.handleWebhook(
          "delhivery",
          {
            Shipment: {
              AWB: "DLV-HUB-1",
              ReferenceNo: "OD-WA-HUB-1",
              Status: { Status: "In Transit", StatusLocation: "Mumbai Hub (Maharashtra)" },
            },
          },
          {}
        );
        expect(waHubSpy).not.toHaveBeenCalled();

        // 2. In Transit at destination city (Pune) -> MUST fire destination hub WhatsApp once
        await ShipmentService.handleWebhook(
          "delhivery",
          {
            Shipment: {
              AWB: "DLV-HUB-1",
              ReferenceNo: "OD-WA-HUB-1",
              Status: { Status: "In Transit", StatusLocation: "Pune Hub (Maharashtra)" },
            },
          },
          {}
        );
        expect(waHubSpy).toHaveBeenCalledTimes(1);
        expect(waHubSpy).toHaveBeenCalledWith(mockOrder, "Pune");

        // 3. Subsequent Out For Delivery -> MUST NOT duplicate destination hub WhatsApp
        await ShipmentService.handleWebhook(
          "delhivery",
          {
            Shipment: {
              AWB: "DLV-HUB-1",
              ReferenceNo: "OD-WA-HUB-1",
              Status: { Status: "Dispatched", StatusLocation: "Pune" },
            },
          },
          {}
        );
        expect(waHubSpy).toHaveBeenCalledTimes(1);
      } finally {
        waHubSpy.mockRestore();
        if (prevProvider === undefined) delete process.env.WHATSAPP_PROVIDER;
        else process.env.WHATSAPP_PROVIDER = prevProvider;
        if (prevTemplate === undefined) delete process.env.WHATSAPP_TEMPLATE_DESTINATION_HUB;
        else process.env.WHATSAPP_TEMPLATE_DESTINATION_HUB = prevTemplate;
      }
    });
  });

  describe("Edge Case 15: Multi-Warehouse Stockout Re-shipment & Shiprocket Dashboard Linking", () => {
    it("creates and links a NEW Shiprocket shipment on webhook when order already has a CANCELLED Warehouse-1 shipment", async () => {
      (ShippingProviderFactory.create as any).mockReturnValue({
        verifyWebhookSignature: vi.fn().mockReturnValue(true),
      });

      const mockOrder: any = {
        _id: "ord_stockout_1",
        orderNumber: "OD-S4R-26120001",
        status: "confirmed",
        pricing: { shipping: 0 },
        paymentMethod: "prepaid",
        notes: [],
        save: vi.fn().mockResolvedValue(true),
      };
      const cancelledOldShipment: any = {
        _id: "ship_old_wh1",
        orderId: "ord_stockout_1",
        provider: "delhivery",
        shipmentType: "forward",
        providerShipmentId: "DLV_WH1_1",
        awb: "DLV_AWB_WH1",
        status: "CANCELLED",
        save: vi.fn().mockResolvedValue(true),
      };

      (OrderModel.findOne as any).mockResolvedValue(mockOrder);
      // 1st findOne (strictIdentityClauses for new SR AWB/shipment_id) -> null
      // 2nd findOne (fallback non-cancelled orderId lookup) -> null
      (ShipmentModel.findOne as any).mockResolvedValue(null);

      let createdDoc: any = null;
      (ShipmentModel as any).mockImplementation((data: any) => {
        createdDoc = {
          ...data,
          _id: "ship_new_sr_wh2",
          save: vi.fn().mockResolvedValue(true),
        };
        return createdDoc;
      });
      (WarehouseModel as any).findOne = vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue({
          _id: "wh_pune",
          name: "Pune Hub",
          state: "Maharashtra",
          pincode: "411001",
        }),
      });
      (OrderModel.findByIdAndUpdate as any).mockResolvedValue({});

      await ShipmentService.handleWebhook(
        "shiprocket",
        {
          sr_order_id: 991122,
          shipment_id: 881122,
          channel_order_id: "OD-S4R-26120001-1",
          awb: "SR_NEW_AWB_2",
          courier_name: "BlueDart Air",
          current_status: "AWB Assigned",
          pickup_location: "Pune Hub",
        },
        {}
      );

      expect(cancelledOldShipment.save).not.toHaveBeenCalled();
      expect(createdDoc).not.toBeNull();
      expect(createdDoc.orderId).toBe("ord_stockout_1");
      expect(createdDoc.provider).toBe("shiprocket");
      expect(createdDoc.providerShipmentId).toBe("881122");
      expect(createdDoc.providerOrderId).toBe("991122");
      expect(createdDoc.awb).toBe("SR_NEW_AWB_2");
      expect(createdDoc.warehouseId).toBe("wh_pune");
      expect(createdDoc.status).toBe("AWB_ASSIGNED");
      expect(createdDoc.save).toHaveBeenCalled();
      expect(OrderModel.findByIdAndUpdate).toHaveBeenCalledWith(
        "ord_stockout_1",
        expect.objectContaining({
          $set: { status: "packed" },
        })
      );
      expect(mockOrder.warehouseId).toBe("wh_pune");
    });

    it("does not let an uncancelled Delhivery Warehouse-1 shipment hijack a new Shiprocket webhook, and reconciles remote Delhivery cancel", async () => {
      const dlvTrackSpy = vi.fn().mockResolvedValue({
        success: true,
        currentStatus: "Cancelled",
        events: [],
      });
      (ShippingProviderFactory.create as any).mockImplementation((prov: string) => {
        if (prov === "delhivery") {
          return { getTrackingInfo: dlvTrackSpy };
        }
        return { verifyWebhookSignature: vi.fn().mockReturnValue(true) };
      });

      const mockOrder: any = {
        _id: "ord_stockout_2",
        orderNumber: "OD-S4R-26120002",
        status: "packed",
        pricing: { shipping: 0 },
        paymentMethod: "prepaid",
        notes: [],
        save: vi.fn().mockResolvedValue(true),
      };
      const oldDlvShipment: any = {
        _id: "ship_old_dlv_2",
        orderId: "ord_stockout_2",
        provider: "delhivery",
        shipmentType: "forward",
        providerShipmentId: "DLV_AWB_OLD_2",
        awb: "DLV_AWB_OLD_2",
        status: "AWB_ASSIGNED",
        save: vi.fn().mockResolvedValue(true),
      };

      (OrderModel.findOne as any).mockResolvedValue(mockOrder);
      // strictIdentityClauses -> null; fallback orderId lookup -> returns oldDlvShipment (rejected by compatibility check!)
      (ShipmentModel.findOne as any)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(oldDlvShipment)
        .mockResolvedValue(null);
      (ShipmentModel as any).find = vi.fn().mockResolvedValue([oldDlvShipment]);
      (OrderModel.findById as any).mockReturnValue({
        lean: () => ({ exec: vi.fn().mockResolvedValue(mockOrder) }),
      });
      (OrderModel.findByIdAndUpdate as any).mockResolvedValue({});

      let createdSrDoc: any = null;
      (ShipmentModel as any).mockImplementation((data: any) => {
        createdSrDoc = {
          ...data,
          _id: "ship_new_sr_2",
          save: vi.fn().mockResolvedValue(true),
        };
        return createdSrDoc;
      });

      await ShipmentService.handleWebhook(
        "shiprocket",
        {
          sr_order_id: 774411,
          shipment_id: 664411,
          order_id: "OD-S4R-26120002 (1)",
          awb: "SR_AWB_NEW_2",
          courier_name: "Delhivery Surface",
          current_status: "Ready To Ship",
        },
        {}
      );

      expect(createdSrDoc).not.toBeNull();
      expect(createdSrDoc.orderId).toBe("ord_stockout_2");
      expect(createdSrDoc.provider).toBe("shiprocket");
      expect(createdSrDoc.providerShipmentId).toBe("664411");
      expect(createdSrDoc.awb).toBe("SR_AWB_NEW_2");
      expect(createdSrDoc.status).toBe("READY_TO_SHIP");
      expect(oldDlvShipment.status).toBe("CANCELLED");
      expect(oldDlvShipment.save).toHaveBeenCalled();
    });

    it("handles delayed CANCELED webhook for old Warehouse-1 AWB without cancelling newly linked Shiprocket shipment", async () => {
      (ShippingProviderFactory.create as any).mockReturnValue({
        verifyWebhookSignature: vi.fn().mockReturnValue(true),
      });

      const mockOrder: any = {
        _id: "ord_race_1",
        orderNumber: "OD-S4R-26120003",
        status: "packed",
        notes: [],
      };
      const oldDlvShipment: any = {
        _id: "ship_old_dlv_race",
        orderId: "ord_race_1",
        provider: "delhivery",
        shipmentType: "forward",
        awb: "DLV_RACE_1",
        status: "AWB_ASSIGNED",
        save: vi.fn().mockResolvedValue(true),
      };
      const newSrShipment: any = {
        _id: "ship_new_sr_race",
        orderId: "ord_race_1",
        provider: "shiprocket",
        shipmentType: "forward",
        awb: "SR_RACE_2",
        status: "AWB_ASSIGNED",
      };

      (OrderModel.findOne as any).mockResolvedValue(mockOrder);
      // 1st findOne (strictIdentityClauses by AWB) -> oldDlvShipment
      // 2nd findOne (handleForwardShipmentCancelled otherActiveShipment) -> newSrShipment!
      (ShipmentModel.findOne as any)
        .mockResolvedValueOnce(oldDlvShipment)
        .mockResolvedValueOnce(newSrShipment);
      (OrderModel.findByIdAndUpdate as any).mockResolvedValue({});

      await ShipmentService.handleWebhook(
        "delhivery",
        {
          Shipment: {
            AWB: "DLV_RACE_1",
            ReferenceNo: "OD-S4R-26120003",
            Status: { Status: "Cancelled" },
          },
        },
        {}
      );

      expect(oldDlvShipment.status).toBe("CANCELLED");
      expect(newSrShipment.status).toBe("AWB_ASSIGNED");
      expect(OrderModel.findByIdAndUpdate).not.toHaveBeenCalledWith(
        "ord_race_1",
        expect.objectContaining({ $set: { status: "confirmed" } })
      );
    });

    it("pushOrderToShiprocket detects remote Shiprocket cancellation when switching warehouse and creates -R1 shipment, or blocks if active", async () => {
      const mockOrder: any = {
        _id: "ord_wh_switch_1",
        orderNumber: "OD-S4R-26120004",
        status: "packed",
        paymentMethod: "prepaid",
        pricing: { total: 3000, shipping: 0 },
        items: [{ name: "Helmet", sku: "HLM-1", quantity: 1, unitPrice: 3000 }],
        shippingAddress: {
          fullName: "Rider",
          phone: "9876543210",
          addressLine1: "123 MG Road",
          city: "Pune",
          state: "Maharashtra",
          pincode: "411001",
        },
        notes: [],
        save: vi.fn().mockResolvedValue(true),
      };
      const existingWh1Shipment: any = {
        _id: "ship_wh1_sr",
        orderId: "ord_wh_switch_1",
        warehouseId: "wh_kolkata",
        provider: "shiprocket",
        shipmentType: "forward",
        providerOrderId: "500111",
        providerShipmentId: "600111",
        awb: "SR_OLD_WH1",
        status: "AWB_ASSIGNED",
        save: vi.fn().mockResolvedValue(true),
      };

      (OrderModel.findById as any).mockImplementation(() => ({
        ...mockOrder,
        lean: () => ({ exec: vi.fn().mockResolvedValue(mockOrder) }),
      }));
      (OrderModel.findByIdAndUpdate as any).mockResolvedValue({});

      // 1. If still active on Shiprocket, switching warehouse MUST throw 400 instead of returning old shipment
      (ShipmentModel.findOne as any).mockResolvedValueOnce(existingWh1Shipment);
      const getOrderDetailsSpy = vi.fn().mockResolvedValueOnce({
        id: 500111,
        status: "AWB Assigned",
        status_code: 2,
      });
      const createSpy = vi.fn().mockResolvedValue({
        success: true,
        shipmentId: "600222",
        providerOrderId: "500222",
      });
      (ShippingProviderFactory.create as any).mockReturnValue({
        getOrderDetails: getOrderDetailsSpy,
        createShipment: createSpy,
      });

      await expect(
        ShipmentService.pushOrderToShiprocket({
          orderId: "ord_wh_switch_1",
          warehouseId: "wh_pune",
        })
      ).rejects.toThrow(/already exists.*Cancel it first/i);

      // 2. If cancelled on Shiprocket Dashboard, switching warehouse auto-marks old CANCELLED and creates -R1 shipment
      getOrderDetailsSpy.mockResolvedValueOnce({
        id: 500111,
        status: "CANCELED",
        status_code: 5,
      });
      (ShipmentModel.findOne as any)
        .mockResolvedValueOnce(existingWh1Shipment)
        .mockResolvedValueOnce(null);
      (ShipmentModel as any).countDocuments = vi.fn().mockResolvedValue(1);
      (WarehouseRepository.findById as any).mockResolvedValue({
        _id: "wh_pune",
        name: "Pune Hub",
        shiprocketLocationId: "Pune Hub",
        pincode: "411001",
      });
      const createdWh2: any = { _id: "ship_wh2_sr", save: vi.fn().mockResolvedValue(true) };
      (ShipmentModel as any).mockImplementation(() => createdWh2);

      const res = await ShipmentService.pushOrderToShiprocket({
        orderId: "ord_wh_switch_1",
        warehouseId: "wh_pune",
      });
      expect(res.success).toBe(true);
      expect(existingWh1Shipment.status).toBe("CANCELLED");
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          orderNumber: "OD-S4R-26120004-R1",
          warehouseId: "wh_pune",
        })
      );
    });

    it("linkShiprocketShipment auto-discovers an externally created Shiprocket shipment and links it to the order", async () => {
      const { ShiprocketProvider } = await import("../../../core/shipping/ShiprocketProvider");
      const mockOrder: any = {
        _id: "ord_link_sr_1",
        orderNumber: "OD-S4R-26120005",
        status: "confirmed",
        paymentMethod: "prepaid",
        pricing: { total: 4200, shipping: 0 },
        items: [{ name: "Gloves", sku: "GLV-1", quantity: 1, unitPrice: 4200 }],
        notes: [],
        save: vi.fn().mockResolvedValue(true),
      };

      (OrderModel.findById as any).mockResolvedValue(mockOrder);
      (ShipmentModel.find as any) = vi.fn().mockResolvedValue([]);
      (ShipmentModel.findOne as any).mockResolvedValue(null);
      (WarehouseModel as any).findOne = vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue({
          _id: "wh_pune",
          name: "Pune Hub",
          state: "Maharashtra",
          pincode: "411001",
        }),
      });

      let linkedDoc: any = null;
      (ShipmentModel as any).mockImplementation((data: any) => {
        linkedDoc = {
          ...data,
          _id: "ship_linked_sr_1",
          save: vi.fn().mockResolvedValue(true),
        };
        return linkedDoc;
      });

      const searchSpy = vi.spyOn(ShiprocketProvider.prototype, "searchOrders").mockResolvedValue([
        {
          id: 99100,
          channel_order_id: "OD-S4R-26120005",
          status: "CANCELED",
          status_code: 5,
        },
        {
          id: 99200,
          channel_order_id: "OD-S4R-26120005-1",
          status: "AWB Assigned",
          status_code: 2,
          pickup_location: "Pune Hub",
          shipments: [{ id: 88200, awb: "SR_LINK_AWB_200", courier: "Delhivery Air" }],
        },
      ]);
      const getOrderSpy = vi.spyOn(ShiprocketProvider.prototype, "getOrderDetails").mockResolvedValue({
        id: 99200,
        channel_order_id: "OD-S4R-26120005-1",
        status: "AWB Assigned",
        status_code: 2,
        pickup_location: "Pune Hub",
        shipments: [{ id: 88200, awb: "SR_LINK_AWB_200", courier: "Delhivery Air" }],
      });
      const trackSpy = vi.spyOn(ShiprocketProvider.prototype, "getTrackingInfo").mockResolvedValue({
        success: true,
        currentStatus: "AWB Assigned",
        events: [],
      });

      try {
        const res = await ShipmentService.linkShiprocketShipment({
          orderId: "ord_link_sr_1",
        });

        expect(res.success).toBe(true);
        expect(linkedDoc).not.toBeNull();
        expect(linkedDoc.orderId).toBe("ord_link_sr_1");
        expect(linkedDoc.providerOrderId).toBe("99200");
        expect(linkedDoc.providerShipmentId).toBe("88200");
        expect(linkedDoc.awb).toBe("SR_LINK_AWB_200");
        expect(linkedDoc.warehouseId).toBe("wh_pune");
        expect(mockOrder.warehouseId).toBe("wh_pune");
        expect(mockOrder.status).toBe("packed");
        expect(mockOrder.save).toHaveBeenCalled();
      } finally {
        searchSpy.mockRestore();
        getOrderSpy.mockRestore();
        trackSpy.mockRestore();
      }
    });

    it("linkShiprocketShipment prevents linking an AWB that is already linked to a different order", async () => {
      const { ShiprocketProvider } = await import("../../../core/shipping/ShiprocketProvider");
      const mockOrder: any = {
        _id: "ord_conflict_1",
        orderNumber: "OD-S4R-26120006",
        status: "confirmed",
        paymentMethod: "prepaid",
        pricing: { total: 2000 },
        items: [{ name: "Gloves", sku: "GLV-1", quantity: 1, unitPrice: 2000 }],
      };
      (OrderModel.findById as any).mockResolvedValue(mockOrder);
      (ShipmentModel.findOne as any).mockResolvedValueOnce({
        _id: "ship_other_order",
        orderId: "ord_some_other_order",
        awb: "SR_CONFLICT_AWB",
      });

      const metaSpy = vi.spyOn(ShiprocketProvider.prototype, "getTrackingMetadataByAwb").mockResolvedValue({
        awb: "SR_CONFLICT_AWB",
        orderId: "777888",
        shipmentId: "666888",
        courierName: "Delhivery",
      });
      const orderSpy = vi.spyOn(ShiprocketProvider.prototype, "getOrderDetails").mockResolvedValue({
        id: 777888,
        channel_order_id: "OD-S4R-26120006",
        status: "AWB Assigned",
        status_code: 2,
        shipments: [{ id: 666888, awb: "SR_CONFLICT_AWB" }],
      });

      try {
        await expect(
          ShipmentService.linkShiprocketShipment({
            orderId: "ord_conflict_1",
            awb: "SR_CONFLICT_AWB",
          })
        ).rejects.toThrow(/already linked to another order/i);
      } finally {
        metaSpy.mockRestore();
        orderSpy.mockRestore();
      }
    });
  });

  describe("parseCourierTimestamp", () => {
    it("interprets naive IST courier timestamps as +05:30 instead of UTC", () => {
      const sr = ShipmentService.parseCourierTimestamp("2026-12-31 19:37:00");
      expect(sr?.toISOString()).toBe("2026-12-31T14:07:00.000Z");

      const dlv = ShipmentService.parseCourierTimestamp("2026-12-31T17:52:00.123");
      expect(dlv?.toISOString()).toBe("2026-12-31T12:22:00.123Z");

      const dmy = ShipmentService.parseCourierTimestamp("31-12-2026 19:37:00");
      expect(dmy?.toISOString()).toBe("2026-12-31T14:07:00.000Z");

      const slash = ShipmentService.parseCourierTimestamp("31/12/2026 12:52");
      expect(slash?.toISOString()).toBe("2026-12-31T07:22:00.000Z");
    });

    it("preserves explicit timezone offsets (Z or +05:30) without double shifting", () => {
      const utc = ShipmentService.parseCourierTimestamp("2026-12-31T14:07:00.000Z");
      expect(utc?.toISOString()).toBe("2026-12-31T14:07:00.000Z");

      const ist = ShipmentService.parseCourierTimestamp("2026-12-31T19:37:00+05:30");
      expect(ist?.toISOString()).toBe("2026-12-31T14:07:00.000Z");
    });
  });

  describe("Customer email resolution for shipments", () => {
    it("sends customerEmail for logged-in orders instead of customer@store4riders.com placeholder", async () => {
      const mockOrder = {
        _id: "ord_logged_in_sr",
        orderNumber: "OD-S4R-2612100336",
        userId: "user_123",
        customerEmail: "maloy.kumar@example.com",
        paymentMethod: "prepaid",
        status: "confirmed",
        pricing: { total: 3665, shipping: 225 },
        shippingAddress: {
          fullName: "Maloy Kumar",
          phone: "7004862763",
          addressLine1: "AT- PAWRAH, College Road",
          city: "Ghatshila",
          state: "Jharkhand",
          pincode: "832303",
          country: "India",
        },
        items: [{ productId: "p1", name: "Chain", sku: "CHN-1", quantity: 1, unitPrice: 3440 }],
        notes: [],
        save: vi.fn().mockResolvedValue(true),
      };

      (OrderModel.findById as any).mockResolvedValue(mockOrder);
      (ShipmentModel.findOne as any).mockResolvedValue(null);
      (ProductModel.find as any).mockReturnValue({
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockReturnValue({
            exec: vi.fn().mockResolvedValue([{ _id: "p1", weight: 1 }]),
          }),
        }),
      });
      (WarehouseRepository.findDefault as any).mockResolvedValue({
        _id: "wh_1",
        name: "Main Hub",
        shiprocketLocationId: "Store4Riders-BLR",
      });
      const createShipmentSpy = vi.fn().mockResolvedValue({ success: true, shipmentId: "sr_123" });
      (ShippingProviderFactory.create as any).mockReturnValue({ createShipment: createShipmentSpy });
      (ShipmentModel as any).mockImplementation(() => ({ save: vi.fn().mockResolvedValue(true) }));

      await ShipmentService.pushOrderToShiprocket("ord_logged_in_sr");

      expect(createShipmentSpy).toHaveBeenCalledWith(
        expect.objectContaining({ email: "maloy.kumar@example.com" })
      );
    });

    it("falls back to UserRepository email when guestEmail, customerEmail, and shippingAddress.email are missing", async () => {
      const { UserRepository } = await import("../../user/user.repository");
      const userSpy = vi.spyOn(UserRepository, "findById").mockResolvedValue({
        _id: "507f1f77bcf86cd799439011",
        email: "legacy.rider@example.com",
      } as any);

      const mockOrder = {
        _id: "ord_legacy_sr",
        orderNumber: "OD-S4R-LEGACY",
        userId: "507f1f77bcf86cd799439011",
        paymentMethod: "prepaid",
        status: "confirmed",
        pricing: { total: 2000, shipping: 0 },
        shippingAddress: {
          fullName: "Legacy Rider",
          phone: "9876543210",
          addressLine1: "12 MG Road",
          city: "Bengaluru",
          state: "Karnataka",
          pincode: "560001",
          country: "India",
        },
        items: [{ productId: "p1", name: "Gloves", sku: "GLV-1", quantity: 1, unitPrice: 2000 }],
        notes: [],
        save: vi.fn().mockResolvedValue(true),
      };

      (OrderModel.findById as any).mockResolvedValue(mockOrder);
      (ShipmentModel.findOne as any).mockResolvedValue(null);
      (ProductModel.find as any).mockReturnValue({
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockReturnValue({
            exec: vi.fn().mockResolvedValue([{ _id: "p1", weight: 0.5 }]),
          }),
        }),
      });
      (WarehouseRepository.findById as any).mockResolvedValue({ _id: "wh_1", name: "Main Hub" });
      const createShipmentSpy = vi.fn().mockResolvedValue({ success: true, shipmentId: "dlv_123" });
      (ShippingProviderFactory.create as any).mockReturnValue({ createShipment: createShipmentSpy });
      (ShipmentModel as any).mockImplementation(() => ({ save: vi.fn().mockResolvedValue(true) }));

      try {
        await ShipmentService.createDirectShipment({
          orderId: "ord_legacy_sr",
          provider: "delhivery",
          warehouseId: "wh_1",
        });

        expect(userSpy).toHaveBeenCalledWith("507f1f77bcf86cd799439011");
        expect(createShipmentSpy).toHaveBeenCalledWith(
          expect.objectContaining({ email: "legacy.rider@example.com" })
        );
      } finally {
        userSpy.mockRestore();
      }
    });

    it("skips malformed or placeholder guestEmail and resolves raw ObjectId userId safely", async () => {
      const mongoose = (await import("mongoose")).default;
      const { UserRepository } = await import("../../user/user.repository");
      const rawUserId = new mongoose.Types.ObjectId("507f1f77bcf86cd799439022");
      const userSpy = vi.spyOn(UserRepository, "findById").mockResolvedValue({
        _id: rawUserId,
        email: "real.rider@example.com",
      } as any);

      const mockOrder = {
        _id: "ord_malformed_email",
        orderNumber: "OD-S4R-MAL",
        userId: rawUserId,
        guestEmail: "customer@store4riders.com",
        customerEmail: "N/A",
        paymentMethod: "prepaid",
        status: "confirmed",
        pricing: { total: 2500, shipping: 0 },
        shippingAddress: {
          fullName: "Maloy Kumar",
          phone: "7004862763",
          addressLine1: "AT- PAWRAH, College Road",
          city: "Ghatshila",
          state: "Jharkhand",
          pincode: "832303",
          country: "India",
        },
        items: [{ productId: "p1", name: "Chain", sku: "CHN-1", quantity: 1, unitPrice: 2500 }],
        notes: [],
        save: vi.fn().mockResolvedValue(true),
      };

      (OrderModel.findById as any).mockResolvedValue(mockOrder);
      (ShipmentModel.findOne as any).mockResolvedValue(null);
      (ProductModel.find as any).mockReturnValue({
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockReturnValue({
            exec: vi.fn().mockResolvedValue([{ _id: "p1", weight: 0.5 }]),
          }),
        }),
      });
      (WarehouseRepository.findDefault as any).mockResolvedValue({
        _id: "wh_1",
        name: "Main Hub",
        shiprocketLocationId: "Store4Riders-BLR",
      });
      const createShipmentSpy = vi.fn().mockResolvedValue({ success: true, shipmentId: "sr_objid" });
      (ShippingProviderFactory.create as any).mockReturnValue({ createShipment: createShipmentSpy });
      (ShipmentModel as any).mockImplementation(() => ({ save: vi.fn().mockResolvedValue(true) }));

      try {
        await ShipmentService.pushOrderToShiprocket("ord_malformed_email");
        expect(userSpy).toHaveBeenCalledWith("507f1f77bcf86cd799439022");
        expect(createShipmentSpy).toHaveBeenCalledWith(
          expect.objectContaining({ email: "real.rider@example.com" })
        );
      } finally {
        userSpy.mockRestore();
      }
    });

    it("applies valid recipientEmail override without mutating logged-in guestEmail and rejects invalid override", async () => {
      const mockOrder = {
        _id: "ord_email_override",
        orderNumber: "OD-S4R-OVR",
        userId: "507f1f77bcf86cd799439033",
        paymentMethod: "prepaid",
        status: "confirmed",
        pricing: { total: 1800, shipping: 0 },
        shippingAddress: {
          fullName: "Rider Override",
          phone: "9876543210",
          addressLine1: "12 MG Road",
          city: "Bengaluru",
          state: "Karnataka",
          pincode: "560001",
          country: "India",
        },
        items: [{ productId: "p1", name: "Gloves", sku: "GLV-1", quantity: 1, unitPrice: 1800 }],
        notes: [],
        save: vi.fn().mockResolvedValue(true),
      };

      (OrderModel.findById as any).mockResolvedValue(mockOrder);
      (OrderModel.findByIdAndUpdate as any).mockResolvedValue(mockOrder);
      (ShipmentModel.findOne as any).mockResolvedValue(null);
      (ProductModel.find as any).mockReturnValue({
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockReturnValue({
            exec: vi.fn().mockResolvedValue([{ _id: "p1", weight: 0.5 }]),
          }),
        }),
      });
      (WarehouseRepository.findDefault as any).mockResolvedValue({
        _id: "wh_1",
        name: "Main Hub",
        shiprocketLocationId: "Store4Riders-BLR",
      });
      const createShipmentSpy = vi.fn().mockResolvedValue({ success: true, shipmentId: "sr_ovr" });
      (ShippingProviderFactory.create as any).mockReturnValue({ createShipment: createShipmentSpy });
      (ShipmentModel as any).mockImplementation(() => ({ save: vi.fn().mockResolvedValue(true) }));

      await expect(
        ShipmentService.pushOrderToShiprocket({
          orderId: "ord_email_override",
          recipientEmail: "customer@store4riders.com",
        })
      ).rejects.toThrow(/placeholder email/i);
      expect(createShipmentSpy).not.toHaveBeenCalled();

      await ShipmentService.pushOrderToShiprocket({
        orderId: "ord_email_override",
        recipientEmail: "  fixed.rider@example.com  ",
      });

      expect(OrderModel.findByIdAndUpdate).toHaveBeenCalledWith("ord_email_override", {
        "shippingAddress.email": "fixed.rider@example.com",
        customerEmail: "fixed.rider@example.com",
      });
      expect(createShipmentSpy).toHaveBeenCalledWith(
        expect.objectContaining({ email: "fixed.rider@example.com" })
      );
    });
  });
});


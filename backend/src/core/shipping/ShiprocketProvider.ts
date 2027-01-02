import axios from "axios";
import { shippingGet, shippingPost } from "./shippingApiClient";
import { 
  ShippingProvider, 
  CreateShipmentInput, 
  CreateShipmentResult, 
  ShippingRate, 
  TrackingInfoResult,
  GetRatesInput,
  PickupResult,
  ShiprocketPickupLocation
} from "./ShippingProvider";
import { AppError } from "../errors/AppError";
import { ENV } from "../config/env";
import { logger } from "../utils/logger";
import { getCache, setCache } from "../cache/redis";
import { WarehouseRepository } from "../../modules/warehouse/warehouse.repository";
import {
  getNormalizedHeader,
  timingSafeTokenCompare,
  verifyHmacSha256Signature,
} from "../utils/webhookAuth";
import { validateCustomerEmail } from "@store4riders/shared-utils";

const formatIstOrderDate = (): string =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

export class ShiprocketProvider implements ShippingProvider {
  private baseUrl = "https://apiv2.shiprocket.in/v1/external";

  private async getAuthToken(): Promise<string> {
    const cachedToken = await getCache("shiprocket:auth_token");
    if (cachedToken) {
      return cachedToken as string;
    }

    let email = process.env.SHIPROCKET_EMAIL || ENV.SHIPROCKET_EMAIL;
    let password = process.env.SHIPROCKET_PASSWORD || ENV.SHIPROCKET_PASSWORD;

    if (!email || !password) {
      try {
        const fs = require("fs");
        const path = require("path");
        const dotenv = require("dotenv");
        const envPath = path.resolve(process.cwd(), ".env");
        if (fs.existsSync(envPath)) {
          const parsed = dotenv.parse(fs.readFileSync(envPath));
          email = email || parsed.SHIPROCKET_EMAIL;
          password = password || parsed.SHIPROCKET_PASSWORD;
        }
      } catch {
        // Fallback silently if fs/path not accessible
      }
    }

    if (!email || !password) {
      throw new AppError("Shiprocket credentials are not configured in backend/.env", 400);
    }

    try {
      const response = await axios.post(`${this.baseUrl}/auth/login`, {
        email,
        password
      }, { timeout: 15000 });
      
      const token = response.data.token;
      // Shiprocket tokens are valid for 10 days. We'll cache for 9 days (9 * 24 * 60 * 60 = 777600 seconds)
      await setCache("shiprocket:auth_token", token, 777600);
      return token;
    } catch (error: any) {
      const errorMsg = error.response?.data?.message || error.message || "Failed to authenticate with Shiprocket";
      logger.error(`Shiprocket Auth Error: ${errorMsg}`);
      throw new AppError(`Shiprocket Authentication Failed: ${errorMsg}`, 500);
    }
  }

  async createShipment(input: CreateShipmentInput): Promise<CreateShipmentResult> {
    const token = await this.getAuthToken();
    const warehouse = input.warehouseId 
      ? await WarehouseRepository.findById(input.warehouseId)
      : await WarehouseRepository.findDefault();

    const fallbackWarehouse = (!warehouse?.shiprocketLocationId) ? await WarehouseRepository.findDefault() : warehouse;
    const pickupLocation = fallbackWarehouse?.shiprocketLocationId?.trim();
    if (!pickupLocation) {
      throw new AppError("Selected warehouse has no Shiprocket Location Nickname. Please select a warehouse with a valid Shiprocket location or sync from Shiprocket.", 400);
    }

    const cleanPhone = (input.shippingAddress.phone || "").replace(/\D/g, "").slice(-10);
    if (!cleanPhone || cleanPhone.length !== 10) {
      throw new AppError("Customer phone number must contain a valid 10-digit mobile number for Shiprocket courier dispatch.", 400);
    }
    if (/^(\d)\1{9}$/.test(cleanPhone) || cleanPhone === "1234567890" || cleanPhone === "0123456789") {
      throw new AppError(`Customer phone number '${cleanPhone}' is an invalid test number. Shiprocket rejects dummy numbers (like ${cleanPhone}). Please update the recipient phone to a valid 10-digit mobile number.`, 400);
    }

    const cleanPincode = (input.shippingAddress.pincode || "").replace(/\D/g, "").slice(0, 6);
    if (!cleanPincode || cleanPincode.length !== 6) {
      throw new AppError("Customer shipping pincode must be a 6-digit postal code.", 400);
    }

    const emailCheck = validateCustomerEmail(input.email);
    if (!emailCheck.isValid) {
      throw new AppError(
        `${emailCheck.error || "A valid customer email address is required"} (Shiprocket courier dispatch).`,
        400
      );
    }
    const cleanEmail = emailCheck.email;

    const rawFullName = (input.shippingAddress.fullName || "Customer").trim();
    const nameParts = rawFullName.split(/\s+/);
    const firstName = nameParts[0] || "Customer";
    const lastName = nameParts.length > 1 ? nameParts.slice(1).join(" ") : "";

    const streetLine = input.shippingAddress.addressLine1 || (input.shippingAddress as any)?.street || "";
    const line2 = input.shippingAddress.addressLine2 || "";
    let fullBillingAddress = [streetLine, line2].filter(Boolean).join(", ").trim();
    if (fullBillingAddress.length < 10) {
      fullBillingAddress = `${fullBillingAddress}, ${input.shippingAddress.city}, ${input.shippingAddress.state} - ${cleanPincode}`;
    }
    
    try {
      const payload = {
        order_id: input.orderNumber,
        order_date: formatIstOrderDate(),
        pickup_location: pickupLocation, // Shiprocket expects the nickname or pincode registered in their system
        billing_customer_name: firstName,
        billing_last_name: lastName,
        billing_address: fullBillingAddress,
        billing_address_2: input.shippingAddress.addressLine2 || "",
        billing_city: input.shippingAddress.city,
        billing_pincode: cleanPincode,
        billing_state: input.shippingAddress.state,
        billing_country: input.shippingAddress.country || "India",
        billing_email: cleanEmail,
        billing_phone: cleanPhone,
        shipping_is_billing: true,
        order_items: input.items.map(item => ({
          name: item.name,
          sku: item.sku || "SKU-DEFAULT",
          units: item.quantity,
          selling_price: item.unitPrice,
          ...(item.hsnCode?.trim() ? { hsn: item.hsnCode.trim() } : {}),
        })),
        payment_method: input.paymentMethod === "cod" ? "COD" : "Prepaid",
        cod_amount: input.paymentMethod === "cod" ? input.totalAmount : 0,
        sub_total: input.totalAmount,
        length: Math.max(0.5, Number(input.length) || 10),
        breadth: Math.max(0.5, Number(input.breadth) || 10),
        height: Math.max(0.5, Number(input.height) || 10),
        weight: Math.max(0.05, Number(input.weight) || 0.5)
      };

      const response = await shippingPost(`${this.baseUrl}/orders/create/adhoc`, payload, {
        headers: { Authorization: `Bearer ${token}` },
      });

      const shipmentId = String(response.data.shipment_id);
      const providerOrderId = response.data.order_id ? String(response.data.order_id) : undefined;
      let awb = response.data.awb_code;
      let courierName = response.data.courier_name;
      let labelUrl: string | undefined;

      // Automatically assign courier partner & generate AWB via Shiprocket API only if explicitly requested
      if (input.autoAssignAwb && !awb && shipmentId) {
        try {
          const awbRes = await shippingPost(`${this.baseUrl}/courier/assign/awb`, {
            shipment_id: Number(shipmentId)
          }, {
            headers: { Authorization: `Bearer ${token}` },
          });
          const awbData = awbRes.data?.response?.data;
          if (awbData?.awb_code) {
            awb = awbData.awb_code;
            courierName = awbData.courier_name || courierName;
          }
        } catch (awbError: any) {
          logger.warn(`Shiprocket Auto AWB Assign deferred: ${awbError.response?.data?.message || awbError.message}`);
        }
      }

      // Automatically generate shipping label PDF if AWB is assigned
      if (awb && shipmentId) {
        try {
          const labelRes = await shippingPost(`${this.baseUrl}/courier/generate/label`, {
            shipment_id: [Number(shipmentId)]
          }, {
            headers: { Authorization: `Bearer ${token}` },
          });
          labelUrl = labelRes.data?.label_url;
        } catch (labelError: any) {
          logger.warn(`Shiprocket Label Generation deferred: ${labelError.response?.data?.message || labelError.message}`);
        }
      }

      return {
        success: true,
        shipmentId,
        providerOrderId,
        awb: awb || undefined,
        courierName: courierName || (awb ? "Shiprocket" : undefined),
        labelUrl: labelUrl,
        message: awb 
          ? `AWB ${awb} generated successfully via ${courierName || "Shiprocket"}` 
          : "Order created successfully in Shiprocket Dashboard. You can select courier and place order in Shiprocket."
      };
    } catch (error: any) {
      const resData = error.response?.data;
      let errorMsg = "Failed to create Shiprocket shipment";

      if (typeof resData?.message === "string" && resData.message.trim()) {
        errorMsg = resData.message.trim();
      } else if (resData?.errors && typeof resData.errors === "object") {
        const details = Object.entries(resData.errors)
          .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`)
          .join(" | ");
        errorMsg = details || "Validation error from Shiprocket";
      } else if (typeof resData?.error === "string" && resData.error.trim()) {
        errorMsg = resData.error.trim();
      } else if (error.message) {
        errorMsg = error.message;
      }
      logger.error(`Shiprocket Create Shipment Error: ${errorMsg}`);
      throw new AppError(errorMsg, 400);
    }
  }

  /**
   * Creates a Reverse Pickup order in Shiprocket (Customer Address -> Warehouse Hub)
   */
  async createReverseShipment(input: CreateShipmentInput): Promise<CreateShipmentResult> {
    const token = await this.getAuthToken();
    const warehouse = input.warehouseId
      ? await WarehouseRepository.findById(input.warehouseId)
      : await WarehouseRepository.findDefault();

    const targetWarehouse = !warehouse?.addressLine1 ? await WarehouseRepository.findDefault() : warehouse;
    if (!targetWarehouse || !targetWarehouse.pincode || !targetWarehouse.city || !targetWarehouse.state || !targetWarehouse.addressLine1) {
      throw new AppError(
        "Warehouse shipping address is incomplete. Please configure Warehouse address, city, state, and pincode in Admin -> Warehouses.",
        400
      );
    }

    const cleanCustomerPhone = (input.shippingAddress.phone || "").replace(/\D/g, "").slice(-10);
    if (!cleanCustomerPhone || cleanCustomerPhone.length !== 10) {
      throw new AppError("Customer phone number must contain a valid 10-digit mobile number for reverse pickup.", 400);
    }
    if (/^(\d)\1{9}$/.test(cleanCustomerPhone) || cleanCustomerPhone === "1234567890" || cleanCustomerPhone === "0123456789") {
      throw new AppError(`Customer phone number '${cleanCustomerPhone}' is rejected by Shiprocket. Please update customer phone.`, 400);
    }

    const cleanCustomerPin = (input.shippingAddress.pincode || "").replace(/\D/g, "").slice(0, 6);
    if (!cleanCustomerPin || cleanCustomerPin.length !== 6) {
      throw new AppError("Customer pickup pincode must be a valid 6-digit postal code.", 400);
    }

    const emailCheck = validateCustomerEmail(input.email);
    if (!emailCheck.isValid) {
      throw new AppError(
        `${emailCheck.error || "A valid customer email address is required"} (Shiprocket reverse pickup).`,
        400
      );
    }
    const cleanCustomerEmail = emailCheck.email;

    const cleanWarehousePhone = (targetWarehouse.phone || "").replace(/\D/g, "").slice(-10);
    if (!cleanWarehousePhone || cleanWarehousePhone.length !== 10) {
      throw new AppError("Warehouse contact phone must be a valid 10-digit mobile number for Shiprocket reverse return.", 400);
    }

    const rawCustomerName = (input.shippingAddress.fullName || "Customer").trim();
    const custParts = rawCustomerName.split(/\s+/);
    const pickupFirstName = custParts[0] || "Customer";
    const pickupLastName = custParts.length > 1 ? custParts.slice(1).join(" ") : "";

    const rawWhName = (targetWarehouse.contactPerson || targetWarehouse.name || "Store4Riders Warehouse").trim();
    const whParts = rawWhName.split(/\s+/);
    const shipFirstName = whParts[0] || "Store4Riders";
    const shipLastName = whParts.length > 1 ? whParts.slice(1).join(" ") : "";

    const custStreet = input.shippingAddress.addressLine1 || (input.shippingAddress as any)?.street || "";
    const custLine2 = input.shippingAddress.addressLine2 || "";
    let fullPickupAddress = [custStreet, custLine2].filter(Boolean).join(", ").trim();
    if (fullPickupAddress.length < 10) {
      fullPickupAddress = `${fullPickupAddress}, ${input.shippingAddress.city}, ${input.shippingAddress.state} - ${cleanCustomerPin}`;
    }

    try {
      const payload = {
        order_id: input.orderNumber,
        order_date: formatIstOrderDate(),
        pickup_customer_name: pickupFirstName,
        pickup_last_name: pickupLastName,
        pickup_address: fullPickupAddress,
        pickup_address_2: custLine2,
        pickup_city: input.shippingAddress.city,
        pickup_state: input.shippingAddress.state,
        pickup_country: input.shippingAddress.country || "India",
        pickup_pincode: cleanCustomerPin,
        pickup_email: cleanCustomerEmail,
        pickup_phone: cleanCustomerPhone,
        pickup_isd_code: "91",
        shipping_customer_name: shipFirstName,
        shipping_last_name: shipLastName,
        shipping_address: [targetWarehouse.addressLine1, targetWarehouse.addressLine2].filter(Boolean).join(", "),
        shipping_address_2: targetWarehouse.addressLine2 || "",
        shipping_city: targetWarehouse.city,
        shipping_state: targetWarehouse.state,
        shipping_country: targetWarehouse.country || "India",
        shipping_pincode: String(targetWarehouse.pincode).replace(/\D/g, "").slice(0, 6),
        shipping_email: targetWarehouse.email || "support@store4riders.com",
        shipping_phone: cleanWarehousePhone,
        order_items: input.items.map((item) => ({
          name: item.name,
          sku: item.sku || "SKU-DEFAULT",
          units: item.quantity,
          selling_price: Math.max(1, Number(item.unitPrice) || 1),
          ...(item.hsnCode?.trim() ? { hsn: item.hsnCode.trim() } : {}),
          qc_enable: true,
        })),
        payment_method: "Prepaid",
        sub_total: Math.max(1, Number(input.totalAmount) || 1),
        length: Math.max(0.5, Number(input.length) || 15),
        breadth: Math.max(0.5, Number(input.breadth) || 15),
        height: Math.max(0.5, Number(input.height) || 10),
        weight: Math.max(0.05, Number(input.weight) || 0.5),
      };

      const response = await shippingPost(`${this.baseUrl}/orders/create/return`, payload, {
        headers: { Authorization: `Bearer ${token}` },
      });

      const shipmentId = String(response.data?.shipment_id || response.data?.data?.shipment_id || "");
      const providerOrderId = response.data?.order_id ? String(response.data.order_id) : undefined;
      let awb = response.data?.awb_code;
      let courierName = response.data?.courier_name;

      if (input.autoAssignAwb && !awb && shipmentId) {
        try {
          const awbRes = await shippingPost(
            `${this.baseUrl}/courier/assign/awb`,
            { shipment_id: Number(shipmentId), is_return: 1 },
            { headers: { Authorization: `Bearer ${token}` } }
          );
          const awbData = awbRes.data?.response?.data;
          if (awbData?.awb_code) {
            awb = awbData.awb_code;
            courierName = awbData.courier_name || courierName;
          }
        } catch (awbError: any) {
          logger.warn(`Shiprocket Reverse Auto AWB deferred: ${awbError.response?.data?.message || awbError.message}`);
        }
      }

      return {
        success: true,
        shipmentId,
        providerOrderId,
        awb: awb || undefined,
        courierName: courierName || "Shiprocket Reverse",
        message: awb
          ? `Reverse pickup AWB ${awb} scheduled via ${courierName || "Shiprocket"}`
          : "Reverse pickup order created in Shiprocket Dashboard.",
      };
    } catch (error: any) {
      const resData = error.response?.data;
      let errorMsg = "Failed to create Shiprocket reverse pickup";
      if (typeof resData?.message === "string" && resData.message.trim()) {
        errorMsg = resData.message.trim();
      } else if (resData?.errors && typeof resData.errors === "object") {
        errorMsg =
          Object.entries(resData.errors)
            .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`)
            .join(" | ") || errorMsg;
      } else if (error.message) {
        errorMsg = error.message;
      }
      logger.error(`Shiprocket Reverse Shipment Error: ${errorMsg}`);
      throw new AppError(errorMsg, 400);
    }
  }

  async requestPickup(shipmentId: string, providerOrderId?: string): Promise<PickupResult> {
    const token = await this.getAuthToken();
    try {
      const response = await shippingPost(`${this.baseUrl}/courier/generate/pickup`, {
        shipment_id: [shipmentId]
      }, {
        headers: { Authorization: `Bearer ${token}` },
      });
      return {
        success: true,
        message: response.data?.message || "Pickup requested successfully"
      };
    } catch (error: any) {
      logger.error(`Shiprocket Pickup Request Error: ${error.response?.data?.message || error.message}`);
      return {
        success: false,
        message: error.response?.data?.message || "Failed to request pickup"
      };
    }
  }

  async generateLabel(shipmentId: string): Promise<string | null> {
    const token = await this.getAuthToken();
    try {
      const response = await shippingPost(`${this.baseUrl}/courier/generate/label`, {
        shipment_id: [shipmentId]
      }, {
        headers: { Authorization: `Bearer ${token}` },
      });
      return response.data.label_url;
    } catch (error: any) {
      logger.error(`Shiprocket Generate Label Error: ${error.response?.data?.message || error.message}`);
      return null;
    }
  }

  async getPickupLocations(): Promise<ShiprocketPickupLocation[]> {
    const token = await this.getAuthToken();
    try {
      const response = await shippingGet(`${this.baseUrl}/settings/company/pickup`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const locations = response.data?.shipping_address || response.data?.data?.shipping_address || [];
      return locations;
    } catch (error: any) {
      const errorMsg = error.response?.data?.message || error.message || "Failed to fetch pickup locations from Shiprocket";
      logger.error(`Shiprocket Get Pickup Locations Error: ${errorMsg}`);
      throw new AppError(`Shiprocket Error: ${errorMsg}`, 500);
    }
  }

  async getOrderDetails(orderId: string): Promise<any> {
    const token = await this.getAuthToken();
    try {
      const response = await shippingGet(`${this.baseUrl}/orders/show/${orderId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      return response.data?.data || response.data;
    } catch (error: any) {
      const errorMsg = error.response?.data?.message || error.message || "Failed to fetch order details from Shiprocket";
      logger.error(`Shiprocket Get Order Details Error: ${errorMsg}`);
      throw new AppError(`Shiprocket Error: ${errorMsg}`, 500);
    }
  }

  async getShipmentDetails(shipmentId: string): Promise<any> {
    const token = await this.getAuthToken();
    try {
      const response = await shippingGet(`${this.baseUrl}/shipments/${shipmentId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      return response.data?.data || response.data;
    } catch (error: any) {
      const errorMsg = error.response?.data?.message || error.message || "Failed to fetch shipment details from Shiprocket";
      logger.error(`Shiprocket Get Shipment Details Error: ${errorMsg}`);
      throw new AppError(`Shiprocket Error: ${errorMsg}`, 500);
    }
  }

  /**
   * Search Shiprocket orders by reference string (order number, channel_order_id, or AWB).
   * Returns raw Shiprocket order summaries from `/orders?search=...`.
   */
  async searchOrders(query: string): Promise<any[]> {
    const cleanQuery = String(query || "").trim();
    if (!cleanQuery) return [];
    const token = await this.getAuthToken();
    try {
      const response = await shippingGet(`${this.baseUrl}/orders`, {
        params: { search: cleanQuery, per_page: 25 },
        headers: { Authorization: `Bearer ${token}` },
      });
      const list = response.data?.data;
      return Array.isArray(list) ? list : [];
    } catch (error: any) {
      logger.warn(`Shiprocket Search Orders Error (${cleanQuery}): ${error.response?.data?.message || error.message}`);
      return [];
    }
  }

  /**
   * Fetch raw Shiprocket tracking payload for AWB lookup & shipment linking.
   */
  async getTrackingMetadataByAwb(awb: string): Promise<{
    awb: string;
    orderId?: string;
    shipmentId?: string;
    courierName?: string;
    currentStatus?: string;
    origin?: string;
    estimatedDelivery?: string;
  } | null> {
    const cleanAwb = String(awb || "").trim();
    if (!cleanAwb) return null;
    const token = await this.getAuthToken();
    try {
      const response = await shippingGet(`${this.baseUrl}/courier/track/awb/${cleanAwb}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const trackData = response.data?.tracking_data;
      if (!trackData || trackData.track_status === 0) return null;
      const firstTrack = Array.isArray(trackData.shipment_track) ? trackData.shipment_track[0] : trackData.shipment_track;
      const activities = Array.isArray(trackData.shipment_track_activities) ? trackData.shipment_track_activities : [];
      const currentStatus =
        activities[0]?.sr_status_label ||
        activities[0]?.activity ||
        firstTrack?.current_status ||
        trackData.shipment_status;
      return {
        awb: String(firstTrack?.awb_code || cleanAwb).trim(),
        orderId: firstTrack?.order_id ? String(firstTrack.order_id).trim() : undefined,
        shipmentId: firstTrack?.shipment_id ? String(firstTrack.shipment_id).trim() : undefined,
        courierName: firstTrack?.courier_name ? String(firstTrack.courier_name).trim() : undefined,
        currentStatus: currentStatus ? String(currentStatus).trim() : undefined,
        origin: firstTrack?.origin ? String(firstTrack.origin).trim() : undefined,
        estimatedDelivery: trackData.etd || firstTrack?.edd || undefined,
      };
    } catch (error: any) {
      logger.warn(`Shiprocket AWB Metadata Lookup Error (${cleanAwb}): ${error.response?.data?.message || error.message}`);
      return null;
    }
  }

  async getTrackingInfo(awb: string): Promise<TrackingInfoResult> {
    const token = await this.getAuthToken();
    try {
      const response = await shippingGet(`${this.baseUrl}/courier/track/awb/${awb}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      
      const trackData = response.data?.tracking_data;
      if (!trackData || trackData.track_status === 0) {
        return { success: false, currentStatus: "UNKNOWN", events: [] };
      }

      const activities = Array.isArray(trackData.shipment_track_activities)
        ? trackData.shipment_track_activities
        : [];
      const firstTrack = Array.isArray(trackData.shipment_track) ? trackData.shipment_track[0] : trackData.shipment_track;

      const currentStatus =
        activities[0]?.sr_status_label ||
        activities[0]?.activity ||
        firstTrack?.current_status ||
        trackData.shipment_status ||
        "UNKNOWN";

      const mappedEvents = activities.map((activity: any) => ({
        status: activity.sr_status_label || activity.activity,
        providerStatus: activity.sr_status_label || activity.activity,
        location: activity.location || "",
        timestamp: activity.date,
        activity: activity.activity,
        description: activity.activity,
      }));

      const topTrackStatus = String(firstTrack?.current_status || trackData.shipment_status || "").trim();
      if (
        topTrackStatus &&
        topTrackStatus.toUpperCase() !== "UNKNOWN" &&
        (!mappedEvents[0] ||
          String(mappedEvents[0].providerStatus || "").trim().toLowerCase() !== topTrackStatus.toLowerCase())
      ) {
        mappedEvents.unshift({
          status: topTrackStatus,
          providerStatus: topTrackStatus,
          location: firstTrack?.destination || firstTrack?.origin || "",
          timestamp: firstTrack?.current_timestamp || firstTrack?.delivered_date || new Date().toISOString(),
          activity: topTrackStatus,
          description: topTrackStatus,
        });
      }

      return {
        success: true,
        currentStatus: String(currentStatus),
        events: mappedEvents,
        estimatedDelivery: trackData.etd || firstTrack?.edd,
      };
    } catch (error: any) {
      logger.error(`Shiprocket Tracking Error: ${error.response?.data?.message || error.message}`);
      return { success: false, currentStatus: "ERROR", events: [] };
    }
  }

  async getRates(input: GetRatesInput): Promise<ShippingRate[]> {
    try {
      const token = await this.getAuthToken();
      const warehouse = input.warehouseId 
        ? await WarehouseRepository.findById(input.warehouseId) 
        : await WarehouseRepository.findDefault();
      
      let originPincode = warehouse?.pincode;
      if (!originPincode) {
        const { SettingRepository } = await import("../../modules/settings/setting.repository");
        const settings = await SettingRepository.getSettings();
        originPincode = settings?.storeOriginPincode;
      }

      if (!originPincode) {
        throw new AppError("No warehouse origin pincode configured for courier rate calculation", 400);
      }
      
      const response = await shippingGet(`${this.baseUrl}/courier/serviceability/`, {
        params: {
          pickup_postcode: originPincode,
          delivery_postcode: input.deliveryPincode,
          weight: input.weightKg,
          cod: input.isCod ? 1 : 0,
          length: input.length,
          breadth: input.breadth,
          height: input.height
        },
        headers: { Authorization: `Bearer ${token}` },
      });

      const couriers = response.data.data.available_courier_companies || [];
      return couriers.map((c: any) => ({
        courierName: c.courier_name,
        courierId: String(c.courier_company_id),
        rate: c.rate,
        estimatedDeliveryDays: c.estimated_delivery_days,
        isCodAvailable: c.cod === 1
      }));
    } catch (error: any) {
      logger.error(`Shiprocket Rates Error: ${error.response?.data?.message || error.message}`);
      return [];
    }
  }

  async cancelShipment(shipmentId: string, awb: string, providerOrderId?: string): Promise<boolean> {
    const token = await this.getAuthToken();
    let cleanAwb = String(awb || "").trim();
    let resolvedOrderId = String(providerOrderId || "").trim();
    const cleanShipmentId = String(shipmentId || "").trim();
    let numericOrderId = Number(resolvedOrderId);
    let hasNumericOrderId = Boolean(resolvedOrderId && Number.isFinite(numericOrderId) && numericOrderId > 0);

    if (!cleanAwb && !hasNumericOrderId && cleanShipmentId) {
      try {
        const shipDetails = await this.getShipmentDetails(cleanShipmentId);
        const fetchedAwb = String(shipDetails?.awb || shipDetails?.awb_code || "").trim();
        const fetchedOrderId = shipDetails?.order_id ? String(shipDetails.order_id).trim() : "";
        if (fetchedAwb) cleanAwb = fetchedAwb;
        if (fetchedOrderId && Number.isFinite(Number(fetchedOrderId)) && Number(fetchedOrderId) > 0) {
          resolvedOrderId = fetchedOrderId;
          numericOrderId = Number(fetchedOrderId);
          hasNumericOrderId = true;
        }
      } catch {
        // Fall through to validation check below
      }
    }

    if (!cleanAwb && !hasNumericOrderId) {
      throw new AppError("No Shiprocket AWB or Order ID found to cancel", 400);
    }

    const isAlreadyCancelledMessage = (msg: string) =>
      /already\s*cancel|cancel(?:l)?ed\s*already|cannot\s*cancel.*cancel/i.test(msg);

    let awbCancelled = false;

    if (cleanAwb) {
      try {
        await shippingPost(`${this.baseUrl}/orders/cancel/shipment/awbs`, {
          awbs: [cleanAwb]
        }, {
          headers: { Authorization: `Bearer ${token}` },
        });
        awbCancelled = true;
      } catch (error: any) {
        const msg = String(error.response?.data?.message || error.message || "");
        if (isAlreadyCancelledMessage(msg)) {
          awbCancelled = true;
        } else {
          // Verify live order state in case it was already cancelled on Shiprocket Dashboard
          if (hasNumericOrderId) {
            const liveDetails = await this.getOrderDetails(String(numericOrderId)).catch(() => null);
            if (liveDetails) {
              const liveStatus = String(liveDetails?.status || "");
              if (Number(liveDetails?.status_code) === 5 || /cancel/i.test(liveStatus)) {
                return true;
              }
              const liveAwb = String(liveDetails?.awb_code || liveDetails?.shipments?.awb || "").trim();
              if (!liveAwb && /not\s*found|invalid\s*awb|no\s*shipment/i.test(msg)) {
                awbCancelled = true;
              }
            }
          }
          if (!awbCancelled) {
            logger.error(`Shiprocket Cancel AWB Error: ${msg}`);
            throw new AppError(msg || "Failed to cancel Shiprocket AWB", 400);
          }
        }
      }
    }

    if (hasNumericOrderId) {
      try {
        await shippingPost(`${this.baseUrl}/orders/cancel`, {
          ids: [numericOrderId]
        }, {
          headers: { Authorization: `Bearer ${token}` },
        });
        return true;
      } catch (error: any) {
        const msg = String(error.response?.data?.message || error.message || "");
        if (isAlreadyCancelledMessage(msg) || awbCancelled) {
          if (!isAlreadyCancelledMessage(msg)) {
            logger.warn(`Shiprocket Order Cancel after AWB cancel returned: ${msg}`);
          }
          return true;
        }
        // Verify live order state in case Shiprocket rejected because order was already cancelled on dashboard
        const liveDetails = await this.getOrderDetails(String(numericOrderId)).catch(() => null);
        if (
          liveDetails &&
          (Number(liveDetails?.status_code) === 5 || /cancel/i.test(String(liveDetails?.status || "")))
        ) {
          return true;
        }
        logger.error(`Shiprocket Cancel Order Error: ${msg}`);
        throw new AppError(msg || "Failed to cancel Shiprocket order", 400);
      }
    }

    return awbCancelled;
  }

  async checkServiceability(deliveryPincode: string, weightKg: number, isCod: boolean): Promise<import("./ShippingProvider").ServiceabilityResult> {
    const rates = await this.getRates({ deliveryPincode, weightKg, isCod });
    if (rates.length === 0) {
      return { serviceable: false, codAvailable: false, provider: "shiprocket" };
    }
    const fastest = [...rates].sort((a, b) => (parseInt(a.estimatedDeliveryDays, 10) || 999) - (parseInt(b.estimatedDeliveryDays, 10) || 999))[0];
    return {
      serviceable: true,
      codAvailable: rates.some(r => r.isCodAvailable),
      estimatedDays: parseInt(fastest.estimatedDeliveryDays, 10) || undefined,
      provider: "shiprocket"
    };
  }

  verifyWebhookSignature(payload: any, headers: Record<string, string>, rawBody?: string): boolean {
    const secret = (ENV.SHIPROCKET_WEBHOOK_SECRET || process.env.SHIPROCKET_WEBHOOK_SECRET || "").trim();
    if (!secret) {
      logger.warn("SHIPROCKET_WEBHOOK_SECRET not configured. Bypassing webhook verification (NOT SECURE).");
      return true; // Bypass only if explicitly unconfigured
    }

    // Native Shiprocket Dashboard sends the configured secret token directly in 'x-api-key'.
    // Middleware/proxy setups may instead send an HMAC-SHA256 digest in 'x-api-hmac-sha256' or 'x-shiprocket-signature'.
    const apiKeyHeader = getNormalizedHeader(headers, "x-api-key");
    if (apiKeyHeader && timingSafeTokenCompare(apiKeyHeader, secret, false)) {
      return true;
    }

    const hmacHeader =
      getNormalizedHeader(headers, "x-api-hmac-sha256") ||
      getNormalizedHeader(headers, "x-shiprocket-signature") ||
      apiKeyHeader;

    if (!hmacHeader) {
      logger.warn("Shiprocket webhook security token/signature missing in headers");
      return false;
    }

    const bodyCandidates: string[] = [];
    if (typeof rawBody === "string" && rawBody.length > 0) {
      bodyCandidates.push(rawBody);
    }
    bodyCandidates.push(typeof payload === "string" ? payload : JSON.stringify(payload ?? {}));

    if (verifyHmacSha256Signature(bodyCandidates, secret, hmacHeader)) {
      return true;
    }

    logger.warn("Shiprocket webhook authentication mismatch");
    return false;
  }
}

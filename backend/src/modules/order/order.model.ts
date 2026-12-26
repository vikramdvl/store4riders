import mongoose, { Schema } from "mongoose";
import {
  IOrder,
  IOrderItem,
  IOrderPricing,
  IOrderAddress,
  IExchangeDetails,
  IExchangeItem,
  IOrderEdgistifySync,
} from "@store4riders/shared-types";

const orderItemSchema = new Schema<IOrderItem>({
  productId: { type: String, required: true },
  variantId: { type: String },
  name: { type: String, required: true },
  sku: { type: String, required: true },
  quantity: { type: Number, required: true },
  unitPrice: { type: Number, required: true },
  taxRate: { type: Number, required: true },
  taxAmount: { type: Number, required: true },
  hsnCode: { type: String },
  image: { type: String },
  slug: { type: String },
  weight: { type: Number },
  weightUnit: { type: String },
  length: { type: Number },
  breadth: { type: Number },
  height: { type: Number },
  dimensionUnit: { type: String },
});

const pricingSchema = new Schema<IOrderPricing>(
  {
    subtotal: { type: Number, required: true },
    discount: { type: Number, required: true },
    couponCode: { type: String, required: false },
    couponDiscount: { type: Number, required: true, default: 0 },
    tax: { type: Number, required: true },
    taxRate: { type: Number, required: true },
    shipping: { type: Number, required: true },
    codHandlingFee: { type: Number, required: false, default: 0 },
    total: { type: Number, required: true },
    codAmountToCollect: { type: Number, required: false },
    codPartialPaymentAmount: { type: Number, required: false },
  },
  { _id: false }
);

const orderAddressSchema = new Schema<IOrderAddress>({
  fullName: { type: String, required: true },
  phone: { type: String, required: true },
  addressLine1: { type: String, required: true },
  street: { type: String },
  addressLine2: { type: String },
  city: { type: String, required: true },
  state: { type: String, required: true },
  pincode: { type: String, required: true },
  country: { type: String, required: true },
  email: { type: String },
});

const exchangeItemSchema = new Schema<IExchangeItem>(
  {
    orderItemId: { type: String },
    productId: { type: String, required: true },
    variantId: { type: String },
    sku: { type: String, required: true },
    name: { type: String, required: true },
    quantity: { type: Number, required: true, default: 1 },
    unitPrice: { type: Number },
    image: { type: String },
    desiredReplacement: { type: String },
  },
  { _id: false }
);

const exchangeDetailsSchema = new Schema<IExchangeDetails>(
  {
    exchangeId: { type: String },
    items: { type: [exchangeItemSchema], required: false },
    stage: {
      type: String,
      enum: [
        "requested",
        "approved",
        "picked_up",
        "qc_passed",
        "qc_failed",
        "fee_settled",
        "replacement_dispatched",
        "completed",
        "rejected",
      ],
      required: true,
    },
    reasonType: { type: String, required: true },
    desiredReplacement: { type: String, default: "" },
    customerNote: { type: String, default: "" },
    requestedItemNames: { type: String },
    requestedAt: { type: Date },
    approvedAt: { type: Date },
    reverseCourier: { type: String },
    reverseAwb: { type: String },
    reverseTrackingUrl: { type: String },
    reverseShipmentId: { type: String },
    reverseStatus: { type: String },
    pickedUpAt: { type: Date },
    qcStatus: { type: String, enum: ["pending", "passed", "failed"], default: "pending" },
    qcChecklist: {
      type: {
        tagsIntact: { type: Boolean, default: false },
        unusedCondition: { type: Boolean, default: false },
        packagingIntact: { type: Boolean, default: false },
      },
      _id: false,
    },
    qcNotes: { type: String },
    qcInspectedAt: { type: Date },
    qcInspectedBy: { type: String },
    shippingFee: { type: Number, required: true, default: 0 },
    shippingFeeStatus: {
      type: String,
      enum: ["pending", "paid_online", "paid_manual", "cod_on_replacement", "waived"],
      default: "pending",
    },
    shippingFeeCollectionMode: {
      type: String,
      enum: ["online", "cod", "waived"],
    },
    shippingFeePaymentMethod: { type: String },
    shippingFeePaymentRef: { type: String },
    shippingFeeGatewayOrderId: { type: String },
    shippingFeePaidAt: { type: Date },
    replacementCourier: { type: String },
    replacementAwb: { type: String },
    replacementTrackingUrl: { type: String },
    replacementShipmentId: { type: String },
    replacementDispatchedAt: { type: Date },
    replacementCompletedAt: { type: Date },
    rejectionReason: { type: String },
  },
  { _id: false }
);

const edgistifySubmittedItemSchema = new Schema(
  {
    productId: { type: String, required: true },
    variantId: { type: String },
    productSku: { type: String, required: true },
    storeSku: { type: String, required: true },
    brand: { type: String },
    name: { type: String, required: true },
    quantity: { type: Number, required: true },
    cancelledQty: { type: Number, default: 0 },
    returnedQty: { type: Number, default: 0 },
    unitPrice: { type: Number, required: true },
    basePrice: { type: Number, required: true },
    mrp: { type: Number, required: true },
    taxRate: { type: Number, required: true },
    discount: { type: Number, default: 0 },
  },
  { _id: false }
);

const edgistifySettlementSchema = new Schema(
  {
    edgGrossSubtotal: { type: Number, required: true },
    edgCouponShare: { type: Number, required: true, default: 0 },
    edgAdditionalDiscount: { type: Number, required: true, default: 0 },
    edgShippingAmount: { type: Number, required: true, default: 0 },
    edgOtherCharges: { type: Number, required: true, default: 0 },
    edgPayableTotal: { type: Number, required: true },
    onlineAllocatedToEdgistify: { type: Number, required: true, default: 0 },
    codSentToEdgistify: { type: Number, required: true, default: 0 },
    internalPayableTotal: { type: Number, required: true, default: 0 },
    internalCodAmount: { type: Number, required: true, default: 0 },
    totalCodDue: { type: Number, required: true, default: 0 },
    gstBasis: { type: String, enum: ["exclusive", "inclusive"], required: true },
  },
  { _id: false }
);

const edgistifyEventSchema = new Schema(
  {
    action: { type: String, enum: ["create", "cancel", "return", "replacement", "status_update"], required: true },
    externalOrderId: { type: String, required: true },
    ok: { type: Boolean, required: true },
    status: { type: Number, required: true },
    message: { type: String, required: true },
    retryable: { type: Boolean },
    payloadSkus: { type: [String], default: [] },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const edgistifyReplacementSchema = new Schema(
  {
    orderId: { type: String, required: true },
    sku: { type: String, required: true },
    quantity: { type: Number, required: true },
    createdAt: { type: Date, default: Date.now },
    ok: { type: Boolean, required: true },
    message: { type: String, required: true },
    externalStatus: { type: String },
    externalStatusAt: { type: Date },
    awb: { type: String },
    courierName: { type: String },
    trackingUrl: { type: String },
  },
  { _id: false }
);

const edgistifySyncSchema = new Schema<IOrderEdgistifySync>(
  {
    fulfillmentMode: {
      type: String,
      enum: ["internal", "edgistify", "mixed"],
      required: true,
    },
    syncStatus: {
      type: String,
      enum: [
        "not_applicable",
        "pending",
        "syncing",
        "synced",
        "failed",
        "partially_cancelled",
        "cancelled",
        "partially_returned",
        "returned",
      ],
      required: true,
      default: "pending",
    },
    externalOrderId: { type: String },
    externalStatus: { type: String },
    externalStatusAt: { type: Date },
    awb: { type: String },
    courierName: { type: String },
    trackingUrl: { type: String },
    attempts: { type: Number, default: 0 },
    lastError: { type: String },
    lastHttpStatus: { type: Number },
    lastRetryable: { type: Boolean },
    lastAttemptAt: { type: Date },
    syncedAt: { type: Date },
    lastActionAt: { type: Date },
    submittedItems: { type: [edgistifySubmittedItemSchema], default: undefined },
    settlement: { type: edgistifySettlementSchema, default: undefined },
    replacementOrders: { type: [edgistifyReplacementSchema], default: undefined },
    events: { type: [edgistifyEventSchema], default: undefined },
  },
  { _id: false }
);

const orderSchema = new Schema<IOrder>(
  {
    orderNumber: { type: String, required: true, unique: true },
    userId: { type: String, index: true },
    guestEmail: { type: String, index: true },
    customerEmail: { type: String, index: true },
    failureReason: { type: String },
    cancelReason: { type: String },
    cancelledAt: { type: Date },
    cancelledBy: { type: String },
    status: { type: String, required: true, default: "pending_payment" },
    items: [orderItemSchema],
    pricing: { type: pricingSchema, required: true },
    shippingAddress: { type: orderAddressSchema, required: true },
    paymentMethod: { type: String, required: true },
    customerGstin: { type: String },
    businessName: { type: String },
    warehouseId: { type: String },
    invoiceUrl: { type: String },
    gatewayOrderId: { type: String },
    paymentId: { type: String },
    paymentSignature: { type: String },
    idempotencyKey: { type: String },
    notes: [
      {
        text: { type: String, required: true },
        author: { type: String, required: true },
        timestamp: { type: Date, default: Date.now },
      },
    ],
    shippedWaSentAt: { type: Date },
    shippedEmailSentAt: { type: Date },
    deliveredAt: { type: Date },
    deliveredWaSentAt: { type: Date },
    deliveredEmailSentAt: { type: Date },
    cancelledWaSentAt: { type: Date },
    cancelledEmailSentAt: { type: Date },
    serviceReviewWaSentAt: { type: Date },
    serviceReviewEmailSentAt: { type: Date },
    productReviewWaSentAt: { type: Date },
    productReviewEmailSentAt: { type: Date },
    paymentFailedWaSentAt: { type: Date },
    paymentFailedEmailSentAt: { type: Date },
    whatsappVerificationStatus: {
      type: String,
      enum: ["sent", "confirmed", "cancelled", "replied"],
      required: false,
    },
    whatsappMessages: [
      {
        direction: { type: String, enum: ["outbound", "inbound"], required: true },
        text: { type: String, required: true },
        sender: { type: String, required: false },
        timestamp: { type: Date, default: Date.now },
      },
    ],
    exchangeDetails: { type: exchangeDetailsSchema, required: false },
    exchanges: { type: [exchangeDetailsSchema], required: false },
    edgistify: { type: edgistifySyncSchema, required: false },
  },
  { timestamps: true }
);

// High-performance operational indexes for Admin Dashboard and Order querying
orderSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });
orderSchema.index({ createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ status: 1, deliveredAt: -1 });
orderSchema.index({ "exchangeDetails.stage": 1 });
orderSchema.index({ paymentMethod: 1 });
orderSchema.index({ "shippingAddress.phone": 1 });
orderSchema.index({ "shippingAddress.fullName": 1 });
orderSchema.index({ "shippingAddress.email": 1 });
orderSchema.index({ "edgistify.syncStatus": 1, createdAt: -1 });
orderSchema.index({ "edgistify.fulfillmentMode": 1, createdAt: -1 });
orderSchema.index({ "edgistify.externalOrderId": 1 }, { sparse: true });

// Patch cached Mongoose model during Next.js dev hot-reloads so newly added paths aren't stripped by strict mode
const cachedOrderModel = (mongoose.models as Record<string, mongoose.Model<IOrder>> | undefined)?.Order;
if ((cachedOrderModel as any)?.schema && typeof (cachedOrderModel as any).schema.path === "function") {
  const cachedSchema = (cachedOrderModel as any).schema;
  if (!cachedSchema.path("whatsappVerificationStatus")) {
    cachedSchema.add({
      whatsappVerificationStatus: {
        type: String,
        enum: ["sent", "confirmed", "cancelled", "replied"],
        required: false,
      },
    });
  }
  if (!cachedSchema.path("whatsappMessages")) {
    cachedSchema.add({
      whatsappMessages: [
        {
          direction: { type: String, enum: ["outbound", "inbound"], required: true },
          text: { type: String, required: true },
          sender: { type: String, required: false },
          timestamp: { type: Date, default: Date.now },
        },
      ],
    });
  }
  if (!cachedSchema.path("exchangeDetails")) {
    cachedSchema.add({ exchangeDetails: { type: exchangeDetailsSchema, required: false } });
  } else {
    const exSubSchema = cachedSchema.path("exchangeDetails")?.schema;
    if (exSubSchema) {
      if (!exSubSchema.path("shippingFeeCollectionMode")) {
        exSubSchema.add({
          shippingFeeCollectionMode: { type: String, enum: ["online", "cod", "waived"] },
        });
      }
      if (!exSubSchema.path("exchangeId")) {
        exSubSchema.add({ exchangeId: { type: String } });
      }
      if (!exSubSchema.path("items")) {
        exSubSchema.add({ items: { type: [exchangeItemSchema], required: false } });
      }
    }
  }
  if (!cachedSchema.path("exchanges")) {
    cachedSchema.add({ exchanges: { type: [exchangeDetailsSchema], required: false } });
  }
  if (!cachedSchema.path("shippedWaSentAt")) {
    cachedSchema.add({ shippedWaSentAt: { type: Date } });
  }
  if (!cachedSchema.path("shippedEmailSentAt")) {
    cachedSchema.add({ shippedEmailSentAt: { type: Date } });
  }
  if (!cachedSchema.path("deliveredAt")) {
    cachedSchema.add({ deliveredAt: { type: Date } });
  }
  if (!cachedSchema.path("deliveredWaSentAt")) {
    cachedSchema.add({ deliveredWaSentAt: { type: Date } });
  }
  if (!cachedSchema.path("deliveredEmailSentAt")) {
    cachedSchema.add({ deliveredEmailSentAt: { type: Date } });
  }
  if (!cachedSchema.path("cancelledWaSentAt")) {
    cachedSchema.add({ cancelledWaSentAt: { type: Date } });
  }
  if (!cachedSchema.path("cancelledEmailSentAt")) {
    cachedSchema.add({ cancelledEmailSentAt: { type: Date } });
  }
  if (!cachedSchema.path("serviceReviewWaSentAt")) {
    cachedSchema.add({ serviceReviewWaSentAt: { type: Date } });
  }
  if (!cachedSchema.path("serviceReviewEmailSentAt")) {
    cachedSchema.add({ serviceReviewEmailSentAt: { type: Date } });
  }
  if (!cachedSchema.path("productReviewWaSentAt")) {
    cachedSchema.add({ productReviewWaSentAt: { type: Date } });
  }
  if (!cachedSchema.path("productReviewEmailSentAt")) {
    cachedSchema.add({ productReviewEmailSentAt: { type: Date } });
  }
  if (!cachedSchema.path("paymentFailedWaSentAt")) {
    cachedSchema.add({ paymentFailedWaSentAt: { type: Date } });
  }
  if (!cachedSchema.path("paymentFailedEmailSentAt")) {
    cachedSchema.add({ paymentFailedEmailSentAt: { type: Date } });
  }
  if (!cachedSchema.path("cancelReason")) {
    cachedSchema.add({ cancelReason: { type: String } });
  }
  if (!cachedSchema.path("cancelledAt")) {
    cachedSchema.add({ cancelledAt: { type: Date } });
  }
  if (!cachedSchema.path("cancelledBy")) {
    cachedSchema.add({ cancelledBy: { type: String } });
  }
  if (!cachedSchema.path("edgistify")) {
    cachedSchema.add({ edgistify: { type: edgistifySyncSchema, required: false } });
  } else {
    const edgSub = (cachedSchema.path("edgistify") as any)?.schema;
    if (edgSub) {
      if (!edgSub.path("externalStatus")) edgSub.add({ externalStatus: { type: String } });
      if (!edgSub.path("externalStatusAt")) edgSub.add({ externalStatusAt: { type: Date } });
      if (!edgSub.path("awb")) edgSub.add({ awb: { type: String } });
      if (!edgSub.path("courierName")) edgSub.add({ courierName: { type: String } });
      if (!edgSub.path("trackingUrl")) edgSub.add({ trackingUrl: { type: String } });
      const eventsPath = edgSub.path("events") as any;
      const actionEnum = eventsPath?.schema?.path("action")?.enumValues;
      if (Array.isArray(actionEnum) && !actionEnum.includes("status_update")) {
        actionEnum.push("status_update");
      }
      const repSub = (edgSub.path("replacementOrders") as any)?.schema;
      if (repSub) {
        if (!repSub.path("externalStatus")) repSub.add({ externalStatus: { type: String } });
        if (!repSub.path("externalStatusAt")) repSub.add({ externalStatusAt: { type: Date } });
        if (!repSub.path("awb")) repSub.add({ awb: { type: String } });
        if (!repSub.path("courierName")) repSub.add({ courierName: { type: String } });
        if (!repSub.path("trackingUrl")) repSub.add({ trackingUrl: { type: String } });
      }
    }
  }
}

export const OrderModel = cachedOrderModel || mongoose.model<IOrder>("Order", orderSchema);

export interface IOrderCounter {
  _id: string;
  seq: number;
}

const orderCounterSchema = new Schema<IOrderCounter>(
  {
    _id: { type: String, required: true },
    seq: { type: Number, default: 100000 },
  },
  { collection: "counters" }
);

export const OrderCounterModel =
  mongoose.models.OrderCounter ||
  mongoose.model<IOrderCounter>("OrderCounter", orderCounterSchema);

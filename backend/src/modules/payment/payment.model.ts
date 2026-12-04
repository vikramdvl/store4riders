import mongoose, { Schema, Document } from "mongoose";
import { IPayment } from "@store4riders/shared-types";

export interface PaymentDocument extends Omit<IPayment, 'id'>, Document {
  refundLockToken?: string;
  refundLockExpiresAt?: Date;
}

const refundSchema = new Schema(
  {
    refundId: { type: String, required: true },
    amount: { type: Number, required: true },
    status: { type: String, required: true },
  },
  { _id: true, timestamps: { createdAt: true, updatedAt: false } }
);

const paymentSchema = new Schema<PaymentDocument>(
  {
    orderId: { type: String, required: true },
    status: {
      type: String,
      enum: ["created", "pending", "captured", "failed", "refunded", "partially_refunded"],
      default: "created",
      required: true,
    },
    amount: { type: Number, required: true },
    gatewayOrderId: { type: String, required: true },
    gatewayPaymentId: { type: String, required: false },
    method: {
      type: String,
      enum: ["cod", "payu", "ccavenue", "snapmint", "upi"],
      required: true,
    },
    gateway: {
      type: String,
      enum: ["payu", "ccavenue", "snapmint", "upi"],
      required: true,
    },
    paymentPurpose: {
      type: String,
      enum: ["order", "exchange_fee"],
      default: "order",
      index: true,
    },
    refunds: { type: [refundSchema], default: [] },
    webhookEvents: { type: [String], default: [] },
    idempotencyKey: { type: String, required: false },
    refundLockToken: { type: String, required: false },
    refundLockExpiresAt: { type: Date, required: false },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

paymentSchema.index({ gatewayOrderId: 1 });
paymentSchema.index({ orderId: 1 });
paymentSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });

// Patch cached Mongoose model during Next.js dev hot-reloads
const cachedPaymentModel = (mongoose.models as Record<string, mongoose.Model<PaymentDocument>> | undefined)?.Payment;
if ((cachedPaymentModel as any)?.schema && typeof (cachedPaymentModel as any).schema.path === "function") {
  if (!(cachedPaymentModel as any).schema.path("paymentPurpose")) {
    (cachedPaymentModel as any).schema.add({
      paymentPurpose: {
        type: String,
        enum: ["order", "exchange_fee"],
        default: "order",
        index: true,
      },
    });
  }
  if (!(cachedPaymentModel as any).schema.path("refundLockToken")) {
    (cachedPaymentModel as any).schema.add({ refundLockToken: { type: String, required: false } });
  }
  if (!(cachedPaymentModel as any).schema.path("refundLockExpiresAt")) {
    (cachedPaymentModel as any).schema.add({ refundLockExpiresAt: { type: Date, required: false } });
  }
}

export const PaymentModel =
  cachedPaymentModel || mongoose.model<PaymentDocument>("Payment", paymentSchema);

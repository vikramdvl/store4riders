import mongoose, { Schema, Document } from "mongoose";
import { AppError } from "../../core/errors/AppError";
import { IShipment } from "@store4riders/shared-types"; // Might need update later to match new fields

export interface ShipmentDocument extends Document {
  orderId: string;
  warehouseId?: string;
  provider: string; // "shiprocket", "delhivery", "xpressbees"
  shipmentType: "forward" | "reverse";
  
  // Provider specific IDs
  providerOrderId?: string;
  providerShipmentId?: string;
  shipmentId?: string;
  awb?: string;
  courierName?: string;
  
  // Strict FSM Status
  status: 
    | "PENDING"
    | "SHIPMENT_CREATED"
    | "AWB_ASSIGNED"
    | "READY_TO_SHIP"
    | "PICKED_UP"
    | "IN_TRANSIT"
    | "OUT_FOR_DELIVERY"
    | "DELIVERED"
    | "NDR"
    | "RTO_INITIATED"
    | "RTO_IN_TRANSIT"
    | "RTO_DELIVERED"
    | "CANCELLED"
    | "LOST"
    | "DAMAGED"
    | "DESTROYED"
    | "MISROUTED"
    | "DISPOSED_OFF"
    | "FAILED"
    | "UNKNOWN";
    
  providerStatus?: string; // Raw string from provider
  
  // Assets
  trackingUrl?: string;
  labelUrl?: string;
  invoiceUrl?: string;
  
  // Multi-box support (shipment_packages)
  packages: {
    packageId?: string; // Provider's sub-package ID if any
    length: number;
    breadth: number;
    height: number;
    weight: number;
    volumetricWeight?: number;
    chargeableWeight?: number;
    skuList?: string[]; // SKUs inside this specific box
  }[];
  totalWeight?: number;
  
  // Pickup & Delivery Tracking Snapshot
  pickupStatus?: "PENDING" | "SCHEDULED" | "PICKED" | "FAILED";
  pickupScheduledDate?: Date;
  estimatedDeliveryDate?: Date;
  pickupDate?: Date;
  deliveredDate?: Date;
  firstAttemptDate?: Date;
  attemptCount?: number;
  snapmintFinalStatusSent?: boolean;
  destinationHubWaSentAt?: Date;
  destinationHubEmailSentAt?: Date;
  
  // Financials
  customerShippingCharge?: number;
  providerShippingCharge?: number;
  codFee?: number;
  
  // Idempotency & Security
  idempotencyKey?: string;
  
  createdAt: Date;
  updatedAt: Date;
}

// -----------------------------------------------------------------------------
// Finite State Machine (FSM) Rules Map
// -----------------------------------------------------------------------------
const VALID_TRANSITIONS: Record<string, string[]> = {
  "PENDING": ["SHIPMENT_CREATED", "FAILED", "CANCELLED", "UNKNOWN"],
  "UNKNOWN": ["PENDING", "SHIPMENT_CREATED", "FAILED"], // Recovery states
  "SHIPMENT_CREATED": ["AWB_ASSIGNED", "CANCELLED", "FAILED"],
  "AWB_ASSIGNED": ["READY_TO_SHIP", "CANCELLED"],
  "READY_TO_SHIP": ["PICKED_UP", "CANCELLED"],
  "PICKED_UP": ["IN_TRANSIT", "LOST", "DAMAGED"],
  "IN_TRANSIT": ["OUT_FOR_DELIVERY", "LOST", "DAMAGED", "DESTROYED", "MISROUTED", "DISPOSED_OFF", "NDR", "RTO_INITIATED"],
  "OUT_FOR_DELIVERY": ["DELIVERED", "NDR", "RTO_INITIATED", "MISROUTED", "DISPOSED_OFF"],
  "MISROUTED": ["IN_TRANSIT", "OUT_FOR_DELIVERY", "RTO_INITIATED", "LOST", "DAMAGED", "DESTROYED"],
  "NDR": ["OUT_FOR_DELIVERY", "RTO_INITIATED", "DELIVERED", "DISPOSED_OFF"],
  "RTO_INITIATED": ["RTO_IN_TRANSIT"],
  "RTO_IN_TRANSIT": ["RTO_DELIVERED", "LOST", "DAMAGED", "DESTROYED", "DISPOSED_OFF"],
  
  // Terminal States (Cannot transition out of these)
  "DELIVERED": [],
  "RTO_DELIVERED": [],
  "CANCELLED": [],
  "FAILED": [],
  "LOST": [],
  "DAMAGED": [],
  "DESTROYED": [],
  "DISPOSED_OFF": [],
};

const shipmentSchema = new Schema<ShipmentDocument>(
  {
    orderId: { type: String, required: true, index: true },
    warehouseId: { type: String },
    provider: { type: String, required: true },
    shipmentType: { type: String, enum: ["forward", "reverse"], default: "forward" },
    
    providerOrderId: { type: String },
    providerShipmentId: { type: String },
    shipmentId: { type: String, sparse: true },
    awb: { type: String, index: true },
    courierName: { type: String },
    
    status: {
      type: String,
      required: true,
      default: "PENDING",
      index: true,
    },
    providerStatus: { type: String },
    
    trackingUrl: { type: String },
    labelUrl: { type: String },
    invoiceUrl: { type: String },
    
    packages: [{
      packageId: { type: String },
      length: { type: Number, required: true },
      breadth: { type: Number, required: true },
      height: { type: Number, required: true },
      weight: { type: Number, required: true },
      volumetricWeight: { type: Number },
      chargeableWeight: { type: Number },
      skuList: [{ type: String }]
    }],
    totalWeight: { type: Number },
    
    pickupStatus: { type: String, enum: ["PENDING", "SCHEDULED", "PICKED", "FAILED"], default: "PENDING" },
    pickupScheduledDate: { type: Date },
    estimatedDeliveryDate: { type: Date },
    pickupDate: { type: Date },
    deliveredDate: { type: Date },
    firstAttemptDate: { type: Date },
    attemptCount: { type: Number, default: 0 },
    snapmintFinalStatusSent: { type: Boolean, default: false },
    destinationHubWaSentAt: { type: Date },
    destinationHubEmailSentAt: { type: Date },
    
    customerShippingCharge: { type: Number },
    providerShippingCharge: { type: Number },
    codFee: { type: Number },
    
    idempotencyKey: { type: String },
  },
  { timestamps: true }
);

// -----------------------------------------------------------------------------
// Indexes for Idempotency and Lookups
// -----------------------------------------------------------------------------
// IMPORTANT: Use partialFilterExpression instead of `sparse: true` on compound
// unique indexes. In MongoDB, `sparse: true` on a compound index only omits a
// document when ALL indexed fields are missing. Since `provider` is always
// present, multiple shipments without an AWB or providerShipmentId would
// otherwise collide on `{ provider, awb: null }` and throw E11000
// ("Duplicate provider already exists").
shipmentSchema.index(
  { provider: 1, providerShipmentId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      providerShipmentId: { $type: "string", $gt: "" },
    },
  }
);
shipmentSchema.index(
  { provider: 1, awb: 1 },
  {
    unique: true,
    partialFilterExpression: {
      awb: { $type: "string", $gt: "" },
    },
  }
);
shipmentSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });
shipmentSchema.index({ status: 1, updatedAt: -1 });

// -----------------------------------------------------------------------------
// Hooks (Strict State Transitions & Field Normalization)
// -----------------------------------------------------------------------------
shipmentSchema.pre("save", function (next) {
  if (typeof this.awb === "string" && !this.awb.trim()) {
    this.awb = undefined;
  }
  if (typeof this.providerShipmentId === "string" && !this.providerShipmentId.trim()) {
    this.providerShipmentId = undefined;
  }
  if (this.isModified("status")) {
    // Only check if document isn't completely new
    if (!this.isNew) {
      // Access previous state using getChanges/original
      // NOTE: In pre('save'), `this` holds the new state. To find old state in mongoose:
      // this is tricky without tracking it manually, but Mongoose provides `init` hooks or we can 
      // rely on the Service layer. However, doing it here guarantees DB-level integrity.
      // We will skip complex DB-level previous-state lookup here and enforce it in the Repository/Service.
      // But we CAN convert string to uppercase to guarantee consistency.
    }
    this.status = (this.status as string).toUpperCase() as any;
  }
  next();
});

export const ShipmentModel = mongoose.models.Shipment || mongoose.model<ShipmentDocument>("Shipment", shipmentSchema);

let shipmentIndexesSynced = false;
let shipmentIndexSyncPromise: Promise<void> | null = null;

/**
 * Drops legacy compound `sparse: true` indexes on `(provider, providerShipmentId)`
 * and `(provider, awb)` if they still exist in MongoDB, then ensures the
 * `partialFilterExpression` unique indexes are created. Safe to call repeatedly.
 */
export async function ensureShipmentPartialIndexes(): Promise<void> {
  if (shipmentIndexesSynced) return;
  if (
    mongoose.connection?.readyState !== 1 ||
    typeof ShipmentModel.collection?.indexes !== "function"
  ) {
    return;
  }

  if (!shipmentIndexSyncPromise) {
    shipmentIndexSyncPromise = (async () => {
      try {
        const collection = ShipmentModel.collection;
        const indexes = await collection.indexes();
        const legacyIndexNames = new Set([
          "provider_1_providerShipmentId_1",
          "provider_1_awb_1",
        ]);
        for (const idx of indexes) {
          if (
            idx.name &&
            legacyIndexNames.has(idx.name) &&
            !idx.partialFilterExpression
          ) {
            await collection.dropIndex(idx.name);
          }
        }
        await ShipmentModel.createIndexes();
        shipmentIndexesSynced = true;
      } catch {
        shipmentIndexSyncPromise = null;
      }
    })();
  }

  await shipmentIndexSyncPromise;
}

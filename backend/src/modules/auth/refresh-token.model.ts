import mongoose, { Schema } from "mongoose";
import type { AuthScope } from "@store4riders/shared-types";

export interface IRefreshTokenDoc {
  userId: string;
  scope: AuthScope;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
  revokedAt?: Date | null;
  revokedReason?: string | null;
  replacedByHash?: string | null;
  graceExpiresAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

const refreshTokenSchema = new Schema<IRefreshTokenDoc>(
  {
    userId: { type: String, required: true, index: true },
    scope: { type: String, enum: ["admin", "customer"], required: true, index: true },
    tokenHash: { type: String, required: true, unique: true, index: true },
    familyId: { type: String, required: true, index: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String, default: null },
    replacedByHash: { type: String, default: null },
    graceExpiresAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// Automatically purge expired refresh token records from MongoDB
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
refreshTokenSchema.index({ userId: 1, scope: 1, revokedAt: 1 });

if (process.env.NODE_ENV !== "production" && mongoose.models.RefreshToken) {
  delete (mongoose.models as Record<string, unknown>).RefreshToken;
}

export const RefreshTokenModel =
  mongoose.models.RefreshToken ||
  mongoose.model<IRefreshTokenDoc>("RefreshToken", refreshTokenSchema);

import mongoose, { Schema } from "mongoose";
import { IReview, IStoreReview } from "@store4riders/shared-types";

const reviewSchema = new Schema<IReview>(
  {
    userId: { type: String, required: true },
    userName: { type: String, required: true },
    userEmail: { type: String },
    city: { type: String, required: true },
    productId: { type: String, required: true, index: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    title: { type: String },
    comment: { type: String, required: true },
    motorcycleModel: { type: String, trim: true },
    helpfulVotes: { type: Number, default: 0, min: 0 },
    helpfulVoterIds: { type: [String], default: [], select: false },
    isVerified: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "approved",
      index: true,
    },
    adminReply: { type: String },
    repliedAt: { type: Date },
  },
  { timestamps: true }
);

reviewSchema.index({ productId: 1, status: 1, createdAt: -1 });

reviewSchema.index({ productId: 1, createdAt: -1 });
reviewSchema.index({ userId: 1, productId: 1 });

export const ReviewModel = mongoose.models.Review || mongoose.model<IReview>("Review", reviewSchema);

const storeReviewSchema = new Schema<IStoreReview>(
  {
    author: { type: String, required: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    date: { type: String, required: true },
    isoDate: { type: Date, index: true },
    text: { type: String, required: true },
    link: { type: String },
    avatarUrl: { type: String },
    source: { type: String, default: "google" },
    externalId: { type: String, index: true },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

storeReviewSchema.index({ isActive: 1, createdAt: -1 });
storeReviewSchema.index({ isActive: 1, isoDate: -1, createdAt: -1 });

export const StoreReviewModel =
  mongoose.models.StoreReview || mongoose.model<IStoreReview>("StoreReview", storeReviewSchema);

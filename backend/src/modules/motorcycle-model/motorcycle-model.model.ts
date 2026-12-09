import mongoose, { Schema, Document } from "mongoose";

export interface IMotorcycleModel {
  _id?: string;
  name: string;
  slug: string;
  brand?: string;
  isActive: boolean;
  sortOrder: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IMotorcycleModelDocument extends Omit<IMotorcycleModel, "_id">, Document {}

const motorcycleModelSchema = new Schema<IMotorcycleModelDocument>(
  {
    name: { type: String, required: true, trim: true, unique: true },
    slug: { type: String, required: true, trim: true, unique: true, index: true },
    brand: { type: String, trim: true, default: "" },
    isActive: { type: Boolean, default: true, index: true },
    sortOrder: { type: Number, default: 0 },
  },
  {
    timestamps: true,
    collection: "motorcycle_models",
  }
);

export const MotorcycleModelModel =
  mongoose.models.MotorcycleModel ||
  mongoose.model<IMotorcycleModelDocument>("MotorcycleModel", motorcycleModelSchema);

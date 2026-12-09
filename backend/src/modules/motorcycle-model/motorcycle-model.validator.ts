import { z } from "zod";
import { NextRequest } from "next/server";
import { ValidationError } from "../../core/errors/AppError";

export const createMotorcycleModelSchema = z.object({
  name: z.string().trim().min(1, "Model name is required").max(120),
  brand: z.string().trim().max(80).optional().default(""),
  isActive: z.boolean().optional().default(true),
  sortOrder: z.number().int().min(0).optional().default(0),
});

export const updateMotorcycleModelSchema = z.object({
  name: z.string().trim().min(1, "Model name is required").max(120).optional(),
  oldName: z.string().trim().max(120).optional(),
  brand: z.string().trim().max(80).optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
});

export const toggleVisibilitySchema = z.object({
  name: z.string().trim().min(1, "Model name is required").max(120),
  isActive: z.boolean(),
  brand: z.string().trim().max(80).optional(),
});

export const assignProductsSchema = z.object({
  modelName: z.string().trim().min(1, "Model name is required").max(120),
  addProductIds: z.array(z.string().trim().min(1)).optional().default([]),
  removeProductIds: z.array(z.string().trim().min(1)).optional().default([]),
});

export class MotorcycleModelValidator {
  static async validateCreate(req: NextRequest) {
    const body = await req.json();
    const parsed = createMotorcycleModelSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid motorcycle model payload");
    }
    return parsed.data;
  }

  static async validateUpdate(req: NextRequest) {
    const body = await req.json();
    const parsed = updateMotorcycleModelSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid update payload");
    }
    return parsed.data;
  }

  static async validateToggleVisibility(req: NextRequest) {
    const body = await req.json();
    const parsed = toggleVisibilitySchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid visibility payload");
    }
    return parsed.data;
  }

  static async validateAssignProducts(req: NextRequest) {
    const body = await req.json();
    const parsed = assignProductsSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid product assignment payload");
    }
    return parsed.data;
  }
}

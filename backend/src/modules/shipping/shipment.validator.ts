import { NextRequest } from "next/server";
import { z } from "zod";
import { createShipmentSchema, updateShipmentStatusSchema, getRatesSchema, serviceabilitySchema } from "@store4riders/shared-validation";
import { AppError, ValidationError } from "../../core/errors/AppError";

const cancelShipmentBodySchema = z.object({
  reason: z.string().trim().max(500).optional(),
  forceLocal: z.boolean().optional(),
});

const linkShiprocketBodySchema = z.object({
  orderId: z.string().trim().min(1, "orderId is required").max(120),
  shiprocketOrderId: z.string().trim().max(120).optional(),
  shipmentId: z.string().trim().max(120).optional(),
  awb: z.string().trim().max(120).optional(),
  warehouseId: z.string().trim().max(120).optional(),
});

export class ShipmentValidator {
  static async validateCreate(req: NextRequest) {
    let body;
    try {
      body = await req.json();
    } catch {
      throw new AppError("Invalid JSON", 400);
    }
    const result = createShipmentSchema.safeParse({ body });
    if (!result.success) {
      throw new ValidationError(result.error.errors.map((e: any) => e.message).join(", "));
    }
    return result.data.body;
  }

  static async validateServiceability(req: NextRequest) {
    let body;
    try {
      body = await req.json();
    } catch {
      throw new AppError("Invalid JSON", 400);
    }
    const result = serviceabilitySchema.safeParse({ body });
    if (!result.success) {
      throw new ValidationError(result.error.errors.map((e: any) => e.message).join(", "));
    }
    return result.data.body;
  }

  static async validateGetRates(req: NextRequest) {
    let body;
    try {
      body = await req.json();
    } catch {
      throw new AppError("Invalid JSON", 400);
    }
    const result = getRatesSchema.safeParse({ body });
    if (!result.success) {
      throw new ValidationError(result.error.errors.map((e: any) => e.message).join(", "));
    }
    return result.data.body;
  }

  static async validateStatusUpdate(req: NextRequest, id: string) {
    let body;
    try {
      body = await req.json();
    } catch {
      throw new AppError("Invalid JSON", 400);
    }
    const result = updateShipmentStatusSchema.safeParse({ params: { id }, body });
    if (!result.success) {
      throw new ValidationError(result.error.errors.map((e: any) => e.message).join(", "));
    }
    return { id: result.data.params.id, status: result.data.body.status };
  }

  static async validateCancel(req: NextRequest) {
    const raw = await req.text().catch(() => "");
    let body: any = {};
    if (raw.trim()) {
      try {
        body = JSON.parse(raw);
      } catch {
        throw new AppError("Invalid JSON", 400);
      }
    }
    const result = cancelShipmentBodySchema.safeParse(body || {});
    if (!result.success) {
      throw new ValidationError(result.error.errors.map((e: any) => e.message).join(", "));
    }
    return result.data;
  }

  static async validateLinkShiprocket(req: NextRequest) {
    let body: any;
    try {
      body = await req.json();
    } catch {
      throw new AppError("Invalid JSON", 400);
    }
    const result = linkShiprocketBodySchema.safeParse(body || {});
    if (!result.success) {
      throw new ValidationError(result.error.errors.map((e: any) => e.message).join(", "));
    }
    return result.data;
  }
}

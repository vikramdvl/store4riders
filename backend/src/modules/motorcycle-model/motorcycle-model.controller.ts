import { NextRequest } from "next/server";
import { ApiResponse } from "../../core/response/ApiResponse";
import { MotorcycleModelService } from "./motorcycle-model.service";
import { MotorcycleModelValidator } from "./motorcycle-model.validator";

export class MotorcycleModelController {
  static async getAll(_req: NextRequest) {
    const items = await MotorcycleModelService.listAll();
    return ApiResponse.success(items, "Motorcycle models fetched successfully", 200);
  }

  static async create(req: NextRequest) {
    const body = await MotorcycleModelValidator.validateCreate(req);
    const created = await MotorcycleModelService.create(body);
    return ApiResponse.success(created, "Motorcycle model created successfully", 201);
  }

  static async toggleVisibility(req: NextRequest) {
    const body = await MotorcycleModelValidator.validateToggleVisibility(req);
    const updated = await MotorcycleModelService.toggleVisibility(body);
    return ApiResponse.success(updated, "Motorcycle model visibility updated", 200);
  }

  static async update(req: NextRequest, idOrSlug: string) {
    const body = await MotorcycleModelValidator.validateUpdate(req);
    const result = await MotorcycleModelService.update(decodeURIComponent(idOrSlug), body);
    return ApiResponse.success(result, "Motorcycle model updated successfully", 200);
  }

  static async delete(_req: NextRequest, idOrName: string) {
    const result = await MotorcycleModelService.deleteByNameOrId(idOrName);
    return ApiResponse.success(result, "Motorcycle model deleted successfully", 200);
  }

  static async getProducts(_req: NextRequest, modelName: string) {
    const result = await MotorcycleModelService.getProductsForModel(modelName);
    return ApiResponse.success(result, "Motorcycle model products fetched", 200);
  }

  static async assignProducts(req: NextRequest) {
    const body = await MotorcycleModelValidator.validateAssignProducts(req);
    const result = await MotorcycleModelService.assignProducts(body);
    return ApiResponse.success(result, "Products updated for motorcycle model", 200);
  }
}

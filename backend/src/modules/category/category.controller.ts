import { NextRequest } from "next/server";
import { CategoryService } from "./category.service";
import { CategoryValidator } from "./category.validator";
import { ApiResponse } from "../../core/response/ApiResponse";

/**
 * @class CategoryController
 * @description Minimal HTTP controller for Category operations.
 * Responsibilities:
 * 1. Extract request data via CategoryValidator.
 * 2. Delegate business logic to CategoryService.
 * 3. Return standardized API responses.
 */
export class CategoryController {
  
  static async getTree(req: NextRequest) {
    const refresh = req.nextUrl.searchParams.get("refresh") === "true";
    const mode = req.nextUrl.searchParams.get("mode") || undefined;
    if (refresh) {
      await CategoryService.invalidateCache();
    }
    const tree = await CategoryService.getCategoryTree(mode);
    return ApiResponse.success(tree, "Category tree fetched successfully");
  }

  static async getBySlug(req: NextRequest, slug: string) {
    const category = await CategoryService.getCategoryBySlug(slug);
    if (!category) {
      return ApiResponse.error("Category not found", 404);
    }
    return ApiResponse.success(category, "Category fetched successfully");
  }

  static async create(req: NextRequest) {
    const validatedData = await CategoryValidator.validateCreate(req);
    const category = await CategoryService.createCategory(validatedData);
    return ApiResponse.success(category, "Category created successfully", 201);
  }

  static async update(req: NextRequest, id: string) {
    const validatedData = await CategoryValidator.validateUpdate(req);
    const category = await CategoryService.updateCategory(id, validatedData);
    return ApiResponse.success(category, "Category updated successfully");
  }

  static async delete(req: NextRequest, id: string) {
    const isSoftDelete = req.nextUrl.searchParams.get("soft") === "true";
    if (isSoftDelete) {
      const slug = req.nextUrl.searchParams.get("slug") || undefined;
      const name = req.nextUrl.searchParams.get("name") || undefined;
      await CategoryService.softDeleteTemplateCategory(id, slug, name);
    } else {
      await CategoryService.deleteCategory(id);
    }
    return ApiResponse.success(null, "Category deleted successfully");
  }
}

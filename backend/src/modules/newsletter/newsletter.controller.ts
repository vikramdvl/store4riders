import { NextRequest } from "next/server";
import { NewsletterService } from "./newsletter.service";
import { NewsletterValidator } from "./newsletter.validator";
import { ApiResponse } from "../../core/response/ApiResponse";

export class NewsletterController {
  static async subscribe(req: NextRequest) {
    const body = await req.json();
    const validated = NewsletterValidator.validateSubscribe(body);
    const result = await NewsletterService.subscribe(
      validated.email,
      validated.source,
      validated.name
    );
    return ApiResponse.success(result, result.message, 200);
  }

  static async unsubscribe(req: NextRequest) {
    const body = await req.json();
    const validated = NewsletterValidator.validateUnsubscribe(body);
    const result = await NewsletterService.unsubscribe(validated.email, validated.token);
    return ApiResponse.success(result, result.message, 200);
  }

  static async listSubscribers(req: NextRequest) {
    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "20", 10) || 20));
    const result = await NewsletterService.listSubscribers(page, limit);
    return ApiResponse.paginated(result.subscribers, result.total, result.page, result.limit);
  }

  static async listTemplates() {
    const templates = await NewsletterService.listTemplates();
    return ApiResponse.success(templates, "Newsletter templates fetched", 200);
  }

  static async createTemplate(req: NextRequest) {
    const body = await req.json();
    const validated = NewsletterValidator.validateTemplate(body);
    const created = await NewsletterService.createTemplate(validated);
    return ApiResponse.success(created, "Newsletter template created", 201);
  }

  static async updateTemplate(req: NextRequest, id: string) {
    const body = await req.json();
    const validated = NewsletterValidator.validateTemplate(body);
    const updated = await NewsletterService.updateTemplate(id, validated);
    return ApiResponse.success(updated, "Newsletter template updated", 200);
  }

  static async deleteTemplate(id: string) {
    const result = await NewsletterService.deleteTemplate(id);
    return ApiResponse.success(result, "Newsletter template deleted", 200);
  }

  static async listCampaigns(req: NextRequest) {
    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "20", 10) || 20));
    const result = await NewsletterService.listCampaigns(page, limit);
    return ApiResponse.paginated(result.campaigns, result.total, result.page, result.limit);
  }

  static async sendCampaign(req: NextRequest, adminUserId: string) {
    const body = await req.json();
    const validated = NewsletterValidator.validateSendCampaign(body);
    const result = await NewsletterService.sendCampaign(validated, adminUserId);
    const message =
      "isTest" in result && result.isTest
        ? "Test newsletter email sent successfully"
        : result.status === "scheduled"
          ? "Newsletter campaign scheduled successfully"
          : `Newsletter campaign processed (${result.sentCount} sent, ${result.failedCount} failed)`;
    return ApiResponse.success(result, message, 200);
  }

  static async cancelCampaign(id: string) {
    const result = await NewsletterService.cancelScheduledCampaign(id);
    return ApiResponse.success(result, "Scheduled newsletter campaign cancelled", 200);
  }
}

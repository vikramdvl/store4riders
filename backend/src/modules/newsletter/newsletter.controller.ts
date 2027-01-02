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

  /**
   * Supports both standard JSON POST (website unsubscribe page) and
   * RFC 8058 one-click POST (`List-Unsubscribe=One-Click` in
   * `application/x-www-form-urlencoded`, query params, or empty Content-Type).
   */
  static async unsubscribe(req: NextRequest) {
    const contentType = (req.headers.get("content-type") || "").toLowerCase();
    const { searchParams } = new URL(req.url);
    let payload: Record<string, unknown> = {
      email: searchParams.get("email") || "",
      token: searchParams.get("token") || undefined,
    };

    if (contentType.includes("application/json")) {
      const jsonBody = await req.json().catch(() => ({}));
      if (jsonBody && typeof jsonBody === "object") {
        payload = {
          email: (jsonBody as any).email || payload.email,
          token: (jsonBody as any).token || payload.token,
        };
      }
    } else if (contentType.includes("application/x-www-form-urlencoded")) {
      const rawText = await req.text().catch(() => "");
      const formParams = new URLSearchParams(rawText);
      payload = {
        email: payload.email || formParams.get("email") || "",
        token: payload.token || formParams.get("token") || undefined,
      };
    }

    const validated = NewsletterValidator.validateUnsubscribe(payload);
    const result = await NewsletterService.unsubscribe(validated.email, validated.token);
    return ApiResponse.success(result, result.message, 200);
  }

  static async listSubscribers(req: NextRequest) {
    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "20", 10) || 20));
    const groupId = searchParams.get("groupId")?.trim() || undefined;
    const source = searchParams.get("source")?.trim() || undefined;
    const search = searchParams.get("search")?.trim() || undefined;
    const result = await NewsletterService.listSubscribers(page, limit, { groupId, source, search });
    return ApiResponse.paginated(result.subscribers, result.total, result.page, result.limit);
  }

  static async getQueueStatus() {
    const status = await NewsletterService.getQueueStatus();
    return ApiResponse.success(status, "Newsletter queue status fetched", 200);
  }

  // --- Groups ---
  static async listGroups() {
    const groups = await NewsletterService.listGroups();
    return ApiResponse.success(groups, "Subscriber groups fetched", 200);
  }

  static async createGroup(req: NextRequest) {
    const body = await req.json();
    const validated = NewsletterValidator.validateGroup(body);
    const created = await NewsletterService.createGroup(validated);
    return ApiResponse.success(created, "Subscriber group created", 201);
  }

  static async updateGroup(req: NextRequest, id: string) {
    const body = await req.json();
    const validated = NewsletterValidator.validateGroup(body);
    const updated = await NewsletterService.updateGroup(id, validated);
    return ApiResponse.success(updated, "Subscriber group updated", 200);
  }

  static async deleteGroup(id: string) {
    const result = await NewsletterService.deleteGroup(id);
    return ApiResponse.success(result, "Subscriber group deleted", 200);
  }

  static async addGroupMembers(req: NextRequest, id: string) {
    const body = await req.json();
    const validated = NewsletterValidator.validateGroupMembers(body);
    const result = await NewsletterService.addGroupMembers(id, validated);
    return ApiResponse.success(
      result,
      `Added ${result.added} member(s)${result.created > 0 ? ` (${result.created} new subscriber(s) created)` : ""}`,
      200
    );
  }

  static async removeGroupMembers(req: NextRequest, id: string) {
    const body = await req.json();
    const validated = NewsletterValidator.validateGroupMembers(body);
    const result = await NewsletterService.removeGroupMembers(id, validated);
    return ApiResponse.success(result, `Removed ${result.removed} member(s)`, 200);
  }

  // --- Audience Preview & Segment Options ---
  static async getSegmentOptions() {
    const options = await NewsletterService.getSegmentOptions();
    return ApiResponse.success(options, "Segment options fetched", 200);
  }

  static async previewAudience(req: NextRequest) {
    const body = await req.json();
    const validated = NewsletterValidator.validateAudiencePreview(body);
    const preview = await NewsletterService.previewAudience(validated);
    return ApiResponse.success(preview, "Audience preview computed", 200);
  }

  // --- Templates ---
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

  // --- Campaigns ---
  static async listCampaigns(req: NextRequest) {
    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "20", 10) || 20));
    const result = await NewsletterService.listCampaigns(page, limit);
    return ApiResponse.paginated(result.campaigns, result.total, result.page, result.limit);
  }

  static async getCampaignDetails(id: string) {
    const result = await NewsletterService.getCampaignDetails(id);
    return ApiResponse.success(result, "Newsletter campaign details fetched", 200);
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
          : result.status === "queued"
            ? `Newsletter campaign queued for staggered delivery (${result.recipientCount} recipients)`
            : `Newsletter campaign started (${result.recipientCount} recipients in batches of ${result.batchSize || 500})`;
    return ApiResponse.success(result, message, 200);
  }

  static async pauseCampaign(id: string) {
    const result = await NewsletterService.pauseCampaign(id);
    return ApiResponse.success(result, "Newsletter campaign paused", 200);
  }

  static async resumeCampaign(id: string) {
    const result = await NewsletterService.resumeCampaign(id);
    return ApiResponse.success(result, "Newsletter campaign resumed", 200);
  }

  static async cancelCampaign(id: string) {
    const result = await NewsletterService.cancelScheduledCampaign(id);
    return ApiResponse.success(result, "Newsletter campaign cancelled", 200);
  }

  static async retryFailedCampaign(id: string) {
    const result = await NewsletterService.retryFailedCampaign(id);
    return ApiResponse.success(
      result,
      `Requeued ${result.requeuedCount} failed recipient(s) for retry`,
      200
    );
  }
}

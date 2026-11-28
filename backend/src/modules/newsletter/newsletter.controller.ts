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
    const result = await NewsletterService.unsubscribe(validated.email);
    return ApiResponse.success(result, result.message, 200);
  }

  static async listSubscribers(req: NextRequest) {
    const { searchParams } = new URL(req.url);
    const page = parseInt(searchParams.get("page") || "1", 10);
    const limit = parseInt(searchParams.get("limit") || "20", 10);
    const result = await NewsletterService.listSubscribers(page, limit);
    return ApiResponse.paginated(result.subscribers, result.total, result.page, result.limit);
  }
}

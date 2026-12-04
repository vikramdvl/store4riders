import { ValidationError } from "../../core/errors/AppError";
import {
  subscribeNewsletterSchema,
  unsubscribeNewsletterSchema,
  newsletterTemplateSchema,
  sendNewsletterCampaignSchema,
} from "@store4riders/shared-validation";

export class NewsletterValidator {
  static validateSubscribe(data: unknown) {
    const res = subscribeNewsletterSchema.safeParse(data);
    if (!res.success) {
      throw new ValidationError(res.error.errors[0]?.message || "Invalid subscription data");
    }
    return res.data;
  }

  static validateUnsubscribe(data: unknown) {
    const res = unsubscribeNewsletterSchema.safeParse(data);
    if (!res.success) {
      throw new ValidationError(res.error.errors[0]?.message || "Invalid unsubscription data");
    }
    return res.data;
  }

  static validateTemplate(data: unknown) {
    const res = newsletterTemplateSchema.safeParse(data);
    if (!res.success) {
      throw new ValidationError(res.error.errors[0]?.message || "Invalid newsletter template data");
    }
    return res.data;
  }

  static validateSendCampaign(data: unknown) {
    const res = sendNewsletterCampaignSchema.safeParse(data);
    if (!res.success) {
      throw new ValidationError(res.error.errors[0]?.message || "Invalid newsletter campaign data");
    }
    return res.data;
  }
}

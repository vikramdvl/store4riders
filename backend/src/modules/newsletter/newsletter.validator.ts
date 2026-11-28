import { z } from "zod";
import { ValidationError } from "../../core/errors/AppError";

const subscribeSchema = z.object({
  email: z.string().email("Please provide a valid email address").max(150),
  name: z.string().max(100).optional(),
  source: z.string().max(50).optional().default("footer"),
});

const unsubscribeSchema = z.object({
  email: z.string().email("Please provide a valid email address").max(150),
});

export class NewsletterValidator {
  static validateSubscribe(data: unknown) {
    const res = subscribeSchema.safeParse(data);
    if (!res.success) {
      throw new ValidationError(res.error.errors[0]?.message || "Invalid subscription data");
    }
    return res.data;
  }

  static validateUnsubscribe(data: unknown) {
    const res = unsubscribeSchema.safeParse(data);
    if (!res.success) {
      throw new ValidationError(res.error.errors[0]?.message || "Invalid unsubscription data");
    }
    return res.data;
  }
}

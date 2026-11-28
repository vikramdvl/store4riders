import { NewsletterRepository } from "./newsletter.repository";
import { ValidationError } from "../../core/errors/AppError";
import { addEmailJob } from "../../core/queue/email.queue";
import { renderNewsletterWelcomeEmail } from "../../core/email/emailTemplates";
import { logger } from "../../core/utils/logger";

export class NewsletterService {
  static async subscribe(email: string, source: string = "footer", name?: string) {
    const trimmed = (email || "").trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!trimmed || !emailRegex.test(trimmed)) {
      throw new ValidationError("Please provide a valid email address.");
    }

    const { subscriber, isNew } = await NewsletterRepository.upsertSubscriber(
      trimmed,
      source,
      name
    );

    // Send Welcome Email if this is a newly subscribed user
    if (isNew) {
      try {
        const welcomeSubject = "Welcome to the Store4Riders Crew! 🏍️ VIP Updates & Gear Drops";
        const welcomeHtml = renderNewsletterWelcomeEmail(trimmed);
        await addEmailJob(trimmed, welcomeSubject, welcomeHtml);
        logger.info(`[NewsletterService] Welcome email enqueued for new subscriber: ${trimmed}`);
      } catch (err) {
        logger.warn(`[NewsletterService] Could not enqueue welcome email for ${trimmed}:`, err);
      }
    }

    return {
      email: subscriber.email,
      isActive: subscriber.isActive,
      message: isNew
        ? "Thank you for subscribing! Check your inbox for your welcome email."
        : "You are already subscribed to Store4Riders updates!",
    };
  }

  static async unsubscribe(email: string) {
    const trimmed = (email || "").trim().toLowerCase();
    if (!trimmed) {
      throw new ValidationError("Email address is required to unsubscribe.");
    }

    const updated = await NewsletterRepository.unsubscribe(trimmed);
    return {
      email: trimmed,
      unsubscribed: Boolean(updated),
      message: "You have been successfully unsubscribed from Store4Riders updates.",
    };
  }

  static async listSubscribers(page: number = 1, limit: number = 20) {
    return NewsletterRepository.getSubscribers(page, limit);
  }
}

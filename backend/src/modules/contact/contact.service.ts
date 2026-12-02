import crypto from "crypto";
import { ContactRepository } from "./contact.repository";
import {
  CreateContactIssueInput,
  UpdateContactIssueStatusInput,
} from "@store4riders/shared-validation";
import { ContactIssueStatus, IContactIssue } from "@store4riders/shared-types";
import { NotFoundError, ValidationError } from "../../core/errors/AppError";
import { logger } from "../../core/utils/logger";
import { addEmailJob } from "../../core/queue/email.queue";
import { SettingRepository } from "../settings/setting.repository";
import { OrderModel } from "../order/order.model";
import { setCacheIfAbsent } from "../../core/cache/redis";

const CAPTCHA_TTL_MS = 5 * 60 * 1000;

export class ContactService {
  private static getCaptchaSecret(): string {
    const secret = process.env.CONTACT_CAPTCHA_SECRET || process.env.JWT_SECRET;
    if (!secret) {
      throw new ValidationError("Security check configuration is missing");
    }
    return secret;
  }

  private static signCaptchaPayload(payloadB64: string): string {
    return crypto
      .createHmac("sha256", this.getCaptchaSecret())
      .update(payloadB64)
      .digest("base64url");
  }

  private static hashCaptchaAnswer(nonce: string, answer: string): string {
    return crypto
      .createHmac("sha256", this.getCaptchaSecret())
      .update(`${nonce}:${answer}`)
      .digest("hex");
  }

  static generateCaptchaChallenge(): { question: string; captchaToken: string } {
    const a = crypto.randomInt(1, 10);
    const b = crypto.randomInt(0, 10);
    const useSubtraction = crypto.randomInt(0, 2) === 1 && a >= b;
    const op = useSubtraction ? "-" : "+";
    const answer = String(useSubtraction ? a - b : a + b);
    const nonce = crypto.randomUUID();
    const exp = Date.now() + CAPTCHA_TTL_MS;

    const payload = {
      nonce,
      answerHash: this.hashCaptchaAnswer(nonce, answer),
      exp,
    };
    const payloadB64 = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const sig = this.signCaptchaPayload(payloadB64);

    return {
      question: `${a} ${op} ${b} = ?`,
      captchaToken: `${payloadB64}.${sig}`,
    };
  }

  static async verifyCaptchaChallenge(captchaToken: string, captchaAnswer: string): Promise<void> {
    const parts = (captchaToken || "").split(".");
    if (parts.length !== 2) {
      throw new ValidationError("Invalid security check token. Please refresh and try again.");
    }

    const [payloadB64, providedSig] = parts;
    const expectedSig = this.signCaptchaPayload(payloadB64);

    const sigBufA = Buffer.from(providedSig);
    const sigBufB = Buffer.from(expectedSig);
    if (sigBufA.length !== sigBufB.length || !crypto.timingSafeEqual(sigBufA, sigBufB)) {
      throw new ValidationError("Invalid security check token. Please refresh and try again.");
    }

    let payload: { nonce?: string; answerHash?: string; exp?: number };
    try {
      payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    } catch {
      throw new ValidationError("Invalid security check token. Please refresh and try again.");
    }

    if (!payload.nonce || !payload.answerHash || !payload.exp || Date.now() > payload.exp) {
      throw new ValidationError("Security check expired. Please refresh and try again.");
    }

    const cleanAnswer = (captchaAnswer || "").trim();
    const expectedHash = this.hashCaptchaAnswer(payload.nonce, cleanAnswer);
    const hashBufA = Buffer.from(expectedHash, "hex");
    const hashBufB = Buffer.from(payload.answerHash, "hex");

    if (hashBufA.length !== hashBufB.length || !crypto.timingSafeEqual(hashBufA, hashBufB)) {
      throw new ValidationError("Incorrect security answer. Please try again.");
    }

    // One-time use enforcement (prevents token replay attacks)
    const remainingTtlSeconds = Math.max(1, Math.ceil((payload.exp - Date.now()) / 1000));
    const acquired = await setCacheIfAbsent(`contact_captcha_used:${payload.nonce}`, true, remainingTtlSeconds);
    if (!acquired) {
      throw new ValidationError("Security check already used. Please refresh and try again.");
    }
  }

  private static generateTicketId(): string {
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const randomHex = crypto.randomBytes(3).toString("hex").toUpperCase();
    return `TKT-${dateStr}-${randomHex}`;
  }

  static async submitIssue(
    input: CreateContactIssueInput,
    userContext?: { userId?: string }
  ): Promise<IContactIssue> {
    const ticketId = this.generateTicketId();

    let orderId: string | undefined = undefined;
    let cleanOrderNum = input.orderNumber?.trim();

    if (cleanOrderNum) {
      cleanOrderNum = cleanOrderNum.replace(/^#/, "");
      try {
        const order: any = await OrderModel.findOne({
          $or: [
            { orderNumber: { $regex: `^${cleanOrderNum}$`, $options: "i" } },
            { _id: cleanOrderNum.match(/^[0-9a-fA-F]{24}$/) ? cleanOrderNum : undefined },
          ].filter(Boolean) as any,
        })
          .select("_id")
          .lean()
          .exec();

        if (order) {
          orderId = String(order._id);
        }
      } catch (err) {
        logger.warn(`Could not link order ${cleanOrderNum} to ticket:`, err);
      }
    }

    const newIssue = await ContactRepository.create({
      ticketId,
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone?.trim(),
      orderNumber: cleanOrderNum,
      orderId,
      userId: userContext?.userId,
      category: input.category,
      subject: input.subject.trim(),
      message: input.message.trim(),
      status: "open",
      priority: input.category === "payment_issue" || input.category === "return_exchange" ? "high" : "medium",
      notes: [],
    });

    // Notify customer asynchronously via email
    try {
      const emailHtml = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #eaeaea; border-radius: 8px;">
          <h2 style="color: #AB1509; margin-top: 0;">Store4Riders Support Request Received</h2>
          <p>Hi <strong>${input.name}</strong>,</p>
          <p>Thank you for reaching out to Store4Riders Customer Care. We have logged your request with reference:</p>
          <div style="background-color: #f7f7f7; padding: 12px 16px; border-left: 4px solid #AB1509; margin: 16px 0;">
            <p style="margin: 0; font-size: 16px; font-weight: bold;">Ticket ID: ${ticketId}</p>
            <p style="margin: 4px 0 0 0; color: #555;">Subject: ${input.subject}</p>
            ${cleanOrderNum ? `<p style="margin: 4px 0 0 0; color: #555;">Related Order: #${cleanOrderNum}</p>` : ""}
          </div>
          <p>Our customer care representatives are reviewing your issue and will get back to you shortly via phone or email.</p>
          <p style="color: #888; font-size: 12px; margin-top: 30px;">This is an automated confirmation from Store4Riders Support.</p>
        </div>
      `;
      await addEmailJob(input.email.trim(), `Support Request Received: ${ticketId}`, emailHtml);

      // Also notify staff
      const settings = await SettingRepository.getSettings();
      const supportEmail = settings?.supportEmail || "contact@store4riders.com";
      const staffHtml = `
        <div style="font-family: Arial, sans-serif; padding: 15px;">
          <h3>New Customer Inquiry (${ticketId})</h3>
          <p><strong>Customer:</strong> ${input.name} (${input.email}, ${input.phone || "No phone"})</p>
          <p><strong>Category:</strong> ${input.category}</p>
          <p><strong>Subject:</strong> ${input.subject}</p>
          ${cleanOrderNum ? `<p><strong>Order #:</strong> ${cleanOrderNum}</p>` : ""}
          <p><strong>Message:</strong></p>
          <blockquote style="background: #f4f4f4; padding: 10px; border-left: 3px solid #ccc;">${input.message}</blockquote>
        </div>
      `;
      await addEmailJob(supportEmail, `[New Ticket] ${ticketId} - ${input.subject}`, staffHtml);
    } catch (emailErr) {
      logger.error("Failed to queue contact notification email", emailErr);
    }

    return {
      ...newIssue,
      id: String((newIssue as any)._id || newIssue.id),
    } as unknown as IContactIssue;
  }

  static async getAllIssues(query: any, page: number = 1, limit: number = 20) {
    const dbQuery: any = {};

    if (query.status && query.status !== "all") {
      dbQuery.status = query.status;
    }

    if (query.category && query.category !== "all") {
      dbQuery.category = query.category;
    }

    if (query.search && query.search.trim()) {
      const search = query.search.trim();
      const escaped = search.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
      const digits = search.replace(/[^0-9]/g, "");

      const orConditions: any[] = [
        { ticketId: { $regex: escaped, $options: "i" } },
        { name: { $regex: escaped, $options: "i" } },
        { email: { $regex: escaped, $options: "i" } },
        { orderNumber: { $regex: escaped, $options: "i" } },
        { subject: { $regex: escaped, $options: "i" } },
        { message: { $regex: escaped, $options: "i" } },
      ];

      if (digits.length >= 4) {
        orConditions.push({ phone: { $regex: digits, $options: "i" } });
      }

      dbQuery.$or = orConditions;
    }

    return await ContactRepository.findPaginated(dbQuery, page, limit);
  }

  static async getIssueById(id: string) {
    const issue: any = await ContactRepository.findById(id);
    if (!issue) {
      throw new NotFoundError("Contact inquiry not found");
    }
    return {
      ...issue,
      id: String(issue._id || issue.id),
    };
  }

  static async updateStatus(
    id: string,
    input: UpdateContactIssueStatusInput,
    author: string = "Staff"
  ) {
    const updated = await ContactRepository.updateStatus(
      id,
      input.status as ContactIssueStatus,
      input.note,
      author
    );
    if (!updated) {
      throw new NotFoundError("Contact inquiry not found");
    }
    return updated;
  }

  static async addNote(id: string, text: string, author: string = "Staff") {
    if (!text || !text.trim()) {
      throw new ValidationError("Note text is required");
    }
    const updated = await ContactRepository.addNote(id, text.trim(), author);
    if (!updated) {
      throw new NotFoundError("Contact inquiry not found");
    }
    return updated;
  }

  static async getStats() {
    return await ContactRepository.getStats();
  }
}

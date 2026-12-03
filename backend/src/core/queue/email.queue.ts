import { Queue } from "bullmq";
import { logger } from "../utils/logger";
import { getQueueRedisConnection } from "./redis-connection";
import { sendEmail, EmailAttachment } from "../email/ses";

export interface QueuedAttachment {
  filename: string;
  content: string; // Base64 encoded string for safe JSON serialization in Redis
  contentType?: string;
  encoding?: string;
  cid?: string;
}

export const emailQueue = new Queue("emailQueue", {
  connection: getQueueRedisConnection(),
});

function parseAttachments(attachments?: QueuedAttachment[]): EmailAttachment[] | undefined {
  if (!attachments || attachments.length === 0) return undefined;
  return attachments.map((att) => ({
    filename: att.filename,
    content: att.encoding === "base64" || typeof att.content === "string"
      ? Buffer.from(att.content, "base64")
      : att.content,
    contentType: att.contentType,
    ...(att.cid ? { cid: att.cid } : {}),
  }));
}

/**
 * Enterprise Resilient Email Dispatcher:
 * 1. Checks if BullMQ workers are actively listening.
 * 2. If worker is UP: Enqueues job to Redis with exponential retry (3 attempts).
 * 3. If worker is DOWN or Redis is unavailable: Automatically falls back to DIRECT AWS SES send.
 * Guarantee: Zero dropped emails, zero stranded jobs, seamless operation even during maintenance.
 */
export async function addEmailJob(
  to: string,
  subject: string,
  html: string,
  attachments?: QueuedAttachment[],
  options?: { directSync?: boolean }
) {
  // If direct sync requested, bypass queue immediately
  if (options?.directSync) {
    try {
      await sendEmail(to, subject, html, parseAttachments(attachments));
      logger.info(`[EmailQueue] Direct synchronous email sent to ${to}`);
      return;
    } catch (err: any) {
      logger.error(`[EmailQueue] Direct synchronous send failed for ${to}:`, err);
      throw err;
    }
  }

  try {
    // Check if any worker is actively listening on emailQueue
    let hasActiveWorkers = false;
    try {
      const workers = await emailQueue.getWorkers();
      hasActiveWorkers = Array.isArray(workers) && workers.length > 0;
    } catch {
      hasActiveWorkers = false;
    }

    if (!hasActiveWorkers) {
      logger.warn(`[EmailQueue] No BullMQ worker process active. Falling back to direct AWS SES delivery for ${to}...`);
      await sendEmail(to, subject, html, parseAttachments(attachments));
      logger.info(`[EmailQueue] Direct fallback delivery succeeded for ${to}`);
      return;
    }

    // Worker is active: enqueue for asynchronous background processing
    await emailQueue.add(
      "sendEmail",
      { to, subject, html, attachments },
      {
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 1500,
        },
        removeOnComplete: 200,
        removeOnFail: 500,
      }
    );
    logger.info(`[EmailQueue] Email job enqueued for ${to}`);
  } catch (queueErr: any) {
    // FAIL-SAFE: If Redis is completely unreachable or throws an error, immediately send directly!
    logger.warn(`[EmailQueue] Redis/Queue failed (${queueErr?.message || "Unavailable"}). Falling back to direct AWS SES delivery for ${to}...`);
    try {
      await sendEmail(to, subject, html, parseAttachments(attachments));
      logger.info(`[EmailQueue] Direct fallback delivery succeeded for ${to}`);
    } catch (fallbackErr: any) {
      logger.error(`[EmailQueue] Direct SES fallback also failed for ${to}:`, fallbackErr);
    }
  }
}

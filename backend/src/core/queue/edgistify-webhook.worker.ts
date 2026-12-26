import { Worker, Job } from "bullmq";
import { createWorkerRedisConnection } from "./redis-connection";
import { EdgistifyService } from "../fulfillment/edgistify.service";
import { logger } from "../utils/logger";
import { connectToDatabase } from "../database/connection";
import type { EdgistifyWebhookRetryJob } from "./edgistify-webhook.queue";

export const edgistifyWebhookWorker = new Worker(
  "edgistifyWebhookQueue",
  async (job: Job<EdgistifyWebhookRetryJob>) => {
    await connectToDatabase();
    if (job.data.action === "create") {
      const outcome = await EdgistifyService.pushOrder(job.data.orderId, { trigger: "retry" });
      if (!outcome.ok && !outcome.skipped && outcome.retryable) {
        throw new Error(`Retryable Edgistify sync failure for order ${job.data.orderId}: ${outcome.message}`);
      }
      if (!outcome.ok && !outcome.skipped && !outcome.retryable) {
        logger.warn("[EdgistifyWebhookWorker] Non-retryable Edgistify rejection; stopping retries", {
          orderId: job.data.orderId,
          status: outcome.status,
          message: outcome.message,
        });
      }
    }
  },
  {
    connection: createWorkerRedisConnection("edgistifyWebhookWorker"),
    concurrency: 5,
  }
);

edgistifyWebhookWorker.on("completed", (job: Job) => {
  logger.info(`[EdgistifyWebhookWorker] Job ${job.id} completed successfully`);
});

edgistifyWebhookWorker.on("failed", (job: Job | undefined, err: Error) => {
  logger.error(`[EdgistifyWebhookWorker] Job ${job?.id} failed: ${err.message}`);
});

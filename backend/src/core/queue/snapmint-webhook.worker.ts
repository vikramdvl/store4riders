import { Worker, Job } from "bullmq";
import { createWorkerRedisConnection } from "./redis-connection";
import { SnapmintWebhookService } from "../payments/SnapmintWebhookService";
import { logger } from "../utils/logger";
import { connectToDatabase } from "../database/connection";
import type { SnapmintWebhookRetryJob } from "./snapmint-webhook.queue";

export const snapmintWebhookWorker = new Worker(
  "snapmintWebhookQueue",
  async (job: Job<SnapmintWebhookRetryJob>) => {
    await connectToDatabase();
    await SnapmintWebhookService.deliverQueuedWebhook(job.data);
  },
  {
    connection: createWorkerRedisConnection("snapmintWebhookWorker"),
    concurrency: 5,
  }
);

snapmintWebhookWorker.on("completed", (job: Job) => {
  logger.info(`[SnapmintWebhookWorker] Job ${job.id} completed successfully`);
});

snapmintWebhookWorker.on("failed", (job: Job | undefined, err: Error) => {
  logger.error(`[SnapmintWebhookWorker] Job ${job?.id} failed: ${err.message}`);
});

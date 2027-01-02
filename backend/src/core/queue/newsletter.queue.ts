import { Queue } from "bullmq";
import { logger } from "../utils/logger";
import { getQueueRedisConnection } from "./redis-connection";
import type { INewsletterQueueStatus } from "@store4riders/shared-types";

export interface NewsletterJobData {
  campaignId: string;
  recipientId: string;
  email: string;
  unsubscribeToken?: string;
  claimSeq?: number;
}

/**
 * Dedicated BullMQ queue strictly for bulk newsletter campaigns.
 * Isolated from `emailQueue` so OTPs, order confirmations, invoices,
 * and shipping notifications are NEVER delayed by large marketing broadcasts.
 */
export const newsletterQueue = new Queue<NewsletterJobData>("newsletterQueue", {
  connection: getQueueRedisConnection(),
});

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export function getNewsletterWorkerLimits() {
  return {
    concurrency: Math.max(
      1,
      Math.min(10, parseInt(process.env.NEWSLETTER_WORKER_CONCURRENCY || "2", 10) || 2)
    ),
    maxPerSec: Math.max(
      1,
      Math.min(20, parseInt(process.env.NEWSLETTER_MAX_PER_SEC || "4", 10) || 4)
    ),
  };
}

export async function getNewsletterQueueStatus(): Promise<INewsletterQueueStatus> {
  const { maxPerSec, concurrency } = getNewsletterWorkerLimits();
  try {
    const client = await withTimeout(newsletterQueue.client, 1500, "newsletterQueue.client");
    const redisReady = Boolean(client && client.status === "ready");
    if (!redisReady) {
      return {
        redisReady: false,
        workerOnline: false,
        activeWorkers: 0,
        waiting: 0,
        active: 0,
        failed: 0,
        delayed: 0,
        maxPerSec,
        concurrency,
      };
    }

    const [workers, counts] = await Promise.all([
      withTimeout(newsletterQueue.getWorkers(), 1500, "newsletterQueue.getWorkers").catch(() => []),
      withTimeout(
        newsletterQueue.getJobCounts("waiting", "active", "failed", "delayed"),
        1500,
        "newsletterQueue.getJobCounts"
      ).catch(() => ({ waiting: 0, active: 0, failed: 0, delayed: 0 })),
    ]);

    const activeWorkers = Array.isArray(workers) ? workers.length : 0;
    return {
      redisReady: true,
      workerOnline: activeWorkers > 0,
      activeWorkers,
      waiting: counts.waiting || 0,
      active: counts.active || 0,
      failed: counts.failed || 0,
      delayed: counts.delayed || 0,
      maxPerSec,
      concurrency,
    };
  } catch (err: any) {
    logger.warn(`[NewsletterQueue] Failed to read queue status: ${err?.message || err}`);
    return {
      redisReady: false,
      workerOnline: false,
      activeWorkers: 0,
      waiting: 0,
      active: 0,
      failed: 0,
      delayed: 0,
      maxPerSec,
      concurrency,
    };
  }
}

/**
 * Enqueues a single staggered batch of newsletter jobs onto `newsletterQueue`.
 * NEVER falls back to synchronous direct AWS SES calls inside HTTP requests.
 * Uses deterministic `jobId` per `(campaignId, recipientId)` for strict idempotency.
 */
export async function addNewsletterBatchJobs(
  jobs: NewsletterJobData[]
): Promise<{ queued: number; unavailable: boolean; reason?: string }> {
  if (jobs.length === 0) {
    return { queued: 0, unavailable: false };
  }

  try {
    const client = await withTimeout(newsletterQueue.client, 1500, "newsletterQueue.client");
    if (!client || client.status !== "ready") {
      return {
        queued: 0,
        unavailable: true,
        reason: `Redis not ready (status: ${client?.status || "unknown"})`,
      };
    }

    const workers = await withTimeout(newsletterQueue.getWorkers(), 1500, "newsletterQueue.getWorkers").catch(() => []);
    if (!Array.isArray(workers) || workers.length === 0) {
      return {
        queued: 0,
        unavailable: true,
        reason: "No active newsletter worker process listening on newsletterQueue",
      };
    }

    const bulkPayload = jobs.map((data) => ({
      name: "sendNewsletterEmail",
      data,
      opts: {
        // Including claimSeq prevents BullMQ from silently dropping Pause->Resume or Retry Failed jobs
        // whose previous jobId still sits in Redis completed/failed history.
        jobId: `nl-${data.campaignId}-${data.recipientId}-c${data.claimSeq ?? 0}`,
        attempts: 3,
        backoff: {
          type: "exponential" as const,
          delay: 5000,
        },
        removeOnComplete: 500,
        removeOnFail: 1000,
      },
    }));

    // BullMQ addBulk pipelines all jobs in a single Redis round-trip instead of N sequential calls
    await withTimeout(newsletterQueue.addBulk(bulkPayload), 5000, "newsletterQueue.addBulk");
    return { queued: jobs.length, unavailable: false };
  } catch (err: any) {
    logger.warn(`[NewsletterQueue] Failed to enqueue batch of ${jobs.length}: ${err?.message || err}`);
    return {
      queued: 0,
      unavailable: true,
      reason: err?.message || "Queue unavailable",
    };
  }
}

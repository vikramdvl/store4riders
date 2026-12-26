import { Queue } from "bullmq";
import { logger } from "../utils/logger";
import { getQueueRedisConnection } from "./redis-connection";

export interface EdgistifyWebhookRetryJob {
  orderId: string;
  action: "create";
}

let edgistifyQueueInstance: Queue | null = null;

export function getEdgistifyWebhookQueue(): Queue {
  if (!edgistifyQueueInstance) {
    edgistifyQueueInstance = new Queue("edgistifyWebhookQueue", {
      connection: getQueueRedisConnection(),
    });
  }
  return edgistifyQueueInstance;
}

/**
 * Enqueues a transiently failed outbound Edgistify order creation for exponential-backoff retry.
 * Gracefully no-ops if Redis or BullMQ workers are unavailable (order stays marked `failed` for manual/cron retry).
 */
export async function enqueueEdgistifyRetry(
  jobData: EdgistifyWebhookRetryJob
): Promise<{ queued: boolean; reason?: string }> {
  try {
    const queue = getEdgistifyWebhookQueue();
    let hasActiveWorkers = false;
    try {
      const workers = await queue.getWorkers();
      hasActiveWorkers = Array.isArray(workers) && workers.length > 0;
    } catch {
      hasActiveWorkers = false;
    }

    if (!hasActiveWorkers) {
      logger.warn("[EdgistifyWebhookQueue] No active BullMQ worker; skipping retry enqueue", {
        orderId: jobData.orderId,
        action: jobData.action,
      });
      return { queued: false, reason: "NO_ACTIVE_WORKER" };
    }

    await queue.add("sync-edgistify-order", jobData, {
      jobId: `edgistify-${jobData.action}-${jobData.orderId}`,
      attempts: 5,
      backoff: {
        type: "exponential",
        delay: 30_000, // 30s -> 60s -> 120s -> 240s -> 480s
      },
      removeOnComplete: 100,
      removeOnFail: 200,
    });

    logger.info("[EdgistifyWebhookQueue] Enqueued retry job", {
      orderId: jobData.orderId,
      action: jobData.action,
    });
    return { queued: true };
  } catch (err: any) {
    logger.warn("[EdgistifyWebhookQueue] Failed to enqueue retry job", {
      orderId: jobData.orderId,
      error: err?.message || String(err),
    });
    return { queued: false, reason: err?.message || "QUEUE_ERROR" };
  }
}

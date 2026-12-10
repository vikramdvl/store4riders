import { Queue } from "bullmq";
import { logger } from "../utils/logger";
import { getQueueRedisConnection } from "./redis-connection";

export interface SnapmintWebhookRetryJob {
  url: string;
  payload: Record<string, any>;
  context: string;
  shipmentId?: string;
  isFinal?: boolean;
}

let snapmintQueueInstance: Queue | null = null;

function getSnapmintWebhookQueue(): Queue {
  if (!snapmintQueueInstance) {
    snapmintQueueInstance = new Queue("snapmintWebhookQueue", {
      connection: getQueueRedisConnection(),
    });
  }
  return snapmintQueueInstance;
}

/**
 * Enqueues a failed outbound Snapmint webhook for exponential-backoff retry.
 * Gracefully no-ops if Redis or BullMQ workers are unavailable.
 */
export async function enqueueSnapmintWebhookRetry(
  jobData: SnapmintWebhookRetryJob
): Promise<{ queued: boolean; reason?: string }> {
  try {
    const queue = getSnapmintWebhookQueue();
    let hasActiveWorkers = false;
    try {
      const workers = await queue.getWorkers();
      hasActiveWorkers = Array.isArray(workers) && workers.length > 0;
    } catch {
      hasActiveWorkers = false;
    }

    if (!hasActiveWorkers) {
      logger.warn("[SnapmintWebhookQueue] No active BullMQ worker; skipping retry enqueue", {
        context: jobData.context,
        orderId: jobData.payload?.order_id,
      });
      return { queued: false, reason: "NO_ACTIVE_WORKER" };
    }

    await queue.add("deliver-snapmint-webhook", jobData, {
      attempts: 5,
      backoff: {
        type: "exponential",
        delay: 30000, // 30s -> 60s -> 120s -> 240s -> 480s
      },
      removeOnComplete: 100,
      removeOnFail: 200,
    });

    logger.info("[SnapmintWebhookQueue] Enqueued retry job", {
      context: jobData.context,
      orderId: jobData.payload?.order_id,
    });
    return { queued: true };
  } catch (err: any) {
    logger.warn("[SnapmintWebhookQueue] Failed to enqueue retry job", {
      error: err?.message,
      context: jobData.context,
    });
    return { queued: false, reason: err?.message || "QUEUE_ERROR" };
  }
}

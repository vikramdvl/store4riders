import "dotenv/config";
import { emailWorker } from "./core/queue/email.worker";
import { newsletterWorker } from "./core/queue/newsletter.worker";
import { migrationWorker } from "./core/queue/migration.worker";
import { snapmintWebhookWorker } from "./core/queue/snapmint-webhook.worker";
import { edgistifyWebhookWorker } from "./core/queue/edgistify-webhook.worker";
import { connectToDatabase } from "./core/database/connection";
import { NewsletterService } from "./modules/newsletter/newsletter.service";
import { ProductService } from "./modules/product/product.service";
import { startCacheWarmer, stopCacheWarmer } from "./core/cache/cacheWarmer";
import { logger } from "./core/utils/logger";

logger.info("Store4Riders BullMQ Workers starting...");
logger.info("Listening on queues: [emailQueue, newsletterQueue, migrationQueue, snapmintWebhookQueue, edgistifyWebhookQueue]");

// Poll due scheduled newsletter campaigns & next staggered batches every 60 seconds (with overlap guard)
let isNewsletterTickRunning = false;
const newsletterScheduleTimer = setInterval(async () => {
  if (isNewsletterTickRunning) {
    logger.warn("[Worker] Skipping scheduled newsletter tick because previous tick is still running");
    return;
  }
  isNewsletterTickRunning = true;
  try {
    await connectToDatabase();
    await NewsletterService.processScheduledCampaigns();
  } catch (err: any) {
    logger.warn("[Worker] Scheduled newsletter check failed:", err?.message || err);
  } finally {
    isNewsletterTickRunning = false;
  }
}, 60_000);

// Pre-scrape published product URLs into Meta's Open Graph cache (25/hour, single PM2 worker instance)
const metaScrapeEnabled =
  process.env.NODE_ENV === "production" || process.env.ENABLE_META_SCRAPE_WORKER === "true";
let isMetaScrapeTickRunning = false;
const runMetaScrapeTick = async () => {
  if (isMetaScrapeTickRunning) {
    logger.warn("[Worker] Skipping Meta Open Graph scrape tick because previous tick is still running");
    return;
  }
  isMetaScrapeTickRunning = true;
  try {
    await connectToDatabase();
    await ProductService.processMetaOgScrapeBackfill(25);
  } catch (err: any) {
    logger.warn("[Worker] Meta Open Graph scrape tick failed:", err?.message || err);
  } finally {
    isMetaScrapeTickRunning = false;
  }
};
const metaScrapeStartupTimer = metaScrapeEnabled
  ? setTimeout(() => {
      void runMetaScrapeTick();
    }, 2 * 60_000)
  : null;
const metaScrapeIntervalTimer = metaScrapeEnabled
  ? setInterval(() => {
      void runMetaScrapeTick();
    }, 60 * 60_000)
  : null;

// Background SWR cache warmer + event-based dirty-set re-warmer (single PM2 worker instance)
startCacheWarmer();

let isShuttingDown = false;
const shutdown = async (signal: string) => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  logger.info(`Received ${signal}. Gracefully closing BullMQ workers...`);
  clearInterval(newsletterScheduleTimer);
  if (metaScrapeStartupTimer) clearTimeout(metaScrapeStartupTimer);
  if (metaScrapeIntervalTimer) clearInterval(metaScrapeIntervalTimer);
  stopCacheWarmer();
  try {
    await Promise.allSettled([
      emailWorker.close(),
      newsletterWorker.close(),
      migrationWorker.close(),
      snapmintWebhookWorker.close(),
      edgistifyWebhookWorker.close(),
    ]);
    logger.info("BullMQ workers shut down cleanly.");
  } catch (err) {
    logger.error("Error during worker shutdown", err);
  } finally {
    process.exit(0);
  }
};

process.on("unhandledRejection", (reason) => {
  logger.error("[Worker] Unhandled promise rejection:", reason);
});

process.on("uncaughtException", (err) => {
  logger.error("[Worker] Uncaught exception — shutting down for clean PM2 restart:", err);
  void shutdown("uncaughtException");
});

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

import cron from "node-cron";
import { OrderService } from "../../modules/order/order.service";
import { logger } from "../utils/logger";
import { runtimeMetrics } from "../utils/runtimeMetrics";

export function initCronJobs() {
  // 0. Run every 2 minutes to reconcile recent pending_payment orders & exchange fees (90s–30m old) via S2S
  cron.schedule("*/2 * * * *", async () => {
    try {
      await OrderService.reconcileRecentPendingPayments();
      runtimeMetrics.recordCronRun("reconcile2m", { ok: true, summary: "Synced recent pending payments" });
    } catch (error: any) {
      runtimeMetrics.recordCronRun("reconcile2m", { ok: false, summary: error?.message || "Failed" });
      logger.error("Failed to run fast pending-payment reconciliation cron job", error);
    }
  });

  // 1. Run every 30 minutes to reconcile stale pending_payment orders with gateways before expiring them
  cron.schedule("*/30 * * * *", async () => {
    logger.info("Running cleanup & S2S reconciliation cron job for stale pending orders...");
    try {
      const count = await OrderService.cleanupAbandonedOrders();
      runtimeMetrics.recordCronRun("reconcile30m", { ok: true, summary: `Expired ${count} unpaid order(s)` });
      logger.info(`Cron Job Complete: Expired ${count} stale unconfirmed orders after S2S reconciliation.`);
    } catch (error: any) {
      runtimeMetrics.recordCronRun("reconcile30m", { ok: false, summary: error?.message || "Failed" });
      logger.error("Failed to run order cleanup cron job", error);
    }

    try {
      const { CartService } = await import("../../modules/cart/cart.service");
      await CartService.processAbandonedCartReminders();
    } catch (error) {
      logger.error("Failed to run abandoned cart WhatsApp reminder cron job", error);
    }

    try {
      await OrderService.processPostDeliveryReviewReminders();
    } catch (error) {
      logger.error("Failed to run post-delivery review WhatsApp reminder cron job", error);
    }
  });

  // 2. Daily EOD Settlement Reconciliation at 02:30 AM IST (recovers late bank captures & alerts on unrefunded failed orders)
  cron.schedule("30 2 * * *", async () => {
    logger.info("Running daily EOD settlement reconciliation cron job...");
    try {
      const metrics = await OrderService.reconcileDailySettlements();
      runtimeMetrics.recordCronRun("reconcileEod", {
        ok: true,
        summary: `Checked ${metrics.checked}, recovered ${metrics.lateRecovered}`,
      });
      logger.info(
        `Daily EOD Reconciliation Complete: checked=${metrics.checked}, lateRecovered=${metrics.lateRecovered}, pendingManualRefunds=${metrics.pendingManualRefunds}`
      );
    } catch (error: any) {
      runtimeMetrics.recordCronRun("reconcileEod", { ok: false, summary: error?.message || "Failed" });
      logger.error("Failed to run daily EOD settlement reconciliation cron job", error);
    }
  });

  // 3. Run every 6 hours (4 times a day) to auto-sync Instagram stats, bio, and latest reels.
  // Preserves Meta API credits, respects rate limits, and prevents unnecessary database write load.
  cron.schedule("0 */6 * * *", async () => {
    if (!process.env.INSTAGRAM_ACCESS_TOKEN) return;
    logger.info("Running automatic Instagram live feed & stats sync cron job (every 6 hours)...");
    try {
      const { HomepageService } = await import("../../modules/homepage/homepage.service");
      await HomepageService.syncInstagramFeed();
      logger.info("Cron Job Complete: Instagram stats, bio, and reels refreshed.");
    } catch (error: any) {
      logger.warn("Automatic Instagram sync cron job failed:", error?.message);
    }
  });

  // 4. Run once daily at 03:00 AM IST to auto-sync the newest Google Store Reviews via SerpApi.
  // Uses 1 page (~10 newest reviews, 1 credit/day ≈ 30 credits/month) and a distributed lock
  // so multi-worker PM2 deployments never double-spend SerpApi credits.
  cron.schedule("0 3 * * *", async () => {
    if (!process.env.SERPAPI_KEY) return;
    try {
      const { setCacheIfAbsent } = await import("../cache/redis");
      const acquired = await setCacheIfAbsent("cron_lock_google_reviews_sync", "1", 60 * 60);
      if (!acquired) return;

      logger.info("Running automatic daily Google Reviews sync cron job (SerpApi, newestFirst)...");
      const { ReviewService } = await import("../../modules/review/review.service");
      const saved = await ReviewService.syncGoogleReviews(undefined, 1);
      logger.info(`Cron Job Complete: Google Reviews synced (${saved.length} active reviews saved).`);
    } catch (error: any) {
      logger.warn("Automatic Google Reviews sync cron job failed:", error?.message);
    }
  });
}

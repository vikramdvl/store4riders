import { describe, it, expect, vi, beforeEach } from "vitest";
import { NewsletterService, getNextAllowedSendTime } from "../newsletter.service";
import { NewsletterRepository } from "../newsletter.repository";
import { addEmailJob } from "../../../core/queue/email.queue";
import { addNewsletterBatchJobs } from "../../../core/queue/newsletter.queue";
import { renderNewsletterCampaignEmail } from "../../../core/email/emailTemplates";
import { ValidationError } from "../../../core/errors/AppError";

vi.mock("../newsletter.repository");
vi.mock("../../../core/queue/email.queue", () => ({
  addEmailJob: vi.fn().mockResolvedValue("queued"),
}));
vi.mock("../../../core/queue/newsletter.queue", () => ({
  addNewsletterBatchJobs: vi.fn().mockResolvedValue({ queued: 2, unavailable: false }),
  getNewsletterQueueStatus: vi.fn().mockResolvedValue({
    redisReady: true,
    workerOnline: true,
    activeWorkers: 1,
    waiting: 0,
    active: 0,
    failed: 0,
    delayed: 0,
  }),
}));
vi.mock("../../../core/queue/newsletter.worker", () => ({
  invalidateNewsletterCampaignCache: vi.fn(),
}));
vi.mock("../../../core/utils/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const BASE_CAMPAIGN_INPUT = {
  category: "announcement" as const,
  subject: "Helmet Sale",
  headline: "Flat 15% Off",
  bodyHtml: "<p>Limited offer</p>",
  ctaText: "Shop",
  ctaUrl: "/sale",
  badgeText: "",
  accentColor: "#AB1509",
  heroImageUrl: "",
  promoCode: "",
  audienceType: "all" as const,
  targetGroupIds: [] as string[],
  targetEmails: [] as string[],
  batchSize: 500,
  batchIntervalMinutes: 15,
  cooldownHours: 0,
  sendWindowEnabled: false,
  sendWindowStartHour: 9,
  sendWindowEndHour: 21,
};

describe("NewsletterService — Legacy Flows, Grouping, Smart Segments & Staggered Batches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(NewsletterRepository.acquireDispatchLease).mockResolvedValue(true);
    vi.mocked(NewsletterRepository.releaseDispatchLease).mockResolvedValue(undefined);
  });

  it("enqueues welcome email with one-click unsubscribe link for new subscriber", async () => {
    vi.mocked(NewsletterRepository.upsertSubscriber).mockResolvedValue({
      subscriber: {
        email: "rider@example.com",
        isActive: true,
        unsubscribeToken: "tok_123",
      },
      isNew: true,
    });

    const res = await NewsletterService.subscribe("Rider@Example.com", "footer");

    expect(res.email).toBe("rider@example.com");
    expect(res.isActive).toBe(true);
    expect(addEmailJob).toHaveBeenCalledTimes(1);
    const [to, , html] = vi.mocked(addEmailJob).mock.calls[0];
    expect(to).toBe("rider@example.com");
    expect(html).toContain("/newsletter/unsubscribe?email=rider%40example.com&token=tok_123");
  });

  it("rejects temporary/disposable email domains on newsletter subscribe", async () => {
    await expect(
      NewsletterService.subscribe("temp@yopmail.com", "footer")
    ).rejects.toThrow(/Temporary emails aren't allowed/i);
    expect(NewsletterRepository.upsertSubscriber).not.toHaveBeenCalled();
    expect(addEmailJob).not.toHaveBeenCalled();
  });

  it("rejects invalid unsubscribe token while preserving tokenless unsubscribe", async () => {
    vi.mocked(NewsletterRepository.unsubscribe).mockResolvedValueOnce(null);

    await expect(
      NewsletterService.unsubscribe("rider@example.com", "wrong_token")
    ).rejects.toThrow(ValidationError);

    vi.mocked(NewsletterRepository.unsubscribe).mockResolvedValueOnce({
      email: "rider@example.com",
      isActive: false,
    });

    const ok = await NewsletterService.unsubscribe("rider@example.com");
    expect(ok.unsubscribed).toBe(true);
  });

  it("seeds starter templates when none exist and lists them", async () => {
    vi.mocked(NewsletterRepository.countTemplates).mockResolvedValue(0);
    vi.mocked(NewsletterRepository.createTemplate).mockResolvedValue({} as any);
    vi.mocked(NewsletterRepository.listTemplates).mockResolvedValue([
      { name: "New Riding Gear Drop" },
    ]);

    const templates = await NewsletterService.listTemplates();
    expect(NewsletterRepository.createTemplate).toHaveBeenCalledTimes(7);
    expect(templates).toHaveLength(1);
  });

  it("sends single test email on emailQueue without creating a campaign", async () => {
    const res = await NewsletterService.sendCampaign(
      {
        ...BASE_CAMPAIGN_INPUT,
        testEmail: "qa@store4riders.com",
      },
      "admin-1"
    );

    expect(res).toMatchObject({ isTest: true, recipientCount: 1, sentCount: 1 });
    expect(NewsletterRepository.createCampaign).not.toHaveBeenCalled();
    expect(addNewsletterBatchJobs).not.toHaveBeenCalled();
    expect(addEmailJob).toHaveBeenCalledWith(
      "qa@store4riders.com",
      "[TEST] Helmet Sale",
      expect.stringContaining("Flat 15% Off")
    );
  });

  it("throws ValidationError when there are 0 eligible recipients", async () => {
    vi.mocked(NewsletterRepository.previewSubscriberFilter).mockResolvedValue({
      totalMatched: 0,
      suppressedCount: 0,
      cooldownSkippedCount: 0,
      eligibleCount: 0,
      sampleEmails: [],
    });

    await expect(NewsletterService.sendCampaign(BASE_CAMPAIGN_INPUT)).rejects.toThrow(
      ValidationError
    );
  });

  it("dispatches first staggered batch to dedicated newsletterQueue and never touches emailQueue", async () => {
    vi.mocked(NewsletterRepository.previewSubscriberFilter).mockResolvedValue({
      totalMatched: 1200,
      suppressedCount: 10,
      cooldownSkippedCount: 0,
      eligibleCount: 1190,
      sampleEmails: ["a@test.com", "b@test.com"],
    });
    vi.mocked(NewsletterRepository.createCampaign).mockResolvedValue({
      _id: "camp-1",
      audienceType: "all",
      batchSize: 500,
      batchIntervalMinutes: 15,
      recipientCount: 1190,
      batchesTotal: 3,
      batchesDispatched: 0,
      queuedCount: 0,
      snapshotComplete: false,
      status: "queued",
    });
    vi.mocked(NewsletterRepository.materializeSubscriberRecipients).mockResolvedValue(1190);
    vi.mocked(NewsletterRepository.countRecipientsByStatus).mockResolvedValue({
      pending: 1190,
      queued: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
    });
    vi.mocked(NewsletterRepository.claimNextPendingBatch).mockResolvedValue([
      { _id: "r1", email: "a@test.com", unsubscribeToken: "t1" },
      { _id: "r2", email: "b@test.com", unsubscribeToken: "t2" },
    ]);
    vi.mocked(addNewsletterBatchJobs).mockResolvedValue({ queued: 2, unavailable: false });
    vi.mocked(NewsletterRepository.updateCampaignFields).mockResolvedValue({} as any);
    vi.mocked(NewsletterRepository.findCampaignById).mockResolvedValue({
      _id: "camp-1",
      status: "sending",
      batchSize: 500,
      recipientCount: 1190,
      batchesDispatched: 1,
      batchesTotal: 3,
    });

    const res = await NewsletterService.sendCampaign(BASE_CAMPAIGN_INPUT, "admin-1");

    expect(res.status).toBe("sending");
    expect(addEmailJob).not.toHaveBeenCalled();
    expect(addNewsletterBatchJobs).toHaveBeenCalledTimes(1);
    expect(NewsletterRepository.claimNextPendingBatch).toHaveBeenCalledWith("camp-1", 500);
  });

  it("reverts claimed recipients to pending when newsletterQueue is unavailable (no direct SES fallback)", async () => {
    vi.mocked(NewsletterRepository.claimNextPendingBatch).mockResolvedValue([
      { _id: "r1", email: "a@test.com", unsubscribeToken: "t1" },
    ]);
    vi.mocked(addNewsletterBatchJobs).mockResolvedValue({
      queued: 0,
      unavailable: true,
      reason: "No active newsletter worker process",
    });

    const res = await NewsletterService.dispatchNextBatch({
      _id: "camp-offline",
      status: "sending",
      snapshotComplete: true,
      recipientCount: 1,
      batchSize: 100,
      batchIntervalMinutes: 15,
      sendWindowEnabled: false,
    });

    expect(res.deferred).toBe(true);
    expect(res.queueUnavailable).toBe(true);
    expect(addEmailJob).not.toHaveBeenCalled();
    expect(NewsletterRepository.revertQueuedRecipientsToPending).toHaveBeenCalledWith(["r1"]);
    expect(NewsletterRepository.updateCampaignFields).toHaveBeenCalledWith(
      "camp-offline",
      expect.objectContaining({ status: "queued" })
    );
  });

  it("targets smart order-based segments (e.g., helmet buyers 5-15 days ago) and single emails", async () => {
    vi.mocked(NewsletterRepository.hasOrderRules).mockReturnValue(true);
    vi.mocked(NewsletterRepository.hasSubscriberRules).mockReturnValue(false);
    vi.mocked(NewsletterRepository.resolveOrderSegmentEmails).mockResolvedValue([
      "helmet1@test.com",
      "helmet2@test.com",
    ]);
    vi.mocked(NewsletterRepository.evaluateCandidateEmails).mockResolvedValue({
      totalMatched: 2,
      suppressedCount: 1,
      cooldownSkippedCount: 0,
      eligible: [{ email: "helmet1@test.com", unsubscribeToken: "tok1" }],
    });

    const preview = await NewsletterService.previewAudience({
      audienceType: "segment",
      targetGroupIds: [],
      targetEmails: [],
      segmentRules: {
        purchasedCategorySlugs: ["motorcycle-helmets"],
        orderedMinDaysAgo: 5,
        orderedMaxDaysAgo: 15,
      },
      batchSize: 250,
      batchIntervalMinutes: 10,
      cooldownHours: 48,
    });

    expect(preview.totalMatched).toBe(2);
    expect(preview.suppressedCount).toBe(1);
    expect(preview.eligibleCount).toBe(1);
    expect(preview.estimatedBatches).toBe(1);
    expect(preview.sampleEmails).toEqual(["helmet1@test.com"]);
  });

  it("computes IST daytime send window accurately", () => {
    // 2027-01-02T01:00:00Z = 06:30 IST (before 09:00 IST) -> should defer to 09:00 IST = 03:30 UTC
    const earlyUtc = new Date("2027-01-02T01:00:00.000Z");
    const deferredMorning = getNextAllowedSendTime(earlyUtc, true, 9, 21);
    expect(deferredMorning.toISOString()).toBe("2027-01-02T03:30:00.000Z");

    // 2027-01-02T06:00:00Z = 11:30 IST (inside 09:00-21:00 IST) -> stays immediate
    const middayUtc = new Date("2027-01-02T06:00:00.000Z");
    expect(getNextAllowedSendTime(middayUtc, true, 9, 21).toISOString()).toBe(
      middayUtc.toISOString()
    );

    // 2027-01-02T17:00:00Z = 22:30 IST (after 21:00 IST) -> next day 09:00 IST = 2027-01-03T03:30 UTC
    const nightUtc = new Date("2027-01-02T17:00:00.000Z");
    const deferredNextDay = getNextAllowedSendTime(nightUtc, true, 9, 21);
    expect(deferredNextDay.toISOString()).toBe("2027-01-03T03:30:00.000Z");
  });

  it("sanitizes script tags and javascript: links in campaign email template", () => {
    const html = renderNewsletterCampaignEmail({
      email: "a@test.com",
      unsubscribeToken: "t1",
      headline: "Safe <Title>",
      bodyHtml: '<p onclick="alert(1)">Hello</p><script>alert(2)</script>',
      ctaText: "Click",
      ctaUrl: "javascript:alert(3)",
    });

    expect(html).not.toContain("<script>");
    expect(html).not.toContain("onclick=");
    expect(html).not.toContain("javascript:alert");
    expect(html).toContain("&lt;Title&gt;");
  });

  it("schedules a future campaign and rejects past scheduledAt dates", async () => {
    vi.mocked(NewsletterRepository.previewSubscriberFilter).mockResolvedValue({
      totalMatched: 100,
      suppressedCount: 0,
      cooldownSkippedCount: 0,
      eligibleCount: 100,
      sampleEmails: ["a@test.com"],
    });

    await expect(
      NewsletterService.sendCampaign({
        ...BASE_CAMPAIGN_INPUT,
        scheduledAt: new Date(Date.now() - 60_000).toISOString(),
      })
    ).rejects.toThrow(ValidationError);

    const futureIso = new Date(Date.now() + 3600_000).toISOString();
    vi.mocked(NewsletterRepository.createCampaign).mockResolvedValue({
      _id: "sched-1",
      status: "scheduled",
      scheduledAt: futureIso,
    });

    const scheduled = await NewsletterService.sendCampaign(
      {
        ...BASE_CAMPAIGN_INPUT,
        subject: "Weekend Drop",
        scheduledAt: futureIso,
      },
      "admin-1"
    );

    expect(scheduled.status).toBe("scheduled");
    expect(addEmailJob).not.toHaveBeenCalled();
    expect(addNewsletterBatchJobs).not.toHaveBeenCalled();
  });

  it("supports pause, resume, cancel (skipping remaining), and retry failed", async () => {
    vi.mocked(NewsletterRepository.pauseCampaign).mockResolvedValueOnce({
      _id: "c1",
      status: "paused",
    });
    expect((await NewsletterService.pauseCampaign("c1")).status).toBe("paused");

    vi.mocked(NewsletterRepository.resumeCampaign).mockResolvedValueOnce({
      _id: "c1",
      status: "sending",
    });
    expect((await NewsletterService.resumeCampaign("c1")).status).toBe("sending");

    vi.mocked(NewsletterRepository.cancelScheduledCampaign).mockResolvedValueOnce({
      _id: "c1",
      status: "cancelled",
      skippedCount: 0,
    });
    vi.mocked(NewsletterRepository.cancelRemainingRecipients).mockResolvedValueOnce(5);
    const cancelled = await NewsletterService.cancelScheduledCampaign("c1");
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.skippedCount).toBe(5);

    vi.mocked(NewsletterRepository.findCampaignById).mockResolvedValueOnce({
      _id: "c1",
      status: "completed",
      failedCount: 3,
    });
    vi.mocked(NewsletterRepository.requeueFailedRecipients).mockResolvedValueOnce(3);
    vi.mocked(NewsletterRepository.updateCampaignFields).mockResolvedValueOnce({
      _id: "c1",
      status: "sending",
      failedCount: 0,
    });
    const retried = await NewsletterService.retryFailedCampaign("c1");
    expect(retried.requeuedCount).toBe(3);
    expect(retried.status).toBe("sending");
  });

  it("processes due scheduled and active staggered campaigns cleanly without duplicates", async () => {
    vi.mocked(NewsletterRepository.claimDueScheduledCampaigns).mockResolvedValueOnce([
      {
        _id: "sched-2",
        status: "queued",
        snapshotComplete: true,
        recipientCount: 1,
        batchSize: 500,
        batchIntervalMinutes: 15,
      },
    ]);
    vi.mocked(NewsletterRepository.findDueActiveCampaigns).mockResolvedValueOnce([
      {
        _id: "sched-2",
        status: "queued",
        snapshotComplete: true,
        recipientCount: 1,
        batchSize: 500,
        batchIntervalMinutes: 15,
      },
    ]);
    vi.mocked(NewsletterRepository.claimNextPendingBatch).mockResolvedValueOnce([
      { _id: "r1", email: "a@test.com", unsubscribeToken: "t1" },
    ]);
    vi.mocked(addNewsletterBatchJobs).mockResolvedValueOnce({
      queued: 1,
      unavailable: false,
    });

    const processed = await NewsletterService.processScheduledCampaigns();
    expect(processed.processed).toBe(1);
    expect(processed.batchesDispatched).toBe(1);
    expect(addNewsletterBatchJobs).toHaveBeenCalledTimes(1);
  });

  it("rejects empty smart segment groups during creation", async () => {
    vi.mocked(NewsletterRepository.hasOrderRules).mockReturnValue(false);
    vi.mocked(NewsletterRepository.hasSubscriberRules).mockReturnValue(false);

    await expect(
      NewsletterService.createGroup({
        name: "Empty Segment",
        description: "",
        type: "segment",
        isActive: true,
      })
    ).rejects.toThrow(ValidationError);
  });

  it("defers dispatch safely when another worker holds the campaign lease", async () => {
    vi.mocked(NewsletterRepository.acquireDispatchLease).mockResolvedValueOnce(false);

    const res = await NewsletterService.dispatchNextBatch({
      _id: "camp-locked",
      status: "sending",
      snapshotComplete: true,
      recipientCount: 100,
      batchSize: 50,
    });

    expect(res).toEqual({ dispatched: 0, deferred: true, completed: false });
    expect(NewsletterRepository.claimNextPendingBatch).not.toHaveBeenCalled();
    expect(addNewsletterBatchJobs).not.toHaveBeenCalled();
    expect(NewsletterRepository.releaseDispatchLease).not.toHaveBeenCalled();
  });

  it("creates and verifies HMAC-signed 1-click unsubscribe tokens for non-subscribed order buyers", async () => {
    const prevSecret = process.env.CSRF_SECRET;
    process.env.CSRF_SECRET = "unit-test-hmac-secret-value";
    try {
      const actualRepo = await vi.importActual<typeof import("../newsletter.repository")>(
        "../newsletter.repository"
      );
      const token = actualRepo.createSignedUnsubscribeToken("Buyer@Example.com");
      expect(token).toMatch(/^s1\.[0-9a-f]{64}$/);
      expect(actualRepo.verifySignedUnsubscribeToken("buyer@example.com", token!)).toBe(true);
      expect(actualRepo.verifySignedUnsubscribeToken("other@example.com", token!)).toBe(false);
      expect(actualRepo.verifySignedUnsubscribeToken("buyer@example.com", `${token!.slice(0, -1)}0`)).toBe(false);
    } finally {
      if (prevSecret === undefined) delete process.env.CSRF_SECRET;
      else process.env.CSRF_SECRET = prevSecret;
    }
  });
});

import { describe, it, expect, vi, beforeEach } from "vitest";
import { NewsletterService } from "../newsletter.service";
import { NewsletterRepository } from "../newsletter.repository";
import { addEmailJob } from "../../../core/queue/email.queue";
import { renderNewsletterCampaignEmail } from "../../../core/email/emailTemplates";
import { ValidationError } from "../../../core/errors/AppError";

vi.mock("../newsletter.repository");
vi.mock("../../../core/queue/email.queue", () => ({
  addEmailJob: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../../core/utils/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

describe("NewsletterService — Subscribe, Unsubscribe, Templates & Broadcast", () => {
  beforeEach(() => {
    vi.clearAllMocks();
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

  it("sends single test email without creating a broadcast campaign", async () => {
    const res = await NewsletterService.sendCampaign(
      {
        subject: "Helmet Sale",
        headline: "Flat 15% Off",
        bodyHtml: "<p>Limited offer</p>",
        ctaText: "Shop",
        ctaUrl: "/sale",
        testEmail: "qa@store4riders.com",
      },
      "admin-1"
    );

    expect(res).toMatchObject({ isTest: true, recipientCount: 1, sentCount: 1 });
    expect(NewsletterRepository.createCampaign).not.toHaveBeenCalled();
    expect(addEmailJob).toHaveBeenCalledWith(
      "qa@store4riders.com",
      "[TEST] Helmet Sale",
      expect.stringContaining("Flat 15% Off")
    );
  });

  it("throws ValidationError on broadcast when there are 0 active subscribers", async () => {
    vi.mocked(NewsletterRepository.getAllActiveSubscribers).mockResolvedValue([]);

    await expect(
      NewsletterService.sendCampaign({
        subject: "Helmet Sale",
        headline: "Flat 15% Off",
        bodyHtml: "<p>Limited offer</p>",
        ctaText: "",
        ctaUrl: "",
      })
    ).rejects.toThrow(ValidationError);
  });

  it("broadcasts campaign in batches and records sentCount / failedCount", async () => {
    vi.mocked(NewsletterRepository.getAllActiveSubscribers).mockResolvedValue([
      { _id: "1", email: "a@test.com", unsubscribeToken: "t1" },
      { _id: "2", email: "b@test.com", unsubscribeToken: "t2" },
    ]);
    vi.mocked(NewsletterRepository.createCampaign).mockResolvedValue({
      _id: "camp-1",
      recipientCount: 2,
    });
    vi.mocked(addEmailJob)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("SES transient"));
    vi.mocked(NewsletterRepository.updateCampaignStats).mockResolvedValue({
      _id: "camp-1",
      recipientCount: 2,
      sentCount: 1,
      failedCount: 1,
      status: "completed",
    });

    const res = await NewsletterService.sendCampaign(
      {
        subject: "Helmet Sale",
        headline: "Flat 15% Off",
        bodyHtml: "<p>Offer</p>",
        ctaText: "Shop",
        ctaUrl: "/sale",
      },
      "admin-1"
    );

    expect(res.sentCount).toBe(1);
    expect(res.failedCount).toBe(1);
    expect(NewsletterRepository.updateCampaignStats).toHaveBeenCalledWith(
      "camp-1",
      expect.objectContaining({
        recipientCount: 2,
        sentCount: 1,
        failedCount: 1,
        status: "completed",
        sentAt: expect.any(Date),
      })
    );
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
    vi.mocked(NewsletterRepository.getAllActiveSubscribers).mockResolvedValue([
      { _id: "1", email: "a@test.com", unsubscribeToken: "t1" },
    ]);

    await expect(
      NewsletterService.sendCampaign({
        subject: "Past Sale",
        headline: "Past",
        bodyHtml: "<p>Hi</p>",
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
        subject: "Weekend Drop",
        headline: "New Gear",
        bodyHtml: "<p>Check it out</p>",
        scheduledAt: futureIso,
      },
      "admin-1"
    );

    expect(scheduled.status).toBe("scheduled");
    expect(addEmailJob).not.toHaveBeenCalled();
  });

  it("cancels a scheduled campaign and processes due scheduled campaigns", async () => {
    vi.mocked(NewsletterRepository.cancelScheduledCampaign).mockResolvedValueOnce(null);
    await expect(NewsletterService.cancelScheduledCampaign("missing")).rejects.toThrow(
      ValidationError
    );

    vi.mocked(NewsletterRepository.cancelScheduledCampaign).mockResolvedValueOnce({
      _id: "sched-1",
      status: "cancelled",
    });
    const cancelled = await NewsletterService.cancelScheduledCampaign("sched-1");
    expect(cancelled.status).toBe("cancelled");

    vi.mocked(NewsletterRepository.claimDueScheduledCampaigns).mockResolvedValueOnce([
      {
        _id: "sched-2",
        subject: "Due Now",
        headline: "Live",
        bodyHtml: "<p>Body</p>",
      },
    ]);
    vi.mocked(NewsletterRepository.getAllActiveSubscribers).mockResolvedValueOnce([
      { _id: "1", email: "a@test.com", unsubscribeToken: "t1" },
    ]);
    vi.mocked(NewsletterRepository.updateCampaignStats).mockResolvedValueOnce({
      _id: "sched-2",
      status: "completed",
      sentCount: 1,
      failedCount: 0,
    });

    const processed = await NewsletterService.processScheduledCampaigns();
    expect(processed.processed).toBe(1);
    expect(addEmailJob).toHaveBeenCalledTimes(1);
  });
});

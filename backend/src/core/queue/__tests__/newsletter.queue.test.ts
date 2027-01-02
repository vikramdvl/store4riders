import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockClient, mockGetWorkers, mockAddBulk, mockGetJobCounts } = vi.hoisted(() => ({
  mockClient: { status: "ready" as string },
  mockGetWorkers: vi.fn(),
  mockAddBulk: vi.fn(),
  mockGetJobCounts: vi.fn(),
}));

vi.mock("bullmq", () => ({
  Queue: vi.fn().mockImplementation(() => ({
    client: Promise.resolve(mockClient),
    getWorkers: mockGetWorkers,
    addBulk: mockAddBulk,
    getJobCounts: mockGetJobCounts,
  })),
}));

vi.mock("../redis-connection", () => ({
  getQueueRedisConnection: vi.fn().mockReturnValue({}),
}));

import { addNewsletterBatchJobs, getNewsletterQueueStatus } from "../newsletter.queue";

describe("newsletterQueue — Isolated Bulk Queue Safety", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockClient.status = "ready";
    mockGetWorkers.mockResolvedValue([{ id: "nl-worker-1" }]);
    mockAddBulk.mockResolvedValue([]);
    mockGetJobCounts.mockResolvedValue({ waiting: 2, active: 1, failed: 0, delayed: 0 });
  });

  it("enqueues batch via addBulk with deterministic claimSeq-scoped jobIds", async () => {
    const res = await addNewsletterBatchJobs([
      { campaignId: "camp-1", recipientId: "r1", email: "a@test.com", unsubscribeToken: "t1", claimSeq: 1 },
      { campaignId: "camp-1", recipientId: "r2", email: "b@test.com", unsubscribeToken: "t2", claimSeq: 2 },
    ]);

    expect(res).toEqual({ queued: 2, unavailable: false });
    expect(mockAddBulk).toHaveBeenCalledTimes(1);
    const payload = mockAddBulk.mock.calls[0][0];
    expect(payload[0].opts.jobId).toBe("nl-camp-1-r1-c1");
    expect(payload[1].opts.jobId).toBe("nl-camp-1-r2-c2");
    expect(payload[0].data).not.toHaveProperty("bodyHtml");
  });

  it("reports unavailable without falling back to direct SES when Redis is not ready", async () => {
    mockClient.status = "reconnecting";

    const res = await addNewsletterBatchJobs([
      { campaignId: "camp-1", recipientId: "r1", email: "a@test.com" },
    ]);

    expect(res.unavailable).toBe(true);
    expect(res.queued).toBe(0);
    expect(mockAddBulk).not.toHaveBeenCalled();
  });

  it("reports unavailable when no newsletter worker is listening", async () => {
    mockGetWorkers.mockResolvedValue([]);

    const res = await addNewsletterBatchJobs([
      { campaignId: "camp-1", recipientId: "r1", email: "a@test.com" },
    ]);

    expect(res.unavailable).toBe(true);
    expect(res.queued).toBe(0);
    expect(mockAddBulk).not.toHaveBeenCalled();
  });

  it("reports queue health metrics cleanly", async () => {
    const status = await getNewsletterQueueStatus();
    expect(status).toEqual({
      redisReady: true,
      workerOnline: true,
      activeWorkers: 1,
      waiting: 2,
      active: 1,
      failed: 0,
      delayed: 0,
      maxPerSec: 4,
      concurrency: 2,
    });
  });
});

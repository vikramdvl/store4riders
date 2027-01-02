import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("bullmq", () => ({
  Queue: vi.fn().mockImplementation(() => ({})),
  Worker: vi.fn().mockImplementation(() => ({
    on: vi.fn(),
    close: vi.fn(),
  })),
}));

vi.mock("../redis-connection", () => ({
  getQueueRedisConnection: vi.fn().mockReturnValue({}),
  createWorkerRedisConnection: vi.fn().mockReturnValue({}),
}));

import {
  buildOneClickUnsubscribeHeaders,
  getNewsletterComplianceReport,
} from "../newsletter.worker";

describe("RFC 8058 One-Click Unsubscribe & DMARC Alignment Helpers", () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.API_URL;
    delete process.env.NEXT_PUBLIC_API_URL;
    delete process.env.FRONTEND_URL;
    delete process.env.NEXT_PUBLIC_SITE_URL;
    delete process.env.SES_REPLY_TO;
    delete process.env.SES_RETURN_PATH;
    delete process.env.SES_UNSUBSCRIBE_MAILTO;
    delete process.env.SES_CONFIGURATION_SET;
  });

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it("emits RFC 8058 one-click headers targeting /api/v1/newsletter/unsubscribe over HTTPS + mailto fallback", () => {
    process.env.API_URL = "https://api.store4riders.com";
    process.env.SES_REPLY_TO = "support@store4riders.com";

    const headers = buildOneClickUnsubscribeHeaders("rider@example.com", "tok_abc", "camp-123");

    expect(headers?.["Precedence"]).toBe("bulk");
    expect(headers?.["Feedback-ID"]).toBe("camp-123:newsletter:store4riders:store4riders.com");
    expect(headers?.["List-Unsubscribe"]).toBe(
      "<https://api.store4riders.com/api/v1/newsletter/unsubscribe?email=rider%40example.com&token=tok_abc>, <mailto:support@store4riders.com?subject=Unsubscribe>"
    );
    expect(headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
  });

  it("does not duplicate /api/v1 when API_URL already ends with /api/v1", () => {
    process.env.API_URL = "https://api.store4riders.com/api/v1";

    const headers = buildOneClickUnsubscribeHeaders("rider@example.com", "tok_abc");

    expect(headers?.["List-Unsubscribe"]).toBe(
      "<https://api.store4riders.com/api/v1/newsletter/unsubscribe?email=rider%40example.com&token=tok_abc>"
    );
    expect(headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
  });

  it("omits List-Unsubscribe-Post for plain HTTP URLs (RFC 8058 requires HTTPS)", () => {
    process.env.API_URL = "http://localhost:4000";

    const headers = buildOneClickUnsubscribeHeaders("rider@example.com", "tok_abc");

    expect(headers?.["List-Unsubscribe"]).toContain("http://localhost:4000/api/v1/newsletter/unsubscribe");
    expect(headers?.["List-Unsubscribe-Post"]).toBeUndefined();
  });

  it("never falls back to the Next.js HTML frontend page for one-click POST", () => {
    process.env.FRONTEND_URL = "https://store4riders.com";
    process.env.NEXT_PUBLIC_SITE_URL = "https://store4riders.com";

    const headers = buildOneClickUnsubscribeHeaders("rider@example.com", "tok_abc");

    expect(headers?.["List-Unsubscribe"]).toBeUndefined();
    expect(headers?.["List-Unsubscribe-Post"]).toBeUndefined();
  });

  it("reports DMARC org-domain alignment and HTTPS compliance accurately", () => {
    process.env.API_URL = "https://api.store4riders.com";
    process.env.SES_REPLY_TO = "support@store4riders.com";
    process.env.SES_RETURN_PATH = "bounce@store4riders.com";
    process.env.SES_CONFIGURATION_SET = "s4r-marketing";

    const report = getNewsletterComplianceReport();

    expect(report).toMatchObject({
      fromDomain: "store4riders.com",
      apiBaseConfigured: true,
      apiUsesHttps: true,
      oneClickReady: true,
      unsubscribeDomainAligned: true,
      hasReplyTo: true,
      replyToDomainAligned: true,
      hasReturnPath: true,
      returnPathDomainAligned: true,
      hasConfigurationSet: true,
      hasUnsubscribeMailto: true,
    });
  });

  it("flags misaligned external domains and missing HTTPS in compliance report", () => {
    process.env.API_URL = "http://other-domain.net";
    process.env.SES_REPLY_TO = "help@unrelated.org";

    const report = getNewsletterComplianceReport();

    expect(report.oneClickReady).toBe(false);
    expect(report.apiUsesHttps).toBe(false);
    expect(report.unsubscribeDomainAligned).toBe(false);
    expect(report.replyToDomainAligned).toBe(false);
  });
});

import { describe, it, expect, vi, beforeEach } from "vitest";
import { assertDeliverableEmail, isDisposableEmailDomain } from "../emailValidator";

vi.mock("../../cache/redis", () => ({
  getCache: vi.fn().mockResolvedValue(null),
  setCache: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../logger", () => ({
  logger: {
    warn: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

describe("emailValidator", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks disposable / temporary email domains and their subdomains", async () => {
    expect(isDisposableEmailDomain("yopmail.com")).toBe(true);
    expect(isDisposableEmailDomain("sub.mailinator.com")).toBe(true);
    expect(isDisposableEmailDomain("yahoo.com")).toBe(false);

    await expect(assertDeliverableEmail("rider@yopmail.com")).rejects.toThrow(
      /Temporary emails aren't allowed/i
    );
    await expect(assertDeliverableEmail("rider@temp-mail.org")).rejects.toThrow(
      /Temporary emails aren't allowed/i
    );
    await expect(assertDeliverableEmail("rider@sub.mailinator.com")).rejects.toThrow(
      /Temporary emails aren't allowed/i
    );
  });

  it("allows genuine domains with valid MX records (e.g. yahoo.com, Hostinger custom domain, hi@store4riders.com)", async () => {
    const resolveMx = vi.fn().mockResolvedValue([
      { exchange: "mx1.hostinger.com", priority: 10 },
    ]);

    await expect(
      assertDeliverableEmail("owner@mycustombrand.in", { resolveMx })
    ).resolves.toBeUndefined();
    expect(resolveMx).toHaveBeenCalledWith("mycustombrand.in");

    await expect(
      assertDeliverableEmail("hi@store4riders.com", { resolveMx })
    ).resolves.toBeUndefined();
    expect(resolveMx).toHaveBeenCalledWith("store4riders.com");
  });

  it("rejects domains with no MX records (ENOTFOUND / ENODATA / empty)", async () => {
    const notFoundErr = Object.assign(new Error("queryMx ENOTFOUND"), { code: "ENOTFOUND" });
    await expect(
      assertDeliverableEmail("vikuraj209@nonexistent-fake-domain-xyz.com", {
        resolveMx: vi.fn().mockRejectedValue(notFoundErr),
      })
    ).rejects.toThrow(/Invalid email domain/i);

    await expect(
      assertDeliverableEmail("vikuraj209@nomx.example", {
        resolveMx: vi.fn().mockResolvedValue([]),
      })
    ).rejects.toThrow(/Invalid email domain/i);
  });

  it("fails open on transient DNS timeouts so legitimate users are not blocked", async () => {
    const timeoutErr = Object.assign(new Error("DNS timeout"), { code: "ETIMEOUT" });
    await expect(
      assertDeliverableEmail("rider@yahoo.com", {
        resolveMx: vi.fn().mockRejectedValue(timeoutErr),
      })
    ).resolves.toBeUndefined();
  });
});

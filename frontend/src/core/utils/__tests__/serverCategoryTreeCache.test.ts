import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  getCachedServerCategoryTree,
  clearServerCategoryTreeCache,
} from "../serverCategoryTreeCache";

describe("getCachedServerCategoryTree", () => {
  const apiBase = "http://localhost:4000/api/v1";

  beforeEach(() => {
    clearServerCategoryTreeCache();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("caches non-empty category tree responses in memory and avoids hitting Next 2MB data cache", async () => {
    const sampleTree = [{ _id: "1", slug: "riding-gear", name: "Riding Gear", description: "Full SEO HTML" }];
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: sampleTree }), { status: 200 })
    );

    const first = await getCachedServerCategoryTree(apiBase);
    const second = await getCachedServerCategoryTree(apiBase);

    expect(first).toEqual(sampleTree);
    expect(second).toEqual(sampleTree);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({ cache: "no-store" })
    );

    clearServerCategoryTreeCache();
    await getCachedServerCategoryTree(apiBase);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("deduplicates concurrent in-flight requests and does not cache empty or failed responses", async () => {
    const sampleTree = [{ _id: "2", slug: "helmets", name: "Helmets" }];
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("Service Unavailable", { status: 503 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: sampleTree }), { status: 200 })
      );

    const failed = await getCachedServerCategoryTree(apiBase);
    expect(failed).toEqual([]);

    const [concurrentA, concurrentB] = await Promise.all([
      getCachedServerCategoryTree(apiBase),
      getCachedServerCategoryTree(apiBase),
    ]);

    expect(concurrentA).toEqual(sampleTree);
    expect(concurrentB).toEqual(sampleTree);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});

import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  getCachedHomepageServerData,
  clearServerHomepageCache,
  HomepageServerPayload,
} from "../serverHomepageCache";

describe("getCachedHomepageServerData", () => {
  beforeEach(() => {
    clearServerHomepageCache();
  });

  it("caches valid homepage SSR data in memory and clears on invalidation", async () => {
    const validPayload: HomepageServerPayload = {
      backendProducts: [{ _id: "1", name: "Helmet" }],
      browseGearProducts: [{ _id: "2", name: "Gloves" }],
      storeSettings: { supportEmail: "contact@store4riders.com" },
      homepageConfig: { hero: { title: "Hero" } },
      storeReviews: [{ rating: 5 }],
    };

    const fetcher = vi.fn().mockResolvedValue(validPayload);

    const first = await getCachedHomepageServerData(fetcher);
    const second = await getCachedHomepageServerData(fetcher);

    expect(first).toEqual(validPayload);
    expect(second).toEqual(validPayload);
    expect(fetcher).toHaveBeenCalledTimes(1);

    clearServerHomepageCache();
    await getCachedHomepageServerData(fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("does not cache empty/fallback payloads when backend is unavailable", async () => {
    const emptyPayload: HomepageServerPayload = {
      backendProducts: [],
      browseGearProducts: [],
      storeSettings: null,
      homepageConfig: null,
      storeReviews: [],
    };
    const validPayload: HomepageServerPayload = {
      backendProducts: [{ _id: "1", name: "Helmet" }],
      browseGearProducts: [],
      storeSettings: null,
      homepageConfig: { hero: { title: "Hero" } },
      storeReviews: [],
    };

    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(emptyPayload)
      .mockResolvedValueOnce(validPayload);

    const first = await getCachedHomepageServerData(fetcher);
    expect(first).toEqual(emptyPayload);

    const second = await getCachedHomepageServerData(fetcher);
    expect(second).toEqual(validPayload);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("keeps homepage SSR data cached for 5 minutes by default before refreshing", async () => {
    vi.useFakeTimers();
    try {
      const validPayload: HomepageServerPayload = {
        backendProducts: [{ _id: "1", name: "Helmet" }],
        browseGearProducts: [],
        storeSettings: null,
        homepageConfig: { hero: { title: "Hero" } },
        storeReviews: [],
      };
      const fetcher = vi.fn().mockResolvedValue(validPayload);

      await getCachedHomepageServerData(fetcher);
      expect(fetcher).toHaveBeenCalledTimes(1);

      // Still warm after 4 minutes (past the previous 60s expiry)
      vi.advanceTimersByTime(4 * 60 * 1000);
      await getCachedHomepageServerData(fetcher);
      expect(fetcher).toHaveBeenCalledTimes(1);

      // Refreshes after full 5-minute TTL expires
      vi.advanceTimersByTime(61 * 1000);
      await getCachedHomepageServerData(fetcher);
      expect(fetcher).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not populate stale cache when invalidated while fetcher is in flight", async () => {
    const stalePayload: HomepageServerPayload = {
      backendProducts: [{ _id: "1", name: "Old Helmet" }],
      browseGearProducts: [],
      storeSettings: null,
      homepageConfig: { hero: { title: "Old Hero" } },
      storeReviews: [],
    };
    const freshPayload: HomepageServerPayload = {
      backendProducts: [{ _id: "1", name: "Updated Helmet" }],
      browseGearProducts: [],
      storeSettings: null,
      homepageConfig: { hero: { title: "Updated Hero" } },
      storeReviews: [],
    };

    let resolveFirstFetch!: (payload: HomepageServerPayload) => void;
    const firstFetchPromise = new Promise<HomepageServerPayload>((resolve) => {
      resolveFirstFetch = resolve;
    });

    const fetcher = vi
      .fn()
      .mockReturnValueOnce(firstFetchPromise)
      .mockResolvedValueOnce(freshPayload);

    const pendingFirst = getCachedHomepageServerData(fetcher);

    clearServerHomepageCache();

    const freshResult = await getCachedHomepageServerData(fetcher);
    expect(freshResult).toEqual(freshPayload);

    resolveFirstFetch(stalePayload);
    expect(await pendingFirst).toEqual(stalePayload);

    const cachedAfterStaleSettled = await getCachedHomepageServerData(fetcher);
    expect(cachedAfterStaleSettled).toEqual(freshPayload);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});

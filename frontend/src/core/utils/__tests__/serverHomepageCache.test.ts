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
});

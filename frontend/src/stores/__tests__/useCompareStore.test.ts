import { describe, it, expect, beforeEach } from "vitest";
import { useCompareStore, MAX_COMPARE_ITEMS } from "../useCompareStore";

const makeItem = (n: number) => ({
  id: `prod-${n}`,
  slug: `product-${n}`,
  name: `Riding Gear ${n}`,
  priceFormatted: `₹${n * 1000}`,
  imageUrl: `/img-${n}.webp`,
});

describe("useCompareStore", () => {
  beforeEach(() => {
    useCompareStore.getState().clearAll();
  });

  it("adds items up to MAX_COMPARE_ITEMS (4) and toggles removal", () => {
    const first = useCompareStore.getState().toggleItem(makeItem(1));
    expect(first).toEqual({ added: true });
    expect(useCompareStore.getState().items).toHaveLength(1);

    const removed = useCompareStore.getState().toggleItem(makeItem(1));
    expect(removed).toEqual({ added: false });
    expect(useCompareStore.getState().items).toHaveLength(0);
  });

  it("blocks adding a 5th item when 4 items are already selected", () => {
    for (let i = 1; i <= MAX_COMPARE_ITEMS; i++) {
      const res = useCompareStore.getState().toggleItem(makeItem(i));
      expect(res.added).toBe(true);
    }

    const fifth = useCompareStore.getState().toggleItem(makeItem(5));
    expect(fifth.added).toBe(false);
    expect(fifth.error).toContain("4");
    expect(useCompareStore.getState().items).toHaveLength(MAX_COMPARE_ITEMS);
  });

  it("supports removeItem and clearAll", () => {
    useCompareStore.getState().toggleItem(makeItem(1));
    useCompareStore.getState().toggleItem(makeItem(2));
    useCompareStore.getState().removeItem("prod-1");
    expect(useCompareStore.getState().items).toHaveLength(1);

    useCompareStore.getState().clearAll();
    expect(useCompareStore.getState().items).toHaveLength(0);
  });
});

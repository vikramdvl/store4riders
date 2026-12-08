import { describe, it, expect, vi, beforeEach } from "vitest";
import { FeedService } from "../feed.service";

const { mockCategoryFind, mockProductFind } = vi.hoisted(() => ({
  mockCategoryFind: vi.fn(),
  mockProductFind: vi.fn(),
}));

vi.mock("../../product/product.model", () => ({
  ProductModel: {
    find: mockProductFind,
  },
}));

vi.mock("../../category/category.model", () => ({
  CategoryModel: {
    find: mockCategoryFind,
  },
}));

vi.mock("../../../core/cache/redis", () => ({
  getCache: vi.fn().mockResolvedValue(null),
  setCache: vi.fn().mockResolvedValue(undefined),
}));

const makeChain = (rows: any[]) => ({
  select: vi.fn().mockReturnValue({
    lean: vi.fn().mockReturnValue({
      exec: vi.fn().mockResolvedValue(rows),
    }),
  }),
});

describe("FeedService.generateGoogleMerchantFeed - Magento Variant Status Regression", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCategoryFind.mockReturnValue(
      makeChain([
        {
          _id: "motorcycle-helmets",
          slug: "motorcycle-helmets",
          name: "Motorcycle Helmets",
        },
      ])
    );
  });

  it("emits Magento-imported variants with status='disabled' when variant stock > 0, and drops disabled 0-stock dead variants", async () => {
    mockProductFind.mockReturnValue(
      makeChain([
        {
          _id: "prod_helm_1",
          name: "LS2 FF320 Stream Helmet",
          slug: "ls2-ff320-stream-helmet",
          sku: "LS2-FF320",
          description: "Full face helmet",
          basePrice: 0,
          stockStatus: 1,
          allowBackorders: false,
          brand: "LS2",
          categoryId: "motorcycle-helmets",
          categorySlugs: ["motorcycle-helmets"],
          images: [{ url: "https://cdn.example.com/ls2-cover.jpg" }],
          variants: [
            {
              id: "v_m",
              sku: "LS2-FF320-BLK-M",
              price: 7500,
              stock: 3,
              status: "disabled",
              attributes: { color: "Black", size: "M" },
            },
            {
              id: "v_dead",
              sku: "LS2-FF320-BLK-XS",
              price: 7500,
              stock: 0,
              status: "disabled",
              attributes: { color: "Black", size: "XS" },
            },
          ],
        },
      ])
    );

    const xml = await FeedService.generateGoogleMerchantFeed("https://www.store4riders.com");

    expect(xml).toContain("<g:id>LS2-FF320-BLK-M</g:id>");
    expect(xml).toContain("<g:availability>in_stock</g:availability>");
    expect(xml).toContain("<g:price>7500.00 INR</g:price>");
    expect(xml).not.toContain("<g:id>LS2-FF320-BLK-XS</g:id>");
  });
});

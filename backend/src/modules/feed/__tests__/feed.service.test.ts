import { describe, it, expect, vi, beforeEach } from "vitest";
import { FeedService, resolveGoogleProductCategory } from "../feed.service";
import { CategoryModel } from "../../category/category.model";
import { ProductModel } from "../../product/product.model";

describe("Google Merchant Feed & Product Taxonomy", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe("resolveGoogleProductCategory", () => {
    it("prioritizes product override, then category fallback, then built-in riding gear rules", () => {
      const catMap = new Map<string, any>([
        ["cat-1", { _id: "cat-1", slug: "full-face-helmets", googleProductCategory: "Custom Helmet Cat" }],
        ["cat-2", { _id: "cat-2", slug: "riding-jackets", googleProductCategory: "" }],
      ]);

      // 1. Product override wins
      expect(
        resolveGoogleProductCategory(
          { categoryId: "cat-1", googleProductCategory: "Product Override Cat", name: "Helmet" },
          catMap
        )
      ).toBe("Product Override Cat");

      // 2. Category fallback when product override is blank
      expect(
        resolveGoogleProductCategory({ categoryId: "cat-1", googleProductCategory: "", name: "Helmet" }, catMap)
      ).toBe("Custom Helmet Cat");

      // 3. Built-in default rule when both are blank
      expect(
        resolveGoogleProductCategory(
          { categoryId: "cat-2", categorySlugs: ["riding-jackets"], name: "Rynox Air GT Jacket" },
          catMap
        )
      ).toBe("Apparel & Accessories > Clothing > Outerwear > Coats & Jackets");
    });
  });

  describe("FeedService.generateGoogleMerchantFeed", () => {
    it("generates valid RSS 2.0 XML with variants, sale prices, taxonomy, and XML escaping", async () => {
      vi.spyOn(CategoryModel, "find").mockReturnValue({
        select: () => ({
          lean: () => ({
            exec: vi.fn().mockResolvedValue([
              {
                _id: "cat_helmets",
                slug: "full-face-helmets",
                name: "Full Face Helmets",
                googleProductCategory:
                  "Vehicles & Parts > Vehicle Parts & Accessories > Motor Vehicle Parts > Protective Gear > Motorcycle Helmets",
              },
            ]),
          }),
        }),
      } as any);

      vi.spyOn(ProductModel, "find").mockReturnValue({
        select: () => ({
          lean: () => ({
            exec: vi.fn().mockResolvedValue([
              {
                _id: "p1",
                name: "Axor Apex & Venom Helmet",
                slug: "axor-apex-venom",
                sku: "AX-APEX",
                brand: "Axor",
                categoryId: "cat_helmets",
                description: "<p>ECE 22.06 <strong>certified</strong> helmet</p>",
                basePrice: 5500,
                specialPrice: 4950,
                images: [{ url: "https://cdn.example.com/apex.jpg" }],
                variants: [
                  {
                    sku: "AX-APEX-BLK-L",
                    price: 5500,
                    specialPrice: 4950,
                    stock: 3,
                    status: "enabled",
                    attributes: { color: "Black", size: "L" },
                  },
                  {
                    sku: "AX-APEX-BLK-XL",
                    price: 5500,
                    stock: 0,
                    status: "enabled",
                    attributes: { color: "Black", size: "XL" },
                  },
                ],
              },
              {
                _id: "p2",
                name: "Motul C2 Chain Lube",
                slug: "motul-c2-chain-lube",
                sku: "MOTUL-C2",
                brand: "Motul",
                basePrice: 250,
                stockStatus: 1,
                qty: 10,
                images: [{ url: "https://cdn.example.com/motul.jpg" }],
                variants: [],
              },
            ]),
          }),
        }),
      } as any);

      const xml = await FeedService.generateGoogleMerchantFeed("https://www.store4riders.com");

      expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
      expect(xml).toContain('xmlns:g="http://base.google.com/ns/1.0"');
      expect(xml).toContain("<g:id>AX-APEX-BLK-L</g:id>");
      expect(xml).toContain("<g:item_group_id>AX-APEX</g:item_group_id>");
      expect(xml).toContain("Axor Apex &amp; Venom Helmet - Black - L");
      expect(xml).toContain("<g:description>ECE 22.06 certified helmet</g:description>");
      expect(xml).toContain("<g:availability>in_stock</g:availability>");
      expect(xml).toContain("<g:availability>out_of_stock</g:availability>");
      expect(xml).toContain("<g:price>5500.00 INR</g:price>");
      expect(xml).toContain("<g:sale_price>4950.00 INR</g:sale_price>");
      expect(xml).toContain("<g:color>Black</g:color>");
      expect(xml).toContain("<g:size>L</g:size>");
      expect(xml).toContain("<g:id>MOTUL-C2</g:id>");
    });
  });
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  pushToDataLayer,
  resolveCatalogContentId,
  trackPageView,
  trackViewItem,
  trackAddToCart,
  trackRemoveFromCart,
  trackBeginCheckout,
  trackPurchase,
  trackViewCategory,
  trackSearch,
} from "../analytics";

describe("Analytics Utility (GA4 & Meta Pixel)", () => {
  beforeEach(() => {
    window.dataLayer = [];
    window.fbq = vi.fn();
  });

  it("should push events to dataLayer safely", () => {
    pushToDataLayer({ event: "test_event", foo: "bar" });
    expect(window.dataLayer).toContainEqual({ event: "test_event", foo: "bar" });
  });

  it("should track page_view on GA4 and PageView on Meta Pixel", () => {
    trackPageView("/products/helmet-1", "Cool Helmet");
    expect(window.dataLayer).toContainEqual({
      event: "page_view",
      page_location: "/products/helmet-1",
      page_title: "Cool Helmet",
    });
    expect(window.fbq).toHaveBeenCalledWith(
      "track",
      "PageView",
      undefined,
      { eventID: expect.stringMatching(/^pv_/) }
    );
  });

  it("should track view_item for product view", () => {
    trackViewItem({
      id: "prod_1",
      name: "SMK Helmet",
      category: "Helmets",
      price: 5499,
      brand: "SMK",
    });

    expect(window.dataLayer).toContainEqual(
      expect.objectContaining({
        event: "view_item",
        ecommerce: {
          currency: "INR",
          value: 5499,
          items: [
            expect.objectContaining({
              item_id: "prod_1",
              item_name: "SMK Helmet",
              item_category: "Helmets",
              price: 5499,
            }),
          ],
        },
      })
    );

    expect(window.fbq).toHaveBeenCalledWith(
      "track",
      "ViewContent",
      expect.objectContaining({
        content_name: "SMK Helmet",
        content_ids: ["prod_1"],
        content_type: "product",
        value: 5499,
        currency: "INR",
      }),
      { eventID: expect.stringMatching(/^vc_/) }
    );
  });

  it("should track add_to_cart with quantity calculation", () => {
    trackAddToCart({
      id: "prod_1",
      name: "Riding Gloves",
      category: "Gloves",
      price: 1500,
      quantity: 2,
    });

    expect(window.dataLayer).toContainEqual(
      expect.objectContaining({
        event: "add_to_cart",
        ecommerce: {
          currency: "INR",
          value: 3000,
          items: [
            expect.objectContaining({
              item_id: "prod_1",
              quantity: 2,
              price: 1500,
            }),
          ],
        },
      })
    );

    expect(window.fbq).toHaveBeenCalledWith(
      "track",
      "AddToCart",
      expect.objectContaining({
        content_name: "Riding Gloves",
        content_ids: ["prod_1"],
        content_type: "product",
        contents: [{ id: "prod_1", quantity: 2, item_price: 1500 }],
        value: 3000,
        currency: "INR",
      }),
      { eventID: expect.stringMatching(/^atc_/) }
    );
  });

  it("should track remove_from_cart", () => {
    trackRemoveFromCart({
      id: "prod_1",
      name: "Riding Gloves",
      price: 1500,
      quantity: 1,
    });

    expect(window.dataLayer).toContainEqual(
      expect.objectContaining({
        event: "remove_from_cart",
        ecommerce: {
          currency: "INR",
          value: 1500,
          items: [expect.objectContaining({ item_id: "prod_1" })],
        },
      })
    );
  });

  it("should track begin_checkout", () => {
    trackBeginCheckout(
      [
        { id: "p1", name: "Helmet", price: 5000, quantity: 1 },
        { id: "p2", name: "Gloves", price: 2000, quantity: 2 },
      ],
      9000
    );

    expect(window.dataLayer).toContainEqual(
      expect.objectContaining({
        event: "begin_checkout",
        ecommerce: {
          currency: "INR",
          value: 9000,
          items: expect.any(Array),
        },
      })
    );

    expect(window.fbq).toHaveBeenCalledWith(
      "track",
      "InitiateCheckout",
      expect.objectContaining({
        content_ids: ["p1", "p2"],
        content_type: "product",
        contents: [
          { id: "p1", quantity: 1, item_price: 5000 },
          { id: "p2", quantity: 2, item_price: 2000 },
        ],
        num_items: 3,
        value: 9000,
        currency: "INR",
      }),
      { eventID: expect.stringMatching(/^ic_/) }
    );
  });

  it("should track purchase with eventID for Meta CAPI deduplication", () => {
    trackPurchase(
      {
        orderId: "ORD-998877",
        total: 7500,
        tax: 900,
        shipping: 100,
        items: [{ id: "p1", name: "Helmet", price: 6500, quantity: 1 }],
      },
      "evt_998877"
    );

    expect(window.dataLayer).toContainEqual(
      expect.objectContaining({
        event: "purchase",
        ecommerce: {
          transaction_id: "ORD-998877",
          value: 7500,
          tax: 900,
          shipping: 100,
          currency: "INR",
          coupon: undefined,
          items: expect.any(Array),
        },
      })
    );

    expect(window.fbq).toHaveBeenCalledWith(
      "track",
      "Purchase",
      expect.objectContaining({
        value: 7500,
        currency: "INR",
      }),
      { eventID: "evt_998877" }
    );
  });

  it("should track search terms", () => {
    trackSearch("carbon helmet");
    expect(window.dataLayer).toContainEqual({
      event: "search",
      search_term: "carbon helmet",
    });
    expect(window.fbq).toHaveBeenCalledWith(
      "track",
      "Search",
      { search_string: "carbon helmet" },
      { eventID: expect.stringMatching(/^srch_/) }
    );
  });

  it("should resolve catalog content IDs matching /feed/facebook.csv SKUs", () => {
    // Explicit variant SKU wins over MongoDB ObjectId
    expect(
      resolveCatalogContentId({
        sku: "HGBAH-S-Black/Red",
        variantId: "HGBAH-S-Black/Red",
        productSku: "HGBAH",
        productId: "67a1b2c3d4e5f67890123456",
      })
    ).toBe("HGBAH-S-Black/Red");

    // Legacy cart item with variant SKU in variantId beats MongoDB ObjectId
    expect(
      resolveCatalogContentId({
        variantId: "HGBAH-M-Black/Green",
        productSku: "HGBAH",
        productId: "67a1b2c3d4e5f67890123456",
      })
    ).toBe("HGBAH-M-Black/Green");

    // Simple product prefers productSku over MongoDB ObjectId
    expect(
      resolveCatalogContentId({
        productSku: "SIMPLE-GLOVE-01",
        productId: "67a1b2c3d4e5f67890123456",
      })
    ).toBe("SIMPLE-GLOVE-01");

    // Skips synthetic `${color}-${size}` variantId fallback in favor of productSku
    expect(
      resolveCatalogContentId({
        variantId: "Black-M",
        selectedColor: "Black",
        selectedSize: "M",
        productSku: "HGBAH",
        productId: "67a1b2c3d4e5f67890123456",
      })
    ).toBe("HGBAH");

    // Last-resort fallback to productId when no SKU exists anywhere
    expect(
      resolveCatalogContentId({
        productId: "67a1b2c3d4e5f67890123456",
      })
    ).toBe("67a1b2c3d4e5f67890123456");
  });

  it("should track ViewCategory on Meta Pixel and view_item_list on GA4", () => {
    trackViewCategory("Motorcycle Helmets", {
      categoryId: "motorcycle-helmets",
      items: [{ id: "HGBAH-S-Black/Red", name: "Axor Apex Hunter", price: 5498 }],
    });

    expect(window.dataLayer).toContainEqual(
      expect.objectContaining({
        event: "view_item_list",
        ecommerce: {
          item_list_id: "motorcycle-helmets",
          item_list_name: "Motorcycle Helmets",
          items: [
            expect.objectContaining({
              item_id: "HGBAH-S-Black/Red",
              item_name: "Axor Apex Hunter",
              price: 5498,
            }),
          ],
        },
      })
    );

    expect(window.fbq).toHaveBeenCalledWith(
      "trackCustom",
      "ViewCategory",
      {
        content_name: "Motorcycle Helmets",
        content_category: "Motorcycle Helmets",
        content_ids: ["HGBAH-S-Black/Red"],
        content_type: "product",
      },
      { eventID: expect.stringMatching(/^vcat_/) }
    );
  });

  it("should emit product_group content_type on ViewContent when requested", () => {
    trackViewItem(
      {
        id: "HGBAH",
        name: "Axor Apex Hunter Helmets - Gloss",
        price: 5498,
        contentType: "product_group",
      },
      "vc_custom_1"
    );
    expect(window.fbq).toHaveBeenCalledWith(
      "track",
      "ViewContent",
      expect.objectContaining({
        content_ids: ["HGBAH"],
        content_type: "product_group",
        value: 5498,
        currency: "INR",
      }),
      { eventID: "vc_custom_1" }
    );
  });
});

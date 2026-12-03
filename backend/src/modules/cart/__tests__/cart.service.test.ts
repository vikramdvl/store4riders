import { describe, it, expect, vi, beforeEach } from "vitest";
import { CartService } from "../cart.service";
import { CartRepository } from "../cart.repository";
import { ProductRepository } from "../../product/product.repository";
import { SettingRepository } from "../../settings/setting.repository";
import { removeCartItemSchema, updateCartItemSchema } from "@store4riders/shared-validation";

vi.mock("../cart.repository");
vi.mock("../../product/product.repository");
vi.mock("../../settings/setting.repository");

describe("CartService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(SettingRepository.getSettings).mockResolvedValue({
      gstPricingMode: "inclusive",
      freeShippingThreshold: 1000,
      shippingCost: 100,
      taxRate: 18,
    } as any);

    vi.mocked(ProductRepository.findById).mockImplementation(async (id: string) => ({
      _id: id,
      id: id,
      name: `Product ${id}`,
      basePrice: 5000,
      specialPrice: null,
      images: [{ id: "img-1", url: "/img.jpg", altText: "Jacket" }],
      slug: `product-${id}`,
      taxClassName: "Standard",
      allowBackorders: false,
    } as any));
  });

  it("should remove item by itemId correctly and persist clean data", async () => {
    const existingCart = {
      _id: "cart-doc-123",
      userId: "user-1",
      items: [
        { id: "item-1", productId: "prod-1", variantId: "var-1", quantity: 1 },
        { id: "item-2", productId: "prod-2", variantId: "var-2", quantity: 2 },
      ],
      summary: { subtotal: 5000, tax: 0, shipping: 0, total: 5000 },
    };

    vi.mocked(CartRepository.findByUserId).mockResolvedValue(existingCart as any);
    vi.mocked(CartRepository.upsert).mockImplementation(async (userId, data) => data as any);

    const result = await CartService.removeItem("user-1", "prod-1", "var-1", "item-1");

    expect(result.items).toHaveLength(1);
    expect(result.items[0].id).toBe("item-2");
    expect(CartRepository.upsert).toHaveBeenCalledWith(
      "user-1",
      expect.objectContaining({
        items: expect.arrayContaining([expect.objectContaining({ id: "item-2" })]),
      })
    );
  });

  it("should remove item by productId when variant is null or undefined", async () => {
    const existingCart = {
      _id: "cart-doc-123",
      userId: "user-1",
      items: [
        { id: "item-1", productId: "prod-1", variantId: undefined, quantity: 1 },
        { id: "item-2", productId: "prod-2", variantId: "var-2", quantity: 2 },
      ],
      summary: { subtotal: 5000, tax: 0, shipping: 0, total: 5000 },
    };

    vi.mocked(CartRepository.findByUserId).mockResolvedValue(existingCart as any);
    vi.mocked(CartRepository.upsert).mockImplementation(async (userId, data) => data as any);

    // Call removeItem with null variantId
    const result = await CartService.removeItem("user-1", "prod-1", null);

    expect(result.items).toHaveLength(1);
    expect(result.items[0].id).toBe("item-2");
  });

  it("should remove item when updateQuantity is called with quantity <= 0", async () => {
    const existingCart = {
      _id: "cart-doc-123",
      userId: "user-1",
      items: [
        { id: "item-1", productId: "prod-1", variantId: "var-1", quantity: 1 },
      ],
      summary: { subtotal: 5000, tax: 0, shipping: 0, total: 5000 },
    };

    vi.mocked(CartRepository.findByUserId).mockResolvedValue(existingCart as any);
    vi.mocked(CartRepository.upsert).mockImplementation(async (userId, data) => data as any);

    const result = await CartService.updateQuantity("user-1", "prod-1", 0, "var-1");

    expect(result.items).toHaveLength(0);
  });

  it("should successfully parse removeCartItemSchema with null variantId and itemId", () => {
    const payload = {
      productId: "prod-123",
      variantId: null,
      itemId: null,
    };

    const parsed = removeCartItemSchema.parse(payload);
    expect(parsed.productId).toBe("prod-123");
    expect(parsed.variantId).toBeNull();
    expect(parsed.itemId).toBeNull();
  });

  it("should successfully parse updateCartItemSchema with null variantId", () => {
    const payload = {
      productId: "prod-123",
      variantId: null,
      quantity: 3,
    };

    const parsed = updateCartItemSchema.parse(payload);
    expect(parsed.productId).toBe("prod-123");
    expect(parsed.variantId).toBeNull();
    expect(parsed.quantity).toBe(3);
  });

  it("should reject addItem when quantity exceeds product maxCartQty limit", async () => {
    vi.mocked(CartRepository.findByUserId).mockResolvedValue({
      _id: "cart-doc-123",
      userId: "user-1",
      items: [],
      summary: { subtotal: 0, tax: 0, shipping: 0, total: 0 },
    } as any);
    vi.mocked(ProductRepository.findById).mockResolvedValue({
      _id: "prod-capped",
      id: "prod-capped",
      name: "Limited Helmet",
      basePrice: 5000,
      qty: 50,
      maxCartQty: 2,
      minCartQty: 1,
      allowBackorders: false,
    } as any);

    await expect(
      CartService.addItem("user-1", {
        id: "item-1",
        productId: "prod-capped",
        quantity: 3,
      } as any)
    ).rejects.toThrow("Maximum 2 units allowed per order");
  });

  it("should reject updateQuantity when quantity is below product minCartQty limit", async () => {
    vi.mocked(CartRepository.findByUserId).mockResolvedValue({
      _id: "cart-doc-123",
      userId: "user-1",
      items: [{ id: "item-1", productId: "prod-min", variantId: "var-1", quantity: 3 }],
      summary: { subtotal: 15000, tax: 0, shipping: 0, total: 15000 },
    } as any);
    vi.mocked(ProductRepository.findById).mockResolvedValue({
      _id: "prod-min",
      id: "prod-min",
      name: "Twin Pack Visor",
      basePrice: 1000,
      qty: 20,
      minCartQty: 2,
      allowBackorders: false,
    } as any);

    await expect(
      CartService.updateQuantity("user-1", "prod-min", 1, "var-1")
    ).rejects.toThrow("Minimum order quantity for Twin Pack Visor is 2 units");
  });

  it("should use variant.specialPrice instead of variant.price when recalculating cart summary", async () => {
    vi.mocked(ProductRepository.findById).mockResolvedValue({
      _id: "prod-sale-var",
      id: "prod-sale-var",
      name: "Test E2E Jacket",
      basePrice: 5000,
      specialPrice: 4500,
      qty: 10,
      variants: [
        {
          id: "var-m",
          sku: "TEST-E2E-VAR-M",
          price: 5000,
          specialPrice: 3899,
          stock: 5,
        },
      ],
    } as any);

    const updatedCart = await CartService.recalculateSummary({
      userId: "user-1",
      items: [
        {
          id: "item-1",
          productId: "prod-sale-var",
          variantId: "test-e2e-var-m",
          quantity: 2,
        } as any,
      ],
      summary: { subtotal: 0, tax: 0, shipping: 0, total: 0 },
    } as any);

    expect(updatedCart.summary.subtotal).toBe(3899 * 2);
    expect((updatedCart.items[0] as any).price).toBe(3899);
    expect(updatedCart.items[0].product?.price).toBe(3899);
    expect(updatedCart.items[0].product?.basePrice).toBe(5000);
    expect(updatedCart.items[0].product?.specialPrice).toBe(3899);
  });
});

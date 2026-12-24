import { CartRepository } from "./cart.repository";
import { ProductRepository } from "../product/product.repository";
import { SettingRepository } from "../settings/setting.repository";
import { ICart, ICartItem } from "@store4riders/shared-types";
import { calculateTax, calculateInclusiveTax, getTaxRateFromClass, resolveOrderQuantityBounds, findMatchingEmbeddedVariant, resolveActiveSpecialPrice } from "@store4riders/shared-utils";
import { ValidationError } from "@/core/errors/AppError";

/**
 * @class CartService
 * @description Core business logic for Shopping Cart.
 * Highlights:
 * - Upserts carts automatically for new users.
 * - Auto-merges items if the same variant is added twice.
 * - Dynamically recalculates totals, GST tax, and shipping on every action.
 */
export class CartService {

  private static async resolveItemVariantOrChild(
    product: any,
    variantId?: string | null
  ): Promise<{ matchedVariant: any | undefined; linkedChild: any | null }> {
    const cleanVariantId = variantId ? String(variantId).trim() : "";
    if (!cleanVariantId) {
      return { matchedVariant: undefined, linkedChild: null };
    }

    const embeddedMatch = findMatchingEmbeddedVariant(product.variants, cleanVariantId);
    if (embeddedMatch) {
      return { matchedVariant: embeddedMatch.variant, linkedChild: null };
    }

    const hasEmbeddedVariants = Array.isArray(product.variants) && product.variants.length > 0;
    const linkedChild =
      !hasEmbeddedVariants && typeof ProductRepository.findLinkedChildProduct === "function"
        ? await ProductRepository.findLinkedChildProduct(product, cleanVariantId)
        : null;

    return { matchedVariant: undefined, linkedChild };
  }

  private static async validateItemQuantityBounds(
    productId: string,
    variantId: string | null | undefined,
    targetQuantity: number
  ): Promise<void> {
    if (!productId) return;
    const product = await ProductRepository.findById(productId);
    if (!product) return;

    const { matchedVariant, linkedChild } = await this.resolveItemVariantOrChild(product, variantId);

    const stock = matchedVariant
      ? Number(matchedVariant.stock)
      : linkedChild
        ? typeof linkedChild.qty === "number"
          ? Number(linkedChild.qty)
          : linkedChild.stockStatus === 0
            ? 0
            : null
        : typeof (product as any).qty === "number"
          ? Number((product as any).qty)
          : product.stockStatus === 0
            ? 0
            : null;

    const bounds = resolveOrderQuantityBounds({
      stock,
      minCartQty: (product as any).minCartQty,
      maxCartQty: (product as any).maxCartQty,
      allowBackorders: linkedChild ? Boolean(linkedChild.allowBackorders || product.allowBackorders) : product.allowBackorders,
    });

    if (bounds.maxQty !== null && targetQuantity > bounds.maxQty) {
      const isOrderLimitCap =
        bounds.configuredMaxQty !== null && (stock === null || bounds.configuredMaxQty <= stock);
      throw new ValidationError(
        isOrderLimitCap
          ? `Maximum ${bounds.maxQty} unit${bounds.maxQty === 1 ? "" : "s"} allowed per order for ${product.name}`
          : bounds.maxQty === 0
            ? `${product.name} is currently out of stock`
            : `Only ${bounds.maxQty} unit${bounds.maxQty === 1 ? "" : "s"} available in stock for ${product.name}`
      );
    }

    if (targetQuantity < bounds.minQty) {
      throw new ValidationError(
        `Minimum order quantity for ${product.name} is ${bounds.minQty} units`
      );
    }
  }
  
  static async getCart(userId: string): Promise<ICart> {
    let cart = await CartRepository.findByUserId(userId);
    if (!cart) {
      cart = await CartRepository.upsert(userId, { items: [], summary: { subtotal: 0, tax: 0, shipping: 0, total: 0 } });
    }
    return this.recalculateSummary(cart);
  }

  static async addItem(userId: string, item: ICartItem): Promise<ICart> {
    const cart = await this.getCart(userId);
    
    const normVariantId = (item.variantId || "").trim().toLowerCase();
    const itemColor = (item.product?.selectedColor || "").trim().toLowerCase();
    const itemSize = (item.product?.selectedSize || "").trim().toLowerCase();
    const itemProdId = String(item.productId || item.product?.id || item.product?._id || "").trim();

    // Check if item exists in cart
    const existingIndex = cart.items.findIndex((i) => {
      const iProdId = String(i.productId || i.product?.id || i.product?._id || "").trim();
      const sameProduct =
        (iProdId && itemProdId && iProdId === itemProdId) ||
        (Boolean(i.product?.slug) && Boolean(item.product?.slug) && i.product.slug === item.product.slug);

      if (!sameProduct) return false;

      // 1. If both items have selectedColor and/or selectedSize, compare them directly
      const iColor = (i.product?.selectedColor || "").trim().toLowerCase();
      const iSize = (i.product?.selectedSize || "").trim().toLowerCase();
      if ((itemColor || itemSize) && (iColor || iSize)) {
        return iColor === itemColor && iSize === itemSize;
      }

      // 2. Otherwise match by variantId (treating legacy simple variantId===productId as empty)
      const iVariant = String(i.variantId || "").trim().toLowerCase();
      const prodIdLower = (iProdId || itemProdId).toLowerCase();
      const normStoredVar = !(iColor || iSize) && prodIdLower && iVariant === prodIdLower ? "" : iVariant;
      const normIncomingVar = !(itemColor || itemSize) && prodIdLower && normVariantId === prodIdLower ? "" : normVariantId;
      return normStoredVar === normIncomingVar;
    });

    if (existingIndex > -1) {
      const nextQuantity = cart.items[existingIndex].quantity + item.quantity;
      const existingVar = cart.items[existingIndex].variantId;
      const effectiveVar =
        !item.variantId && existingVar && itemProdId && String(existingVar).trim().toLowerCase() === itemProdId.toLowerCase()
          ? undefined
          : item.variantId || existingVar;
      await this.validateItemQuantityBounds(itemProdId || cart.items[existingIndex].productId, effectiveVar, nextQuantity);
      cart.items[existingIndex].quantity = nextQuantity;
      if (!item.variantId && existingVar && itemProdId && String(existingVar).trim().toLowerCase() === itemProdId.toLowerCase()) {
        cart.items[existingIndex].variantId = undefined;
      }
      if (item.product) {
        cart.items[existingIndex].product = {
          ...(cart.items[existingIndex].product || {}),
          ...item.product,
        };
      }
    } else {
      await this.validateItemQuantityBounds(itemProdId || item.productId, item.variantId, item.quantity);
      item.id = item.id || crypto.randomUUID();
      cart.items.push(item);
    }

    const updatedCart = await this.recalculateSummary(cart);
    return await CartRepository.upsert(userId, updatedCart);
  }

  static async updateQuantity(userId: string, productId: string, quantity: number, variantId?: string | null): Promise<ICart> {
    const cart = await this.getCart(userId);
    const normVariantId = (variantId || "").trim().toLowerCase();
    const pIdStr = String(productId).trim();

    const matchesItem = (i: ICartItem) => {
      const matchProd =
        String(i.productId).trim() === pIdStr ||
        (i.product && (
          String(i.product.id || "").trim() === pIdStr ||
          String(i.product._id || "").trim() === pIdStr ||
          String(i.product.slug || "").trim() === pIdStr
        ));
      const matchVar = String(i.variantId || "").trim().toLowerCase() === normVariantId;
      return matchProd && matchVar;
    };

    if (quantity <= 0) {
      cart.items = cart.items.filter((i) => !matchesItem(i));
    } else {
      const item = cart.items.find((i) => matchesItem(i));
      if (item) {
        await this.validateItemQuantityBounds(item.productId, item.variantId, quantity);
        item.quantity = quantity;
      }
    }

    const updatedCart = await this.recalculateSummary(cart);
    return await CartRepository.upsert(userId, updatedCart);
  }

  static async removeItem(userId: string, productId?: string, variantId?: string | null, itemId?: string | null): Promise<ICart> {
    const cart = await this.getCart(userId);
    const normVariantId = (variantId || "").trim().toLowerCase();
    const pIdStr = productId ? String(productId).trim() : null;

    cart.items = cart.items.filter((i) => {
      // 1. If itemId is provided, match by item.id OR item._id
      if (itemId) {
        if (i.id && String(i.id).trim() === String(itemId).trim()) return false;
        if ((i as any)._id && String((i as any)._id).trim() === String(itemId).trim()) return false;
      }

      // 2. If productId is provided, match by productId or product._id/id/slug
      if (pIdStr) {
        const matchesProductId =
          String(i.productId).trim() === pIdStr ||
          (i.product && (
            String(i.product.id || "").trim() === pIdStr ||
            String(i.product._id || "").trim() === pIdStr ||
            String(i.product.slug || "").trim() === pIdStr
          ));

        if (matchesProductId) {
          if (variantId !== undefined && variantId !== null && variantId !== "") {
            const iVariant = String(i.variantId || "").trim().toLowerCase();
            return iVariant !== normVariantId;
          }
          return false;
        }
      }
      return true;
    });

    const updatedCart = await this.recalculateSummary(cart);
    return await CartRepository.upsert(userId, updatedCart);
  }

  static async syncCart(userId: string, localItems: ICartItem[]): Promise<ICart> {
    const cart = await this.getCart(userId);

    for (const localItem of localItems) {
      const normVariantId = localItem.variantId || "";
      const existingIndex = cart.items.findIndex(
        (i) => i.productId === localItem.productId && (i.variantId || "") === normVariantId
      );
      if (existingIndex > -1) {
        let mergedQty = cart.items[existingIndex].quantity + localItem.quantity;
        const syncedProd = await ProductRepository.findById(localItem.productId);
        if (syncedProd) {
          const matchedVariant = normVariantId
            ? syncedProd.variants?.find(
                (v: any) =>
                  String(v.id || "").trim().toLowerCase() === normVariantId.toLowerCase() ||
                  String(v.sku || "").trim().toLowerCase() === normVariantId.toLowerCase()
              )
            : undefined;
          const stock = matchedVariant
            ? Number(matchedVariant.stock)
            : typeof (syncedProd as any).qty === "number"
              ? Number((syncedProd as any).qty)
              : syncedProd.stockStatus === 0
                ? 0
                : null;
          const bounds = resolveOrderQuantityBounds({
            stock,
            minCartQty: (syncedProd as any).minCartQty,
            maxCartQty: (syncedProd as any).maxCartQty,
            allowBackorders: syncedProd.allowBackorders,
          });
          if (bounds.maxQty !== null && bounds.maxQty > 0 && mergedQty > bounds.maxQty) {
            mergedQty = bounds.maxQty;
          }
          if (mergedQty < bounds.minQty) {
            mergedQty = bounds.maxQty !== null && bounds.maxQty > 0 ? Math.min(bounds.minQty, bounds.maxQty) : bounds.minQty;
          }
        }
        cart.items[existingIndex].quantity = mergedQty;
        if (localItem.product) {
          cart.items[existingIndex].product = {
            ...(cart.items[existingIndex].product || {}),
            ...localItem.product,
          };
        }
      } else {
        cart.items.push({
          ...localItem,
          id: localItem.id || crypto.randomUUID(),
        });
      }
    }

    const updatedCart = await this.recalculateSummary(cart);
    return await CartRepository.upsert(userId, updatedCart);
  }

  static async clearCart(userId: string, session?: any): Promise<void> {
    await CartRepository.clear(userId, session);
  }

  static async recalculateSummary(cart: ICart): Promise<ICart> {
    let subtotal = 0;

    for (const item of cart.items) {
      const product = await ProductRepository.findById(item.productId);
      if (product) {
        const now = new Date();
        const parentDates = {
          specialPriceFromDate: product.specialPriceFromDate,
          specialPriceToDate: product.specialPriceToDate,
        };
        const activeRootSpecial = resolveActiveSpecialPrice(product, now);
        let price = activeRootSpecial ?? product.basePrice;
        let matchedVariantStock: number | undefined;
        let resolvedBasePrice = product.basePrice;
        let resolvedSpecialPrice: number | undefined = activeRootSpecial;
        const { matchedVariant: variant, linkedChild } = await this.resolveItemVariantOrChild(
          product,
          item.variantId
        );
        if (variant) {
          if (typeof variant.stock === "number") matchedVariantStock = variant.stock;
          if (variant.price && variant.price > 0) {
            resolvedBasePrice = variant.price;
          }
          const activeVariantSpecial = resolveActiveSpecialPrice(
            {
              basePrice: resolvedBasePrice,
              specialPrice: variant.specialPrice,
              specialPriceFromDate: variant.specialPriceFromDate,
              specialPriceToDate: variant.specialPriceToDate,
            },
            now,
            parentDates
          );
          if (activeVariantSpecial !== undefined) {
            resolvedSpecialPrice = activeVariantSpecial;
            price = activeVariantSpecial;
          } else if (variant.price && variant.price > 0) {
            resolvedSpecialPrice = undefined;
            price = variant.price;
          }
        } else if (linkedChild) {
          if (typeof linkedChild.qty === "number") matchedVariantStock = linkedChild.qty;
          const childBase = Number(linkedChild.basePrice || 0);
          const activeChildSpecial = resolveActiveSpecialPrice(linkedChild, now, parentDates);
          if (childBase > 0) resolvedBasePrice = childBase;
          if (activeChildSpecial !== undefined) {
            resolvedSpecialPrice = activeChildSpecial;
            price = activeChildSpecial;
          } else if (childBase > 0) {
            resolvedSpecialPrice = undefined;
            price = childBase;
          }
        }
        (item as any).price = price;
        subtotal += price * item.quantity;
        
        // Calculate per-item tax
        const settings = await SettingRepository.getSettings();
        const isInclusive = settings.gstPricingMode !== "exclusive";
        const defaultTaxRate = typeof settings.taxRate === "number" ? settings.taxRate : 18;
        const itemTaxRate = getTaxRateFromClass(product.taxClassName, defaultTaxRate);
        const itemTotal = price * item.quantity;
        const itemTax = isInclusive
          ? calculateInclusiveTax(itemTotal, itemTaxRate).taxAmount
          : calculateTax(itemTotal, itemTaxRate);
        
        const rawShipCost =
          product.attributes instanceof Map
            ? product.attributes.get("ship_cost")
            : (product.attributes as any)?.ship_cost;
        const itemShipCost = Number(rawShipCost) || Number((product as any).shippingFee) || 0;
        const isItemFreeShipping = itemShipCost > 0 ? false : Boolean(product.isFreeShipping);

        // Enrich product details so all devices receive full render data
        // Spread existing snapshot first so fresh DB fields (price, stock, min/maxCartQty) always win
        item.product = {
          ...(item.product || {}),
          _id: String((product as any)._id || (product as any).id),
          id: String((product as any)._id || (product as any).id),
          name: product.name,
          basePrice: resolvedBasePrice,
          price: price,
          specialPrice: resolvedSpecialPrice,
          images: product.images || [],
          image: product.images?.[0]?.url || (item.product?.image || ""),
          slug: product.slug,
          brand: (product as any).brand,
          categoryId: (product as any).categoryId,
          categorySlugs: (product as any).categorySlugs || [],
          taxClassName: product.taxClassName,
          isFreeShipping: isItemFreeShipping,
          shippingFee: itemShipCost > 0 ? itemShipCost : 0,
          allowBackorders: product.allowBackorders,
          minCartQty: (product as any).minCartQty ?? null,
          maxCartQty: (product as any).maxCartQty ?? null,
          maxStock: matchedVariantStock ?? (typeof (product as any).qty === "number" ? (product as any).qty : undefined),
          weight: product.weight,
          weightUnit: (product as any).weightUnit || "kg",
        };
        // Pass the calculated tax back up
        (item as any).calculatedTax = itemTax;
      }
    }

    const settings = await SettingRepository.getSettings();
    const isInclusive = settings.gstPricingMode !== "exclusive";
    const freeShippingThreshold = settings.freeShippingThreshold;
    const shippingCost = settings.shippingCost;
    const defaultTaxRate = typeof settings.taxRate === "number" ? settings.taxRate : 18;

    let totalTax = 0;
    for (const item of cart.items) {
      if ((item as any).calculatedTax !== undefined) {
        totalTax += (item as any).calculatedTax;
        delete (item as any).calculatedTax;
      } else {
        // Fallback for edge cases
        const itemPrice = ((item.product as any)?.price || 0) * item.quantity;
        totalTax += isInclusive
          ? calculateInclusiveTax(itemPrice, defaultTaxRate).taxAmount
          : calculateTax(itemPrice, defaultTaxRate);
      }
    }

    const qualifiesForFreeShipping = freeShippingThreshold > 0 && subtotal >= freeShippingThreshold;
    const shipping = qualifiesForFreeShipping ? 0 : (subtotal > 0 ? shippingCost : 0);
    const total = isInclusive
      ? subtotal + shipping
      : subtotal + totalTax + shipping;

    cart.summary = { subtotal, tax: totalTax, shipping, total };
    return cart;
  }

  private static isProcessingAbandonedCarts = false;

  /**
   * Sends 1st (1h–48h) and 2nd (48h–72h / 2-day) WhatsApp abandoned cart reminders
   * for logged-in user carts with valid phone numbers and no subsequent confirmed order.
   */
  static async processAbandonedCartReminders(): Promise<{
    checked: number;
    reminder1Sent: number;
    reminder2Sent: number;
  }> {
    const metrics = { checked: 0, reminder1Sent: 0, reminder2Sent: 0 };
    if (this.isProcessingAbandonedCarts) return metrics;

    const waEnabled =
      Boolean((process.env.WHATSAPP_PROVIDER || "").trim()) &&
      Boolean((process.env.WHATSAPP_TEMPLATE_ABANDONED_CART || "").trim());
    const { isEmailConfigured } = await import("../../core/email/ses");
    const emailEnabled = isEmailConfigured();
    if (!waEnabled && !emailEnabled) {
      return metrics;
    }
    if (
      typeof CartRepository.findAbandonedCartsForReminder1 !== "function" ||
      typeof CartRepository.findAbandonedCartsForReminder2 !== "function"
    ) {
      return metrics;
    }

    this.isProcessingAbandonedCarts = true;
    try {
      const now = Date.now();
      const oneHourAgo = new Date(now - 60 * 60 * 1000);
      const fortyEightHoursAgo = new Date(now - 48 * 60 * 60 * 1000);
      const seventyTwoHoursAgo = new Date(now - 72 * 60 * 60 * 1000);

      const [
        { UserRepository },
        { OrderModel },
        { buildOrderItemsSummary, sendAbandonedCartWhatsApp },
        { addEmailJob },
        { EmailSubjects, renderAbandonedCartEmail },
        { logger },
      ] = await Promise.all([
        import("../user/user.repository"),
        import("../order/order.model"),
        import("../../core/notifications/whatsapp"),
        import("../../core/queue/email.queue"),
        import("../../core/email/emailTemplates"),
        import("../../core/utils/logger"),
      ]);

      const [stage1Carts, stage2Carts] = await Promise.all([
        CartRepository.findAbandonedCartsForReminder1(oneHourAgo, fortyEightHoursAgo, 30),
        CartRepository.findAbandonedCartsForReminder2(fortyEightHoursAgo, seventyTwoHoursAgo, 30),
      ]);

      const frontendBase = (process.env.FRONTEND_URL || "https://store4riders.com").trim().replace(/\/+$/, "");

      const processStage = async (
        carts: any[],
        field: "abandonedReminder1SentAt" | "abandonedReminder2SentAt",
        stageNum: 1 | 2
      ) => {
        for (const cart of carts) {
          const cartId = String(cart?._id || cart?.id || "").trim();
          const userId = String(cart?.userId || "").trim();
          if (!cartId || !userId || !cart?.updatedAt || !Array.isArray(cart?.items) || cart.items.length === 0) {
            continue;
          }
          metrics.checked++;

          try {
            const user = await UserRepository.findById(userId);
            if (!user) continue;
            const canSendWa = waEnabled && Boolean(user.phone);
            const canSendEmail = emailEnabled && Boolean(user.email);
            if (!canSendWa && !canSendEmail) continue;

            const cartUpdatedDate =
              cart.updatedAt instanceof Date ? cart.updatedAt : new Date(cart.updatedAt);
            const userIdentifiers: Record<string, any>[] = [{ userId }];
            const rawPhone = String(user.phone || "").trim();
            const phoneDigits = rawPhone.replace(/\D/g, "");
            const last10 = phoneDigits.length >= 10 ? phoneDigits.slice(-10) : "";
            if (last10) {
              const phoneVariants = Array.from(
                new Set([rawPhone, last10, `91${last10}`, `+91${last10}`].filter(Boolean))
              );
              userIdentifiers.push({ "shippingAddress.phone": { $in: phoneVariants } });
            } else if (rawPhone) {
              userIdentifiers.push({ "shippingAddress.phone": rawPhone });
            }

            const userEmail = String(user.email || "").trim().toLowerCase();
            if (userEmail) {
              userIdentifiers.push({ customerEmail: userEmail });
              userIdentifiers.push({ guestEmail: userEmail });
              userIdentifiers.push({ "shippingAddress.email": userEmail });
            }

            // Skip if customer already entered checkout/payment (ANY order status: pending_payment,
            // failed, confirmed, etc.) since cart was last updated, or recently got payment_failed WA/email.
            const recentCheckoutOrOrder = await OrderModel.exists({
              $and: [
                { $or: userIdentifiers },
                {
                  $or: [
                    { createdAt: { $gte: cartUpdatedDate } },
                    {
                      paymentFailedWaSentAt: {
                        $gte: new Date(cartUpdatedDate.getTime() - 60 * 60 * 1000),
                      },
                    },
                    {
                      paymentFailedEmailSentAt: {
                        $gte: new Date(cartUpdatedDate.getTime() - 60 * 60 * 1000),
                      },
                    },
                  ],
                },
              ],
            });
            if (recentCheckoutOrOrder) continue;

            const claimed = await CartRepository.claimAbandonedReminder(cartId, cart.updatedAt, field);
            if (!claimed) continue;

            let waSent = false;
            let waSkipped = true;
            if (canSendWa) {
              const res = await sendAbandonedCartWhatsApp(cart, user);
              waSent = Boolean(res.sent);
              waSkipped = Boolean(res.skipped);
            }

            let emailSent = false;
            let emailFailed = false;
            if (canSendEmail && user?.email) {
              try {
                const itemsSummary = await buildOrderItemsSummary({ items: cart.items });
                const customerName =
                  [user.firstName, user.lastName].filter(Boolean).join(" ").trim() ||
                  (user as any).name ||
                  "Rider";
                const html = renderAbandonedCartEmail({
                  customerName,
                  itemsSummary,
                  cartUrl: `${frontendBase}/cart`,
                });
                await addEmailJob(String(user.email).trim(), EmailSubjects.abandonedCart(), html);
                emailSent = true;
              } catch (emailErr: any) {
                emailFailed = true;
                logger.warn(
                  `[CartService] Abandoned cart email failed for user ${userId}: ${emailErr?.message || "Unknown error"}`
                );
              }
            }

            if (waSent || emailSent) {
              if (stageNum === 1) metrics.reminder1Sent++;
              else metrics.reminder2Sent++;
            } else if ((!waSkipped || emailFailed) && !waSent && !emailSent) {
              await CartRepository.releaseAbandonedReminder(cartId, field).catch(() => {});
            }
          } catch (err: any) {
            logger.warn(`[CartService] Abandoned cart reminder failed for user ${userId}: ${err?.message || "Unknown error"}`);
          }
        }
      };

      await processStage(stage1Carts, "abandonedReminder1SentAt", 1);
      await processStage(stage2Carts, "abandonedReminder2SentAt", 2);

      if (metrics.reminder1Sent > 0 || metrics.reminder2Sent > 0) {
        logger.info(
          `[CartService] Abandoned cart WhatsApp complete: checked=${metrics.checked}, reminder1=${metrics.reminder1Sent}, reminder2=${metrics.reminder2Sent}`
        );
      }

      return metrics;
    } finally {
      this.isProcessingAbandonedCarts = false;
    }
  }
}

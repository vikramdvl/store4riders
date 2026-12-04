import { create } from "zustand";
import { persist } from "zustand/middleware";

export const MAX_COMPARE_ITEMS = 4;

export interface CompareSpecItem {
  key: string;
  label: string;
  value: string;
}

export interface CompareProductItem {
  id: string;
  slug: string;
  name: string;
  brand?: string;
  category?: string;
  priceFormatted: string;
  originalPriceFormatted?: string;
  discountBadge?: string;
  imageUrl: string;
  rating?: number;
  reviewCount?: number;
  stockStatus?: number;
  isFreeShipping?: boolean;
  shippingFee?: number;
  sku?: string;
  specifications?: CompareSpecItem[];
}

interface CompareState {
  items: CompareProductItem[];
  toggleItem: (item: CompareProductItem) => { added: boolean; error?: string };
  removeItem: (id: string) => void;
  clearAll: () => void;
}

export const useCompareStore = create<CompareState>()(
  persist(
    (set, get) => ({
      items: [],

      toggleItem: (item) => {
        const current = get().items;
        const exists = current.some((p) => p.id === item.id || p.slug === item.slug);
        if (exists) {
          set({
            items: current.filter((p) => p.id !== item.id && p.slug !== item.slug),
          });
          return { added: false };
        }

        if (current.length >= MAX_COMPARE_ITEMS) {
          return {
            added: false,
            error: `You can compare up to ${MAX_COMPARE_ITEMS} products at a time`,
          };
        }

        set({ items: [...current, item] });
        return { added: true };
      },

      removeItem: (id) =>
        set((state) => ({
          items: state.items.filter((p) => p.id !== id),
        })),

      clearAll: () => set({ items: [] }),
    }),
    { name: "store4riders-compare" }
  )
);

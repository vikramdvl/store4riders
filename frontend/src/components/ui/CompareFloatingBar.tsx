"use client";

import React from "react";
import Link from "next/link";
import CdnImage from "@/components/ui/CdnImage";
import { usePathname } from "next/navigation";
import { Scale, X, ArrowRight } from "lucide-react";
import { useCompareStore, MAX_COMPARE_ITEMS } from "@/stores/useCompareStore";

export function CompareFloatingBar() {
  const pathname = usePathname();
  const items = useCompareStore((s) => s.items);
  const removeItem = useCompareStore((s) => s.removeItem);
  const clearAll = useCompareStore((s) => s.clearAll);

  if (!items.length || pathname === "/compare" || pathname.startsWith("/admin")) {
    return null;
  }

  return (
    <div className="fixed bottom-20 md:bottom-4 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-1.5rem)] max-w-2xl px-1">
      <div className="bg-neutral-950/95 backdrop-blur-md text-white border border-neutral-800 rounded-2xl shadow-2xl px-3 py-2.5 sm:px-4 sm:py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="hidden sm:flex items-center gap-1.5 text-xs font-bold text-neutral-200 shrink-0">
            <Scale className="w-4 h-4 text-amber-400" />
            <span>
              Compare ({items.length}/{MAX_COMPARE_ITEMS})
            </span>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            {items.map((item) => (
              <div
                key={item.id}
                className="relative w-10 h-10 rounded-lg bg-white overflow-hidden border border-neutral-700 shrink-0 group"
                title={item.name}
              >
                <CdnImage
                  src={item.imageUrl || "/no-image.svg"}
                  alt={item.name}
                  fill
                  sizes="40px"
                  className="object-contain p-0.5"
                  unoptimized
                />
                <button
                  type="button"
                  onClick={() => removeItem(item.id)}
                  aria-label={`Remove ${item.name} from compare`}
                  className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-neutral-900/90 text-white flex items-center justify-center hover:bg-red-600 transition-colors"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={clearAll}
            className="text-[11px] sm:text-xs font-semibold text-neutral-400 hover:text-white px-2 py-1.5 transition-colors cursor-pointer"
          >
            Clear
          </button>
          <Link
            href="/compare"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand hover:opacity-90 text-white text-xs font-bold transition-opacity whitespace-nowrap"
          >
            <span>Compare ({items.length})</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}

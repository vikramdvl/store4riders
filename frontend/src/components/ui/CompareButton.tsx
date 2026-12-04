"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Scale } from "lucide-react";
import { toast } from "sonner";
import {
  useCompareStore,
  CompareProductItem,
  MAX_COMPARE_ITEMS,
} from "@/stores/useCompareStore";

interface CompareButtonProps {
  item: CompareProductItem;
  size?: "sm" | "md";
  showCompareLink?: boolean;
  className?: string;
}

export const CompareButton: React.FC<CompareButtonProps> = ({
  item,
  size = "md",
  showCompareLink = false,
  className = "",
}) => {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const items = useCompareStore((s) => s.items);
  const toggleItem = useCompareStore((s) => s.toggleItem);

  useEffect(() => {
    setMounted(true);
  }, []);

  const isSelected =
    mounted && items.some((p) => p.id === item.id || p.slug === item.slug);

  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const result = toggleItem(item);
    if (result.error) {
      toast.error(result.error);
      return;
    }

    const nextCount = result.added ? items.length + 1 : Math.max(0, items.length - 1);
    if (result.added) {
      if (nextCount >= 2) {
        toast.success(`Added to compare (${nextCount}/${MAX_COMPARE_ITEMS})`, {
          action: {
            label: "Compare Now",
            onClick: () => router.push("/compare"),
          },
        });
      } else {
        toast.success(`Added to compare (1/${MAX_COMPARE_ITEMS}) — add 1 more to compare`);
      }
    } else {
      toast.info("Removed from compare");
    }
  };

  const sizeClasses = size === "sm" ? "w-7 h-7" : "w-8 h-8";
  const iconClasses = size === "sm" ? "w-3.5 h-3.5" : "w-4 h-4";

  return (
    <div className="inline-flex items-center gap-1.5">
      {showCompareLink && isSelected && items.length >= 2 && (
        <Link
          href="/compare"
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-neutral-900 text-white text-[11px] font-bold hover:bg-brand transition-colors whitespace-nowrap"
        >
          Compare ({items.length}) &rarr;
        </Link>
      )}
      <button
        type="button"
        suppressHydrationWarning
        onClick={handleClick}
        aria-label={isSelected ? "Remove from compare" : "Add to compare"}
        title={isSelected ? "Remove from compare" : "Add to compare"}
        className={`flex items-center justify-center rounded-full transition-all active:scale-95 border ${sizeClasses} ${
          isSelected
            ? "text-white bg-neutral-900 border-neutral-900 shadow-sm"
            : "text-neutral-500 bg-white/95 border-neutral-200 hover:text-neutral-900 hover:border-neutral-400"
        } ${className}`}
      >
        <Scale className={iconClasses} />
      </button>
    </div>
  );
};

"use client";

import React, { useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { QueryClientContext } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiClient } from "@/core/api/client";
import { useWishlist } from "@/core/hooks/useWishlist";
import { useAuthStore } from "@/stores/useAuthStore";

interface WishlistIconButtonProps {
  productId: string;
  size?: "sm" | "md";
  className?: string;
}

const HeartSvg: React.FC<{ filled: boolean; className: string }> = ({
  filled,
  className,
}) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill={filled ? "currentColor" : "none"}
    viewBox="0 0 24 24"
    strokeWidth={filled ? 0 : 2}
    stroke="currentColor"
    className={className}
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z"
    />
  </svg>
);

const WishlistIconButtonWithQuery: React.FC<WishlistIconButtonProps> = ({
  productId,
  size = "sm",
  className = "",
}) => {
  const router = useRouter();
  const queryClient = useContext(QueryClientContext)!;
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const { data: wishlistIds = [] } = useWishlist();
  const [isWishlisted, setIsWishlisted] = useState(false);

  useEffect(() => {
    setIsWishlisted(Array.isArray(wishlistIds) && wishlistIds.includes(productId));
  }, [wishlistIds, productId]);

  const handleToggle = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (!isAuthenticated) {
      toast.error("Please login to save to wishlist");
      const currentPath =
        typeof window !== "undefined" ? window.location.pathname : "/products";
      router.push(`/login?redirect=${encodeURIComponent(currentPath)}`);
      return;
    }

    const prev = isWishlisted;
    setIsWishlisted(!prev);

    apiClient
      .post("/wishlist/toggle", { productId })
      .then((res) => {
        queryClient.invalidateQueries({ queryKey: ["wishlist_ids"] });
        queryClient.invalidateQueries({ queryKey: ["wishlist"] });
        if (res.data?.data?.added || !prev) {
          toast.success("Saved to wishlist!");
        } else {
          toast.info("Removed from wishlist");
        }
      })
      .catch((err) => {
        setIsWishlisted(prev);
        if (err?.response?.status === 401) {
          toast.error("Please login to save to wishlist");
          const currentPath =
            typeof window !== "undefined" ? window.location.pathname : "/products";
          router.push(`/login?redirect=${encodeURIComponent(currentPath)}`);
        } else {
          toast.error("Failed to update wishlist");
        }
      });
  };

  const sizeClasses = size === "sm" ? "w-7 h-7" : "w-8 h-8";
  const iconClasses = size === "sm" ? "w-3.5 h-3.5" : "w-4 h-4";

  return (
    <button
      type="button"
      suppressHydrationWarning
      onClick={handleToggle}
      aria-label={isWishlisted ? "Remove from wishlist" : "Add to wishlist"}
      title={isWishlisted ? "Remove from wishlist" : "Add to wishlist"}
      className={`flex items-center justify-center rounded-full transition-all active:scale-95 border ${sizeClasses} ${
        isWishlisted
          ? "text-red-500 bg-red-50 border-red-200 shadow-sm"
          : "text-neutral-500 bg-white/95 border-neutral-200 hover:text-brand hover:bg-red-50 hover:border-red-200"
      } ${className}`}
    >
      <HeartSvg filled={isWishlisted} className={iconClasses} />
    </button>
  );
};

export const WishlistIconButton: React.FC<WishlistIconButtonProps> = (props) => {
  const queryClient = useContext(QueryClientContext);
  const sizeClasses = props.size === "md" ? "w-8 h-8" : "w-7 h-7";
  const iconClasses = props.size === "md" ? "w-4 h-4" : "w-3.5 h-3.5";

  if (!queryClient) {
    return (
      <button
        type="button"
        aria-label="Add to wishlist"
        title="Add to wishlist"
        className={`flex items-center justify-center rounded-full border ${sizeClasses} text-neutral-500 bg-white/95 border-neutral-200 ${props.className || ""}`}
      >
        <HeartSvg filled={false} className={iconClasses} />
      </button>
    );
  }

  return <WishlistIconButtonWithQuery {...props} />;
};

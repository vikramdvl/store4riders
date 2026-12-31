"use client";

import React, { useState, useCallback } from "react";
import Link, { LinkProps } from "next/link";

export type IntentPrefetchLinkProps = Omit<
  React.AnchorHTMLAttributes<HTMLAnchorElement>,
  keyof LinkProps
> &
  LinkProps & {
    children?: React.ReactNode;
  };

function isInternalPrefetchableHref(href: LinkProps["href"]): boolean {
  if (typeof href === "string") {
    return href.startsWith("/") && !href.startsWith("//");
  }
  if (href && typeof href === "object" && typeof href.pathname === "string") {
    return href.pathname.startsWith("/") && !href.pathname.startsWith("//");
  }
  return false;
}

/**
 * Link wrapper that keeps initial page load completely free of eager route prefetches
 * (prefetch={false}), then switches to prefetch={true} on user intent (hover, touchstart,
 * or keyboard focus) across Android, iOS, and Desktop to reduce navigation skeleton flashes.
 * Does not require useRouter(), so it stays safe in unit tests and non-router renders.
 */
export const IntentPrefetchLink = React.forwardRef<HTMLAnchorElement, IntentPrefetchLinkProps>(
  function IntentPrefetchLink(
    { href, onMouseEnter, onTouchStart, onFocus, children, ...rest },
    ref
  ) {
    const [shouldPrefetch, setShouldPrefetch] = useState(false);

    const triggerPrefetch = useCallback(() => {
      if (!shouldPrefetch && isInternalPrefetchableHref(href)) {
        setShouldPrefetch(true);
      }
    }, [shouldPrefetch, href]);

    const handleMouseEnter = useCallback(
      (e: React.MouseEvent<HTMLAnchorElement>) => {
        triggerPrefetch();
        onMouseEnter?.(e);
      },
      [triggerPrefetch, onMouseEnter]
    );

    const handleTouchStart = useCallback(
      (e: React.TouchEvent<HTMLAnchorElement>) => {
        triggerPrefetch();
        onTouchStart?.(e);
      },
      [triggerPrefetch, onTouchStart]
    );

    const handleFocus = useCallback(
      (e: React.FocusEvent<HTMLAnchorElement>) => {
        triggerPrefetch();
        onFocus?.(e);
      },
      [triggerPrefetch, onFocus]
    );

    return (
      <Link
        ref={ref}
        href={href}
        prefetch={shouldPrefetch ? true : false}
        onMouseEnter={handleMouseEnter}
        onTouchStart={handleTouchStart}
        onFocus={handleFocus}
        {...rest}
      >
        {children}
      </Link>
    );
  }
);

export default IntentPrefetchLink;

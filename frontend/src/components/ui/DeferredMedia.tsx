"use client";

import React, { useEffect, useRef, useState } from "react";

interface DeferredMediaProps {
  children: React.ReactNode;
  fallback?: React.ReactNode;
  className?: string;
  rootMargin?: string;
  forceMount?: boolean;
}

/**
 * Defers mounting heavy offscreen media until the container nears the viewport
 * or user opens/interacts with it, preventing below-the-fold images from competing
 * with above-the-fold Hero LCP bandwidth.
 */
export function DeferredMedia({
  children,
  fallback = null,
  className,
  rootMargin = "160px 0px",
  forceMount = false,
}: DeferredMediaProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [shouldMount, setShouldMount] = useState(forceMount);

  useEffect(() => {
    if (forceMount || shouldMount) return;

    const node = containerRef.current;
    if (!node) return;

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            setShouldMount(true);
            observer?.disconnect();
          }
        },
        { rootMargin }
      );
      observer.observe(node);
    } else {
      setShouldMount(true);
    }

    const idleTimer = window.setTimeout(() => setShouldMount(true), 8500);
    return () => {
      observer?.disconnect();
      window.clearTimeout(idleTimer);
    };
  }, [forceMount, shouldMount, rootMargin]);

  return (
    <div ref={containerRef} className={className}>
      {shouldMount || forceMount ? children : fallback}
    </div>
  );
}

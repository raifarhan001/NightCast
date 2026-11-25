"use client";

import React, { useEffect, useRef, useState } from "react";

interface LazyRowProps {
  children: React.ReactNode;
  minHeight?: number;
  rootMargin?: string;
}

/**
 * Progressively mounts below-the-fold carousel rows only when approaching the viewport.
 * Keeps initial homepage DOM under ~2,000 nodes while preserving scroll geometry.
 */
export default function LazyRow({
  children,
  minHeight = 250,
  rootMargin = "360px 0px",
}: LazyRowProps) {
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [hasEntered, setHasEntered] = useState(false);

  useEffect(() => {
    if (hasEntered) return;
    if (typeof window === "undefined" || typeof IntersectionObserver === "undefined") {
      setHasEntered(true);
      return;
    }
    const el = sentinelRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setHasEntered(true);
            observer.disconnect();
            break;
          }
        }
      },
      { rootMargin }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [hasEntered, rootMargin]);

  if (hasEntered) {
    return <div className="animate-row-enter">{children}</div>;
  }

  return (
    <div
      ref={sentinelRef}
      style={{ minHeight }}
      className="px-4 sm:px-6 md:px-12 py-4 flex flex-col justify-center"
      aria-hidden="true"
    >
      <div className="h-5 w-44 rounded-full bg-white/[0.04] border border-white/[0.06] mb-4" />
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 opacity-50">
        <div className="aspect-video rounded-2xl bg-white/[0.03] border border-white/[0.06]" />
        <div className="aspect-video rounded-2xl bg-white/[0.03] border border-white/[0.06]" />
        <div className="hidden sm:block aspect-video rounded-2xl bg-white/[0.03] border border-white/[0.06]" />
        <div className="hidden md:block aspect-video rounded-2xl bg-white/[0.03] border border-white/[0.06]" />
      </div>
    </div>
  );
}

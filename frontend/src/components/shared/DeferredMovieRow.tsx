"use client";

import React, { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch, MediaItem } from "../../lib/api";
import MovieRow from "./MovieRow";
import { MovieRowSkeleton } from "./Skeletons";

interface DeferredMovieRowProps {
  title: string;
  queryKey: readonly unknown[];
  endpoint: string;
  mediaType: "movie" | "tv";
  minHeight?: number;
  rootMargin?: string;
}

/**
 * Defers both network fetch and DOM mounting for below-the-fold category rows
 * until they scroll near the viewport.
 */
export default function DeferredMovieRow({
  title,
  queryKey,
  endpoint,
  mediaType,
  minHeight = 250,
  rootMargin = "400px 0px",
}: DeferredMovieRowProps) {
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

  const { data: items = [], isLoading } = useQuery<MediaItem[]>({
    queryKey,
    queryFn: () => apiFetch(endpoint),
    enabled: hasEntered,
    select: (data) =>
      Array.isArray(data) ? data.map((item) => ({ ...item, media_type: mediaType })) : [],
  });

  if (!hasEntered) {
    return (
      <div
        ref={sentinelRef}
        style={{ minHeight }}
        className="px-4 sm:px-6 md:px-12 py-4 flex flex-col justify-center"
        aria-hidden="true"
      >
        <div className="h-5 w-44 rounded-full bg-white/[0.04] border border-white/[0.06] mb-4" />
        <div className="flex gap-4 overflow-hidden">
          <div className="w-[240px] sm:w-[280px] aspect-video rounded-2xl bg-white/[0.03] shrink-0" />
          <div className="w-[240px] sm:w-[280px] aspect-video rounded-2xl bg-white/[0.03] shrink-0" />
          <div className="w-[240px] sm:w-[280px] aspect-video rounded-2xl bg-white/[0.03] shrink-0 hidden sm:block" />
        </div>
      </div>
    );
  }

  if (isLoading && items.length === 0) {
    return <MovieRowSkeleton />;
  }

  return (
    <div className="animate-row-enter">
      <MovieRow title={title} items={items} />
    </div>
  );
}

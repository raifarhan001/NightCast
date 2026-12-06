"use client";

import React, { Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch, MediaItem } from "../../lib/api";
import HeroCarousel from "../../components/home/HeroCarousel";
import AmbientGlow from "../../components/shared/AmbientGlow";
import MovieRow from "../../components/shared/MovieRow";
import DeferredMovieRow from "../../components/shared/DeferredMovieRow";
import Top10RankedRow from "../../components/home/Top10RankedRow";
import { HeroSkeleton, MovieRowSkeleton } from "../../components/shared/Skeletons";

const selectTvMedia = (data: MediaItem[]) =>
  data.map(t => ({ ...t, media_type: "tv" as const }));

function ShowsPageContent() {
  const hasScrolledRef = React.useRef(false);

  const {
    data: trendingShows = [],
    isLoading: trendingLoading,
    isError: trendingError,
    refetch: refetchTrending,
  } = useQuery<MediaItem[]>({
    queryKey: ["shows-page-trending"],
    queryFn: () => apiFetch("/api/tmdb/trending?media_type=tv&time_window=week"),
    select: selectTvMedia,
  });

  // Auto-scroll to #top10 if hash is present
  React.useEffect(() => {
    if (!hasScrolledRef.current && typeof window !== "undefined" && window.location.hash === "#top10" && trendingShows.length > 0) {
      hasScrolledRef.current = true;
      const timer = setTimeout(() => {
        const el = document.getElementById("top10");
        if (el) el.scrollIntoView({ behavior: "smooth" });
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [trendingShows]);

  // 2. Popular TV Shows
  const { data: popularShows = [] } = useQuery<MediaItem[]>({
    queryKey: ["shows-page-popular"],
    queryFn: () => apiFetch("/api/tmdb/popular?media_type=tv"),
    select: selectTvMedia,
  });

  // 3. Top Rated Series
  const { data: topRatedShows = [] } = useQuery<MediaItem[]>({
    queryKey: ["shows-page-top-rated"],
    queryFn: () => apiFetch("/api/tmdb/top_rated?media_type=tv"),
    select: selectTvMedia,
  });

  const heroItems = trendingShows.length > 0
    ? trendingShows.slice(0, 7)
    : popularShows.slice(0, 7);

  if (trendingLoading) {
    return (
      <div className="w-full min-h-screen bg-[#0B131B]">
        <HeroSkeleton />
        <MovieRowSkeleton />
        <MovieRowSkeleton />
      </div>
    );
  }

  if (trendingError && heroItems.length === 0) {
    return (
      <div className="w-full min-h-screen bg-[#0B131B] flex flex-col items-center justify-center px-6 text-center space-y-4">
        <p className="text-base font-bold text-[#F0F0F0]">Unable to load TV Series catalog</p>
        <p className="text-xs text-[#8FA8AD] max-w-md">
          The media server could not be reached right now. Please try again.
        </p>
        <button
          type="button"
          onClick={() => refetchTrending()}
          className="px-5 py-2.5 rounded-full bg-[#39AEA9] hover:bg-[#4ec5bf] text-[#0B131B] text-xs font-bold cursor-pointer transition"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="w-full min-h-screen bg-[#0B131B] pb-28 relative overflow-hidden">
      {/* Dynamic Ambient Background Glow */}
      <AmbientGlow />

      {/* TV Shows Only Hero Carousel */}
      <HeroCarousel items={heroItems} />

      {/* Content Rows Container */}
      <div className="space-y-6 sm:space-y-8 mt-4 sm:mt-6">
        {/* 1. Top 10 Shows Right Now */}
        <div id="top10" className="scroll-mt-8">
          <Top10RankedRow
            title="Top 10 TV Series"
            items={trendingShows}
          />
        </div>

        {/* Trending Shows */}
        <MovieRow
          title="Trending Shows"
          items={trendingShows}
        />

        {/* 4. Popular TV Shows */}
        <MovieRow
          title="Popular TV Series"
          items={popularShows}
        />

        {/* 5. Top Rated Series */}
        <MovieRow
          title="Top Rated Series"
          items={topRatedShows}
        />

        {/* Below-the-fold rows — deferred fetch & DOM mounting */}
        <DeferredMovieRow
          title="Sci-Fi & Fantasy Series"
          queryKey={["shows-page-scifi"]}
          endpoint="/api/tmdb/discover/tv?with_genres=10765"
          mediaType="tv"
        />

        <DeferredMovieRow
          title="Drama & Emotion"
          queryKey={["shows-page-drama"]}
          endpoint="/api/tmdb/discover/tv?with_genres=18"
          mediaType="tv"
        />

        <DeferredMovieRow
          title="Action & Thrills"
          queryKey={["shows-page-action"]}
          endpoint="/api/tmdb/discover/tv?with_genres=10759"
          mediaType="tv"
        />

        <DeferredMovieRow
          title="Crime & Mystery"
          queryKey={["shows-page-mystery"]}
          endpoint="/api/tmdb/discover/tv?with_genres=80,9648"
          mediaType="tv"
        />

        <DeferredMovieRow
          title="Comedy Series"
          queryKey={["shows-page-comedy"]}
          endpoint="/api/tmdb/discover/tv?with_genres=35"
          mediaType="tv"
        />
      </div>
    </div>
  );
}

export default function ShowsPage() {
  return (
    <Suspense fallback={
      <div className="w-full min-h-screen bg-[#0B131B]">
        <HeroSkeleton />
        <MovieRowSkeleton />
        <MovieRowSkeleton />
      </div>
    }>
      <ShowsPageContent />
    </Suspense>
  );
}

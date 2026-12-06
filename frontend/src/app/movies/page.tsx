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

const selectMovieMedia = (data: MediaItem[]) =>
  data.map(m => ({ ...m, media_type: "movie" as const }));

function MoviesPageContent() {
  const hasScrolledRef = React.useRef(false);

  const {
    data: trendingMovies = [],
    isLoading: trendingLoading,
    isError: trendingError,
    refetch: refetchTrending,
  } = useQuery<MediaItem[]>({
    queryKey: ["movies-page-trending"],
    queryFn: () => apiFetch("/api/tmdb/trending?media_type=movie&time_window=week"),
    select: selectMovieMedia,
  });

  // 2. Popular Movies
  const { data: popularMovies = [] } = useQuery<MediaItem[]>({
    queryKey: ["movies-page-popular"],
    queryFn: () => apiFetch("/api/tmdb/popular?media_type=movie"),
    select: selectMovieMedia,
  });

  // 3. Top Rated Movies
  const { data: topRatedMovies = [] } = useQuery<MediaItem[]>({
    queryKey: ["movies-page-top-rated"],
    queryFn: () => apiFetch("/api/tmdb/top_rated?media_type=movie"),
    select: selectMovieMedia,
  });

  // Auto-scroll to #top10 if hash is present
  React.useEffect(() => {
    if (!hasScrolledRef.current && typeof window !== "undefined" && window.location.hash === "#top10" && trendingMovies.length > 0) {
      hasScrolledRef.current = true;
      const timer = setTimeout(() => {
        const el = document.getElementById("top10");
        if (el) el.scrollIntoView({ behavior: "smooth" });
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [trendingMovies]);

  const heroItems = trendingMovies.length > 0
    ? trendingMovies.slice(0, 7)
    : popularMovies.slice(0, 7);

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
        <p className="text-base font-bold text-[#F0F0F0]">Unable to load Movies catalog</p>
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

      {/* Movies Only Hero Carousel */}
      <HeroCarousel items={heroItems} />

      {/* Content Rows Container */}
      <div className="space-y-6 sm:space-y-8 mt-4 sm:mt-6">
        {/* 1. Top 10 Movies Right Now */}
        <div id="top10" className="scroll-mt-8">
          <Top10RankedRow
            title="Top 10 Movies"
            items={trendingMovies}
          />
        </div>

        {/* Trending Movies */}
        <MovieRow
          title="Trending Movies"
          items={trendingMovies}
        />

        {/* 4. Popular Movies */}
        <MovieRow
          title="Popular Movies"
          items={popularMovies}
        />

        {/* 5. Top Rated Movies */}
        <MovieRow
          title="Top Rated Movies"
          items={topRatedMovies}
        />

        {/* Below-the-fold rows — deferred fetch & DOM mounting */}
        <DeferredMovieRow
          title="Action Blockbusters"
          queryKey={["movies-page-action"]}
          endpoint="/api/tmdb/discover/movie?with_genres=28"
          mediaType="movie"
        />

        <DeferredMovieRow
          title="Sci-Fi & Speculative"
          queryKey={["movies-page-scifi"]}
          endpoint="/api/tmdb/discover/movie?with_genres=878"
          mediaType="movie"
        />

        <DeferredMovieRow
          title="Animated & Family Blockbusters"
          queryKey={["movies-page-animation"]}
          endpoint="/api/tmdb/discover/movie?with_genres=16,10751"
          mediaType="movie"
        />

        <DeferredMovieRow
          title="Comedy Hits"
          queryKey={["movies-page-comedy"]}
          endpoint="/api/tmdb/discover/movie?with_genres=35"
          mediaType="movie"
        />

        <DeferredMovieRow
          title="Thriller & Suspense"
          queryKey={["movies-page-thriller"]}
          endpoint="/api/tmdb/discover/movie?with_genres=53"
          mediaType="movie"
        />

        <DeferredMovieRow
          title="Horror & Supernatural"
          queryKey={["movies-page-horror"]}
          endpoint="/api/tmdb/discover/movie?with_genres=27"
          mediaType="movie"
        />

        <DeferredMovieRow
          title="Romantic Movies & Romance"
          queryKey={["movies-page-romance"]}
          endpoint="/api/tmdb/discover/movie?with_genres=10749"
          mediaType="movie"
        />
      </div>
    </div>
  );
}

export default function MoviesPage() {
  return (
    <Suspense fallback={
      <div className="w-full min-h-screen bg-[#0B131B]">
        <HeroSkeleton />
        <MovieRowSkeleton />
        <MovieRowSkeleton />
      </div>
    }>
      <MoviesPageContent />
    </Suspense>
  );
}

"use client";

import React, { Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch, MediaItem } from "../../lib/api";
import HeroCarousel from "../../components/home/HeroCarousel";
import AmbientGlow from "../../components/shared/AmbientGlow";
import MovieRow from "../../components/shared/MovieRow";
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

  // 4. Action Movies (Genre 28)
  const { data: actionMovies = [] } = useQuery<MediaItem[]>({
    queryKey: ["movies-page-action"],
    queryFn: () => apiFetch("/api/tmdb/discover/movie?with_genres=28"),
    select: selectMovieMedia,
  });

  // 5. Sci-Fi Movies (Genre 878)
  const { data: sciFiMovies = [] } = useQuery<MediaItem[]>({
    queryKey: ["movies-page-scifi"],
    queryFn: () => apiFetch("/api/tmdb/discover/movie?with_genres=878"),
    select: selectMovieMedia,
  });

  // 6. Comedy Movies (Genre 35)
  const { data: comedyMovies = [] } = useQuery<MediaItem[]>({
    queryKey: ["movies-page-comedy"],
    queryFn: () => apiFetch("/api/tmdb/discover/movie?with_genres=35"),
    select: selectMovieMedia,
  });

  // 7. Thriller Movies (Genre 53)
  const { data: thrillerMovies = [] } = useQuery<MediaItem[]>({
    queryKey: ["movies-page-thriller"],
    queryFn: () => apiFetch("/api/tmdb/discover/movie?with_genres=53"),
    select: selectMovieMedia,
  });

  // 8. Horror Movies (Genre 27)
  const { data: horrorMovies = [] } = useQuery<MediaItem[]>({
    queryKey: ["movies-page-horror"],
    queryFn: () => apiFetch("/api/tmdb/discover/movie?with_genres=27"),
    select: selectMovieMedia,
  });

  // 9. Romance Movies (Genre 10749)
  const { data: romanceMovies = [] } = useQuery<MediaItem[]>({
    queryKey: ["movies-page-romance"],
    queryFn: () => apiFetch("/api/tmdb/discover/movie?with_genres=10749"),
    select: selectMovieMedia,
  });

  // 10. Animation & Family (Genres 16, 10751)
  const { data: animationMovies = [] } = useQuery<MediaItem[]>({
    queryKey: ["movies-page-animation"],
    queryFn: () => apiFetch("/api/tmdb/discover/movie?with_genres=16,10751"),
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

        {/* 6. Action Blockbusters */}
        <MovieRow
          title="Action Blockbusters"
          items={actionMovies}
        />

        {/* 7. Sci-Fi & Speculative */}
        <MovieRow
          title="Sci-Fi & Speculative"
          items={sciFiMovies}
        />

        {/* 8. Animated & Family Blockbusters */}
        <MovieRow
          title="Animated & Family Blockbusters"
          items={animationMovies}
        />

        {/* 9. Comedy Hits */}
        <MovieRow
          title="Comedy Hits"
          items={comedyMovies}
        />

        {/* 10. Thriller & Suspense */}
        <MovieRow
          title="Thriller & Suspense"
          items={thrillerMovies}
        />

        {/* 11. Horror & Supernatural */}
        <MovieRow
          title="Horror & Supernatural"
          items={horrorMovies}
        />

        {/* 12. Romantic Movies & Romance (At the Very Bottom) */}
        <MovieRow
          title="Romantic Movies & Romance"
          items={romanceMovies}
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

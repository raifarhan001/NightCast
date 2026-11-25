"use client";

import React, { useState, useEffect, Suspense, useMemo } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Search, X, Sparkles } from "lucide-react";
import MovieCard from "../../components/shared/MovieCard";
import { apiFetch, MediaItem } from "../../lib/api";
import { SearchErrorBoundary } from "../../components/shared/ErrorBoundaries";

const GENRES = [
  { id: "", name: "All Genres" },
  { id: "28", name: "Action" },
  { id: "12", name: "Adventure" },
  { id: "16", name: "Animation" },
  { id: "35", name: "Comedy" },
  { id: "80", name: "Crime" },
  { id: "99", name: "Documentary" },
  { id: "18", name: "Drama" },
  { id: "14", name: "Fantasy" },
  { id: "27", name: "Horror" },
  { id: "878", name: "Sci-Fi" },
  { id: "53", name: "Thriller" },
];

const SORTS = [
  { id: "popularity", name: "Most Popular" },
  { id: "vote_average", name: "Highest Rated" },
  { id: "release_date", name: "Release Date" },
];

function SearchPageContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const queryParam = searchParams.get("q") || "";
  const typeParam = searchParams.get("type") || "all";
  const sortParam = searchParams.get("sort") || "";
  const aiParam = searchParams.get("ai") === "true";

  // Studio / Platform Filter Parameters
  const studioParam = searchParams.get("studio") || "";
  const studioNameParam = searchParams.get("name") || "";
  const providerParam = searchParams.get("provider") || "";
  const networkParam = searchParams.get("network") || "";
  const companyParam = searchParams.get("company") || "";
  const genreParam = searchParams.get("genre") || "";
  const langParam = searchParams.get("lang") || "";

  const [searchTerm, setSearchTerm] = useState(queryParam);
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState(queryParam);
  const [isDebouncing, setIsDebouncing] = useState(false);
  const [selectedType, setSelectedType] = useState<string>(typeParam);
  const [selectedGenre, setSelectedGenre] = useState<string>(genreParam || "");
  const [sortBy, setSortBy] = useState<string>("popularity");
  const [aiMoodInfo, setAiMoodInfo] = useState<{ vibe: string; reasoning: string } | null>(null);

  useEffect(() => {
    setSearchTerm(queryParam);
    setDebouncedSearchTerm(queryParam);
  }, [queryParam]);

  useEffect(() => {
    if (typeParam) setSelectedType(typeParam);
  }, [typeParam]);

  useEffect(() => {
    setSelectedGenre(genreParam || "");
  }, [genreParam]);

  // Debounce search term changes using replace to avoid polluting browser history and causing cursor stutter
  useEffect(() => {
    if (searchTerm === debouncedSearchTerm) return;
    setIsDebouncing(true);
    const timer = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm);
      setIsDebouncing(false);
      const params = new URLSearchParams(searchParams.toString());
      if (searchTerm.trim()) {
        params.set("q", searchTerm.trim());
      } else {
        params.delete("q");
      }
      if (selectedType && selectedType !== "all") {
        params.set("type", selectedType);
      } else {
        params.delete("type");
      }
      if (selectedGenre) {
        params.set("genre", selectedGenre);
      } else {
        params.delete("genre");
      }
      const qs = params.toString();
      router.replace(`/search${qs ? `?${qs}` : ''}`, { scroll: false });
    }, 350);
    return () => clearTimeout(timer);
  }, [searchTerm, selectedType, selectedGenre, debouncedSearchTerm, searchParams, router]);

  const handleGenreChange = (newGenre: string) => {
    setSelectedGenre(newGenre);
    const params = new URLSearchParams(searchParams.toString());
    if (newGenre) {
      params.set("genre", newGenre);
    } else {
      params.delete("genre");
    }
    router.replace(`/search?${params.toString()}`, { scroll: false });
  };

  // Query Key and Fetch Function
  const isStudioFilterActive = Boolean(studioParam || providerParam || networkParam || companyParam);

  const fetchCatalogItems = async (): Promise<MediaItem[]> => {
    const activeQuery = debouncedSearchTerm.trim() || queryParam.trim();
    const activeGenre = selectedGenre || genreParam;

    // 1. Text Search Query
    if (activeQuery) {
      if (aiParam) {
        try {
          const res = await apiFetch(`/api/v1/ai/mood-search?q=${encodeURIComponent(activeQuery)}`);
          if (res && Array.isArray(res.results)) {
            setAiMoodInfo({ vibe: res.vibe, reasoning: res.reasoning });
            return res.results;
          }
        } catch (e) {
          console.error("AI mood search error, falling back to standard search", e);
        }
      }
      setAiMoodInfo(null);
      const type = selectedType === "all" ? "multi" : selectedType;
      return apiFetch(`/api/tmdb/search?query=${encodeURIComponent(activeQuery)}&media_type=${type}`);
    }
    setAiMoodInfo(null);

    // 2. Studio / Platform Filter Query
    if (isStudioFilterActive) {
      if (selectedType === "movie") {
        const query = `/api/tmdb/discover/movie?with_watch_providers=${providerParam}&with_companies=${companyParam}&with_genres=${activeGenre}&with_original_language=${langParam}&watch_region=US`;
        return apiFetch(query);
      }
      if (selectedType === "tv") {
        const query = `/api/tmdb/discover/tv?with_watch_providers=${providerParam}&with_networks=${networkParam}&with_genres=${activeGenre}&with_original_language=${langParam}&watch_region=US`;
        return apiFetch(query);
      }
      const [movies, tvs] = await Promise.all([
        apiFetch(`/api/tmdb/discover/movie?with_watch_providers=${providerParam}&with_companies=${companyParam}&with_genres=${activeGenre}&with_original_language=${langParam}&watch_region=US`),
        apiFetch(`/api/tmdb/discover/tv?with_watch_providers=${providerParam}&with_networks=${networkParam}&with_genres=${activeGenre}&with_original_language=${langParam}&watch_region=US`),
      ]);
      const moviesWithType = (Array.isArray(movies) ? movies : []).map(m => ({ ...m, media_type: "movie" as const }));
      const tvsWithType = (Array.isArray(tvs) ? tvs : []).map(t => ({ ...t, media_type: "tv" as const }));
      return [...moviesWithType, ...tvsWithType];
    }

    // 3. Genre Filter Query when no Studio Filter
    if (activeGenre) {
      if (selectedType === "movie") {
        return apiFetch(`/api/tmdb/discover/movie?with_genres=${activeGenre}`);
      }
      if (selectedType === "tv") {
        return apiFetch(`/api/tmdb/discover/tv?with_genres=${activeGenre}`);
      }
      const [movies, tvs] = await Promise.all([
        apiFetch(`/api/tmdb/discover/movie?with_genres=${activeGenre}`),
        apiFetch(`/api/tmdb/discover/tv?with_genres=${activeGenre}`),
      ]);
      const moviesWithType = (Array.isArray(movies) ? movies : []).map(m => ({ ...m, media_type: "movie" as const }));
      const tvsWithType = (Array.isArray(tvs) ? tvs : []).map(t => ({ ...t, media_type: "tv" as const }));
      return [...moviesWithType, ...tvsWithType];
    }

    // 4. Category Fallback Query
    if (selectedType === "movie") {
      return apiFetch("/api/tmdb/popular?media_type=movie");
    }
    if (selectedType === "tv") {
      return apiFetch("/api/tmdb/popular?media_type=tv");
    }
    return apiFetch("/api/tmdb/trending?media_type=all&time_window=week");
  };

  const { data: rawItems = [], isLoading: queryLoading, isError: queryError, refetch: refetchSearch } = useQuery<MediaItem[]>({
    queryKey: ["search-catalog", debouncedSearchTerm, selectedType, studioParam, providerParam, networkParam, companyParam, genreParam, selectedGenre, langParam, aiParam],
    queryFn: fetchCatalogItems,
  });

  const isLoading = queryLoading || isDebouncing;

  // Filter & Sort Items Locally
  const filteredItems = useMemo(() => {
    if (!Array.isArray(rawItems)) return [];
    let items = [...rawItems];

    if (selectedGenre) {
      items = items.filter((item) => item.genre_ids?.includes(Number(selectedGenre)));
    }

    if (sortBy === "vote_average") {
      items.sort((a, b) => (b.vote_average || 0) - (a.vote_average || 0));
    } else if (sortBy === "release_date") {
      items.sort((a, b) => {
        const dateA = a.release_date || a.first_air_date || "";
        const dateB = b.release_date || b.first_air_date || "";
        return dateB.localeCompare(dateA);
      });
    }

    return items;
  }, [rawItems, selectedGenre, sortBy]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams(searchParams.toString());
    if (searchTerm.trim()) {
      params.set("q", searchTerm.trim());
    } else {
      params.delete("q");
    }
    if (selectedType && selectedType !== "all") {
      params.set("type", selectedType);
    } else {
      params.delete("type");
    }
    if (selectedGenre) {
      params.set("genre", selectedGenre);
    } else {
      params.delete("genre");
    }
    const qs = params.toString();
    router.push(`/search${qs ? `?${qs}` : ""}`);
  };

  const clearAllFilters = () => {
    setSearchTerm("");
    setDebouncedSearchTerm("");
    setSelectedType("all");
    setSelectedGenre("");
    router.push("/search");
  };

  const getPageTitle = () => {
    const activeQuery = debouncedSearchTerm.trim() || queryParam.trim();
    if (activeQuery) return `Results for "${activeQuery}"`;
    if (studioNameParam) return `${studioNameParam} Catalog`;
    if (sortParam === "trending") return "Trending Now";
    if (selectedType === "movie") return "Movies Catalog";
    if (selectedType === "tv") return "Shows Catalog";
    return "Explore NightCast";
  };

  return (
    <div className="min-h-screen bg-[#0B131B] text-[#F0F0F0] pt-24 pb-28 px-4 sm:px-6 md:px-12">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header Title */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-mono font-bold uppercase tracking-widest text-[#A4C8E1] flex items-center gap-2">
              <span className="w-2 h-2 bg-[#A4C8E1] shadow-[0_0_8px_rgba(164,200,225,0.8)] animate-pulse rounded-full" />
              <span>{isStudioFilterActive ? "CHANNEL ARCHIVE" : "NIGHTCAST CATALOG"}</span>
            </p>

            {/* Active Studio Filter Pill */}
            {studioNameParam && !searchTerm && (
              <div className="flex items-center gap-2 px-3 py-1 bg-white/[0.06] backdrop-blur-md border border-white/[0.12] rounded-full text-xs font-mono text-[#8FA8AD]">
                <span>Platform: <strong className="text-[#F0F0F0]">{studioNameParam}</strong></span>
                <button
                  onClick={clearAllFilters}
                  className="w-4 h-4 rounded-full bg-[#A4C8E1] hover:bg-white text-[#0B131B] flex items-center justify-center transition-colors cursor-pointer"
                  title="Clear filter"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </div>
            )}
          </div>

          <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight font-display text-[#F0F0F0]">
            {getPageTitle()}
          </h1>
        </div>

        {/* Search Bar & Filters */}
        <div className="p-5 obsidian-glass rounded-3xl space-y-4">
          <form onSubmit={handleSearchSubmit} className="relative">
            <Search className={`absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 ${aiParam ? "text-[#39AEA9]" : "text-[#8FA8AD]"}`} />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              data-tv-initial="true"
              placeholder={aiParam ? "Describe mood or plot in Urdu / English..." : "Search movies, TV series, directors, cast..."}
              aria-label="Search movies, TV series, directors, cast"
              className={`w-full h-12 pl-12 pr-28 bg-[#0B131B]/60 hover:bg-[#0B131B]/70 focus:bg-[#0B131B]/80 backdrop-blur-xl border rounded-full text-[#F0F0F0] placeholder-[#8FA8AD] focus:outline-none text-sm font-sans font-medium transition-all shadow-[inset_0_1px_1px_rgba(255,255,255,0.08)] ${
                aiParam ? "border-[#39AEA9]/50 shadow-[0_0_15px_rgba(57,174,169,0.2)]" : "border-white/[0.12] focus:border-white/[0.28]"
              }`}
            />
            <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm("");
                    if (studioParam) {
                      router.push(`/search?studio=${studioParam}&name=${encodeURIComponent(studioNameParam)}&provider=${providerParam}&network=${networkParam}&company=${companyParam}&type=${selectedType}`);
                    } else {
                      router.push("/search");
                    }
                  }}
                  className="text-[#8FA8AD] hover:text-[#F0F0F0] cursor-pointer p-1"
                  aria-label="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const params = new URLSearchParams(searchParams.toString());
                  if (aiParam) {
                    params.delete("ai");
                  } else {
                    params.set("ai", "true");
                  }
                  router.replace(`/search?${params.toString()}`, { scroll: false });
                }}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold transition cursor-pointer select-none ${
                  aiParam
                    ? "bg-gradient-to-r from-[#39AEA9] to-[#2D8E89] text-white shadow-[0_0_12px_rgba(57,174,169,0.5)] border border-[#39AEA9]"
                    : "bg-white/[0.08] hover:bg-white/[0.14] text-[#8FA8AD] hover:text-[#39AEA9] border border-white/[0.1]"
                }`}
                title="Toggle Gemini AI Mood Search"
              >
                <Sparkles className={`w-3 h-3 ${aiParam ? "text-white animate-pulse" : "text-[#39AEA9]"}`} />
                <span>AI</span>
              </button>
            </div>
          </form>

          {/* Capsule Selector & Filters */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-white/[0.08]">
            <div className="flex items-center gap-1 p-1 bg-[#0B131B]/60 backdrop-blur-xl border border-white/[0.12] rounded-full shadow-[inset_0_1px_1px_rgba(255,255,255,0.08)]">
              <button
                onClick={() => {
                  setSelectedType("all");
                  if (studioParam) {
                    router.push(`/search?studio=${studioParam}&name=${encodeURIComponent(studioNameParam)}&provider=${providerParam}&network=${networkParam}&company=${companyParam}&type=all`);
                  } else {
                    router.push("/search");
                  }
                }}
                className={
                  selectedType === "all"
                    ? "px-4 py-1.5 rounded-full text-xs font-sans font-semibold bg-[#F0F0F0]/85 hover:bg-[#F0F0F0] text-[#0B131B] backdrop-blur-md shadow-[0_0_12px_rgba(240,240,240,0.3)] cursor-pointer"
                    : "px-4 py-1.5 rounded-full text-xs font-sans font-medium text-[#8FA8AD] hover:text-[#F0F0F0] hover:bg-white/[0.08] transition-all cursor-pointer"
                }
              >
                All
              </button>
              <button
                onClick={() => {
                  setSelectedType("movie");
                  if (studioParam) {
                    router.push(`/search?studio=${studioParam}&name=${encodeURIComponent(studioNameParam)}&provider=${providerParam}&network=${networkParam}&company=${companyParam}&type=movie`);
                  } else {
                    router.push("/search?type=movie");
                  }
                }}
                className={
                  selectedType === "movie"
                    ? "px-4 py-1.5 rounded-full text-xs font-sans font-semibold bg-[#F0F0F0]/85 hover:bg-[#F0F0F0] text-[#0B131B] backdrop-blur-md shadow-[0_0_12px_rgba(240,240,240,0.3)] cursor-pointer"
                    : "px-4 py-1.5 rounded-full text-xs font-sans font-medium text-[#8FA8AD] hover:text-[#F0F0F0] hover:bg-white/[0.08] transition-all cursor-pointer"
                }
              >
                Movies
              </button>
              <button
                onClick={() => {
                  setSelectedType("tv");
                  if (studioParam) {
                    router.push(`/search?studio=${studioParam}&name=${encodeURIComponent(studioNameParam)}&provider=${providerParam}&network=${networkParam}&company=${companyParam}&type=tv`);
                  } else {
                    router.push("/search?type=tv");
                  }
                }}
                className={
                  selectedType === "tv"
                    ? "px-4 py-1.5 rounded-full text-xs font-sans font-semibold bg-[#F0F0F0]/85 hover:bg-[#F0F0F0] text-[#0B131B] backdrop-blur-md shadow-[0_0_12px_rgba(240,240,240,0.3)] cursor-pointer"
                    : "px-4 py-1.5 rounded-full text-xs font-sans font-medium text-[#8FA8AD] hover:text-[#F0F0F0] hover:bg-white/[0.08] transition-all cursor-pointer"
                }
              >
                Series
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <select
                value={selectedGenre}
                onChange={(e) => handleGenreChange(e.target.value)}
                aria-label="Filter by genre"
                className="h-9 px-4 rounded-full bg-[#0B131B]/70 backdrop-blur-xl border border-white/[0.14] text-xs font-sans font-medium text-[#F0F0F0]/90 hover:text-white focus:outline-none focus:border-white/[0.3] cursor-pointer shadow-[inset_0_1px_1px_rgba(255,255,255,0.08)]"
              >
                {GENRES.map((g) => (
                  <option key={g.id} value={g.id} className="bg-[#0B131B] text-[#F0F0F0] font-sans">
                    {g.name}
                  </option>
                ))}
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                aria-label="Sort results by"
                className="h-9 px-4 rounded-full bg-[#0B131B]/70 backdrop-blur-xl border border-white/[0.14] text-xs font-sans font-medium text-[#F0F0F0]/90 hover:text-white focus:outline-none focus:border-white/[0.3] cursor-pointer shadow-[inset_0_1px_1px_rgba(255,255,255,0.08)]"
              >
                {SORTS.map((s) => (
                  <option key={s.id} value={s.id} className="bg-[#0B131B] text-[#F0F0F0] font-sans">
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Curated Mood Banner */}
        {aiMoodInfo && (
          <div className="p-4 sm:p-5 rounded-2xl obsidian-glass border-[#39AEA9]/30 space-y-1.5 animate-in fade-in duration-300">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[#39AEA9]">
              <Sparkles className="w-4 h-4 text-[#39AEA9] shrink-0" />
              <span>Curated Vibe: {aiMoodInfo.vibe}</span>
            </div>
            {aiMoodInfo.reasoning && (
              <p className="text-xs text-[#A4C8E1]/90 leading-relaxed max-w-4xl">
                {aiMoodInfo.reasoning}
              </p>
            )}
          </div>
        )}

        {/* Card Grid with Exact Sizing */}
        {isLoading ? (
          <div className="flex flex-wrap items-start justify-center sm:justify-start gap-4 sm:gap-5" role="status" aria-busy="true">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="w-[220px] sm:w-[250px] md:w-[270px] aspect-video rounded-2xl bg-white/[0.04] border border-white/[0.12]" />
            ))}
          </div>
        ) : queryError ? (
          <div className="py-16 text-center space-y-4">
            <p className="text-sm font-semibold text-[#F0F0F0]">Unable to fetch catalog results</p>
            <p className="text-xs text-[#8FA8AD]">Check your connection or try refreshing the query.</p>
            <button
              type="button"
              onClick={() => refetchSearch()}
              className="px-6 py-2.5 bg-[#39AEA9] hover:bg-[#49c2bc] text-[#0B131B] text-xs font-sans font-bold rounded-full mx-auto transition-all cursor-pointer shadow-md active:scale-95"
            >
              Retry Search
            </button>
          </div>
        ) : filteredItems.length > 0 ? (
          <div className="flex flex-wrap items-start justify-center sm:justify-start gap-4 sm:gap-5">
            {filteredItems.map((item, idx) => (
              <MovieCard key={`${item.id}-${idx}`} item={item} />
            ))}
          </div>
        ) : (
          <div className="py-20 text-center space-y-4">
            <p className="text-xs font-sans font-medium text-[#8FA8AD]">No titles found matching your search</p>
            <button
              onClick={clearAllFilters}
              className="px-6 py-2.5 bg-[#F0F0F0] hover:bg-[#39AEA9] text-[#0B131B] text-xs font-sans font-bold rounded-full mx-auto transition-all cursor-pointer shadow-md active:scale-95"
            >
              Clear Filters
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function SearchPage() {
  return (
    <SearchErrorBoundary>
      <Suspense fallback={
        <div className="min-h-screen bg-[#0B131B] pt-24 px-6 max-w-7xl mx-auto">
          <div className="h-12 w-64 bg-white/[0.04] border border-white/[0.12] rounded-xl" />
        </div>
      }>
        <SearchPageContent />
      </Suspense>
    </SearchErrorBoundary>
  );
}
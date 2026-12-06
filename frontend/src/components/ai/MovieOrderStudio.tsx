"use client";

import React, { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  Bookmark,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  Film,
  Info,
  Layers,
  ListOrdered,
  Play,
  RotateCcw,
  Sparkles,
  Star,
} from "lucide-react";
import { apiFetch, AISeedInput, fetchMovieOrder, MovieOrderEntry } from "../../lib/api";
import { ImageService } from "../../lib/ImageService";
import { useUserStore } from "../../store/userStore";
import {
  readWatchlistMap,
  removeLocalWatchlistItem,
  upsertLocalWatchlistItem,
} from "../../lib/progress";
import { triggerToast } from "../common/ToastNotification";
import GlassSurface from "../shared/GlassSurface";
import MediaPickerInput from "./MediaPickerInput";

const STARTER_UNIVERSES: Array<{ id: string; media_type: "movie" | "tv"; label: string }> = [
  { id: "299534", media_type: "movie", label: "MCU · Avengers Saga" },
  { id: "671", media_type: "movie", label: "Harry Potter" },
  { id: "155", media_type: "movie", label: "The Dark Knight" },
  { id: "438631", media_type: "movie", label: "Dune" },
  { id: "324857", media_type: "movie", label: "Spider-Verse" },
  { id: "157336", media_type: "movie", label: "Interstellar" },
  { id: "1396", media_type: "tv", label: "Breaking Bad Universe" },
];

function watchedStorageKey(profileId?: string | null) {
  return `nightcast_order_watched_${profileId || "guest"}`;
}

export default function MovieOrderStudio() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeProfileId = useUserStore((s) => s.activeProfile?.id);

  const initialType = searchParams.get("type") === "tv" ? "tv" : "movie";
  const initialId = searchParams.get("id") || "299534";

  const [activeType, setActiveType] = useState<"movie" | "tv">(initialType);
  const [activeId, setActiveId] = useState<string>(initialId);
  const [orderMode, setOrderMode] = useState<"release" | "chronological">("chronological");
  const [importanceFilter, setImportanceFilter] = useState<"all" | "essential">("all");
  const [watchedMap, setWatchedMap] = useState<Record<string, boolean>>({});
  const [watchlistMap, setWatchlistMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const qType = searchParams.get("type") === "tv" ? "tv" : "movie";
    const qId = searchParams.get("id");
    if (qId) {
      setActiveType(qType);
      setActiveId(qId);
    }
  }, [searchParams]);

  // Load persisted watch-order completion & watchlist state per profile
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const rawWatched = localStorage.getItem(watchedStorageKey(activeProfileId));
      setWatchedMap(rawWatched ? JSON.parse(rawWatched) : {});
    } catch {
      setWatchedMap({});
    }

    const syncWatchlist = () => {
      const wMap = readWatchlistMap(activeProfileId);
      const next: Record<string, boolean> = {};
      for (const k of Object.keys(wMap)) next[k] = true;
      setWatchlistMap(next);
    };
    syncWatchlist();
    window.addEventListener("nightcast:watchlist-update", syncWatchlist);
    return () => window.removeEventListener("nightcast:watchlist-update", syncWatchlist);
  }, [activeProfileId]);

  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: ["ai-movie-order", activeType, activeId],
    queryFn: () => fetchMovieOrder(activeType, activeId),
    staleTime: 1000 * 60 * 30,
  });

  // Auto-select recommended viewing mode on fresh data load
  useEffect(() => {
    if (data?.recommended_mode) {
      setOrderMode(data.has_timeline_difference ? "chronological" : data.recommended_mode);
    }
  }, [data?.universe_name, data?.recommended_mode, data?.has_timeline_difference]);

  const handleSelectSeed = (item: AISeedInput) => {
    if (!item.id) return;
    const mediaType: "movie" | "tv" = item.media_type === "tv" ? "tv" : "movie";
    const id = String(item.id);
    setActiveType(mediaType);
    setActiveId(id);
    setImportanceFilter("all");
    router.replace(`/ai/order?type=${mediaType}&id=${id}`, { scroll: false });
  };

  const toggleWatched = (entry: MovieOrderEntry) => {
    const key = `${entry.media_type || "movie"}:${entry.id}`;
    setWatchedMap((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (!next[key]) delete next[key];
      try {
        localStorage.setItem(watchedStorageKey(activeProfileId), JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const toggleWatchlist = (entry: MovieOrderEntry) => {
    const cleanId = String(entry.id);
    const title = entry.title || entry.name || "Untitled";
    const itemType = (entry.media_type === "tv" || entry.first_air_date ? "tv" : "movie") as "movie" | "tv";
    const exists = !!watchlistMap[cleanId];

    setWatchlistMap((prev) => ({ ...prev, [cleanId]: !exists }));

    if (!exists) {
      upsertLocalWatchlistItem(
        {
          id: cleanId,
          media_type: itemType,
          title,
          poster_path: entry.poster_path || null,
          backdrop_path: entry.backdrop_path || null,
          vote_average: entry.vote_average || 0,
          release_date: entry.release_date || entry.first_air_date,
        },
        activeProfileId
      );
      if (activeProfileId) {
        apiFetch("/api/v1/user/favorites", {
          method: "POST",
          headers: { "X-Profile-ID": activeProfileId },
          body: JSON.stringify({
            media_id: cleanId,
            media_type: itemType,
            title,
            poster_path: entry.poster_path || "",
          }),
        }).catch(() => {});
      }
      triggerToast(`Added "${title}" to Watchlist`, "success");
    } else {
      removeLocalWatchlistItem(cleanId, activeProfileId);
      if (activeProfileId) {
        apiFetch(`/api/v1/user/favorites/${cleanId}?media_type=${itemType}`, {
          method: "DELETE",
          headers: { "X-Profile-ID": activeProfileId },
        }).catch(() => {});
      }
      triggerToast(`Removed "${title}" from Watchlist`, "info");
    }
  };

  const orderedEntries = useMemo(() => {
    const raw = data?.entries || [];
    const filtered =
      importanceFilter === "essential"
        ? raw.filter((e) => e.importance === "essential" || e.is_seed)
        : raw;

    return [...filtered].sort((a, b) => {
      if (orderMode === "chronological") {
        return a.chronological_rank - b.chronological_rank;
      }
      return a.release_rank - b.release_rank;
    });
  }, [data?.entries, orderMode, importanceFilter]);

  const progressStats = useMemo(() => {
    const all = data?.entries || [];
    if (all.length === 0) return { done: 0, total: 0, pct: 0 };
    const done = all.filter((e) => watchedMap[`${e.media_type || "movie"}:${e.id}`]).length;
    return {
      done,
      total: all.length,
      pct: Math.round((done / all.length) * 100),
    };
  }, [data?.entries, watchedMap]);

  const seed = data?.seed;
  const seedBackdrop = seed?.backdrop_path || seed?.poster_path
    ? ImageService.getBackdrop(seed.backdrop_path || seed.poster_path, "w1280", seed.title || "Saga")
    : null;

  return (
    <div className="space-y-6">
      {/* Control Strip: Franchise Picker + Quick Saga Pills */}
      <GlassSurface interactive={false} className="rounded-3xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3.5 justify-between">
          <div className="flex-1 max-w-xl">
            <MediaPickerInput
              placeholder="Search any movie, franchise, or TV universe (e.g. Star Wars, MCU, Dune)..."
              onSelect={handleSelectSeed}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {STARTER_UNIVERSES.map((starter) => {
              const isCurrent = activeId === starter.id && activeType === starter.media_type;
              return (
                <button
                  key={`${starter.media_type}-${starter.id}`}
                  type="button"
                  onClick={() => {
                    setActiveType(starter.media_type);
                    setActiveId(starter.id);
                    router.replace(`/ai/order?type=${starter.media_type}&id=${starter.id}`, { scroll: false });
                  }}
                  className={`px-3.5 min-h-[38px] rounded-full text-xs font-medium transition-all cursor-pointer border ${
                    isCurrent
                      ? "bg-amber-400 text-[#07090D] border-amber-400 font-bold shadow-[0_0_16px_rgba(245,158,11,0.35)]"
                      : "bg-white/[0.04] text-neutral-300 border-white/[0.09] hover:border-white/[0.22] hover:text-white"
                  }`}
                >
                  {starter.label}
                </button>
              );
            })}
          </div>
        </div>
      </GlassSurface>

      {/* Main Workspace */}
      {isLoading ? (
        <div className="rounded-3xl bg-[#0B0F16] border border-white/[0.08] p-12 flex flex-col items-center justify-center gap-4 min-h-[420px]">
          <div className="w-9 h-9 border-2 border-amber-400/25 border-t-amber-400 rounded-full animate-spin" />
          <p className="text-xs font-mono uppercase tracking-widest text-neutral-400">
            Mapping Release &amp; Story Chronology...
          </p>
        </div>
      ) : isError || !data ? (
        <GlassSurface interactive={false} className="rounded-3xl p-10 text-center space-y-4">
          <Film className="w-10 h-10 text-amber-400/80 mx-auto" />
          <h3 className="font-serif text-2xl text-white">Unable to Generate Watch Order</h3>
          <p className="text-xs text-neutral-400 max-w-md mx-auto">
            We hit a snag fetching franchise or timeline metadata for this title. Try again or pick another saga above.
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            className="px-5 py-2.5 rounded-full bg-amber-400 text-[#07090D] font-bold text-xs inline-flex items-center gap-2 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </GlassSurface>
      ) : (
        <div className="space-y-6">
          {/* Universe Editorial Banner */}
          <div className="relative overflow-hidden rounded-3xl border border-white/[0.1] bg-[#0B0F16] shadow-[0_24px_60px_-15px_rgba(0,0,0,0.9)]">
            {seedBackdrop && (
              <div className="absolute inset-0 pointer-events-none">
                <Image
                  src={seedBackdrop}
                  alt={data.universe_name}
                  fill
                  sizes="(max-width: 768px) 100vw, 1280px"
                  className="object-cover object-center opacity-25"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-[#07090D] via-[#07090D]/90 to-[#07090D]/70" />
              </div>
            )}

            <div className="relative z-10 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
              <div className="space-y-3 max-w-2xl">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tracking-wide">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/35 text-amber-300">
                    <ListOrdered className="w-3 h-3" />
                    {data.total_entries} Chapters
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#39AEA9]/15 border border-[#39AEA9]/35 text-[#39AEA9]">
                    <Sparkles className="w-3 h-3" />
                    {data.essential_count} Essential
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.12] text-[#A4C8E1]">
                    {data.generation_source === "curated"
                      ? "Curated Saga"
                      : data.generation_source === "gemini"
                      ? "AI via Gemini"
                      : "TMDB Fallback"}
                  </span>
                  {data.has_timeline_difference && (
                    <span className="px-2.5 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.12] text-neutral-300">
                      Timeline differs from release
                    </span>
                  )}
                  {isFetching && (
                    <span className="text-amber-300 animate-pulse">Refreshing...</span>
                  )}
                </div>

                <h2 className="font-serif text-3xl sm:text-5xl font-normal tracking-[-0.02em] text-[#FAFAF9] leading-[1.02]">
                  {data.universe_name}
                </h2>
                <p className="text-xs sm:text-sm text-neutral-300/90 leading-relaxed">
                  {data.universe_summary}
                </p>
              </div>

              {/* Right: Mode Switcher + Watch Checklist Progress */}
              <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-3.5 shrink-0">
                {/* Order Mode Toggle */}
                <div className="inline-flex items-center p-1 rounded-2xl bg-[#07090D]/90 border border-white/[0.12]">
                  {[
                    { id: "chronological" as const, label: "Chronological", icon: Clock },
                    { id: "release" as const, label: "Release Order", icon: Layers },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const active = orderMode === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setOrderMode(tab.id)}
                        className={`relative px-3.5 min-h-[40px] sm:min-h-[36px] rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                          active ? "text-[#07090D]" : "text-neutral-400 hover:text-white"
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="order-mode-pill"
                            transition={{ type: "spring", stiffness: 380, damping: 32 }}
                            className="absolute inset-0 rounded-xl bg-amber-400 shadow-[0_0_16px_rgba(245,158,11,0.35)] -z-0"
                          />
                        )}
                        <Icon className="w-3.5 h-3.5 relative z-10" />
                        <span className="relative z-10">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Progress + Filter Row */}
                <div className="flex items-center gap-3 justify-between sm:justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      setImportanceFilter((prev) => (prev === "all" ? "essential" : "all"))
                    }
                    className={`px-3.5 min-h-[40px] sm:min-h-[34px] rounded-full text-xs font-medium border transition cursor-pointer ${
                      importanceFilter === "essential"
                        ? "bg-[#39AEA9]/20 border-[#39AEA9]/50 text-[#39AEA9]"
                        : "bg-white/[0.04] border-white/[0.1] text-neutral-300 hover:text-white"
                    }`}
                  >
                    {importanceFilter === "essential" ? "Showing Essential Only" : "Filter: Essential Only"}
                  </button>

                  <div className="flex items-center gap-2.5 px-3 min-h-[40px] sm:min-h-[34px] rounded-full bg-[#07090D]/80 border border-white/[0.1] text-xs font-mono">
                    <span className="text-neutral-400">Watched</span>
                    <div className="w-14 h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-amber-400 origin-left transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                        style={{ transform: `scaleX(${Math.max(0, Math.min(1, progressStats.pct / 100))})` }}
                      />
                    </div>
                    <span className="text-amber-300 font-bold">
                      {progressStats.done}/{progressStats.total}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Vertical Sequential Timeline Roadmap (GPU Spring Layout Reordering) */}
          <div className="relative space-y-3.5">
            {orderedEntries.map((entry, idx) => {
              const title = entry.title || entry.name || "Untitled";
              const mtype =
                entry.media_type === "tv" || (entry.media_type !== "movie" && Boolean(entry.first_air_date))
                  ? "tv"
                  : "movie";
              const rank =
                orderMode === "chronological" ? entry.chronological_rank : entry.release_rank;
              const altRank =
                orderMode === "chronological" ? entry.release_rank : entry.chronological_rank;
              const year = (entry.release_date || entry.first_air_date || "").split("-")[0] || "TBA";
              const rating = entry.vote_average && entry.vote_average > 0 ? entry.vote_average.toFixed(1) : null;
              const watchedKey = `${mtype}:${entry.id}`;
              const isWatched = !!watchedMap[watchedKey];
              const isSaved = !!watchlistMap[String(entry.id)];
              const posterUrl = ImageService.getPoster(entry.poster_path, "w500", title);

              return (
                <motion.div
                  layout="position"
                  transition={{ type: "spring", stiffness: 360, damping: 32 }}
                  key={`${mtype}-${entry.id}`}
                  className={`group relative rounded-2xl border transition-colors duration-200 p-4 sm:p-5 flex flex-col md:flex-row md:items-center gap-4 sm:gap-5 ${
                    entry.is_seed
                      ? "bg-[#111722] border-amber-400/45 shadow-[0_12px_36px_-12px_rgba(245,158,11,0.25)]"
                      : isWatched
                      ? "bg-[#090D12] border-white/[0.06] opacity-75 hover:opacity-100"
                      : "bg-[#0B0F16] border-white/[0.09] hover:border-white/[0.22]"
                  }`}
                >
                  {/* Step Number + Poster Thumbnail */}
                  <div className="flex items-center gap-4 shrink-0">
                    <div className="flex flex-col items-center justify-center w-11 shrink-0">
                      <span
                        className={`text-2xl sm:text-3xl font-mono font-bold tracking-tighter ${
                          entry.is_seed ? "text-amber-400" : isWatched ? "text-emerald-400" : "text-white"
                        }`}
                      >
                        {String(rank).padStart(2, "0")}
                      </span>
                      <span className="text-[9px] font-mono uppercase tracking-wider text-neutral-500">
                        {orderMode === "chronological" ? `Rel #${altRank}` : `Story #${altRank}`}
                      </span>
                    </div>

                    <Link
                      href={`/${mtype}/${entry.id}`}
                      prefetch={false}
                      className="relative w-16 sm:w-20 aspect-[2/3] rounded-xl overflow-hidden bg-[#07090D] border border-white/[0.12] shrink-0 block"
                    >
                      <Image
                        src={posterUrl}
                        alt={title}
                        fill
                        sizes="80px"
                        className="object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </Link>
                  </div>

                  {/* Metadata & Reasoning */}
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono uppercase tracking-wider">
                      <span
                        className="px-2 py-0.5 rounded-full border font-bold"
                        style={{
                          color: entry.importance_color || "#F59E0B",
                          borderColor: `${entry.importance_color || "#F59E0B"}45`,
                          backgroundColor: `${entry.importance_color || "#F59E0B"}15`,
                        }}
                      >
                        {entry.importance_label}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-white/[0.05] border border-white/[0.1] text-neutral-300">
                        {entry.era_label}
                      </span>
                      {entry.is_seed && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-400 text-[#07090D] font-bold">
                          Selected Title
                        </span>
                      )}
                      <span className="text-neutral-400">{year}</span>
                      {rating && (
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                          {rating}
                        </span>
                      )}
                    </div>

                    <div className="flex items-baseline gap-2.5 flex-wrap">
                      <Link
                        href={`/${mtype}/${entry.id}`}
                        prefetch={false}
                        className={`font-serif text-2xl sm:text-3xl font-normal tracking-tight hover:text-amber-300 transition-colors ${
                          isWatched ? "line-through text-neutral-400" : "text-[#FAFAF9]"
                        }`}
                      >
                        {title}
                      </Link>
                      <span className="text-[11px] font-mono text-[#39AEA9]">
                        · {entry.watch_note}
                      </span>
                    </div>

                    <p className="text-xs sm:text-sm text-neutral-400 leading-relaxed max-w-3xl">
                      {entry.why_watch_here}
                    </p>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0 pt-2 md:pt-0">
                    <button
                      type="button"
                      onClick={() => toggleWatched(entry)}
                      title={isWatched ? "Mark as unwatched" : "Mark as watched"}
                      aria-label={isWatched ? `Mark ${title} unwatched` : `Mark ${title} watched`}
                      className={`px-3.5 min-h-[44px] sm:min-h-[36px] rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer ${
                        isWatched
                          ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                          : "bg-white/[0.04] border-white/[0.1] text-neutral-300 hover:border-white/[0.22] hover:text-white"
                      }`}
                    >
                      {isWatched ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <Circle className="w-3.5 h-3.5" />
                      )}
                      <span>{isWatched ? "Watched" : "Mark Done"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleWatchlist(entry)}
                      title={isSaved ? "Saved in Watchlist" : "Add to Watchlist"}
                      aria-label={isSaved ? `Remove ${title} from Watchlist` : `Add ${title} to Watchlist`}
                      className={`w-11 h-11 sm:w-9 sm:h-9 rounded-xl border flex items-center justify-center transition cursor-pointer ${
                        isSaved
                          ? "bg-[#39AEA9]/20 border-[#39AEA9]/50 text-[#39AEA9]"
                          : "bg-white/[0.04] border-white/[0.1] text-neutral-300 hover:text-white"
                      }`}
                    >
                      {isSaved ? <Check className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
                    </button>

                    <Link
                      href={`/${mtype}/${entry.id}`}
                      prefetch={false}
                      title="Title Details"
                      aria-label={`View details for ${title}`}
                      className="w-11 h-11 sm:w-9 sm:h-9 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.1] flex items-center justify-center text-neutral-300 hover:text-white transition"
                    >
                      <Info className="w-4 h-4" />
                    </Link>

                    <Link
                      href={`/watch/${mtype}/${entry.id}`}
                      prefetch={false}
                      className="btn-sheen px-4 min-h-[44px] sm:min-h-[36px] rounded-xl bg-white hover:bg-neutral-100 text-[#07090D] font-bold text-xs inline-flex items-center gap-1.5 transition active:scale-95 shadow-sm"
                    >
                      <Play className="w-3.5 h-3.5 fill-black text-black" />
                      <span>Watch</span>
                    </Link>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

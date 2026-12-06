"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { Play, Pause, Heart, Bookmark, X, Film, Star, ListOrdered, ChevronLeft, ChevronRight } from "lucide-react";
import { MediaItem, apiFetch } from "../../lib/api";
import { ImageService } from "../../lib/ImageService";
import { useAmbientStore } from "../../store/ambientStore";
import { useUserStore } from "../../store/userStore";
import {
  readWatchlistMap,
  removeLocalWatchlistItem,
  upsertLocalWatchlistItem,
} from "../../lib/progress";
import { getSafeYouTubeKey } from "../../lib/urlSafety";
import { triggerToast } from "../common/ToastNotification";
import { HeroSkeleton } from "../shared/Skeletons";

interface HeroCarouselProps {
  items: MediaItem[];
}

const GENRE_MAP: Record<number, string> = {
  28: "action",
  12: "adventure",
  16: "animation",
  35: "comedy",
  80: "crime",
  99: "documentary",
  18: "drama",
  10751: "family",
  14: "fantasy",
  36: "history",
  27: "horror",
  10402: "music",
  9648: "mystery",
  10749: "romance",
  878: "sci-fi",
  10770: "tv movie",
  53: "thriller",
  10752: "war",
  37: "western",
  10759: "action & adventure",
  10762: "kids",
  10765: "sci-fi & fantasy",
};

function HeroCarousel({ items = [] }: HeroCarouselProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const prefersReducedMotion = useReducedMotion();
  const [userPausedAuto, setUserPausedAuto] = useState(false);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem("nc_hero_carousel_index");
      if (saved) {
        const parsed = parseInt(saved, 10);
        if (!isNaN(parsed) && parsed >= 0 && parsed < items.length) {
          setCurrentIndex(parsed);
        }
      }
    } catch {}
  }, [items.length]);

  const [isPaused, setIsPaused] = useState(false);
  const [favorites, setFavorites] = useState<Record<string | number, boolean>>({});
  const [watchlist, setWatchlist] = useState<Record<string | number, boolean>>({});
  const [trailerKey, setTrailerKey] = useState<string | null>(null);
  const [isTrailerOpen, setIsTrailerOpen] = useState(false);
  const [isLoadingTrailer, setIsLoadingTrailer] = useState(false);

  // Close trailer on Smart TV Back button
  useEffect(() => {
    const handleTvBack = (e: Event) => {
      if (isTrailerOpen) {
        setIsTrailerOpen(false);
        e.preventDefault();
      }
    };
    window.addEventListener("nightcast:tv-back", handleTvBack);
    return () => window.removeEventListener("nightcast:tv-back", handleTvBack);
  }, [isTrailerOpen]);

  // Sync currentIndex to sessionStorage for scroll/page return restoration
  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        sessionStorage.setItem("nc_hero_carousel_index", String(currentIndex));
      } catch {}
    }
  }, [currentIndex]);

  const activeProfileId = useUserStore((s) => s.activeProfile?.id);

  // Clear hero backdrop cleanly when leaving the page
  useEffect(() => {
    return () => {
      useAmbientStore.getState().clearHeroBackdrop();
    };
  }, []);

  // Load saved favorites & watchlist from profile-scoped storage and listen for updates
  useEffect(() => {
    if (typeof window === "undefined") return;
    const favStorageKey = `nightcast_favorites_${activeProfileId || "guest"}`;
    const refreshStates = () => {
      try {
        const storedFavs = localStorage.getItem(favStorageKey) || (!activeProfileId ? localStorage.getItem("nightcast_favorites") : null);
        const parsedFavs: Record<string | number, boolean> = storedFavs ? JSON.parse(storedFavs) : {};
        const map = readWatchlistMap(activeProfileId);
        const boolMap: Record<string | number, boolean> = {};
        for (const k of Object.keys(map)) {
          boolMap[k] = true;
          parsedFavs[k] = true;
        }
        setFavorites(parsedFavs);
        setWatchlist(boolMap);
      } catch {}
    };
    refreshStates();

    const handleWatchlistSync = (e: Event) => {
      const customEvent = e as CustomEvent<{ id: string | number; added: boolean }>;
      if (customEvent.detail?.id !== undefined) {
        const { id: targetId, added } = customEvent.detail;
        setWatchlist((prev) => ({
          ...prev,
          [targetId]: added,
        }));
        setFavorites((prev) => ({
          ...prev,
          [targetId]: added,
        }));
      } else {
        refreshStates();
      }
    };

    window.addEventListener("nightcast:watchlist-update", handleWatchlistSync);
    return () => window.removeEventListener("nightcast:watchlist-update", handleWatchlistSync);
  }, [activeProfileId]);

  const displayItems = useMemo(() => {
    return items && items.length > 0 ? items.slice(0, 5) : [];
  }, [items]);

  const activeItem = displayItems[currentIndex] || displayItems[0];

  const nextSlide = useCallback(() => {
    if (!displayItems || displayItems.length === 0) return;
    setCurrentIndex((prev) => (prev + 1) % displayItems.length);
  }, [displayItems]);

  const prevSlide = useCallback(() => {
    if (!displayItems || displayItems.length === 0) return;
    setCurrentIndex((prev) => (prev - 1 + displayItems.length) % displayItems.length);
  }, [displayItems]);

  useEffect(() => {
    if (activeItem) {
      const backdrop = activeItem.clean_backdrop_path || activeItem.backdrop_path || activeItem.poster_path;
      const activeTitle = activeItem.title || activeItem.name;
      if (backdrop) {
        useAmbientStore.getState().setHeroBackdrop(backdrop, activeTitle);
      }
    }
  }, [activeItem]);

  // Auto rotation timer (pauses on hover, user toggle, reduced-motion, or hidden tab)
  useEffect(() => {
    if (isPaused || userPausedAuto || prefersReducedMotion || isTrailerOpen || !displayItems || displayItems.length <= 1) return;
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      nextSlide();
    }, 7000);
    return () => clearInterval(interval);
  }, [isPaused, userPausedAuto, prefersReducedMotion, isTrailerOpen, displayItems, nextSlide]);

  // Close trailer modal on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isTrailerOpen) {
        setIsTrailerOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isTrailerOpen]);

  const toggleFavorite = (itemToToggle: MediaItem) => {
    const cleanId = String(itemToToggle.id);
    const updated = !(favorites[itemToToggle.id] || favorites[cleanId] || watchlist[itemToToggle.id] || watchlist[cleanId]);
    const itemTitle = itemToToggle.title || itemToToggle.name || "Untitled";
    const itemType = (itemToToggle.media_type === "tv" || itemToToggle.first_air_date ? "tv" : "movie") as "movie" | "tv";
    const favStorageKey = `nightcast_favorites_${activeProfileId || "guest"}`;

    setFavorites((prev) => {
      const nextMap = { ...prev, [itemToToggle.id]: updated, [cleanId]: updated };
      try {
        localStorage.setItem(favStorageKey, JSON.stringify(nextMap));
      } catch {}
      return nextMap;
    });

    if (updated) {
      upsertLocalWatchlistItem(
        {
          id: cleanId,
          media_type: itemType,
          title: itemTitle,
          poster_path: itemToToggle.poster_path || null,
          backdrop_path: itemToToggle.backdrop_path || null,
          vote_average: itemToToggle.vote_average || 0,
          release_date: itemToToggle.release_date || itemToToggle.first_air_date,
        },
        activeProfileId
      );
    } else {
      removeLocalWatchlistItem(cleanId, activeProfileId);
    }

    const activeProfile = useUserStore.getState().activeProfile;
    if (activeProfile && itemToToggle.id) {
      if (updated) {
        apiFetch("/api/v1/user/favorites", {
          method: "POST",
          headers: { "X-Profile-ID": activeProfile.id },
          body: JSON.stringify({
            media_id: cleanId,
            media_type: itemType,
            title: itemTitle,
            poster_path: itemToToggle.poster_path || "",
          }),
        }).catch((err) => console.error("Failed to sync favorite to backend:", err));
      } else {
        apiFetch(`/api/v1/user/favorites/${cleanId}?media_type=${itemType}`, {
          method: "DELETE",
          headers: { "X-Profile-ID": activeProfile.id },
        }).catch((err) => console.error("Failed to delete favorite from backend:", err));
      }
    }

    triggerToast(updated ? `Added "${itemTitle}" to Favorites` : "Removed from Favorites", "success");
  };

  const toggleWatchlist = (itemToToggle: MediaItem) => {
    const cleanId = String(itemToToggle.id);
    const currentlyAdded = !!watchlist[itemToToggle.id] || !!watchlist[cleanId];
    const nextState = !currentlyAdded;

    setWatchlist((prev) => ({
      ...prev,
      [itemToToggle.id]: nextState,
      [cleanId]: nextState,
    }));

    const itemTitle = itemToToggle.title || itemToToggle.name || "Untitled";
    const itemType = (itemToToggle.media_type === "tv" || itemToToggle.first_air_date ? "tv" : "movie") as "movie" | "tv";

    if (nextState) {
      upsertLocalWatchlistItem(
        {
          id: cleanId,
          media_type: itemType,
          title: itemTitle,
          poster_path: itemToToggle.poster_path || null,
          backdrop_path: itemToToggle.backdrop_path || null,
          vote_average: itemToToggle.vote_average || 0,
          release_date: itemToToggle.release_date || itemToToggle.first_air_date,
        },
        activeProfileId
      );
    } else {
      removeLocalWatchlistItem(cleanId, activeProfileId);
    }

    const activeProfile = useUserStore.getState().activeProfile;
    if (activeProfile && itemToToggle.id) {
      if (nextState) {
        apiFetch("/api/user/favorites", {
          method: "POST",
          headers: { "X-Profile-ID": activeProfile.id },
          body: JSON.stringify({
            media_id: cleanId,
            media_type: itemType,
            title: itemTitle,
            poster_path: itemToToggle.poster_path || "",
          }),
        }).catch((err) => console.error("Failed to sync favorite to backend:", err));
      } else {
        apiFetch(`/api/user/favorites/${cleanId}?media_type=${itemType}`, {
          method: "DELETE",
          headers: { "X-Profile-ID": activeProfile.id },
        }).catch((err) => console.error("Failed to delete favorite from backend:", err));
      }
    }

    triggerToast(nextState ? `Added "${itemTitle}" to Watchlist` : `Removed from Watchlist`, "success");
  };

  const handleOpenTrailer = async (item: MediaItem) => {
    setIsLoadingTrailer(true);
    setIsTrailerOpen(true);
    const type = item.media_type || (item.first_air_date ? "tv" : "movie");
    try {
      const details = await apiFetch(`/api/tmdb/${type}/${item.id}`);
      const trailer = details?.videos?.results?.find(
        (v: any) => v.type === "Trailer" && v.site === "YouTube"
      );
      setTrailerKey(getSafeYouTubeKey(trailer?.key));
    } catch {
      setTrailerKey(null);
    } finally {
      setIsLoadingTrailer(false);
    }
  };

  if (!activeItem) return <HeroSkeleton />;

  const title = activeItem.title || activeItem.name || "CINEMA";
  const releaseDate = activeItem.release_date || activeItem.first_air_date || "";
  const releaseYear = releaseDate.split("-")[0] || "";
  const type = activeItem.media_type || (activeItem.first_air_date ? "tv" : "movie");

  // Clean textless cinematic backdrop (w1280 for responsive fast LCP)
  const heroBackdrop = activeItem.clean_backdrop_path || activeItem.backdrop_path;
  const backdropUrl = ImageService.getBackdrop(heroBackdrop, "w1280", title);

  // Studio official logo (transparent PNG)
  const logoUrl = activeItem.logo_path
    ? (activeItem.logo_path.startsWith("http")
        ? activeItem.logo_path
        : `https://image.tmdb.org/t/p/w500${activeItem.logo_path}`)
    : null;

  // Derive genres
  const genreNames = (activeItem.genre_ids || [])
    .slice(0, 3)
    .map((id) => GENRE_MAP[id])
    .filter(Boolean)
    .join(" • ");

  return (
    <div
      className="group/hero relative w-full h-[100dvh] max-h-[100dvh] overflow-hidden bg-transparent select-none flex flex-col justify-between pt-20 sm:pt-20 md:pt-24 pb-24 sm:pb-24 md:pb-8 px-4 sm:px-8 md:px-12 lg:px-16"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      {/* Subtle Prev/Next Cinema Arrows on Hover or Keyboard Focus */}
      {displayItems.length > 1 && (
        <>
          <button
            type="button"
            onClick={prevSlide}
            aria-label="Previous featured title"
            className="hidden md:flex absolute left-4 top-1/2 -translate-y-1/2 z-30 w-10 h-10 rounded-full obsidian-glass items-center justify-center text-white/80 hover:text-white opacity-0 group-hover/hero:opacity-100 focus-visible:opacity-100 transition-all duration-300 cursor-pointer active:scale-90"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={nextSlide}
            aria-label="Next featured title"
            className="hidden md:flex absolute right-4 top-1/2 -translate-y-1/2 z-30 w-10 h-10 rounded-full obsidian-glass items-center justify-center text-white/80 hover:text-white opacity-0 group-hover/hero:opacity-100 focus-visible:opacity-100 transition-all duration-300 cursor-pointer active:scale-90"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </>
      )}

      {/* Cinematic Fullscreen Textless Backdrop with Ken Burns & Dolly Crossfade */}
      <AnimatePresence initial={false}>
        <motion.div
          key={activeItem.id}
          initial={{ opacity: 0, scale: prefersReducedMotion ? 1 : 1.04 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: prefersReducedMotion ? 1 : 0.98 }}
          transition={{ duration: prefersReducedMotion ? 0.15 : 0.85, ease: [0.22, 1, 0.36, 1] }}
          className="absolute inset-0 select-none z-0 transform-gpu"
          style={{ transform: "translate3d(0, 0, 0)" }}
        >
          <div className={`absolute inset-0 ${prefersReducedMotion ? "" : "animate-ken-burns"}`}>
            <Image
              src={backdropUrl}
              alt={`${title} backdrop cinematic artwork`}
              fill
              sizes="100vw"
              className="object-cover object-right-top lg:object-center opacity-90 brightness-[0.88]"
              priority
              placeholder="blur"
              blurDataURL={ImageService.getBlurHash()}
            />
          </div>

          {/* Scrim Overlays - Balanced for Editorial Serif & Logo Legibility */}
          <div className="absolute top-0 inset-x-0 h-36 sm:h-44 bg-gradient-to-b from-[#07090D]/95 via-[#07090D]/50 to-transparent z-10 pointer-events-none" />
          <div className="absolute inset-y-0 left-0 w-full sm:w-4/5 md:w-3/5 bg-gradient-to-r from-[#07090D] via-[#07090D]/85 to-transparent z-[15] pointer-events-none" />
          <div className="absolute bottom-0 inset-x-0 h-44 bg-gradient-to-t from-[#07090D] via-[#07090D]/75 to-transparent z-[15] pointer-events-none" />
        </motion.div>
      </AnimatePresence>

      {/* Hero Details Block (Vertically Centered with Choreographed 120fps Stagger) */}
      <div className="relative z-20 my-auto max-w-xl sm:max-w-2xl lg:max-w-3xl space-y-3 pointer-events-auto pr-4">
        <AnimatePresence mode="wait">
          <motion.div
            key={`info-${activeItem.id}`}
            initial="hidden"
            animate="visible"
            exit="exit"
            variants={{
              hidden: {},
              visible: { transition: { staggerChildren: 0.05 } },
              exit: { opacity: 0, y: -8, transition: { duration: 0.18, ease: "easeIn" } },
            }}
            className="space-y-3.5"
          >
            {/* Metadata Badges: Type, Year, Genres, Star Rating */}
            <motion.div
              variants={{
                hidden: { opacity: 0, y: 12 },
                visible: { opacity: 1, y: 0, transition: { duration: 0.34, ease: [0.22, 1, 0.36, 1] } },
              }}
              className="flex items-center flex-wrap gap-2.5 text-[11px] sm:text-xs font-semibold tracking-wider uppercase text-neutral-300"
            >
              <span className="px-2.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-white font-mono text-[10px] tracking-widest font-bold">
                {type === "tv" ? "SERIES" : "MOVIE"}
              </span>
              {releaseYear && <span className="text-white/85">{releaseYear}</span>}
              {genreNames && (
                <>
                  <span className="w-1 h-1 rounded-full bg-white/30" />
                  <span className="text-[#A4C8E1] normal-case capitalize font-medium">{genreNames}</span>
                </>
              )}
              {(activeItem.vote_average ?? 0) > 0 && (
                <>
                  <span className="w-1 h-1 rounded-full bg-white/30" />
                  <span className="flex items-center gap-1 text-amber-400 font-bold">
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                    <span className="text-white font-medium">{activeItem.vote_average?.toFixed(1)}</span>
                  </span>
                </>
              )}
            </motion.div>

            {/* Studio Logo OR Editorial Display Serif Title (Strictly ONE title representation) */}
            <motion.div
              variants={{
                hidden: { opacity: 0, y: 14 },
                visible: { opacity: 1, y: 0, transition: { duration: 0.38, ease: [0.22, 1, 0.36, 1] } },
              }}
            >
              {logoUrl ? (
                <>
                  <h1 className="sr-only">{title}</h1>
                  <div className="relative h-16 sm:h-20 md:h-24 lg:h-28 w-auto max-w-[280px] sm:max-w-[380px] md:max-w-[460px] aspect-[3/1] my-1">
                    <Image
                      src={logoUrl}
                      alt={title}
                      fill
                      sizes="(max-width: 768px) 300px, 460px"
                      className="object-contain object-left filter drop-shadow-[0_8px_24px_rgba(0,0,0,0.85)]"
                      priority
                    />
                  </div>
                </>
              ) : (
                <h1 className="text-4xl sm:text-6xl md:text-7xl font-serif font-normal tracking-[-0.02em] text-[#FAFAF9] drop-shadow-[0_6px_28px_rgba(0,0,0,0.9)] leading-[0.98] line-clamp-2">
                  {title}
                </h1>
              )}
            </motion.div>

            {/* Synopsis / Story Overview */}
            {(activeItem.overview || activeItem.tagline) && (
              <motion.div
                variants={{
                  hidden: { opacity: 0, y: 12 },
                  visible: { opacity: 1, y: 0, transition: { duration: 0.36, ease: [0.22, 1, 0.36, 1] } },
                }}
              >
                {activeItem.overview ? (
                  <p className="text-xs sm:text-sm text-neutral-300 font-normal leading-relaxed tracking-normal drop-shadow max-w-xl line-clamp-2 sm:line-clamp-3">
                    {activeItem.overview}
                  </p>
                ) : activeItem.tagline ? (
                  <p className="text-xs sm:text-sm text-neutral-300/90 italic font-normal tracking-wide drop-shadow max-w-lg">
                    &ldquo;{activeItem.tagline}&rdquo;
                  </p>
                ) : null}
              </motion.div>
            )}

            {/* Action Buttons: Watch now & Trailer */}
            <motion.div
              variants={{
                hidden: { opacity: 0, y: 12 },
                visible: { opacity: 1, y: 0, transition: { duration: 0.36, ease: [0.22, 1, 0.36, 1] } },
              }}
              className="flex items-center gap-3 pt-1 sm:pt-2"
            >
              {/* "Watch now" Button (Solid Ivory Pill with Optical Sheen) */}
              <Link
                href={`/watch/${type}/${activeItem.id}`}
                prefetch={false}
                aria-label={`Watch ${title} now`}
                data-tv-initial="true"
                data-tv-card="true"
                className="btn-sheen px-6 min-h-[44px] sm:min-h-[40px] rounded-full bg-white hover:bg-neutral-100 text-black font-semibold text-xs sm:text-sm tracking-wide flex items-center gap-2 hover:scale-[1.03] active:scale-95 transition-transform duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] shadow-[0_8px_24px_rgba(255,255,255,0.22)] cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#07090D]"
              >
                <Play className="w-4 h-4 fill-black text-black ml-0.5 transition-transform duration-200 group-hover:scale-110" />
                <span>Watch now</span>
              </Link>

              {/* "Trailer" Button (High-Contrast Dark Glass Pill) */}
              <button
                type="button"
                onClick={() => handleOpenTrailer(activeItem)}
                aria-label={`Watch trailer for ${title}`}
                data-tv-card="true"
                className="px-6 min-h-[44px] sm:min-h-[40px] rounded-full bg-[#0B111A]/80 hover:bg-[#131D2B]/90 text-[#F4F4F5] hover:text-white border border-white/25 hover:border-white/40 text-xs sm:text-sm font-medium tracking-wide flex items-center justify-center transition-all duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] hover:scale-[1.03] active:scale-95 shadow-[inset_0_1px_1px_rgba(255,255,255,0.18),0_8px_32px_rgba(0,0,0,0.5)] backdrop-blur-xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#07090D]"
              >
                Trailer
              </button>
            </motion.div>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Bottom Controls Row: Thumbnails on Left, Quick Actions on Right */}
      <div className="relative z-30 w-full flex items-end justify-between gap-2 sm:gap-4 shrink-0 pointer-events-none pb-1 sm:pb-2">
        {/* Bottom-Left Horizontal Mini Thumbnails */}
        <div className="flex items-start gap-1.5 sm:gap-2.5 pointer-events-auto min-w-0">
          {displayItems.map((m, idx) => {
            const isActive = idx === currentIndex;
            const thumbImg = m.backdrop_path
              ? ImageService.getBackdrop(m.backdrop_path, "w780", m.title || m.name)
              : ImageService.getPoster(m.poster_path, "w500", m.title || m.name);

            return (
              <button
                key={m.id}
                onClick={() => setCurrentIndex(idx)}
                aria-label={`Select slide ${idx + 1}: ${m.title || m.name}`}
                data-tv-card="true"
                className={`flex flex-col items-center group cursor-pointer transition-all duration-300 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                  idx >= 4
                    ? "hidden md:flex"
                    : idx === 3
                    ? "hidden min-[430px]:flex"
                    : "flex"
                }`}
              >
                {/* 16:9 Landscape Thumbnail Card */}
                <div
                  className={`relative w-14 sm:w-20 md:w-24 aspect-[16/9] rounded-lg overflow-hidden bg-black/60 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isActive
                      ? "scale-105 opacity-100 shadow-[0_4px_24px_rgba(57,174,169,0.45)]"
                      : "opacity-45 group-hover:opacity-90 group-hover:scale-102 border border-white/15 group-hover:border-white/35"
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="hero-thumb-active"
                      transition={{ type: "spring", stiffness: 380, damping: 32 }}
                      className="absolute inset-0 rounded-lg ring-2 ring-[#39AEA9] pointer-events-none z-20"
                    />
                  )}
                  <Image
                    src={thumbImg}
                    alt={`${m.title || m.name || "Movie"} thumbnail`}
                    fill
                    sizes="100px"
                    className="object-cover"
                  />
                </div>

                {/* Active Progress Bar Line (Under Active Item) */}
                <div className="w-full mt-1.5 h-[2.5px] rounded-full overflow-hidden bg-white/15">
                  {isActive && (
                    <motion.div
                      key={`prog-${activeItem.id}-${isPaused ? "paused" : "live"}`}
                      className="h-full bg-gradient-to-r from-[#A4C8E1] to-[#39AEA9] rounded-full shadow-[0_0_8px_rgba(57,174,169,0.9)] origin-left"
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: isPaused ? 0.35 : 1 }}
                      transition={{ duration: isPaused ? 0.3 : 7, ease: "linear" }}
                    />
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Bottom-Right Unified Obsidian Glass Quick Action Capsule */}
        <div className="flex items-center gap-0.5 sm:gap-1 p-1 sm:p-1.5 rounded-full obsidian-glass pointer-events-auto shrink-0">
          {displayItems.length > 1 && (
            <button
              type="button"
              onClick={() => setUserPausedAuto((prev) => !prev)}
              aria-pressed={userPausedAuto}
              aria-label={userPausedAuto ? "Resume hero slideshow" : "Pause hero slideshow"}
              title={userPausedAuto ? "Resume slideshow" : "Pause slideshow"}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center hover:bg-white/[0.12] text-[#F0F0F0]/85 hover:text-white transition cursor-pointer"
            >
              {userPausedAuto ? <Play className="w-3.5 h-3.5 fill-current" /> : <Pause className="w-3.5 h-3.5" />}
            </button>
          )}
          {/* Heart / Favorite Button */}
          <button
            type="button"
            onClick={() => toggleFavorite(activeItem)}
            aria-pressed={Boolean(favorites[activeItem.id])}
            className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.9] cursor-pointer ${
              favorites[activeItem.id]
                ? "bg-rose-500/25 text-rose-400 shadow-[0_0_14px_rgba(244,63,94,0.4)]"
                : "hover:bg-white/[0.12] text-[#F0F0F0]/80 hover:text-white"
            }`}
            title={favorites[activeItem.id] ? "Remove from Favorites" : "Add to Favorites"}
            aria-label={favorites[activeItem.id] ? `Remove ${title} from Favorites` : `Add ${title} to Favorites`}
          >
            <Heart
              className={`w-4 h-4 ${
                favorites[activeItem.id] ? "fill-current" : ""
              }`}
            />
          </button>

          {/* Bookmark / Watchlist Button */}
          <button
            type="button"
            onClick={() => toggleWatchlist(activeItem)}
            aria-pressed={Boolean(watchlist[activeItem.id])}
            className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.9] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#39AEA9] ${
              watchlist[activeItem.id]
                ? "bg-[#39AEA9]/25 text-[#39AEA9] shadow-[0_0_14px_rgba(57,174,169,0.4)]"
                : "hover:bg-white/[0.12] text-[#F0F0F0]/80 hover:text-white"
            }`}
            title={watchlist[activeItem.id] ? "Remove from Watchlist" : "Add to Watchlist"}
            aria-label={watchlist[activeItem.id] ? `Remove ${title} from Watchlist` : `Add ${title} to Watchlist`}
          >
            <Bookmark
              className={`w-4 h-4 ${
                watchlist[activeItem.id] ? "fill-current" : ""
              }`}
            />
          </button>

          {/* Explore Watch Order */}
          <Link
            href={`/ai/order?type=${type}&id=${activeItem.id}`}
            prefetch={false}
            className="h-8 w-8 sm:w-auto sm:h-9 sm:px-3 rounded-full hover:bg-amber-400/15 text-amber-300 hover:text-white flex items-center justify-center gap-1.5 text-xs font-semibold transition-all duration-200 active:scale-[0.95] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            title="View Watch Order"
            aria-label={`View ${title} Watch Order`}
          >
            <ListOrdered className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">Order</span>
          </Link>
        </div>
      </div>

      {/* YouTube Trailer Modal */}
      {isTrailerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Official Trailer"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-2xl flex items-center justify-center p-4 animate-in fade-in duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
          onClick={() => setIsTrailerOpen(false)}
        >
          <div
            className="relative w-full max-w-4xl aspect-video bg-[#0B131B]/95 backdrop-blur-3xl rounded-2xl overflow-hidden border border-white/[0.12] shadow-[inset_0_1px_1px_rgba(255,255,255,0.15),0_25px_60px_rgba(0,0,0,0.95)] transform-gpu animate-in fade-in zoom-in-95 duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              autoFocus
              onClick={() => setIsTrailerOpen(false)}
              className="absolute top-4 right-4 z-10 w-11 h-11 sm:w-9 sm:h-9 rounded-full bg-white/[0.12] hover:bg-white/[0.22] text-white flex items-center justify-center transition border border-white/[0.18] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#39AEA9]"
              title="Close Trailer"
              aria-label="Close trailer"
            >
              <X className="w-5 h-5" />
            </button>

            {isLoadingTrailer ? (
              <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-white">
                <div className="w-8 h-8 border-2 border-white/40 border-t-[#39AEA9] animate-spin rounded-full" />
                <p className="text-xs text-white/70">Loading trailer...</p>
              </div>
            ) : trailerKey ? (
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${trailerKey}?autoplay=1&rel=0`}
                title={`${title} Official Trailer`}
                className="w-full h-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-white p-6 text-center">
                <Film className="w-12 h-12 text-[#8FA8AD]" />
                <h3 className="text-lg font-bold text-[#F0F0F0]">No Official Trailer Found</h3>
                <p className="text-xs text-[#8FA8AD] max-w-sm">
                  We could not find an official YouTube trailer for this title. You can still stream it directly by clicking Watch Now.
                </p>
                <Link
                  href={`/watch/${type}/${activeItem.id}`}
                  className="mt-2 px-6 py-2 rounded-full bg-[#F0F0F0] text-[#0B131B] font-semibold text-xs hover:bg-white transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#39AEA9]"
                >
                  Watch Now
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default React.memo(HeroCarousel);
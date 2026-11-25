"use client";

import React, { useState, useMemo, useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { X, Play, Star, Bookmark, Check } from "lucide-react";
import { ImageService } from "../../lib/ImageService";
import { soundFx } from "../../lib/soundEffects";
import {
  getCleanMediaId,
  readWatchlistMap,
  upsertLocalWatchlistItem,
  removeLocalWatchlistItem,
} from "../../lib/progress";
import { apiFetch } from "../../lib/api";
import { useUserStore } from "../../store/userStore";
import { triggerToast } from "../common/ToastNotification";

interface MovieCardProps {
  item: {
    id: string | number;
    title?: string;
    name?: string;
    poster_path?: string | null;
    backdrop_path?: string | null;
    vote_average?: number;
    media_type?: string;
    release_date?: string;
    first_air_date?: string;
    overview?: string;
    season?: number;
    episode?: number;
    progress_percent?: number;
    timestamp_seconds?: number;
    duration_seconds?: number;
    runtime?: number;
    genre_ids?: number[];
    genres?: Array<{ id?: number; name?: string } | string>;
    adult?: boolean;
    content_rating?: string;
    ai_pitch?: string;
    ai_vibe_tag?: string;
    has_en_title_backdrop?: boolean;
    logo_path?: string | null;
  };
  subtitle?: string;
  isFirst?: boolean;
  isLast?: boolean;
  onRemove?: () => void;
}

function MovieCard({ item, onRemove }: MovieCardProps) {
  const type = item.media_type || (item.season ? "tv" : item.first_air_date ? "tv" : "movie");
  const title = item.title || item.name || "Untitled";
  const [imgError, setImgError] = useState(false);
  const activeProfileId = useUserStore((s) => s.activeProfile?.id);

  const cleanId = useMemo(() => getCleanMediaId(item.id), [item.id]);
  const detailUrl = `/${type}/${cleanId}`;

  const [inWatchlist, setInWatchlist] = useState(false);

  useEffect(() => {
    if (!cleanId) return;
    const syncSaved = () => {
      const map = readWatchlistMap(activeProfileId);
      setInWatchlist(Boolean(map[cleanId]));
    };
    syncSaved();
    window.addEventListener("nightcast:watchlist-update", syncSaved);
    return () => window.removeEventListener("nightcast:watchlist-update", syncSaved);
  }, [cleanId, activeProfileId]);

  const handleToggleWatchlist = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!cleanId) return;
    soundFx.playTap();

    const nextSaved = !inWatchlist;
    setInWatchlist(nextSaved);

    if (nextSaved) {
      upsertLocalWatchlistItem(
        {
          id: cleanId,
          media_type: type === "tv" ? "tv" : "movie",
          title,
          poster_path: item.poster_path,
          backdrop_path: item.backdrop_path,
          vote_average: item.vote_average,
          release_date: item.release_date || item.first_air_date,
        },
        activeProfileId
      );
      triggerToast(`Saved "${title}" to Watchlist`, "success");
      if (activeProfileId) {
        apiFetch("/api/user/favorites", {
          method: "POST",
          headers: { "X-Profile-ID": activeProfileId },
          body: JSON.stringify({
            media_id: cleanId,
            media_type: type === "tv" ? "tv" : "movie",
            title,
            poster_path: item.poster_path,
          }),
        }).catch(() => {});
      }
    } else {
      removeLocalWatchlistItem(cleanId, activeProfileId);
      triggerToast(`Removed "${title}" from Watchlist`, "info");
      if (activeProfileId) {
        apiFetch(`/api/user/favorites/${cleanId}?media_type=${type === "tv" ? "tv" : "movie"}`, {
          method: "DELETE",
          headers: { "X-Profile-ID": activeProfileId },
        }).catch(() => {});
      }
    }
  };

  const rawImageUrl = item.backdrop_path
    ? ImageService.getBackdrop(item.backdrop_path, "w780", title)
    : item.poster_path
    ? ImageService.getPoster(item.poster_path, "w500", title)
    : null;

  const imageUrl = imgError ? ImageService.FallbackImage("backdrop", title) : rawImageUrl;

  const progress = Number(item.progress_percent ?? 0);
  const displayPercent = Math.max(1, Math.min(99, Math.round(progress)));

  const releaseYear = (item.release_date || item.first_air_date || "").split("-")[0] || "";
  const typeLabel = type === "tv" ? "SERIES" : "MOVIE";
  const numericRating = Number(item.vote_average ?? 0);
  const rating = numericRating > 0 ? numericRating.toFixed(1) : null;
  const verdictTag =
    numericRating >= 8.0 ? "Acclaimed" : numericRating >= 7.4 ? "Worth Watching" : null;

  return (
    <div className="group/card w-[240px] sm:w-[280px] md:w-[310px] min-w-[240px] sm:min-w-[280px] md:min-w-[310px] max-w-[240px] sm:max-w-[280px] md:max-w-[310px] shrink-0 select-none snap-start relative">
      <Link
        href={detailUrl}
        prefetch={false}
        onClick={() => soundFx.playTap()}
        aria-label={`View details for ${title}`}
        data-tv-card="true"
        className="block cursor-pointer rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#39AEA9] focus-visible:ring-offset-2 focus-visible:ring-offset-[#07090D]"
      >
        <div className="cinema-card-landscape w-full rounded-2xl relative overflow-hidden">
          {imageUrl ? (
            <Image
              src={imageUrl}
              alt={`${title} backdrop`}
              fill
              sizes="(max-width: 768px) 280px, 310px"
              decoding="async"
              draggable={false}
              className="object-cover rounded-2xl opacity-100 brightness-[0.96] select-none pointer-events-none transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/card:scale-[1.05]"
              loading="lazy"
              placeholder="blur"
              blurDataURL={ImageService.getBlurHash()}
              onError={() => setImgError(true)}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-white/60 text-xs font-mono font-medium p-3 text-center bg-white/[0.04] rounded-2xl">
              {title}
            </div>
          )}

          {!item.has_en_title_backdrop && (
            <div className="absolute inset-x-0 bottom-0 p-3 sm:p-3.5 bg-gradient-to-t from-black/92 via-black/45 to-transparent pointer-events-none z-10 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/card:opacity-0 group-hover/card:translate-y-2">
              {item.logo_path ? (
                <div className="relative h-6 sm:h-7 w-auto max-w-[160px] sm:max-w-[200px] aspect-[3/1]">
                  <Image
                    src={item.logo_path.startsWith("http") ? item.logo_path : `https://image.tmdb.org/t/p/w300${item.logo_path}`}
                    alt={title}
                    fill
                    sizes="200px"
                    className="object-contain object-left filter drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]"
                  />
                </div>
              ) : (
                <h4 className="text-white font-semibold text-xs sm:text-sm tracking-tight drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)] line-clamp-1">
                  {title}
                </h4>
              )}
            </div>
          )}

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-16 z-10 bg-gradient-to-b from-black/70 via-black/25 to-transparent"
          />

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10 opacity-0 group-hover/card:opacity-100 group-focus-within/card:opacity-100 transition-opacity duration-300 bg-gradient-to-tr from-transparent via-white/[0.06] to-transparent"
          />

          <div className="absolute top-2.5 left-2.5 z-20 flex items-center gap-1.5 pointer-events-none">
            {rating && rating !== "0.0" && (
              <div className="px-2 py-0.5 rounded-full bg-[#07090D]/85 border border-white/[0.14] flex items-center gap-1 text-[10px] font-mono font-semibold text-amber-300 opacity-0 -translate-y-1 group-hover/card:opacity-100 group-hover/card:translate-y-0 transition-all duration-200">
                <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                <span className="text-white">{rating}</span>
              </div>
            )}
            {verdictTag && (
              <span className="px-2 py-0.5 rounded-full bg-amber-400/90 text-[#07090D] text-[9px] font-bold tracking-wide opacity-0 -translate-y-1 group-hover/card:opacity-100 group-hover/card:translate-y-0 transition-all duration-250">
                {verdictTag}
              </span>
            )}
            {item.season && item.episode ? (
              <span className="px-2 py-0.5 rounded-full bg-[#07090D]/85 border border-[#39AEA9]/40 text-[#39AEA9] text-[9px] font-mono font-bold">
                S{item.season} E{item.episode}
              </span>
            ) : null}
          </div>

          <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/60 to-black/20 opacity-0 group-hover/card:opacity-100 group-focus-within/card:opacity-100 transition-opacity duration-250 ease-out pointer-events-none flex items-end p-3 sm:p-3.5 z-20">
            <div className="w-full flex items-center gap-2.5 min-w-0 translate-y-2 opacity-0 group-hover/card:translate-y-0 group-hover/card:opacity-100 group-focus-within/card:translate-y-0 group-focus-within/card:opacity-100 transition-all duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white flex items-center justify-center shrink-0 shadow-[0_4px_16px_rgba(255,255,255,0.38)] scale-75 group-hover/card:scale-100 transition-transform duration-250 ease-[cubic-bezier(0.34,1.56,0.64,1)]">
                <Play className="w-3.5 h-3.5 fill-black text-black ml-0.5" />
              </div>

              <div className="min-w-0 flex-1 space-y-0.5">
                <h3 className="text-white font-semibold text-xs sm:text-sm leading-snug truncate drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)]">
                  {title}
                </h3>
                <div className="flex items-center gap-1.5 text-[11px] text-neutral-300 font-medium drop-shadow">
                  {releaseYear && <span>{releaseYear}</span>}
                  {releaseYear && <span className="text-neutral-500">•</span>}
                  <span className="font-semibold text-[#A4C8E1]">{type === "tv" ? "Series" : "Movie"}</span>
                  {rating && rating !== "0.0" && (
                    <>
                      <span className="text-neutral-500">•</span>
                      <span className="flex items-center gap-1 text-amber-400 font-semibold">
                        <Star className="w-3 h-3 fill-amber-400 text-amber-400 shrink-0" />
                        <span className="text-neutral-200">{rating}</span>
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          {progress > 0 && (
            <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/80 z-30 overflow-hidden">
              <div
                className="h-full bg-[#39AEA9] shadow-[0_0_8px_rgba(57,174,169,0.8)] origin-left transition-transform duration-300 ease-out"
                style={{ transform: `scaleX(${Math.max(0.02, Math.min(1, displayPercent / 100))})` }}
              />
            </div>
          )}
        </div>
      </Link>

      {/* Valid interactive siblings outside <Link> (no nested <button> inside <a>) */}
      <button
        type="button"
        onClick={handleToggleWatchlist}
        className={`absolute top-2 ${
          onRemove ? "right-12" : "right-2"
        } z-30 w-9 h-9 sm:w-8 sm:h-8 rounded-full border flex items-center justify-center transition-all cursor-pointer shadow-md ${
          inWatchlist
            ? "bg-[#39AEA9] text-[#070D14] border-[#39AEA9] opacity-100"
            : "bg-black/80 hover:bg-[#39AEA9] text-white/90 hover:text-[#070D14] border-white/20 opacity-90 sm:opacity-0 sm:group-hover/card:opacity-100 focus:opacity-100"
        }`}
        title={inWatchlist ? "Remove from Watchlist" : "Add to Watchlist"}
        aria-label={inWatchlist ? `Remove ${title} from Watchlist` : `Add ${title} to Watchlist`}
      >
        {inWatchlist ? <Check className="w-4 h-4 sm:w-3.5 sm:h-3.5 stroke-[2.5]" /> : <Bookmark className="w-4 h-4 sm:w-3.5 sm:h-3.5" />}
      </button>

      {onRemove && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            soundFx.playTap();
            onRemove();
          }}
          className="absolute top-2 right-2 z-30 w-9 h-9 sm:w-8 sm:h-8 rounded-full bg-black/80 hover:bg-rose-600 text-white/90 hover:text-white border border-white/20 opacity-90 sm:opacity-0 sm:group-hover/card:opacity-100 focus:opacity-100 flex items-center justify-center transition-all cursor-pointer shadow-md"
          title="Remove from Continue Watching"
          aria-label={`Remove ${title} from Continue Watching`}
        >
          <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
        </button>
      )}
    </div>
  );
}

export default React.memo(MovieCard, (prev, next) => {
  return (
    prev.onRemove === next.onRemove &&
    prev.subtitle === next.subtitle &&
    prev.item.id === next.item.id &&
    prev.item.title === next.item.title &&
    prev.item.name === next.item.name &&
    prev.item.media_type === next.item.media_type &&
    prev.item.season === next.item.season &&
    prev.item.episode === next.item.episode &&
    prev.item.backdrop_path === next.item.backdrop_path &&
    prev.item.poster_path === next.item.poster_path &&
    prev.item.logo_path === next.item.logo_path &&
    prev.item.has_en_title_backdrop === next.item.has_en_title_backdrop &&
    prev.item.progress_percent === next.item.progress_percent
  );
});

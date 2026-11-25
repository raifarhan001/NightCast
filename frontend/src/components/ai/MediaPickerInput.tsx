"use client";

import React, { useState, useEffect, useRef } from "react";
import Image from "next/image";
import { Search, Star, X } from "lucide-react";
import { apiFetch, AISeedInput, MediaItem } from "../../lib/api";
import { ImageService } from "../../lib/ImageService";

interface MediaPickerInputProps {
  placeholder?: string;
  onSelect: (item: AISeedInput) => void;
  mediaType?: "multi" | "movie" | "tv";
  className?: string;
}

export default function MediaPickerInput({
  placeholder = "Search a movie or TV series...",
  onSelect,
  mediaType = "multi",
  className = "",
}: MediaPickerInputProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MediaItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setSearchError(false);
    setIsOpen(true);

    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch(
          `/api/tmdb/search?query=${encodeURIComponent(trimmed)}&media_type=${mediaType}`
        );
        if (Array.isArray(res)) {
          setResults(res.filter((x) => x.media_type === "movie" || x.media_type === "tv" || !x.media_type).slice(0, 6));
        } else {
          setResults([]);
        }
      } catch {
        setSearchError(true);
        setResults([]);
      } finally {
        setIsLoading(false);
      }
    }, 280);

    return () => clearTimeout(timer);
  }, [query, mediaType]);

  const handleChoose = (item: MediaItem) => {
    const title = item.title || item.name || "Untitled";
    const mtype: "movie" | "tv" = item.media_type === "tv" || (!item.title && !!item.first_air_date) ? "tv" : "movie";
    onSelect({
      id: item.id,
      media_type: mtype,
      title,
      poster_path: item.poster_path || null,
    });
    setQuery("");
    setResults([]);
    setIsOpen(false);
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-[#8FA8AD] absolute left-3.5 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => {
            if (query.trim().length >= 2) setIsOpen(true);
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          className="w-full h-11 pl-10 pr-11 rounded-2xl bg-[#0B131B]/75 border border-white/[0.14] focus:border-[#39AEA9]/60 text-base sm:text-sm text-[#F0F0F0] placeholder-[#9DB4B9]/80 focus:outline-none transition-colors"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setResults([]);
              setSearchError(false);
              setIsOpen(false);
            }}
            aria-label="Clear search"
            className="absolute right-1.5 w-8 h-8 flex items-center justify-center rounded-full text-[#9DB4B9] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {isOpen && (query.trim().length >= 2) && (
        <div className="absolute left-0 right-0 top-full mt-2 bg-[#0F1A24]/98 backdrop-blur-2xl border border-white/[0.14] rounded-2xl shadow-[0_24px_60px_rgba(0,0,0,0.95)] overflow-hidden z-50 divide-y divide-white/[0.06]">
          {isLoading ? (
            <div className="p-4 flex items-center justify-center gap-2 text-xs text-[#9DB4B9]">
              <span className="w-4 h-4 border-2 border-[#39AEA9]/30 border-t-[#39AEA9] rounded-full animate-spin" />
              <span>Searching Nightcast catalog...</span>
            </div>
          ) : searchError ? (
            <div className="p-4 flex items-center justify-between gap-3 text-xs text-rose-300" role="alert">
              <span>Catalog search failed. Please retry.</span>
              <button
                type="button"
                onClick={() => setQuery((q) => `${q.trim()} `)}
                className="px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-400/30 text-rose-200 font-semibold cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : results.length === 0 ? (
            <div className="p-4 text-center text-xs text-[#9DB4B9]">No matching movies or shows found.</div>
          ) : (
            <div className="max-h-72 overflow-y-auto divide-y divide-white/[0.06]">
              {results.map((item) => {
                const title = item.title || item.name || "Untitled";
                const year = (item.release_date || item.first_air_date || "").slice(0, 4);
                const mtype = item.media_type === "tv" ? "TV" : "Movie";
                return (
                  <button
                    key={`${item.media_type || "m"}-${item.id}`}
                    type="button"
                    onClick={() => handleChoose(item)}
                    className="w-full px-3.5 py-2.5 flex items-center gap-3 hover:bg-white/[0.07] transition-colors text-left cursor-pointer"
                  >
                    <div className="relative w-8 h-12 rounded-lg overflow-hidden bg-black/40 shrink-0 border border-white/[0.1]">
                      <Image
                        src={ImageService.getPoster(item.poster_path, "w500", title)}
                        alt={title}
                        fill
                        sizes="32px"
                        className="object-cover"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-[#F0F0F0] truncate">{title}</div>
                      <div className="flex items-center gap-2 text-[10px] text-[#8FA8AD] mt-0.5">
                        <span className="px-1.5 py-0.5 rounded bg-white/[0.08] text-[#A4C8E1] font-semibold">
                          {mtype}
                        </span>
                        {year && <span>{year}</span>}
                        {item.vote_average ? (
                          <span className="flex items-center gap-0.5 text-amber-400">
                            <Star className="w-2.5 h-2.5 fill-amber-400" />
                            {Number(item.vote_average).toFixed(1)}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

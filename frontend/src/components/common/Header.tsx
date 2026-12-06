"use client";

import React, { useState, useEffect, useRef, Suspense } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, usePathname } from "next/navigation";
import { motion } from "framer-motion";
import {
  Search,
  SlidersHorizontal,
  X,
  Star,
  User,
  Home,
  Film,
  Tv,
  Award,
  Bookmark,
  Layers,
  ChevronDown,
  Compass,
  Sparkles,
  Users,
} from "lucide-react";
import ProfileSelectorModal from "../profile/ProfileSelectorModal";
import { apiFetch, MediaItem } from "../../lib/api";
import { ImageService } from "../../lib/ImageService";
import { useUserStore } from "../../store/userStore";

const MOOD_PRESETS = [
  { label: "Mind-Bending", query: "mind-bending sci-fi with crazy plot twists" },
  { label: "Cosmic Wonder", query: "deep space exploration like Interstellar" },
  { label: "Feel-Good", query: "hilarious feel-good comedy for relaxing" },
  { label: "High Stakes", query: "intense fast-paced action survival thriller" },
  { label: "Heartfelt Drama", query: "deeply emotional heartwarming drama tearjerker" },
  { label: "Dark Neo-Noir", query: "gritty atmospheric crime mystery thriller" },
];

const CATEGORIES = [
  { id: "28", name: "Action & Adventure", href: "/search?genre=28" },
  { id: "35", name: "Comedy", href: "/search?genre=35" },
  { id: "18", name: "Drama", href: "/search?genre=18" },
  { id: "878", name: "Sci-Fi & Speculative", href: "/search?genre=878" },
  { id: "53", name: "Thriller & Suspense", href: "/search?genre=53" },
  { id: "27", name: "Horror", href: "/search?genre=27" },
  { id: "16", name: "Animation", href: "/search?genre=16" },
  { id: "99", name: "Documentary", href: "/search?genre=99" },
  { id: "10749", name: "Romance", href: "/search?genre=10749" },
];

const GENRES = [
  { id: "28", name: "Action" },
  { id: "35", name: "Comedy" },
  { id: "18", name: "Drama" },
  { id: "878", name: "Sci-Fi" },
  { id: "53", name: "Thriller" },
  { id: "27", name: "Horror" },
  { id: "16", name: "Animation" },
  { id: "99", name: "Documentary" },
];

function HeaderContent() {
  const [searchQuery, setSearchQuery] = useState("");
  const [suggestions, setSuggestions] = useState<MediaItem[]>([]);
  const [isSuggestionsOpen, setIsSuggestionsOpen] = useState(false);
  const [isLoadingSuggestions, setIsLoadingSuggestions] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState<number>(-1);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isCategoriesOpen, setIsCategoriesOpen] = useState(false);
  const [isAiMode, setIsAiMode] = useState(false);
  const [aiMoodData, setAiMoodData] = useState<{ vibe: string; reasoning: string; results: any[] } | null>(null);

  const user = useUserStore((s) => s.user);
  const activeProfile = useUserStore((s) => s.activeProfile);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const categoriesContainerRef = useRef<HTMLDivElement>(null);
  const mobileCategoriesRef = useRef<HTMLDivElement>(null);
  const mobileCategoriesBtnRef = useRef<HTMLButtonElement>(null);
  const router = useRouter();
  const pathname = usePathname();

  const [isHeaderVisible, setIsHeaderVisible] = useState(true);
  const [isScrolled, setIsScrolled] = useState(false);
  const lastScrollYRef = useRef(0);

  // Auto-hide header on scroll down, smoothly reveal on scroll up or top (60fps rAF throttled)
  useEffect(() => {
    const isWatch = pathname.startsWith('/watch');
    let ticking = false;
    let rafId: number | null = null;

    const updateScroll = () => {
      const currentScrollY = window.scrollY;
      const shouldBeScrolled = currentScrollY > 15;
      setIsScrolled((prev) => (prev !== shouldBeScrolled ? shouldBeScrolled : prev));

      if (isWatch) {
        // On watch page: hide header on any downward scroll past 25px
        if (currentScrollY > 25) {
          if (currentScrollY > lastScrollYRef.current + 5) {
            setIsHeaderVisible(false);
            setIsCategoriesOpen(false);
            setIsSuggestionsOpen(false);
            setIsFilterOpen(false);
          } else if (currentScrollY < lastScrollYRef.current - 8) {
            setIsHeaderVisible(true);
          }
        } else {
          setIsHeaderVisible(true);
        }
      } else {
        // On standard browse pages
        if (currentScrollY > 50) {
          if (currentScrollY > lastScrollYRef.current + 8) {
            setIsHeaderVisible(false);
            setIsCategoriesOpen(false);
            setIsSuggestionsOpen(false);
            setIsFilterOpen(false);
          } else if (currentScrollY < lastScrollYRef.current - 8) {
            setIsHeaderVisible(true);
          }
        } else {
          setIsHeaderVisible(true);
        }
      }

      lastScrollYRef.current = currentScrollY;
      ticking = false;
    };

    const handleScroll = () => {
      if (!ticking) {
        rafId = window.requestAnimationFrame(updateScroll);
        ticking = true;
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
    };
  }, [pathname]);

  // Reset dropdowns and restore header visibility on route change
  useEffect(() => {
    setIsCategoriesOpen(false);
    setIsSuggestionsOpen(false);
    setIsFilterOpen(false);
    setIsHeaderVisible(true);
  }, [pathname]);

  // Global Ctrl + K / Cmd + K listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Debounce search query for auto-suggestions / AI Mood search
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length <= 2) {
      setSuggestions([]);
      setAiMoodData(null);
      setIsLoadingSuggestions(false);
      setSelectedIndex(-1);
      return;
    }

    setIsLoadingSuggestions(true);
    setIsSuggestionsOpen(true);
    setSelectedIndex(-1);

    const timer = setTimeout(async () => {
      try {
        if (isAiMode) {
          const res = await apiFetch(`/api/v1/ai/mood-search?q=${encodeURIComponent(trimmed)}`);
          if (res && Array.isArray(res.results)) {
            setAiMoodData({ vibe: res.vibe, reasoning: res.reasoning, results: res.results });
            setSuggestions(res.results);
          } else {
            setAiMoodData(null);
            setSuggestions([]);
          }
        } else {
          setAiMoodData(null);
          const results = await apiFetch(`/api/tmdb/search?query=${encodeURIComponent(trimmed)}&media_type=multi`);
          if (Array.isArray(results)) {
            setSuggestions(results.slice(0, 6));
          } else {
            setSuggestions([]);
          }
        }
      } catch (err) {
        console.error("Suggestions fetch error", err);
        setSuggestions([]);
      } finally {
        setIsLoadingSuggestions(false);
      }
    }, isAiMode ? 450 : 300);

    return () => clearTimeout(timer);
  }, [searchQuery, isAiMode]);

  // Click outside listener for search & categories dropdowns
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (searchContainerRef.current && !searchContainerRef.current.contains(target)) {
        setIsSuggestionsOpen(false);
        setIsFilterOpen(false);
        setSelectedIndex(-1);
      }
      const inDesktopCategories = categoriesContainerRef.current?.contains(target);
      const inMobileCategories = mobileCategoriesRef.current?.contains(target);
      const inMobileCategoriesBtn = mobileCategoriesBtnRef.current?.contains(target);
      if (!inDesktopCategories && !inMobileCategories && !inMobileCategoriesBtn) {
        setIsCategoriesOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Handle escape and TV Back key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsCategoriesOpen(false);
        setIsSuggestionsOpen(false);
        setIsFilterOpen(false);
      }
    };
    const handleTvBack = (e: Event) => {
      if (isCategoriesOpen || isSuggestionsOpen || isFilterOpen) {
        setIsCategoriesOpen(false);
        setIsSuggestionsOpen(false);
        setIsFilterOpen(false);
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("nightcast:tv-back", handleTvBack);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("nightcast:tv-back", handleTvBack);
    };
  }, [isCategoriesOpen, isSuggestionsOpen, isFilterOpen]);

  const handleInputKeyDown = (e: React.KeyboardEvent) => {
    if (!isSuggestionsOpen || suggestions.length === 0) {
      if (e.key === "Escape") {
        setIsSuggestionsOpen(false);
        searchInputRef.current?.blur();
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev < suggestions.length - 1 ? prev + 1 : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev > 0 ? prev - 1 : suggestions.length - 1));
    } else if (e.key === "Enter") {
      if (selectedIndex >= 0 && selectedIndex < suggestions.length) {
        e.preventDefault();
        handleSelectSuggestion(suggestions[selectedIndex]);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setIsSuggestionsOpen(false);
      setSelectedIndex(-1);
      searchInputRef.current?.blur();
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIndex >= 0 && selectedIndex < suggestions.length) {
      handleSelectSuggestion(suggestions[selectedIndex]);
      return;
    }
    if (searchQuery.trim()) {
      setIsSuggestionsOpen(false);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("nightcast:start-loading"));
      }
      router.push(`/search?q=${encodeURIComponent(searchQuery.trim())}${isAiMode ? '&ai=true' : ''}`);
    }
  };

  const handleSelectSuggestion = (item: MediaItem) => {
    const mediaType = item.media_type || (item.title ? "movie" : "tv");
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("nightcast:start-loading"));
    }
    router.push(`/watch/${mediaType}/${item.id}`);
    setIsSuggestionsOpen(false);
    setSearchQuery("");
    setSelectedIndex(-1);
  };

  const navItems = [
    {
      id: "home",
      label: "Home",
      icon: Home,
      href: "/",
      isActive: pathname === "/",
      onClick: (e: React.MouseEvent) => {
        if (pathname === "/") {
          e.preventDefault();
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      },
    },
    {
      id: "movies",
      label: "Movies",
      icon: Film,
      href: "/movies",
      isActive: pathname.startsWith("/movies") || pathname.startsWith("/movie") || pathname.startsWith("/watch/movie"),
    },
    {
      id: "shows",
      label: "Shows",
      icon: Tv,
      href: "/shows",
      isActive: pathname.startsWith("/shows") || pathname.startsWith("/tv") || pathname.startsWith("/watch/tv"),
    },
    {
      id: "top-rated",
      label: "Top 10",
      icon: Award,
      href: "/#top10",
      isActive: false,
      onClick: (e: React.MouseEvent) => {
        e.preventDefault();
        const el = document.getElementById("top10");
        if (el) {
          el.scrollIntoView({ behavior: "smooth" });
        } else {
          router.push("/#top10");
        }
      },
    },
    {
      id: "watchlist",
      label: "Watchlist",
      icon: Bookmark,
      href: "/watchlist",
      isActive: pathname.startsWith("/watchlist"),
    },
    {
      id: "ai-studio",
      label: "Studio",
      icon: Compass,
      href: "/ai",
      isActive: pathname.startsWith("/ai"),
    },
    {
      id: "party",
      label: "Party",
      icon: Users,
      href: "/party",
      isActive: pathname.startsWith("/party"),
    },
  ];

  return (
    <>
      <header
        className={`fixed top-0 inset-x-0 z-50 select-none transform-gpu transition-[transform,opacity,background-color,border-color,box-shadow] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] px-3 sm:px-5 lg:px-8 py-2.5 sm:py-3 pointer-events-none ${
          isHeaderVisible
            ? "translate-y-0 opacity-100"
            : "-translate-y-full opacity-0"
        } ${
          isScrolled
            ? "bg-[#07090D]/92 backdrop-blur-xl border-b border-white/[0.08] shadow-[0_12px_36px_rgba(0,0,0,0.85)]"
            : "bg-gradient-to-b from-[#07090D]/80 via-[#07090D]/30 to-transparent"
        }`}
      >
        <div className="max-w-[1800px] mx-auto flex items-center justify-between gap-2 lg:gap-4 min-w-0">
          {/* Left: Navigation Buttons Capsule (Refractive Obsidian Glass with Sliding Pill) */}
          <nav
            className="pointer-events-auto hidden md:flex items-center gap-0.5 p-1 rounded-full obsidian-glass transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] shrink-0"
            aria-label="Main Navigation"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = item.isActive;
              return (
                <Link
                  key={item.id}
                  href={item.href}
                  onClick={item.onClick}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex items-center gap-1 xl:gap-1.5 px-2 lg:px-2 xl:px-2.5 py-1.5 rounded-full text-[11px] xl:text-xs font-medium tracking-wide transition-colors duration-200 active:scale-[0.96] cursor-pointer whitespace-nowrap ${
                    active
                      ? "text-white font-semibold"
                      : "text-neutral-300/85 hover:text-white"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="header-active-pill"
                      transition={{ type: "spring", stiffness: 380, damping: 32 }}
                      className="absolute inset-0 rounded-full bg-[#39AEA9]/22 border border-[#39AEA9]/50 shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_0_18px_rgba(57,174,169,0.28)] -z-10"
                    />
                  )}
                  <Icon className={`w-3.5 h-3.5 ${active ? "text-[#39AEA9]" : ""}`} />
                  <span>{item.label}</span>
                  {item.id === "ai-studio" && (
                    <span className="px-1.5 py-[1px] rounded-full text-[9px] font-bold uppercase tracking-wider bg-amber-400 text-[#07090D] leading-none">
                      AI
                    </span>
                  )}
                </Link>
              );
            })}

            {/* Categories Dropdown inside Capsule */}
            <div className="relative" ref={categoriesContainerRef}>
              <button
                type="button"
                onClick={() => setIsCategoriesOpen((prev) => !prev)}
                aria-expanded={isCategoriesOpen}
                aria-label="Categories menu"
                className={`flex items-center gap-1 xl:gap-1.5 px-2 xl:px-2.5 py-1.5 rounded-full text-[11px] xl:text-xs font-semibold tracking-wide transform-gpu transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.96] cursor-pointer whitespace-nowrap ${
                  isCategoriesOpen
                    ? "bg-[#39AEA9]/20 text-[#39AEA9] border border-[#39AEA9]/50 shadow-[inset_0_1px_1px_rgba(255,255,255,0.2),0_0_14px_rgba(57,174,169,0.35)]"
                    : "text-[#8FA8AD] hover:text-[#F0F0F0] hover:bg-white/[0.08] border border-transparent"
                }`}
              >
                <Layers className={`w-3.5 h-3.5 ${isCategoriesOpen ? "text-[#39AEA9]" : ""}`} />
                <span>Categories</span>
                <ChevronDown className={`w-3 h-3 transition-transform duration-250 ease-[cubic-bezier(0.16,1,0.3,1)] ${isCategoriesOpen ? "rotate-180 text-[#39AEA9]" : ""}`} />
              </button>

              {/* Categories Dropdown Popover */}
              {isCategoriesOpen && (
                <div className="absolute top-full left-0 mt-2.5 w-64 bg-[#0B131B]/96 backdrop-blur-md border border-white/[0.12] rounded-2xl p-2.5 shadow-[0_20px_50px_rgba(0,0,0,0.95)] z-50 animate-in fade-in zoom-in-95 duration-200">
                  <div className="flex items-center gap-2 px-2.5 py-1.5 mb-1.5 text-[11px] font-semibold text-[#A4C8E1] uppercase tracking-wider border-b border-white/[0.06]">
                    <Compass className="w-3.5 h-3.5 text-[#39AEA9]" />
                    <span>Explore Genres</span>
                  </div>
                  <div className="grid grid-cols-1 gap-1 max-h-72 overflow-y-auto pr-1">
                    {CATEGORIES.map((cat) => (
                      <Link
                        key={cat.id}
                        href={cat.href}
                        onClick={() => setIsCategoriesOpen(false)}
                        className="px-3 py-2 rounded-xl text-xs font-medium text-[#F0F0F0]/90 hover:text-white bg-white/[0.02] hover:bg-white/[0.08] border border-transparent hover:border-[#39AEA9]/30 transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] flex items-center justify-between"
                      >
                        <span>{cat.name}</span>
                        <span className="text-[11px] text-[#39AEA9]">&rarr;</span>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </nav>

          {/* Right on Desktop / Full Width on Mobile: Search & Profile Capsules */}
          <div className="pointer-events-auto flex items-center justify-between md:justify-end gap-2 w-full md:w-auto min-w-0">
            {/* Search Capsule */}
            <div ref={searchContainerRef} className="relative flex-1 md:flex-initial min-w-0 max-w-full md:max-w-[235px] lg:max-w-[300px] xl:max-w-[360px]">
              <form
                onSubmit={handleSearchSubmit}
                role="search"
                className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 py-1 rounded-full backdrop-blur-xl backdrop-saturate-150 transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] w-full min-w-0 ${
                  isAiMode
                    ? "bg-[#07090D]/92 border border-[#39AEA9]/60 shadow-[0_0_20px_rgba(57,174,169,0.3),inset_0_1px_1px_rgba(255,255,255,0.14)] ring-1 ring-[#39AEA9]/30"
                    : "bg-[#07090D]/80 hover:bg-[#0D121B]/90 focus-within:bg-[#0D121B]/95 focus-within:ring-2 focus-within:ring-[#39AEA9]/60 border border-white/[0.14] shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.55)]"
                }`}
              >
                {isAiMode ? (
                  <Sparkles className="w-3.5 h-3.5 text-[#39AEA9] animate-pulse shrink-0" />
                ) : (
                  <Search className="w-3.5 h-3.5 text-[#9DB4B9] shrink-0" />
                )}
                <input
                  ref={searchInputRef}
                  type="search"
                  role="combobox"
                  aria-expanded={isSuggestionsOpen}
                  aria-controls={isSuggestionsOpen ? "search-suggestions-menu" : undefined}
                  aria-activedescendant={selectedIndex >= 0 ? `search-option-${selectedIndex}` : undefined}
                  aria-autocomplete="list"
                  aria-label="Search movies, TV shows, and titles"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onFocus={() => {
                    if (isAiMode || searchQuery.trim().length > 2) {
                      setIsSuggestionsOpen(true);
                    }
                  }}
                  onKeyDown={handleInputKeyDown}
                  placeholder={
                    isAiMode
                      ? "Describe mood or plot..."
                      : "Search movies & TV..."
                  }
                  className={`min-w-0 flex-1 bg-transparent text-base md:text-xs text-[#F4F4F5] placeholder-[#9DB4B9] focus:outline-none font-sans transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                    isAiMode ? "placeholder-[#5DD6D0]" : ""
                  }`}
                />
                {!searchQuery && !isAiMode && (
                  <kbd className="hidden xl:inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-mono text-[#9DB4B9] bg-white/[0.08] border border-white/10 rounded pointer-events-none select-none shrink-0">
                    <span>Ctrl</span>
                    <span>K</span>
                  </kbd>
                )}
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      setSelectedIndex(-1);
                      if (!isAiMode) setIsSuggestionsOpen(false);
                    }}
                    aria-label="Clear search query"
                    className="text-[#9DB4B9] hover:text-[#F0F0F0] w-8 h-8 md:w-6 md:h-6 -my-1 flex items-center justify-center rounded-full transition shrink-0 focus-visible:ring-2 focus-visible:ring-[#39AEA9]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}

                {/* AI Mood Mode Toggle Button */}
                <button
                  type="button"
                  onClick={() => {
                    const nextMode = !isAiMode;
                    setIsAiMode(nextMode);
                    setIsSuggestionsOpen(true);
                    setTimeout(() => searchInputRef.current?.focus(), 50);
                  }}
                  aria-pressed={isAiMode}
                  aria-label="Toggle Gemini AI Mood Search"
                  className={`flex items-center gap-1 px-2.5 min-h-[28px] md:min-h-[24px] rounded-full text-[11px] font-bold transition-all duration-200 cursor-pointer shrink-0 select-none ${
                    isAiMode
                      ? "bg-gradient-to-r from-[#39AEA9] to-[#2D8E89] text-[#070D14] shadow-[0_0_12px_rgba(57,174,169,0.5)] border border-[#39AEA9]"
                      : "bg-white/[0.06] hover:bg-white/[0.12] text-[#A9C2C7] hover:text-[#39AEA9] border border-white/[0.12]"
                  }`}
                  title="Toggle Gemini AI Mood Search"
                >
                  <Sparkles className={`w-3 h-3 ${isAiMode ? "text-[#070D14]" : "text-[#39AEA9]"}`} />
                  <span>AI</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsFilterOpen((prev) => !prev)}
                  aria-label="Toggle genre filters"
                  aria-expanded={isFilterOpen}
                  aria-controls={isFilterOpen ? "genre-filter-dropdown" : undefined}
                  className="w-9 h-9 md:w-6 md:h-6 -my-1 rounded-full flex items-center justify-center text-[#9DB4B9] hover:text-[#F0F0F0] hover:bg-white/10 transition shrink-0 cursor-pointer focus-visible:ring-2 focus-visible:ring-[#39AEA9]"
                  title="Filter Movies"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                </button>
              </form>

              {/* Genre Filter Popover */}
              {isFilterOpen && (
                <div id="genre-filter-dropdown" className="absolute top-full right-0 mt-2 w-64 bg-[#0B131B]/95 backdrop-blur-2xl backdrop-saturate-150 border border-white/[0.12] rounded-2xl p-4 shadow-[inset_0_1px_1px_rgba(255,255,255,0.15),0_20px_50px_rgba(0,0,0,0.9)] z-50 animate-in fade-in zoom-95 duration-150">
                  <div className="text-xs font-semibold text-[#A4C8E1] mb-2.5">Quick Genres</div>
                  <div className="flex flex-wrap gap-1.5">
                    {GENRES.map((g) => (
                      <button
                        key={g.id}
                        onClick={() => {
                          setIsFilterOpen(false);
                          if (typeof window !== "undefined") {
                            window.dispatchEvent(new CustomEvent("nightcast:start-loading"));
                          }
                          router.push(`/search?genre=${g.id}`);
                        }}
                        className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-white/[0.06] hover:bg-white/[0.14] text-[#F0F0F0] border border-white/[0.1] hover:border-white/[0.22] backdrop-blur-md transition cursor-pointer active:scale-95"
                      >
                        {g.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Auto Suggestions Dropdown */}
              {isSuggestionsOpen && (
                <div
                  id="search-suggestions-menu"
                  role="listbox"
                  aria-label="Search suggestions"
                  className="fixed sm:absolute inset-x-4 sm:inset-x-auto sm:right-0 top-16 sm:top-full mt-0 sm:mt-2 w-auto sm:w-96 max-w-none sm:max-w-sm bg-[#0B131B]/95 backdrop-blur-3xl backdrop-saturate-150 border border-white/[0.12] rounded-2xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.15),0_25px_60px_rgba(0,0,0,0.95)] overflow-hidden z-50 divide-y divide-white/[0.08]"
                >
                  {/* AI Mood Banner when vibe is present */}
                  {isAiMode && aiMoodData && (
                    <div className="p-3 bg-gradient-to-r from-[#39AEA9]/15 via-[#18363F]/20 to-transparent border-b border-[#39AEA9]/20">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#39AEA9]">
                        <Sparkles className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Vibe: {aiMoodData.vibe}</span>
                      </div>
                      {aiMoodData.reasoning && (
                        <p className="text-[10px] text-[#A4C8E1]/80 mt-1 line-clamp-2 leading-relaxed">
                          {aiMoodData.reasoning}
                        </p>
                      )}
                    </div>
                  )}

                  {isLoadingSuggestions ? (
                    <div className="p-5 flex flex-col items-center justify-center gap-2.5 text-xs text-[#8FA8AD]">
                      <div className="w-5 h-5 border-2 border-[#39AEA9]/30 border-t-[#39AEA9] animate-spin rounded-full" />
                      <span className="text-[11px] font-medium text-[#A4C8E1] animate-pulse">
                        {isAiMode
                          ? "Curating films to match your vibe..."
                          : "Searching..."}
                      </span>
                    </div>
                  ) : suggestions.length > 0 ? (
                    <div className="max-h-[60vh] overflow-y-auto divide-y divide-white/[0.06] overscroll-contain">
                      {suggestions.map((item, idx) => {
                        const title = item.title || item.name || "Untitled";
                        const date = item.release_date || item.first_air_date;
                        const year = date ? new Date(date).getFullYear().toString() : "";
                        const isTv = item.media_type === "tv" || !item.title;
                        const posterUrl = ImageService.getPoster(item.poster_path, "w500", title);
                        const isSelected = selectedIndex === idx;

                        return (
                          <button
                            id={`search-option-${idx}`}
                            key={`${item.id}-${idx}`}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onClick={() => handleSelectSuggestion(item)}
                            onMouseEnter={() => setSelectedIndex(idx)}
                            className={`w-full px-3.5 py-2.5 flex items-start gap-3 transition-colors text-left group cursor-pointer ${
                              isSelected
                                ? "bg-white/[0.12] border-l-2 border-[#39AEA9] pl-3"
                                : "hover:bg-white/[0.06]"
                            }`}
                          >
                            <div className="relative w-9 h-[52px] rounded-lg overflow-hidden bg-black/40 shrink-0 border border-white/[0.12] mt-0.5">
                              <Image
                                src={posterUrl}
                                alt={`${title} poster thumbnail`}
                                fill
                                sizes="36px"
                                className="object-cover rounded-lg group-hover:scale-105 transition-transform duration-200"
                              />
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center gap-1.5 justify-between">
                                <h4 className={`text-xs font-semibold truncate transition-colors ${
                                  isSelected ? "text-[#A4C8E1]" : "text-[#F0F0F0] group-hover:text-[#A4C8E1]"
                                }`}>
                                  {title}
                                </h4>
                                {(item.vote_average ?? 0) > 0 && (
                                  <div className="flex items-center gap-0.5 text-amber-400 font-semibold text-[10px] shrink-0">
                                    <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                                    <span>{Number(item.vote_average).toFixed(1)}</span>
                                  </div>
                                )}
                              </div>
                              <div className="flex items-center gap-2 text-[10px] text-[#8FA8AD]">
                                {isTv ? (
                                  <span className="px-1.5 py-0.5 bg-[#39AEA9]/20 text-[9px] font-bold text-[#39AEA9] rounded border border-[#39AEA9]/30">
                                    TV Series
                                  </span>
                                ) : (
                                  <span className="px-1.5 py-0.5 bg-white/[0.08] text-[9px] font-bold text-[#A4C8E1] rounded border border-white/[0.12]">
                                    Movie
                                  </span>
                                )}
                                {year && <span>{year}</span>}
                                {item.ai_vibe_tag && (
                                  <span className="px-1.5 py-0.5 bg-[#39AEA9]/15 text-[9px] font-medium text-[#39AEA9] rounded border border-[#39AEA9]/25 truncate max-w-[120px]">
                                    {item.ai_vibe_tag}
                                  </span>
                                )}
                              </div>
                              {item.ai_pitch && (
                                <p className="text-[10px] text-[#8FA8AD] italic line-clamp-1 leading-snug">
                                  &ldquo;{item.ai_pitch}&rdquo;
                                </p>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ) : isAiMode && (!searchQuery.trim() || searchQuery.trim().length <= 2) ? (
                    <div className="p-3.5 space-y-2.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#A4C8E1]">
                        <Sparkles className="w-3 h-3 text-[#39AEA9]" />
                        <span>AI Mood & Vibe Presets</span>
                      </div>
                      <p className="text-[10px] text-[#8FA8AD] leading-relaxed">
                        Pick a vibe below or describe what you want to watch in Urdu / English:
                      </p>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {MOOD_PRESETS.map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => {
                              setSearchQuery(preset.query);
                              searchInputRef.current?.focus();
                            }}
                            className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-white/[0.05] hover:bg-[#39AEA9]/20 hover:border-[#39AEA9]/40 border border-white/[0.08] text-[#F0F0F0] hover:text-[#39AEA9] transition cursor-pointer"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                      <div className="pt-2 border-t border-white/[0.08] flex items-center justify-between text-[11px]">
                        <Link
                          href="/ai"
                          onClick={() => setIsSuggestionsOpen(false)}
                          className="text-[#39AEA9] hover:underline font-semibold"
                        >
                          Open Cinema Studio (Order, Mood, Pick, Blend) &rarr;
                        </Link>
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 text-center text-xs text-[#8FA8AD]">
                      {isAiMode ? "No films found matching this mood. Try another vibe!" : "No matching titles found"}
                    </div>
                  )}

                  {isAiMode && suggestions.length > 0 && (
                    <div className="p-2.5 bg-black/40 border-t border-white/[0.06] text-center">
                      <button
                        type="button"
                        onClick={handleSearchSubmit}
                        className="text-[11px] text-[#39AEA9] hover:underline font-semibold flex items-center justify-center gap-1 w-full"
                      >
                        <span>See all AI curated titles in search</span>
                        <span>&rarr;</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Mobile Quick Categories Button (< md) */}
            <button
              ref={mobileCategoriesBtnRef}
              type="button"
              onClick={() => setIsCategoriesOpen((prev) => !prev)}
              aria-expanded={isCategoriesOpen}
              aria-label="Explore Genres"
              className={`md:hidden w-11 h-11 rounded-full flex items-center justify-center border transition shrink-0 cursor-pointer ${
                isCategoriesOpen
                  ? "bg-[#39AEA9]/25 border-[#39AEA9]/60 text-[#39AEA9]"
                  : "bg-[#07090D]/85 border-white/[0.14] text-neutral-300 hover:text-white"
              }`}
              title="Explore Genres"
            >
              <Layers className="w-4 h-4" />
            </button>

            {/* Profile / Account Trigger */}
            {user ? (
              <button
                type="button"
                aria-label="User profile account selector"
                onClick={() => setIsProfileModalOpen(true)}
                className="flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 min-h-[44px] md:min-h-[36px] rounded-full bg-[#07090D]/85 hover:bg-[#0E131B]/95 backdrop-blur-xl backdrop-saturate-150 border border-white/[0.14] shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.5)] text-[#F4F4F5] text-xs font-medium transition cursor-pointer active:scale-95 shrink-0 focus-visible:ring-2 focus-visible:ring-[#39AEA9]"
                title={activeProfile?.name || "Switch Profile"}
              >
                {activeProfile ? (
                  <div className="w-5 h-5 rounded-full bg-[#A4C8E1] text-[#07090D] text-[10px] font-bold flex items-center justify-center uppercase shrink-0">
                    {activeProfile.name.slice(0, 1)}
                  </div>
                ) : (
                  <User className="w-4 h-4 text-white/80 shrink-0" />
                )}
                <span className="hidden min-[480px]:inline text-xs font-medium">
                  {activeProfile?.name || "Profile"}
                </span>
              </button>
            ) : (
              <Link
                href="/login"
                className="flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 min-h-[44px] md:min-h-[36px] rounded-full bg-[#07090D]/85 hover:bg-[#0E131B]/95 backdrop-blur-xl backdrop-saturate-150 border border-white/[0.14] shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.5)] text-[#F4F4F5] text-xs font-medium transition cursor-pointer active:scale-95 shrink-0 focus-visible:ring-2 focus-visible:ring-[#39AEA9]"
                title="Sign In / Register"
              >
                <User className="w-4 h-4 text-white/80 shrink-0" />
                <span className="hidden min-[480px]:inline text-xs font-medium">
                  Sign In
                </span>
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Floating Bottom Navigation Capsule (< md) — 5 crisp non-wrapping items */}
      <nav
        className="md:hidden fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] inset-x-3 max-w-md mx-auto z-50 pointer-events-auto p-1.5 rounded-full bg-[#07090D]/95 backdrop-blur-xl backdrop-saturate-150 border border-white/[0.16] shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_16px_40px_rgba(0,0,0,0.92)] grid grid-cols-5 gap-1 select-none"
        aria-label="Mobile Bottom Navigation"
      >
        {navItems
          .filter((item) => item.id !== "top-rated" && item.id !== "party")
          .map((item) => {
            const Icon = item.icon;
            const active = item.isActive;
            const mobileLabel =
              item.id === "shows"
                ? "Shows"
                : item.id === "watchlist"
                ? "Saved"
                : item.label;
            return (
              <Link
                key={item.id}
                href={item.href}
                onClick={item.onClick}
                aria-current={active ? "page" : undefined}
                className={`flex flex-col items-center justify-center min-h-[44px] py-1.5 px-1 rounded-full transition-all duration-200 whitespace-nowrap ${
                  active
                    ? "bg-[#39AEA9]/22 text-[#39AEA9] border border-[#39AEA9]/45 shadow-[0_0_12px_rgba(57,174,169,0.28)]"
                    : "text-neutral-300 hover:text-white border border-transparent"
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? "text-[#39AEA9]" : ""}`} />
                <span className="text-[11px] font-medium tracking-tight mt-0.5 leading-none whitespace-nowrap">
                  {mobileLabel}
                </span>
              </Link>
            );
          })}
      </nav>

      {/* Mobile Categories Modal (Opened from Mobile Bottom Capsule) */}
      {isCategoriesOpen && (
        <>
          <div
            className="md:hidden fixed inset-0 bg-black/60 backdrop-blur-sm z-40 animate-in fade-in duration-150"
            onClick={() => setIsCategoriesOpen(false)}
            aria-hidden="true"
          />
          <div
            ref={mobileCategoriesRef}
            role="dialog"
            aria-modal="true"
            aria-label="Explore Genres"
            className="md:hidden fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] inset-x-3.5 max-w-sm mx-auto bg-[#0B131B]/96 backdrop-blur-2xl border border-white/[0.14] rounded-3xl p-4 shadow-[0_24px_60px_rgba(0,0,0,0.95)] z-50 animate-in slide-in-from-bottom-3 duration-200"
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.08] mb-3">
              <div className="flex items-center gap-2 text-[#A4C8E1] text-xs font-semibold tracking-wide">
                <Compass className="w-4 h-4 text-[#39AEA9]" />
                <span>Explore Genres</span>
              </div>
              <button
                type="button"
                onClick={() => setIsCategoriesOpen(false)}
                aria-label="Close Explore Genres"
                className="w-10 h-10 -my-1.5 rounded-full flex items-center justify-center text-[#9DB4B9] hover:text-white bg-white/[0.06] border border-white/[0.1] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 max-h-64 overflow-y-auto pr-1">
              {CATEGORIES.map((cat) => (
                <Link
                  key={cat.id}
                  href={cat.href}
                  onClick={() => setIsCategoriesOpen(false)}
                  className="px-3 min-h-[44px] rounded-xl text-xs font-medium text-[#F0F0F0]/90 hover:text-white bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] hover:border-[#39AEA9]/35 transition-all flex items-center justify-between"
                >
                  <span className="truncate">{cat.name}</span>
                  <span className="text-xs text-[#39AEA9] shrink-0">&rarr;</span>
                </Link>
              ))}
            </div>
            <div className="mt-3 pt-3 border-t border-white/[0.08] flex items-center gap-2">
              <Link
                href="/party"
                onClick={() => setIsCategoriesOpen(false)}
                className="flex-1 px-3 min-h-[44px] rounded-xl bg-[#39AEA9]/18 hover:bg-[#39AEA9]/28 border border-[#39AEA9]/40 text-[#39AEA9] text-xs font-semibold flex items-center justify-between transition"
              >
                <span className="flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5" /> Watch Party Rooms
                </span>
                <span>&rarr;</span>
              </Link>
            </div>
          </div>
        </>
      )}

      {/* Profile Selector Modal */}
      {isProfileModalOpen && (
        <ProfileSelectorModal isOpen={isProfileModalOpen} onClose={() => setIsProfileModalOpen(false)} />
      )}
    </>
  );
}

export default function Header() {
  return (
    <Suspense fallback={null}>
      <HeaderContent />
    </Suspense>
  );
}
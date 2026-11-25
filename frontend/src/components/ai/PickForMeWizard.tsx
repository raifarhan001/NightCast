"use client";

import React, { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import {
  Ticket,
  Play,
  SkipForward,
  Star,
  Clock,
  Users,
  User,
  Heart,
  Home,
  CheckCircle2,
  Bookmark,
  Check,
  Info,
  Shuffle,
  Award,
  Gem,
  Compass,
} from "lucide-react";
import {
  apiFetch,
  fetchPickForMe,
  getLocalGuestSeeds,
  PickedTitle,
  PickForMeResponse,
} from "../../lib/api";
import { ImageService } from "../../lib/ImageService";
import { useUserStore } from "../../store/userStore";
import { upsertLocalWatchlistItem } from "../../lib/progress";
import { triggerToast } from "../common/ToastNotification";
import GlassSurface from "../shared/GlassSurface";

const TIME_OPTIONS = [
  { id: "quick", label: "Quick Watch", sub: "< 95 mins" },
  { id: "standard", label: "Movie Night", sub: "~2 hours" },
  { id: "epic", label: "Deep Epic", sub: "2.5h+" },
  { id: "binge", label: "TV Binge", sub: "Series" },
] as const;

const COMPANY_OPTIONS = [
  { id: "solo", label: "Solo", icon: User },
  { id: "date", label: "Date Night", icon: Heart },
  { id: "friends", label: "Friends", icon: Users },
  { id: "family", label: "Family", icon: Home },
] as const;

const RISK_OPTIONS = [
  { id: "history", label: "My Taste", sub: "Favorites & history", icon: Compass },
  { id: "masterpiece", label: "Masterpiece", sub: "8.0+ acclaimed", icon: Award },
  { id: "hidden_gem", label: "Hidden Gem", sub: "Underseen cult pick", icon: Gem },
  { id: "wildcard", label: "Wildcard", sub: "Unexpected curveball", icon: Shuffle },
] as const;

export default function PickForMeWizard() {
  const { activeProfile } = useUserStore();

  const [timeBudget, setTimeBudget] = useState<"quick" | "standard" | "epic" | "binge">("standard");
  const [company, setCompany] = useState<"solo" | "date" | "friends" | "family">("solo");
  const [riskMode, setRiskMode] = useState<"history" | "masterpiece" | "hidden_gem" | "wildcard">("history");

  const [excludeIds, setExcludeIds] = useState<string[]>([]);
  const [result, setResult] = useState<PickForMeResponse | null>(null);
  const [pickHistory, setPickHistory] = useState<PickForMeResponse[]>([]);
  const [passNumber, setPassNumber] = useState<number>(1);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});

  const requestPicks = async (nextExcludes: string[] = excludeIds, overrideRisk?: typeof riskMode) => {
    setIsLoading(true);
    setError(null);
    try {
      const guestSeeds = getLocalGuestSeeds(8);
      const res = await fetchPickForMe({
        time_budget: timeBudget,
        company,
        risk_mode: overrideRisk || riskMode,
        exclude_ids: nextExcludes,
        seed_favorites: guestSeeds,
      });
      if (result) {
        setPickHistory((prev) => [...prev.slice(-4), result]);
        setPassNumber((n) => n + 1);
      } else {
        setPassNumber(1);
      }
      setResult(res);
    } catch (err: any) {
      setError(err?.message || "Could not generate a pick right now.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleAlreadySeenSkip = async () => {
    if (!result?.spotlight) return;
    setPickHistory((prev) => [...prev.slice(-4), result]);
    setPassNumber((n) => n + 1);
    const skippedId = String(result.spotlight.id);
    const updatedExcludes = [...excludeIds, skippedId];
    setExcludeIds(updatedExcludes);

    if (result.backups && result.backups.length > 0) {
      const [nextSpotlight, ...remainingBackups] = result.backups;
      setResult({
        ...result,
        spotlight: nextSpotlight,
        backups: remainingBackups,
      });
      return;
    }

    await requestPicks(updatedExcludes);
  };

  const handleStepBackPick = () => {
    if (pickHistory.length === 0) return;
    const prev = pickHistory[pickHistory.length - 1];
    setPickHistory((h) => h.slice(0, -1));
    setPassNumber((n) => Math.max(1, n - 1));
    setResult(prev);
  };

  const promoteBackup = (backup: PickedTitle) => {
    if (!result) return;
    const oldSpotlight = result.spotlight;
    const otherBackups = result.backups.filter((b) => String(b.id) !== String(backup.id));
    if (oldSpotlight) otherBackups.push(oldSpotlight);
    setResult({
      ...result,
      spotlight: backup,
      backups: otherBackups,
    });
  };

  const handleAddWatchlist = async (item: PickedTitle) => {
    const cleanId = String(item.id);
    const title = item.title || item.name || "Untitled";
    try {
      upsertLocalWatchlistItem(
        {
          id: cleanId,
          media_type: item.media_type,
          title,
          poster_path: item.poster_path || null,
        },
        activeProfile?.id
      );
      if (activeProfile) {
        await apiFetch("/api/user/favorites", {
          method: "POST",
          headers: { "X-Profile-ID": activeProfile.id },
          body: JSON.stringify({
            media_id: cleanId,
            media_type: item.media_type,
            title,
            poster_path: item.poster_path || null,
          }),
        });
      }
      setSavedIds((prev) => ({ ...prev, [cleanId]: true }));
      triggerToast(`Saved "${title}" to Watchlist`, "success");
    } catch {
      triggerToast("Saved locally, but cloud watchlist sync failed.", "error");
    }
  };

  const spotlight = result?.spotlight || null;
  const spotlightTitle = spotlight?.title || spotlight?.name || "";
  const spotlightYear = (spotlight?.release_date || spotlight?.first_air_date || "").slice(0, 4);
  const spotlightSaved = spotlight ? Boolean(savedIds[String(spotlight.id)]) : false;
  const matchScore = spotlight?.match_score || 94;
  const circleCircumference = 2 * Math.PI * 24;
  const circleOffset = circleCircumference - (matchScore / 100) * circleCircumference;

  return (
    <div className="space-y-8">
      {/* 3-Deck Tactile Decision Console */}
      <GlassSurface interactive={false} className="rounded-3xl p-5 sm:p-7 space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* 01 Time */}
          <div className="space-y-2.5">
            <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#A4C8E1] flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#39AEA9]" />
              <span>01 · Time Window</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {TIME_OPTIONS.map((opt) => {
                const selected = timeBudget === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTimeBudget(opt.id)}
                    className={`relative p-3 rounded-2xl border text-left transition cursor-pointer ${
                      selected
                        ? "border-[#39AEA9]/70 text-white"
                        : "bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.08] text-[#8FA8AD]"
                    }`}
                  >
                    {selected && (
                      <motion.span
                        layoutId="pick-time-pill"
                        transition={{ type: "spring", stiffness: 360, damping: 28 }}
                        className="absolute inset-0 rounded-2xl bg-[#39AEA9]/18 -z-0"
                      />
                    )}
                    <div className="relative z-10 text-xs font-bold text-white">{opt.label}</div>
                    <div className="relative z-10 text-[10px] font-mono text-[#A4C8E1]/80 mt-0.5">{opt.sub}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 02 Company */}
          <div className="space-y-2.5">
            <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#A4C8E1] flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-[#39AEA9]" />
              <span>02 · Watching With</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {COMPANY_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const selected = company === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setCompany(opt.id)}
                    className={`relative p-3 rounded-2xl border text-left transition cursor-pointer flex items-center gap-2.5 ${
                      selected
                        ? "border-[#39AEA9]/70 text-white"
                        : "bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.08] text-[#8FA8AD]"
                    }`}
                  >
                    {selected && (
                      <motion.span
                        layoutId="pick-company-pill"
                        transition={{ type: "spring", stiffness: 360, damping: 28 }}
                        className="absolute inset-0 rounded-2xl bg-[#39AEA9]/18 -z-0"
                      />
                    )}
                    <Icon className={`relative z-10 w-4 h-4 ${selected ? "text-[#39AEA9]" : "text-[#8FA8AD]"}`} />
                    <span className="relative z-10 text-xs font-bold text-white">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 03 Curation Lens */}
          <div className="space-y-2.5">
            <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#A4C8E1] flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-[#39AEA9]" />
              <span>03 · Curation Lens</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {RISK_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const selected = riskMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRiskMode(opt.id)}
                    className={`relative p-3 rounded-2xl border text-left transition cursor-pointer ${
                      selected
                        ? "border-[#39AEA9]/70 text-white"
                        : "bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.08] text-[#8FA8AD]"
                    }`}
                  >
                    {selected && (
                      <motion.span
                        layoutId="pick-risk-pill"
                        transition={{ type: "spring", stiffness: 360, damping: 28 }}
                        className="absolute inset-0 rounded-2xl bg-[#39AEA9]/18 -z-0"
                      />
                    )}
                    <div className="relative z-10 flex items-center gap-1.5 text-xs font-bold text-white">
                      <Icon className={`w-3.5 h-3.5 ${selected ? "text-[#39AEA9]" : "text-[#8FA8AD]"}`} />
                      <span>{opt.label}</span>
                    </div>
                    <div className="relative z-10 text-[10px] text-[#A4C8E1]/80 mt-0.5 line-clamp-1">{opt.sub}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Action Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/[0.08]">
          <p className="text-xs text-[#8FA8AD]">
            {activeProfile
              ? `Tailored from ${activeProfile.name}'s favorites, watch history, and ratings.`
              : "Tailored using your local watchlist & Nightcast curation signals."}
          </p>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={isLoading}
              onClick={() => {
                setRiskMode("wildcard");
                requestPicks(excludeIds, "wildcard");
              }}
              className="h-11 px-4 rounded-2xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] text-xs font-semibold text-[#A4C8E1] flex items-center gap-1.5 transition cursor-pointer active:scale-95"
            >
              <Shuffle className="w-3.5 h-3.5 text-[#E5B800]" />
              <span>Wildcard Roll</span>
            </button>

            <button
              type="button"
              disabled={isLoading}
              onClick={() => requestPicks()}
              className="h-11 px-6 rounded-2xl bg-white hover:bg-neutral-100 text-[#0B131B] text-xs sm:text-sm font-extrabold flex items-center gap-2 shadow-[0_8px_28px_rgba(255,255,255,0.2)] transition cursor-pointer active:scale-95 disabled:opacity-60"
            >
              {isLoading ? (
                <span className="w-4 h-4 border-2 border-[#0B131B]/30 border-t-[#0B131B] rounded-full animate-spin" />
              ) : (
                <Ticket className="w-4 h-4" />
              )}
              <span>{isLoading ? "Selecting..." : result ? "Roll Fresh Pick" : "Issue Tonight's Pick"}</span>
            </button>
          </div>
        </div>
      </GlassSurface>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200 flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => requestPicks()}
            className="px-3.5 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 text-xs font-semibold shrink-0 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Premiere Screening Pass Reveal */}
      <AnimatePresence mode="wait">
        {spotlight && (
          <motion.div
            key={`spotlight-${spotlight.id}`}
            initial={{ opacity: 0, y: 16, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ type: "spring", stiffness: 280, damping: 26 }}
            className="space-y-6"
          >
            {result?.personal_note && (
              <div className="text-xs sm:text-sm text-[#A4C8E1] font-medium pl-1">
                {result.personal_note}
              </div>
            )}

            {/* Perforated Obsidian Screening Pass Card */}
            <div className="relative rounded-3xl overflow-hidden obsidian-glass border-[#39AEA9]/30 shadow-[0_28px_80px_rgba(0,0,0,0.9)]">
              {/* Ticket Edge Notches matching #07090D canvas */}
              <div aria-hidden="true" className="hidden md:block absolute -left-3.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[#07090D] border border-white/[0.12] z-30" />
              <div aria-hidden="true" className="hidden md:block absolute -right-3.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[#07090D] border border-white/[0.12] z-30" />

              <div className="absolute inset-0">
                <Image
                  src={ImageService.getBackdrop(
                    spotlight.clean_backdrop_path || spotlight.backdrop_path || spotlight.poster_path,
                    "w1280",
                    spotlightTitle
                  )}
                  alt={spotlightTitle}
                  fill
                  sizes="100vw"
                  className="object-cover opacity-35"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-[#07090D] via-[#07090D]/90 to-[#07090D]/45" />
                <div className="absolute inset-0 bg-gradient-to-t from-[#07090D] via-transparent to-transparent" />
              </div>

              <div className="relative z-10 p-6 sm:p-8 lg:p-10 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
                <div className="md:col-span-3 hidden sm:block">
                  <div className="relative aspect-[2/3] w-full max-w-[215px] mx-auto rounded-2xl overflow-hidden border border-white/20 shadow-[0_20px_50px_rgba(0,0,0,0.9)]">
                    <Image
                      src={ImageService.getPoster(spotlight.poster_path, "w500", spotlightTitle)}
                      alt={spotlightTitle}
                      fill
                      sizes="215px"
                      className="object-cover"
                    />
                  </div>
                </div>

                <div className="md:col-span-9 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-3 py-1 rounded-full bg-[#E5B800] text-[#0B131B] text-[11px] font-mono font-extrabold tracking-wide">
                        Screening Pass · #{String(passNumber).padStart(3, "0")}
                      </span>
                      <span className="px-2.5 py-1 rounded-full bg-white/[0.08] border border-white/[0.14] text-[11px] font-mono text-[#A4C8E1]">
                        {result?.generation_source === "gemini" ? "AI via Gemini" : "TMDB Catalog Pick"}
                      </span>
                      {spotlight.vote_average ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.08] border border-white/[0.14] text-amber-300 text-xs font-bold">
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                          {Number(spotlight.vote_average).toFixed(1)}
                        </span>
                      ) : null}
                      <span className="text-xs font-mono text-[#8FA8AD]">
                        {spotlight.media_type === "tv" ? "SERIES" : "FILM"}
                        {spotlightYear ? ` · ${spotlightYear}` : ""}
                        {spotlight.runtime ? ` · ${spotlight.runtime}m` : ""}
                      </span>
                    </div>

                    {/* SVG Radial Match Gauge */}
                    <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-2xl bg-[#070D14]/75 border border-white/[0.12]">
                      <svg className="w-12 h-12 -rotate-90" viewBox="0 0 56 56">
                        <circle
                          cx="28"
                          cy="28"
                          r="24"
                          fill="none"
                          stroke="rgba(255,255,255,0.1)"
                          strokeWidth="4"
                        />
                        <motion.circle
                          cx="28"
                          cy="28"
                          r="24"
                          fill="none"
                          stroke="#39AEA9"
                          strokeWidth="4"
                          strokeLinecap="round"
                          strokeDasharray={circleCircumference}
                          initial={{ strokeDashoffset: circleCircumference }}
                          animate={{ strokeDashoffset: circleOffset }}
                          transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
                        />
                      </svg>
                      <div className="pr-1">
                        <div className="text-sm font-extrabold font-mono text-white">{matchScore}%</div>
                        <div className="text-[9px] font-mono uppercase tracking-wider text-[#8FA8AD]">Fit</div>
                      </div>
                    </div>
                  </div>

                  <div>
                    <h2 className="text-3xl sm:text-5xl lg:text-6xl font-normal font-serif text-[#FAFAF9] tracking-[-0.02em] leading-[0.98]">
                      {spotlightTitle}
                    </h2>
                    {spotlight.headline && (
                      <p className="text-sm font-semibold text-[#39AEA9] mt-1">
                        {spotlight.headline}
                      </p>
                    )}
                  </div>

                  {spotlight.overview && (
                    <p className="text-xs sm:text-sm text-[#F0F0F0]/85 leading-relaxed max-w-2xl line-clamp-3">
                      {spotlight.overview}
                    </p>
                  )}

                  {spotlight.reasons && spotlight.reasons.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                      {spotlight.reasons.map((reason, idx) => (
                        <div
                          key={idx}
                          className="p-3 rounded-2xl bg-white/[0.06] border border-white/[0.1] backdrop-blur-md flex items-start gap-2"
                        >
                          <CheckCircle2 className="w-4 h-4 text-[#39AEA9] shrink-0 mt-0.5" />
                          <span className="text-xs text-[#F0F0F0]/90 leading-snug">{reason}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <Link
                      href={`/watch/${spotlight.media_type}/${spotlight.id}`}
                      className="inline-flex items-center gap-2 px-7 py-3 rounded-2xl bg-white hover:bg-neutral-200 text-[#0B131B] font-extrabold text-xs sm:text-sm shadow-[0_6px_28px_rgba(255,255,255,0.2)] transition active:scale-95"
                    >
                      <Play className="w-4 h-4 fill-[#0B131B]" />
                      <span>Watch Now</span>
                    </Link>

                    <button
                      type="button"
                      onClick={handleAlreadySeenSkip}
                      disabled={isLoading}
                      className="inline-flex items-center gap-2 px-4 min-h-[44px] py-2.5 rounded-2xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.14] text-white text-xs sm:text-sm font-semibold transition cursor-pointer active:scale-95"
                    >
                      <SkipForward className="w-4 h-4 text-[#A4C8E1]" />
                      <span>Seen It · Next Pick</span>
                    </button>

                    {pickHistory.length > 0 && (
                      <button
                        type="button"
                        onClick={handleStepBackPick}
                        className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] py-2.5 rounded-2xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.12] text-[#A4C8E1] text-xs font-semibold transition cursor-pointer"
                      >
                        Undo Skip
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleAddWatchlist(spotlight)}
                      className={`inline-flex items-center gap-1.5 px-4 py-3 rounded-2xl border text-xs font-semibold transition cursor-pointer ${
                        spotlightSaved
                          ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
                          : "bg-white/[0.06] hover:bg-white/[0.12] border-white/[0.12] text-[#F0F0F0]"
                      }`}
                    >
                      {spotlightSaved ? <Check className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
                      <span>{spotlightSaved ? "Saved" : "Watchlist"}</span>
                    </button>

                    <Link
                      href={`/${spotlight.media_type}/${spotlight.id}`}
                      className="inline-flex items-center gap-1.5 px-4 py-3 rounded-2xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-xs font-semibold text-[#A4C8E1] transition"
                    >
                      <Info className="w-4 h-4" />
                      <span>Details</span>
                    </Link>
                  </div>
                </div>
              </div>
            </div>

            {result?.backups && result.backups.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#8FA8AD]">
                  Alternate Screening Options
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {result.backups.map((b) => {
                    const bTitle = b.title || b.name || "Untitled";
                    return (
                      <GlassSurface
                        key={`backup-${b.id}`}
                        className="p-4 rounded-2xl flex items-center gap-4"
                      >
                        <div className="relative w-14 h-20 rounded-xl overflow-hidden shrink-0 border border-white/15 z-10">
                          <Image
                            src={ImageService.getPoster(b.poster_path, "w500", bTitle)}
                            alt={bTitle}
                            fill
                            sizes="56px"
                            className="object-cover"
                          />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1 relative z-10">
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="text-sm font-bold text-white truncate">{bTitle}</h4>
                            {Boolean(b.match_score) && (
                              <span className="text-[11px] font-mono font-bold text-[#39AEA9] shrink-0">
                                {b.match_score}%
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#8FA8AD] line-clamp-1">{b.headline || b.overview}</p>
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => promoteBackup(b)}
                              className="px-3 py-1 rounded-lg bg-[#39AEA9]/20 hover:bg-[#39AEA9]/30 text-[#39AEA9] text-[11px] font-bold cursor-pointer"
                            >
                              Make Spotlight
                            </button>
                            <Link
                              href={`/watch/${b.media_type}/${b.id}`}
                              className="px-3 py-1 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-white text-[11px] font-semibold"
                            >
                              Watch
                            </Link>
                          </div>
                        </div>
                      </GlassSurface>
                    );
                  })}
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

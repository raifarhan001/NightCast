"use client";

import React, { useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import {
  Sliders,
  RefreshCw,
  Clock,
  Globe,
  Film,
  Tv,
  ArrowRight,
  Compass,
} from "lucide-react";
import { fetchMoodMatch, MoodMatchPayload, MoodMatchResponse } from "../../lib/api";
import MovieCard from "../shared/MovieCard";
import GlassSurface from "../shared/GlassSurface";

const MOOD_CHIPS = [
  { id: "stressed", label: "Stressed · Unwind", color: "#39AEA9" },
  { id: "melancholy", label: "Rainy Melancholy", color: "#6495ED" },
  { id: "hyped", label: "High Adrenaline", color: "#F59E0B" },
  { id: "mind_bending", label: "Mind-Bending", color: "#8B5CF6" },
  { id: "cozy", label: "Cozy Comfort", color: "#10B981" },
  { id: "nostalgic", label: "Nostalgic Classic", color: "#EC4899" },
  { id: "heartbroken", label: "Deeply Cathartic", color: "#F43F5E" },
  { id: "dark", label: "Dark Neo-Noir", color: "#EF4444" },
];

const CONTEXT_OPTIONS = [
  "Late Night Solo",
  "Rainy Evening",
  "Weekend Chill",
  "Background Watch",
  "With Friends",
];

const REFINEMENT_CHIPS = [
  "Lighter & funnier",
  "Under 100 mins",
  "Deeper mystery",
  "More uplifting",
  "Hidden gems only",
];

const SAMPLE_PROMPTS = [
  "Aisi movie batao jo dimagh ghumaa de aur ending unexpected ho",
  "Warm comforting film after an exhausting workday",
  "Atmospheric space sci-fi with emotional weight",
  "Sharp crime thriller that hooks in the first 5 minutes",
];

export default function MoodMatchStudio() {
  const searchParams = useSearchParams();
  const initialPrompt = searchParams.get("q") || "";

  const [mood, setMood] = useState<string>("mind_bending");
  const [goal, setGoal] = useState<"match" | "shift">("match");
  const [pace, setPace] = useState<number>(55);
  const [darkness, setDarkness] = useState<number>(45);
  const [context, setContext] = useState<string>("Late Night Solo");
  const [mediaType, setMediaType] = useState<"all" | "movie" | "tv">("all");
  const [maxRuntime, setMaxRuntime] = useState<number | null>(null);
  const [language, setLanguage] = useState<string>("any");
  const [prompt, setPrompt] = useState<string>(initialPrompt);

  const [result, setResult] = useState<MoodMatchResponse | null>(null);
  const [previousResult, setPreviousResult] = useState<MoodMatchResponse | null>(null);
  const [activeRefinement, setActiveRefinement] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const runMoodMatch = async (refinement?: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const payload: MoodMatchPayload = {
        mood,
        goal,
        pace,
        darkness,
        context,
        media_type: mediaType,
        max_runtime: maxRuntime,
        language,
        prompt,
        refinement,
        limit: 12,
      };
      const data = await fetchMoodMatch(payload);
      if (refinement && result) {
        setPreviousResult(result);
        setActiveRefinement(refinement);
      } else {
        setPreviousResult(null);
        setActiveRefinement(null);
      }
      setResult(data);
    } catch (err: any) {
      setError(err?.message || "Could not generate mood matches right now.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (initialPrompt) {
      runMoodMatch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedMoodObj = MOOD_CHIPS.find((m) => m.id === mood);
  const activeMoodColor = result?.mood_color || selectedMoodObj?.color || "#39AEA9";

  return (
    <div className="space-y-8 relative">
      {/* Live Reactive Atmospheric Glow synced to Mood */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -top-24 right-0 w-[520px] h-[520px] rounded-full blur-3xl opacity-20 transition-colors duration-700 z-0"
        style={{ backgroundColor: activeMoodColor }}
      />

      {/* Control Matrix */}
      <GlassSurface interactive={false} className="rounded-3xl p-5 sm:p-7 space-y-6 relative z-10">
        {/* 1. Mood Emotion Selector */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#A4C8E1]">
              01 · Select Current Mood
            </label>

            {/* Sliding Match vs Shift Switch */}
            <div className="flex items-center p-1 rounded-full bg-[#070D14]/85 border border-white/[0.1] text-[11px] font-semibold">
              {(["match", "shift"] as const).map((g) => {
                const active = goal === g;
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGoal(g)}
                    className={`relative px-3.5 py-1 rounded-full transition-colors cursor-pointer ${
                      active ? "text-[#0B131B] font-bold" : "text-[#8FA8AD] hover:text-white"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="mood-goal-pill"
                        transition={{ type: "spring", stiffness: 380, damping: 30 }}
                        className="absolute inset-0 rounded-full bg-[#39AEA9] -z-0"
                      />
                    )}
                    <span className="relative z-10">
                      {g === "match" ? "Match My Vibe" : "Shift / Uplift"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {MOOD_CHIPS.map((chip) => {
              const selected = mood === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setMood(chip.id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl text-xs font-semibold transition-all cursor-pointer active:scale-95 ${
                    selected
                      ? "bg-white/[0.12] text-white border border-white/30 shadow-[0_6px_20px_rgba(0,0,0,0.4)]"
                      : "bg-white/[0.03] hover:bg-white/[0.08] text-[#8FA8AD] hover:text-white border border-white/[0.08]"
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      backgroundColor: chip.color,
                      boxShadow: selected ? `0 0 10px ${chip.color}` : "none",
                    }}
                  />
                  <span>{chip.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Tactile Sliders + Context */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-3 border-t border-white/[0.07]">
          {/* Pace Slider */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#F0F0F0] flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-[#39AEA9]" />
                Pacing
              </span>
              <span className="text-[11px] font-mono text-[#A4C8E1]">
                {pace < 35 ? "Slow Burn" : pace > 65 ? "Fast-Paced" : "Balanced"}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={pace}
              onChange={(e) => setPace(Number(e.target.value))}
              aria-label="Pacing preference"
              className="cinema-range"
            />
            <div className="flex justify-between text-[10px] font-mono text-[#8FA8AD]">
              <span>Meditative</span>
              <span>Adrenaline</span>
            </div>
          </div>

          {/* Tone Slider */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#F0F0F0]">Emotional Tone</span>
              <span className="text-[11px] font-mono text-[#A4C8E1]">
                {darkness < 35 ? "Light & Warm" : darkness > 65 ? "Dark & Gritty" : "Grounded"}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={darkness}
              onChange={(e) => setDarkness(Number(e.target.value))}
              aria-label="Emotional darkness preference"
              className="cinema-range"
            />
            <div className="flex justify-between text-[10px] font-mono text-[#8FA8AD]">
              <span>Cozy &amp; Bright</span>
              <span>Intense &amp; Noir</span>
            </div>
          </div>

          {/* Watch Context */}
          <div className="space-y-2.5">
            <span className="text-xs font-semibold text-[#F0F0F0] block">Watch Setting</span>
            <div className="flex flex-wrap gap-1.5">
              {CONTEXT_OPTIONS.map((ctx) => (
                <button
                  key={ctx}
                  type="button"
                  onClick={() => setContext(ctx)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition cursor-pointer ${
                    context === ctx
                      ? "bg-[#A4C8E1]/20 text-[#A4C8E1] border border-[#A4C8E1]/50"
                      : "bg-white/[0.04] text-[#8FA8AD] hover:text-white border border-white/[0.08]"
                  }`}
                >
                  {ctx}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 3. Format, Runtime & Language Filters */}
        <div className="flex flex-wrap items-center gap-4 pt-3 border-t border-white/[0.07]">
          <div className="flex items-center gap-1.5">
            {[
              { id: "all", label: "Movies & TV", icon: Compass },
              { id: "movie", label: "Movies", icon: Film },
              { id: "tv", label: "TV Series", icon: Tv },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setMediaType(item.id as "all" | "movie" | "tv")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                    mediaType === item.id
                      ? "bg-[#39AEA9]/20 text-[#39AEA9] border border-[#39AEA9]/50"
                      : "bg-white/[0.04] text-[#8FA8AD] hover:text-white border border-white/[0.08]"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <Clock className="w-3.5 h-3.5 text-[#8FA8AD]" />
            {[
              { val: null, label: "Any Length" },
              { val: 95, label: "≤ 95m" },
              { val: 125, label: "≤ 2h" },
            ].map((rt) => (
              <button
                key={rt.label}
                type="button"
                onClick={() => setMaxRuntime(rt.val)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition cursor-pointer ${
                  maxRuntime === rt.val
                    ? "bg-white/15 text-white border border-white/30"
                    : "bg-white/[0.04] text-[#8FA8AD] hover:text-white border border-white/[0.08]"
                }`}
              >
                {rt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <Globe className="w-3.5 h-3.5 text-[#8FA8AD]" />
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              aria-label="Language preference"
              className="px-3 py-1.5 rounded-xl bg-[#07090D]/90 border border-white/[0.1] text-xs text-[#F4F4F5] focus:outline-none focus:border-[#39AEA9]"
            >
              <option value="any">Any Language</option>
              <option value="english">English</option>
              <option value="hindi">Hindi / Bollywood</option>
              <option value="korean">Korean</option>
              <option value="japanese">Japanese / Anime</option>
            </select>
          </div>
        </div>

        {/* 4. Free-form Prompt + CTA */}
        <div className="space-y-2.5 pt-3 border-t border-white/[0.07]">
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") runMoodMatch();
              }}
              placeholder="Optional: Describe a specific feeling or plot in English, Urdu, or Roman Urdu..."
              className="flex-1 h-12 px-4 rounded-2xl bg-[#07090D]/90 border border-white/[0.12] focus:border-[#39AEA9] text-base sm:text-sm text-[#F4F4F5] placeholder-neutral-400 focus:outline-none transition-colors"
            />
            <button
              type="button"
              onClick={() => runMoodMatch()}
              disabled={isLoading}
              className="h-12 px-7 rounded-2xl bg-white hover:bg-neutral-100 text-[#07090D] font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-[0_8px_28px_rgba(255,255,255,0.18)] transition cursor-pointer active:scale-95 disabled:opacity-60 shrink-0"
            >
              {isLoading ? (
                <span className="w-4 h-4 border-2 border-[#0B131B]/30 border-t-[#0B131B] rounded-full animate-spin" />
              ) : (
                <>
                  <span>Find Matches</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-mono text-[#9DB4B9] mr-1">Sample prompts:</span>
            {SAMPLE_PROMPTS.map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => setPrompt(sp)}
                className="px-3 min-h-[36px] rounded-full bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.1] text-xs text-[#A4C8E1] transition cursor-pointer"
              >
                &ldquo;{sp}&rdquo;
              </button>
            ))}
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
            onClick={() => runMoodMatch(activeRefinement || undefined)}
            className="px-3.5 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 text-xs font-semibold shrink-0 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {result && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-6 relative z-10"
        >
          {/* Editorial Programmer's Prescription Banner */}
          <GlassSurface
            interactive={false}
            className="p-5 sm:p-7 rounded-3xl flex flex-col lg:flex-row lg:items-center justify-between gap-5"
            style={{
              borderColor: `${activeMoodColor}44`,
              background: `linear-gradient(135deg, ${activeMoodColor}16 0%, rgba(7,9,13,0.92) 72%)`,
            }}
          >
            <div className="space-y-2 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-mono font-bold tracking-wide" style={{ color: activeMoodColor }}>
                  {result.generation_source === "tmdb_fallback" ? "Catalog Picks (TMDB Fallback)" : "AI Match via Gemini"} · {result.vibe}
                </span>
                {activeRefinement && (
                  <span className="px-2 py-0.5 rounded-full bg-white/[0.08] text-[10px] font-mono text-white">
                    Refined: {activeRefinement}
                  </span>
                )}
              </div>
              <p className="font-serif text-xl sm:text-2xl text-[#FAFAF9] leading-snug tracking-tight">
                {result.reasoning}
              </p>
              {result.playlist_tags && result.playlist_tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {result.playlist_tags.map((tag) => (
                    <span
                      key={tag}
                      className="px-2.5 py-0.5 rounded-full text-[11px] font-mono bg-white/[0.06] border border-white/10 text-[#A4C8E1]"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 lg:max-w-sm lg:justify-end">
              <span className="text-[11px] font-mono text-[#9DB4B9] w-full lg:text-right">
                Adjust Selection
              </span>
              {previousResult && (
                <button
                  type="button"
                  onClick={() => {
                    setResult(previousResult);
                    setPreviousResult(null);
                    setActiveRefinement(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-full text-xs font-semibold bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 text-amber-300 transition cursor-pointer"
                >
                  Undo Refinement
                </button>
              )}
              {REFINEMENT_CHIPS.map((ref) => (
                <button
                  key={ref}
                  type="button"
                  disabled={isLoading}
                  onClick={() => runMoodMatch(ref)}
                  className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-full text-xs font-medium bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.12] text-[#F0F0F0] transition cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className="w-3 h-3 text-[#39AEA9]" />
                  <span>{ref}</span>
                </button>
              ))}
            </div>
          </GlassSurface>

          {result.results.length === 0 ? (
            <GlassSurface interactive={false} className="p-10 rounded-3xl text-center space-y-4">
              <p className="text-sm text-[#9DB4B9]">
                No titles matched those exact filters. Try relaxing runtime or language constraints.
              </p>
              <button
                type="button"
                onClick={() => {
                  setMaxRuntime(null);
                  setLanguage("any");
                  setMediaType("all");
                  setPrompt("");
                  setResult(null);
                }}
                className="px-4 py-2 rounded-full bg-[#39AEA9] text-[#070D14] text-xs font-bold cursor-pointer"
              >
                Reset Filters
              </button>
            </GlassSurface>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 justify-items-center">
              {result.results.map((item, idx) => (
                <motion.div
                  key={`${item.media_type}-${item.id}`}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.28, delay: idx * 0.03 }}
                  className="w-full flex flex-col items-center space-y-2"
                >
                  <MovieCard item={item} />
                  {(item.match_score || item.ai_pitch) && (
                    <div className="w-full max-w-[310px] px-1.5 space-y-1">
                      <div className="flex items-center justify-between text-[10px]">
                        {item.ai_vibe_tag && (
                          <span className="px-2 py-0.5 rounded-full bg-white/[0.06] text-[#A4C8E1] border border-white/[0.1] font-semibold truncate max-w-[190px]">
                            {item.ai_vibe_tag}
                          </span>
                        )}
                        {Boolean(item.match_score) && (
                          <span className="font-mono font-bold text-[#39AEA9]">
                            {item.match_score}% fit
                          </span>
                        )}
                      </div>
                      {item.ai_pitch && (
                        <p className="text-[11px] text-[#8FA8AD] leading-snug line-clamp-2">
                          {item.ai_pitch}
                        </p>
                      )}
                    </div>
                  )}
                </motion.div>
              ))}
            </div>
          )}
        </motion.div>
      )}
    </div>
  );
}

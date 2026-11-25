"use client";

import React from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight, Blend, Clock, ListOrdered, SlidersHorizontal, Ticket } from "lucide-react";
import AiStudioShell from "../../components/ai/AiStudioShell";
import GlassSurface from "../../components/shared/GlassSurface";

export default function AiStudioHubPage() {
  return (
    <AiStudioShell
      title="Nightcast Cinema Studio"
      badgeText="EDITORIAL DISCOVERY SUITE"
      accentColor="#39AEA9"
      subtitle="Four purposeful tools crafted around how film lovers actually decide—sequence whole sagas in timeline order, tune exact mood, draw one decisive pick, or blend two tastes together."
    >
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
        className="grid grid-cols-1 md:grid-cols-12 gap-5"
      >
        {/* 01. Movie Order — Featured Wide Card */}
        <Link href="/ai/order" className="md:col-span-7 group block">
          <GlassSurface className="h-full rounded-3xl p-6 sm:p-8 flex flex-col justify-between gap-6 overflow-hidden border-white/[0.1] hover:border-amber-400/35">
            <div className="flex items-start justify-between gap-4 relative z-10">
              <div className="space-y-2.5 max-w-lg">
                <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-400/30 text-[10px] font-mono uppercase tracking-widest text-amber-300">
                  <ListOrdered className="w-3.5 h-3.5" />
                  01 · Chronology &amp; Sagas
                </span>
                <h2 className="text-3xl sm:text-4xl font-normal font-serif tracking-tight text-[#FAFAF9] group-hover:text-amber-300 transition-colors">
                  Movie Order
                </h2>
                <p className="text-sm text-neutral-400 leading-relaxed">
                  Unpack any franchise or multi-part series into verified release order and chronological story timeline, with essential tags and watched checklist.
                </p>
              </div>
              <span className="w-11 h-11 rounded-2xl bg-white/[0.05] border border-white/[0.1] flex items-center justify-center text-neutral-300 group-hover:bg-amber-400 group-hover:text-[#07090D] transition-all shrink-0">
                <ArrowRight className="w-5 h-5" />
              </span>
            </div>

            {/* Editorial Watch Order Timeline Preview */}
            <div className="grid grid-cols-3 gap-2.5 p-3.5 rounded-2xl bg-[#07090D]/90 border border-white/[0.08] relative z-10">
              {[
                { step: "01", era: "Story Start", name: "First Chapter", accent: "text-amber-300 border-amber-400/35 bg-amber-400/10" },
                { step: "02", era: "Prequel Bridge", name: "Core Sequel", accent: "text-[#39AEA9] border-[#39AEA9]/35 bg-[#39AEA9]/10" },
                { step: "03", era: "Climax", name: "Saga Finale", accent: "text-neutral-200 border-white/15 bg-white/[0.05]" },
              ].map((ch) => (
                <div key={ch.step} className="p-2.5 rounded-xl bg-white/[0.025] border border-white/[0.06] space-y-1">
                  <div className="flex items-center justify-between text-[9px] font-mono">
                    <span className="text-neutral-400">#{ch.step}</span>
                    <span className={`px-1.5 py-0.5 rounded-full border ${ch.accent}`}>{ch.era}</span>
                  </div>
                  <div className="text-xs font-medium text-white truncate">{ch.name}</div>
                </div>
              ))}
            </div>
          </GlassSurface>
        </Link>

        {/* 02. Mood Match */}
        <Link href="/ai/mood" className="md:col-span-5 group block">
          <GlassSurface className="h-full rounded-3xl p-6 sm:p-8 flex flex-col justify-between gap-6 overflow-hidden border-white/[0.1] hover:border-[#39AEA9]/35">
            <div className="space-y-3 relative z-10">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#39AEA9]/15 border border-[#39AEA9]/30 text-[10px] font-mono uppercase tracking-widest text-[#39AEA9]">
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  02 · Atmosphere Tuning
                </span>
                <ArrowRight className="w-4 h-4 text-neutral-400 group-hover:text-white group-hover:translate-x-1 transition-all" />
              </div>
              <h2 className="text-3xl sm:text-4xl font-normal font-serif tracking-tight text-[#FAFAF9] group-hover:text-[#A4C8E1] transition-colors">
                Mood Match
              </h2>
              <p className="text-sm text-neutral-400 leading-relaxed">
                Dial pacing, darkness, runtime, and emotional direction—or write naturally in English, Urdu, or Roman Urdu.
              </p>
            </div>

            <div className="flex flex-wrap gap-2 relative z-10">
              {["Rainy Melancholy", "Mind-Bending", "Cozy Comfort", "Dark Noir", "High Stakes"].map((tag) => (
                <span
                  key={tag}
                  className="px-3 py-1.5 rounded-full bg-[#07090D]/80 border border-white/[0.09] text-xs font-medium text-neutral-300 group-hover:border-[#39AEA9]/40 group-hover:text-white transition-colors"
                >
                  {tag}
                </span>
              ))}
            </div>
          </GlassSurface>
        </Link>

        {/* 03. Pick For Me */}
        <Link href="/ai/pick" className="md:col-span-5 group block">
          <GlassSurface className="h-full rounded-3xl p-6 sm:p-8 flex flex-col justify-between gap-6 overflow-hidden border-white/[0.1] hover:border-amber-400/35">
            <div className="space-y-3 relative z-10">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-400/30 text-[10px] font-mono uppercase tracking-widest text-amber-300">
                  <Ticket className="w-3.5 h-3.5" />
                  03 · Decision Concierge
                </span>
                <ArrowRight className="w-4 h-4 text-neutral-400 group-hover:text-white group-hover:translate-x-1 transition-all" />
              </div>
              <h2 className="text-3xl sm:text-4xl font-normal font-serif tracking-tight text-[#FAFAF9] group-hover:text-amber-300 transition-colors">
                Pick For Me
              </h2>
              <p className="text-sm text-neutral-400 leading-relaxed">
                End 20-minute scroll fatigue. Choose time window, company, and taste lens to reveal one unmistakable Spotlight Winner plus two backups.
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#07090D]/90 border border-dashed border-amber-400/35 flex items-center justify-between text-xs font-mono text-amber-300">
              <span className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" />
                SCREENING PASS · #001
              </span>
              <span>ISSUE TONIGHT &rarr;</span>
            </div>
          </GlassSurface>
        </Link>

        {/* 04. Blend */}
        <Link href="/ai/blend" className="md:col-span-7 group block">
          <GlassSurface className="h-full rounded-3xl p-6 sm:p-8 flex flex-col justify-between gap-6 overflow-hidden border-white/[0.1] hover:border-[#A4C8E1]/35">
            <div className="flex items-start justify-between gap-4 relative z-10">
              <div className="space-y-2.5 max-w-lg">
                <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#A4C8E1]/15 border border-[#A4C8E1]/30 text-[10px] font-mono uppercase tracking-widest text-[#A4C8E1]">
                  <Blend className="w-3.5 h-3.5" />
                  04 · Dual-Taste Mixer
                </span>
                <h2 className="text-3xl sm:text-4xl font-normal font-serif tracking-tight text-[#FAFAF9] group-hover:text-[#A4C8E1] transition-colors">
                  Blend
                </h2>
                <p className="text-sm text-neutral-400 leading-relaxed">
                  Combine two Nightcast profiles, mix two films, or send a live invite code to a friend to unlock a shared crossover watchlist.
                </p>
              </div>
              <span className="w-11 h-11 rounded-2xl bg-white/[0.05] border border-white/[0.1] flex items-center justify-center text-neutral-300 group-hover:bg-[#A4C8E1] group-hover:text-[#07090D] transition-all shrink-0">
                <ArrowRight className="w-5 h-5" />
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-[#07090D]/90 border border-white/[0.08] flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="flex items-center -space-x-2.5 group-hover:-space-x-3.5 transition-all duration-300">
                  <span className="w-8 h-8 rounded-full bg-[#39AEA9]/35 border border-[#39AEA9]" />
                  <span className="w-8 h-8 rounded-full bg-amber-400/35 border border-amber-400" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-white">Dual-Taste Overlap Engine</div>
                  <div className="text-[11px] text-neutral-400">Profile Mix · Quick Duels · Private Friend Codes</div>
                </div>
              </div>
              <span className="px-3 py-1 rounded-full bg-white/[0.05] border border-white/[0.1] text-xs font-mono font-bold text-[#39AEA9]">
                NC-BLEND
              </span>
            </div>
          </GlassSurface>
        </Link>
      </motion.div>
    </AiStudioShell>
  );
}

"use client";

import React from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowUpRight, Blend, ListOrdered, SlidersHorizontal, Ticket } from "lucide-react";
import GlassSurface from "../shared/GlassSurface";

export default function AiLauncherStrip() {
  return (
    <section className="px-4 sm:px-6 md:px-12 py-3 relative z-20">
      <div className="max-w-[1800px] mx-auto space-y-4">
        <div className="flex items-end justify-between gap-4">
          <div className="space-y-1">
            <div className="text-[10px] font-mono uppercase tracking-[0.22em] text-[#39AEA9]">
              Interactive Curation
            </div>
            <h2 className="text-2xl sm:text-3xl font-normal tracking-tight font-serif text-[#FAFAF9]">
              Nightcast Discovery Studio
            </h2>
          </div>

          <Link
            href="/ai"
            className="px-3.5 py-1.5 rounded-full bg-[#0B0F16] border border-white/[0.12] hover:border-white/[0.25] text-xs font-medium text-neutral-300 hover:text-white flex items-center gap-1.5 transition active:scale-95"
          >
            <span>Open Studio</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-amber-400" />
          </Link>
        </div>

        {/* Asymmetric Editorial Bento Grid */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.15 }}
          transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
          className="grid grid-cols-1 md:grid-cols-12 gap-3.5"
        >
          {/* 01. Movie Order — Featured Wide Card */}
          <Link href="/ai/order" className="md:col-span-5 group block">
            <GlassSurface className="h-full rounded-3xl p-5 flex flex-col justify-between gap-4 overflow-hidden border-white/[0.09] hover:border-amber-400/35">
              <div className="flex items-start justify-between gap-3 relative z-10">
                <div className="space-y-1">
                  <span className="text-[10px] font-mono tracking-widest uppercase text-amber-400">
                    01 · Watch Roadmap
                  </span>
                  <h3 className="text-2xl font-normal font-serif text-[#FAFAF9] group-hover:text-amber-300 transition-colors">
                    Movie Order
                  </h3>
                  <p className="text-xs text-neutral-400 leading-relaxed max-w-xs">
                    Follow any franchise in official release or chronological story order with essential chapter notes.
                  </p>
                </div>
                <span className="w-9 h-9 rounded-full bg-white/[0.05] border border-white/[0.1] flex items-center justify-center text-neutral-300 group-hover:bg-amber-400 group-hover:text-[#07090D] transition-all shrink-0">
                  <ArrowUpRight className="w-4 h-4" />
                </span>
              </div>

              {/* Miniature Sequential Watch Order Strip */}
              <div className="relative rounded-2xl bg-[#07090D]/90 border border-white/[0.08] p-3 flex items-center justify-between gap-2">
                {[
                  { n: "01", label: "Origin", dot: "bg-amber-400" },
                  { n: "02", label: "Timeline", dot: "bg-[#39AEA9]" },
                  { n: "03", label: "Finale", dot: "bg-white/70" },
                ].map((step, i) => (
                  <React.Fragment key={step.n}>
                    <div className="flex-1 px-2.5 py-2 rounded-xl bg-white/[0.03] border border-white/[0.06] flex items-center gap-2 min-w-0">
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${step.dot}`} />
                      <div className="min-w-0">
                        <div className="text-[9px] font-mono text-neutral-500 leading-none">{step.n}</div>
                        <div className="text-[11px] font-medium text-neutral-200 truncate">{step.label}</div>
                      </div>
                    </div>
                    {i < 2 && <span className="text-neutral-600 text-xs font-mono">&rarr;</span>}
                  </React.Fragment>
                ))}
                <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-mono text-amber-300 pl-1 shrink-0">
                  <ListOrdered className="w-3 h-3" />
                </span>
              </div>
            </GlassSurface>
          </Link>

          {/* 02. Mood Match */}
          <Link href="/ai/mood" className="md:col-span-3 group block">
            <GlassSurface className="h-full rounded-3xl p-5 flex flex-col justify-between gap-4 overflow-hidden border-white/[0.09] hover:border-[#39AEA9]/35">
              <div className="space-y-1 relative z-10">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono tracking-wide text-[#39AEA9]">
                    02 · Atmosphere
                  </span>
                  <span className="w-8 h-8 rounded-full bg-white/[0.05] border border-white/[0.1] flex items-center justify-center text-[#39AEA9] group-hover:bg-[#39AEA9] group-hover:text-[#070D14] transition-all shrink-0">
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                  </span>
                </div>
                <h3 className="text-2xl font-normal font-serif text-[#FAFAF9] group-hover:text-[#A4C8E1] transition-colors">
                  Mood Match
                </h3>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  Dial pacing &amp; tone or write naturally in Urdu or English.
                </p>
              </div>

              <div className="flex flex-wrap gap-1.5 relative z-10">
                {["Rainy Noir", "Slow-Burn", "Comfort", "Twist"].map((tag) => (
                  <span
                    key={tag}
                    className="px-2.5 py-1 rounded-full bg-[#07090D]/80 group-hover:bg-[#39AEA9]/15 border border-white/[0.08] text-[10px] font-medium text-neutral-300 group-hover:text-[#A4C8E1] transition-colors"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </GlassSurface>
          </Link>

          {/* 03. Pick For Me */}
          <Link href="/ai/pick" className="md:col-span-2 group block">
            <GlassSurface className="h-full rounded-3xl p-5 flex flex-col justify-between gap-4 overflow-hidden border-white/[0.09] hover:border-amber-400/35">
              <div className="space-y-1 relative z-10">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono tracking-wide text-amber-400">
                    03 · Instant
                  </span>
                  <span className="w-8 h-8 rounded-full bg-white/[0.05] border border-white/[0.1] flex items-center justify-center text-amber-400 group-hover:bg-amber-400 group-hover:text-[#070D14] transition-all shrink-0">
                    <Ticket className="w-3.5 h-3.5" />
                  </span>
                </div>
                <h3 className="text-2xl font-normal font-serif text-[#FAFAF9] group-hover:text-amber-300 transition-colors">
                  Pick For Me
                </h3>
                <p className="text-xs text-neutral-400 leading-snug">
                  One Spotlight pick in 10 seconds. Zero scrolling.
                </p>
              </div>

              <div className="px-3 py-2 rounded-xl bg-[#07090D]/90 border border-dashed border-amber-400/35 flex items-center justify-between text-[11px] font-mono text-amber-300">
                <span>Pass #001</span>
                <span className="inline-block group-hover:translate-x-1 transition-transform duration-200">Pick Tonight &rarr;</span>
              </div>
            </GlassSurface>
          </Link>

          {/* 04. Blend */}
          <Link href="/ai/blend" className="md:col-span-2 group block">
            <GlassSurface className="h-full rounded-3xl p-5 flex flex-col justify-between gap-4 overflow-hidden border-white/[0.09] hover:border-[#A4C8E1]/35">
              <div className="space-y-1 relative z-10">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono tracking-wide text-[#A4C8E1]">
                    04 · Duo Mix
                  </span>
                  <span className="w-8 h-8 rounded-full bg-white/[0.05] border border-white/[0.1] flex items-center justify-center text-[#A4C8E1] group-hover:bg-[#A4C8E1] group-hover:text-[#070D14] transition-all shrink-0">
                    <Blend className="w-3.5 h-3.5" />
                  </span>
                </div>
                <h3 className="text-2xl font-normal font-serif text-[#FAFAF9] group-hover:text-[#A4C8E1] transition-colors">
                  Blend
                </h3>
                <p className="text-xs text-neutral-400 leading-snug">
                  Merge two tastes or share a live invite code.
                </p>
              </div>

              <div className="flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-[#07090D]/90 border border-white/[0.08]">
                <div className="flex items-center -space-x-2 group-hover:-space-x-3 transition-all duration-300">
                  <span className="w-5 h-5 rounded-full bg-[#39AEA9]/45 border border-[#39AEA9]" />
                  <span className="w-5 h-5 rounded-full bg-amber-400/45 border border-amber-400" />
                </div>
                <span className="text-[10px] font-mono font-bold text-[#A4C8E1]">78% Match</span>
              </div>
            </GlassSurface>
          </Link>
        </motion.div>
      </div>
    </section>
  );
}

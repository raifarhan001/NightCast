"use client";

import React, { Suspense } from "react";
import AiStudioShell from "../../../components/ai/AiStudioShell";
import MovieOrderStudio from "../../../components/ai/MovieOrderStudio";

export default function MovieOrderPage() {
  return (
    <AiStudioShell
      title="Movie Order"
      badgeText="CHRONOLOGY & WATCH ROADMAP"
      accentColor="#F59E0B"
      subtitle="Pick any film, saga, or series to unlock its definitive theatrical release order, chronological story timeline, and essential viewing checklist."
    >
      <Suspense
        fallback={
          <div className="h-[520px] rounded-3xl bg-[#0B0F16] border border-white/[0.08] flex items-center justify-center text-xs font-mono text-neutral-400">
            Building Watch Order Timeline...
          </div>
        }
      >
        <MovieOrderStudio />
      </Suspense>
    </AiStudioShell>
  );
}

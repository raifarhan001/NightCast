"use client";

import React, { Suspense } from "react";
import AiStudioShell from "../../../components/ai/AiStudioShell";
import MoodMatchStudio from "../../../components/ai/MoodMatchStudio";

export default function MoodMatchPage() {
  return (
    <AiStudioShell
      title="Mood Match"
      badgeText="ATMOSPHERE CURATION"
      accentColor="#A4C8E1"
      subtitle="Dial in emotional states, pacing & darkness sliders, runtime limits, or natural Urdu/English descriptions for a spot-on watchlist."
    >
      <Suspense
        fallback={
          <div className="h-[420px] rounded-3xl bg-white/[0.03] border border-white/[0.08] flex items-center justify-center text-xs text-[#8FA8AD]">
            Loading Mood Match Studio...
          </div>
        }
      >
        <MoodMatchStudio />
      </Suspense>
    </AiStudioShell>
  );
}

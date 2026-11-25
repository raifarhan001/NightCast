"use client";

import React, { Suspense } from "react";
import AiStudioShell from "../../../components/ai/AiStudioShell";
import BlendStudio from "../../../components/ai/BlendStudio";

export default function BlendPage() {
  return (
    <AiStudioShell
      title="Blend"
      badgeText="DUAL-TASTE MIXER"
      accentColor="#A78BFA"
      subtitle="Merge two profiles, two movies, or send an invite code to a friend to uncover the cinema overlap you'll both enjoy."
    >
      <Suspense
        fallback={
          <div className="h-[420px] rounded-3xl bg-white/[0.03] border border-white/[0.08] flex items-center justify-center text-xs text-[#8FA8AD]">
            Loading Blend Studio...
          </div>
        }
      >
        <BlendStudio />
      </Suspense>
    </AiStudioShell>
  );
}

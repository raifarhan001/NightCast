"use client";

import React from "react";
import AiStudioShell from "../../../components/ai/AiStudioShell";
import PickForMeWizard from "../../../components/ai/PickForMeWizard";

export default function PickForMePage() {
  return (
    <AiStudioShell
      title="Pick For Me"
      badgeText="SCREENING CONCIERGE"
      accentColor="#E5B800"
      subtitle="Stop scrolling endlessly. Choose your time window, company, and taste lens to reveal 1 Spotlight Winner + 2 Alternate Picks."
    >
      <PickForMeWizard />
    </AiStudioShell>
  );
}

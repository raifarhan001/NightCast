"use client";

import React, { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Film } from "lucide-react";
import { getWatchParty } from "../../../lib/api";

export default function PartyInviteRedirectPage() {
  const params = useParams() as { code: string };
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!params?.code) return;
    let active = true;

    getWatchParty(params.code)
      .then((room) => {
        if (!active) return;
        if ("media_id" in room) {
          const qs = new URLSearchParams({ party: room.code });
          if (room.media_type === "tv") {
            qs.set("season", String(room.season || 1));
            qs.set("episode", String(room.episode || 1));
          }
          router.replace(`/watch/${room.media_type}/${room.media_id}?${qs.toString()}`);
        }
      })
      .catch((err: any) => {
        if (!active) return;
        setError(err?.message || "This Watch Party invite is invalid or has expired.");
      });

    return () => {
      active = false;
    };
  }, [params?.code, router]);

  if (error) {
    return (
      <div className="min-h-screen bg-[#07090D] text-[#F4F4F5] flex flex-col items-center justify-center px-6 text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-white/[0.05] border border-white/[0.1] flex items-center justify-center text-amber-400">
          <Film className="w-7 h-7" />
        </div>
        <h1 className="font-serif text-3xl text-white">Watch Party Unavailable</h1>
        <p className="text-xs text-neutral-400 max-w-md">{error}</p>
        <Link
          href="/party"
          className="px-6 py-2.5 rounded-full bg-amber-400 text-[#07090D] font-bold text-xs"
        >
          Host or Join Another Party
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#07090D] text-[#F4F4F5] flex flex-col items-center justify-center px-6 gap-4">
      <div className="w-9 h-9 border-2 border-[#39AEA9]/30 border-t-[#39AEA9] rounded-full animate-spin" />
      <p className="text-xs font-mono uppercase tracking-widest text-neutral-400">
        Joining Watch Party {params?.code}...
      </p>
    </div>
  );
}

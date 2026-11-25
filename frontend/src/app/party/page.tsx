"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Blend, Crown, Play, Sparkles, Ticket, Users } from "lucide-react";
import { AISeedInput, createWatchParty, getWatchParty } from "../../lib/api";
import { useUserStore } from "../../store/userStore";
import { getPartyClientId } from "../../components/party/WatchPartyPanel";
import MediaPickerInput from "../../components/ai/MediaPickerInput";
import GlassSurface from "../../components/shared/GlassSurface";
import AmbientGlow from "../../components/shared/AmbientGlow";
import { triggerToast } from "../../components/common/ToastNotification";

const QUICK_SCREENINGS: Array<{ id: string; media_type: "movie" | "tv"; title: string }> = [
  { id: "157336", media_type: "movie", title: "Interstellar" },
  { id: "27205", media_type: "movie", title: "Inception" },
  { id: "155", media_type: "movie", title: "The Dark Knight" },
  { id: "1396", media_type: "tv", title: "Breaking Bad" },
];

export default function WatchPartyHubPage() {
  const router = useRouter();
  const activeProfile = useUserStore((s) => s.activeProfile);

  const [displayName, setDisplayName] = useState(activeProfile?.name || "Host");
  useEffect(() => {
    if (activeProfile?.name && displayName === "Host") {
      setDisplayName(activeProfile.name);
    }
  }, [activeProfile?.name, displayName]);
  const [selectedMedia, setSelectedMedia] = useState<AISeedInput>({
    id: "157336",
    media_type: "movie",
    title: "Interstellar",
  });
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [isJoining, setIsJoining] = useState(false);

  const handleLaunchRoom = async () => {
    if (!selectedMedia.id) {
      triggerToast("Pick a movie or show first!", "error");
      return;
    }
    setIsCreating(true);
    try {
      const room = await createWatchParty({
        media_id: selectedMedia.id,
        media_type: selectedMedia.media_type === "tv" ? "tv" : "movie",
        title: selectedMedia.title,
        poster_path: selectedMedia.poster_path,
        host_name: displayName.trim() || activeProfile?.name || "Host",
        client_id: getPartyClientId(),
        initial_seconds: 0,
      });
      router.push(`/watch/${room.media_type}/${room.media_id}?party=${encodeURIComponent(room.code)}`);
    } catch (err: any) {
      triggerToast(err?.message || "Could not start Watch Party", "error");
    } finally {
      setIsCreating(false);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    let code = joinCodeInput.trim();
    if (!code) return;
    // Extract room code gracefully if user pasted a full invite URL
    const wpMatch = code.match(/WP-[A-Za-z0-9_-]+/);
    if (wpMatch) code = wpMatch[0];

    setIsJoining(true);
    try {
      const room = await getWatchParty(code);
      if ("code" in room) {
        if (typeof window !== "undefined") {
          sessionStorage.setItem("nightcast_party_viewer_name", displayName.trim() || "Guest");
        }
        router.push(`/watch/${room.media_type}/${room.media_id}?party=${encodeURIComponent(room.code)}`);
      }
    } catch (err: any) {
      triggerToast(err?.message || "Watch Party room not found or expired.", "error");
    } finally {
      setIsJoining(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#07090D] text-[#F4F4F5] pt-24 pb-28 px-4 sm:px-6 md:px-10 lg:px-12 relative overflow-x-hidden">
      <AmbientGlow />

      <div className="max-w-6xl mx-auto relative z-10 space-y-8">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/[0.08] pb-6">
          <div className="space-y-2.5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#0B0F16] border border-white/[0.1] text-[10px] font-mono uppercase tracking-[0.22em] text-amber-300">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
              <span>Synchronized Screening Rooms</span>
            </div>
            <h1 className="font-serif text-4xl sm:text-5xl lg:text-6xl font-normal tracking-[-0.02em] text-[#FAFAF9] leading-[0.98]">
              Nightcast Watch Party
            </h1>
            <p className="text-xs sm:text-sm text-neutral-400 max-w-2xl leading-relaxed">
              Launch a private screening room for any film or series, sync timestamps &amp; episodes together, react live on screen, or bring your Blend match straight into a party.
            </p>
          </div>

          <Link
            href="/ai/blend"
            className="px-4 py-2 rounded-full bg-[#0B0F16] border border-white/[0.12] hover:border-[#39AEA9]/45 text-xs font-medium text-neutral-300 hover:text-white inline-flex items-center gap-2 transition shrink-0 self-start md:self-auto"
          >
            <Blend className="w-3.5 h-3.5 text-[#39AEA9]" />
            <span>Need a Movie First? Try Blend</span>
          </Link>
        </div>

        {/* Display Name Bar */}
        <GlassSurface interactive={false} className="rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-neutral-300">
            <Users className="w-4 h-4 text-[#39AEA9]" />
            <span>Your Room Display Name</span>
          </div>
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={40}
            placeholder="Enter your nickname..."
            className="sm:w-72 min-h-[44px] sm:min-h-[40px] px-3.5 rounded-xl bg-[#07090D]/90 border border-white/[0.14] focus:border-amber-400 text-base sm:text-sm text-white focus:outline-none"
          />
        </GlassSurface>

        {/* Two Cards: Host Screening vs Join Room */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Host a Party */}
          <GlassSurface className="lg:col-span-7 rounded-3xl p-6 sm:p-8 space-y-5 flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-400/30 text-[10px] font-mono uppercase tracking-widest text-amber-300">
                  <Crown className="w-3.5 h-3.5" />
                  Host Screening Room
                </span>
                <span className="text-[11px] font-mono text-neutral-400">
                  Selected: <strong className="text-white">{selectedMedia.title}</strong>
                </span>
              </div>

              <h2 className="font-serif text-3xl text-[#FAFAF9]">Pick What to Watch Together</h2>

              <MediaPickerInput
                placeholder="Search any movie or TV series to stream together..."
                onSelect={(item) => setSelectedMedia(item)}
              />

              <div className="flex flex-wrap gap-1.5">
                {QUICK_SCREENINGS.map((pick) => {
                  const active = String(selectedMedia.id) === pick.id;
                  return (
                    <button
                      key={pick.id}
                      type="button"
                      onClick={() => setSelectedMedia(pick)}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-medium border transition cursor-pointer ${
                        active
                          ? "bg-amber-400 text-[#07090D] border-amber-400 font-bold"
                          : "bg-white/[0.04] border-white/[0.1] text-neutral-300 hover:text-white"
                      }`}
                    >
                      {pick.title}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={handleLaunchRoom}
              disabled={isCreating}
              className="btn-sheen w-full h-12 rounded-2xl bg-white hover:bg-neutral-100 text-[#07090D] font-bold text-sm flex items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer disabled:opacity-60"
            >
              <Play className="w-4 h-4 fill-black" />
              <span>{isCreating ? "Creating Room..." : `Start Watch Party · ${selectedMedia.title}`}</span>
            </button>
          </GlassSurface>

          {/* Join by Code */}
          <GlassSurface className="lg:col-span-5 rounded-3xl p-6 sm:p-8 space-y-5 flex flex-col justify-between">
            <div className="space-y-4">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#39AEA9]/15 border border-[#39AEA9]/30 text-[10px] font-mono uppercase tracking-widest text-[#39AEA9]">
                <Ticket className="w-3.5 h-3.5" />
                Join Existing Party
              </span>
              <h2 className="font-serif text-3xl text-[#FAFAF9]">Have an Invite Code?</h2>
              <p className="text-xs text-neutral-400 leading-relaxed">
                Paste your friend&apos;s <span className="font-mono text-amber-300">WP-xxxxx</span> room code or full invite URL to jump straight into their screening.
              </p>

              <form onSubmit={handleJoinRoom} className="space-y-3 pt-2">
                <input
                  type="text"
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value)}
                  placeholder="Enter code (WP-...) or paste link"
                  className="w-full h-12 px-4 rounded-2xl bg-[#07090D]/90 border border-white/[0.14] focus:border-[#39AEA9] text-base sm:text-sm font-mono text-white placeholder-neutral-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isJoining || !joinCodeInput.trim()}
                  className="w-full h-12 rounded-2xl bg-[#39AEA9] hover:bg-[#46c1bc] disabled:bg-white/[0.08] disabled:text-[#9DB4B9] disabled:border disabled:border-white/[0.12] text-[#07090D] font-bold text-sm flex items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer disabled:cursor-not-allowed"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{isJoining ? "Connecting..." : "Join Screening Room"}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#07090D]/80 border border-white/[0.08] text-[11px] text-neutral-400 leading-relaxed">
              Tip: Rooms include synchronized timestamps, episode switching, floating reactions, and live chat without requiring guests to create an account.
            </div>
          </GlassSurface>
        </div>
      </div>
    </div>
  );
}

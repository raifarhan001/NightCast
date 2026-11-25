"use client";

import React, { useState, useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import {
  Blend,
  Users,
  Link2,
  Copy,
  Check,
  X,
  Flame,
  Play,
  Info,
  Share2,
  Bookmark,
} from "lucide-react";
import {
  apiFetch,
  AISeedInput,
  BlendRecommendation,
  BlendResponse,
  createBlendInvite,
  createWatchParty,
  fetchBlend,
  getBlendSession,
  getLocalGuestSeeds,
  joinBlendInvite,
} from "../../lib/api";
import { getPartyClientId } from "../party/WatchPartyPanel";
import { ImageService } from "../../lib/ImageService";
import { useUserStore } from "../../store/userStore";
import { upsertLocalWatchlistItem } from "../../lib/progress";
import { triggerToast } from "../common/ToastNotification";
import MediaPickerInput from "./MediaPickerInput";
import GlassSurface from "../shared/GlassSurface";

const PRESET_DUELS: Array<{
  label: string;
  nameA: string;
  seedsA: AISeedInput[];
  nameB: string;
  seedsB: AISeedInput[];
}> = [
  {
    label: "Sci-Fi × Crime",
    nameA: "Cosmic Sci-Fi",
    seedsA: [
      { id: "157336", media_type: "movie", title: "Interstellar" },
      { id: "438631", media_type: "movie", title: "Dune" },
    ],
    nameB: "Sharp Crime",
    seedsB: [
      { id: "155", media_type: "movie", title: "The Dark Knight" },
      { id: "76331", media_type: "tv", title: "Succession" },
    ],
  },
  {
    label: "Comedy × Mind-Bend",
    nameA: "Feel-Good",
    seedsA: [{ id: "18785", media_type: "movie", title: "The Hangover" }],
    nameB: "Mind Twists",
    seedsB: [{ id: "27205", media_type: "movie", title: "Inception" }],
  },
];

export default function BlendStudio() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const inviteCodeParam = searchParams.get("code") || "";
  const prefillTitleParam = searchParams.get("title") || "";
  const prefillIdParam = searchParams.get("id") || "";
  const prefillTypeParam = searchParams.get("type") === "tv" ? "tv" : "movie";

  const user = useUserStore((s) => s.user);
  const activeProfile = useUserStore((s) => s.activeProfile);
  const profiles = useUserStore((s) => s.profiles);
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});

  const handleSaveBlendWatchlist = async (item: BlendRecommendation) => {
    const cleanId = String(item.id);
    const title = item.title || item.name || "Untitled";
    const mediaType = item.media_type === "tv" ? "tv" : "movie";
    try {
      upsertLocalWatchlistItem(
        {
          id: cleanId,
          media_type: mediaType,
          title,
          poster_path: item.poster_path || null,
          backdrop_path: item.backdrop_path || null,
        },
        activeProfile?.id
      );
      if (activeProfile) {
        await apiFetch("/api/user/favorites", {
          method: "POST",
          headers: { "X-Profile-ID": activeProfile.id },
          body: JSON.stringify({
            media_id: cleanId,
            media_type: mediaType,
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

  const [mode, setMode] = useState<"quick" | "profiles" | "invite">(
    inviteCodeParam ? "invite" : profiles.length >= 2 ? "profiles" : "quick"
  );

  const [nameA, setNameA] = useState("Viewer A");
  const [nameB, setNameB] = useState("Viewer B");
  const [seedsA, setSeedsA] = useState<AISeedInput[]>(() =>
    prefillTitleParam
      ? [{ id: prefillIdParam || undefined, media_type: prefillTypeParam, title: prefillTitleParam }]
      : [{ id: "157336", media_type: "movie", title: "Interstellar" }]
  );
  const [seedsB, setSeedsB] = useState<AISeedInput[]>([
    { id: "27205", media_type: "movie", title: "Inception" },
  ]);

  const [profileAId, setProfileAId] = useState<string>("");
  const [profileBId, setProfileBId] = useState<string>("");

  const [spice, setSpice] = useState<number>(45);
  const [mediaType, setMediaType] = useState<"all" | "movie" | "tv">("all");

  const [inviteCode, setInviteCode] = useState<string>(inviteCodeParam.toUpperCase());
  const [createdInviteUrl, setCreatedInviteUrl] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState<boolean>(false);
  const [pendingSession, setPendingSession] = useState<any>(null);
  const [partnerName, setPartnerName] = useState<string>("");
  const [partnerSeeds, setPartnerSeeds] = useState<AISeedInput[]>([]);

  const [blendResult, setBlendResult] = useState<BlendResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (profiles.length >= 2) {
      if (!profileAId) setProfileAId(profiles[0].id);
      if (!profileBId) setProfileBId(profiles[1].id);
    } else if (activeProfile && !profileAId) {
      setProfileAId(activeProfile.id);
    }
  }, [profiles, activeProfile, profileAId, profileBId]);

  useEffect(() => {
    if (activeProfile?.name && nameA === "Viewer A") {
      setNameA(activeProfile.name);
      setPartnerName(activeProfile.name);
    }
  }, [activeProfile, nameA]);

  useEffect(() => {
    if (!inviteCodeParam) return;
    setMode("invite");
    loadInviteSession(inviteCodeParam);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inviteCodeParam]);

  const loadInviteSession = async (codeToLoad: string) => {
    const clean = codeToLoad.trim().toUpperCase();
    if (!clean) return;
    setIsLoading(true);
    setError(null);
    try {
      const data = await getBlendSession(clean);
      if (data.status === "completed") {
        setBlendResult(data);
        setPendingSession(null);
      } else {
        setPendingSession(data);
        setBlendResult(null);
        const local = getLocalGuestSeeds(3);
        if (local.length > 0 && partnerSeeds.length === 0) {
          setPartnerSeeds(local);
        }
      }
    } catch (err: any) {
      setError(err?.message || "Invite code not found.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleRunDirectBlend = async () => {
    setIsLoading(true);
    setError(null);
    try {
      if (mode === "profiles") {
        if (!profileAId || !profileBId || profileAId === profileBId) {
          setError("Please select two different profiles to blend.");
          setIsLoading(false);
          return;
        }
        const res = await fetchBlend({
          profile_a_id: profileAId,
          profile_b_id: profileBId,
          spice,
          media_type: mediaType,
          limit: 8,
        });
        setBlendResult(res);
      } else {
        if (seedsA.length === 0 || seedsB.length === 0) {
          setError("Add at least 1 favorite movie or show on both sides.");
          setIsLoading(false);
          return;
        }
        const res = await fetchBlend({
          name_a: nameA.trim() || "Viewer A",
          name_b: nameB.trim() || "Viewer B",
          seeds_a: seedsA,
          seeds_b: seedsB,
          spice,
          media_type: mediaType,
          limit: 8,
        });
        setBlendResult(res);
      }
    } catch (err: any) {
      setError(err?.message || "Failed to mix Blend.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleCreateInvite = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const fallbackSeeds = seedsA.length > 0 ? seedsA : getLocalGuestSeeds(4);
      const res = await createBlendInvite({
        profile_id: activeProfile?.id,
        creator_name: activeProfile?.name || nameA,
        seeds: activeProfile ? [] : fallbackSeeds,
        spice,
      });
      const fullUrl =
        typeof window !== "undefined"
          ? `${window.location.origin}${res.share_path}`
          : res.share_path;
      setInviteCode(res.code);
      setCreatedInviteUrl(fullUrl);
    } catch (err: any) {
      setError(err?.message || "Could not create Blend invite.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleJoinInvite = async () => {
    if (!inviteCode.trim()) return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await joinBlendInvite(inviteCode, {
        profile_id: partnerSeeds.length === 0 && activeProfile ? activeProfile.id : undefined,
        partner_name: partnerName.trim() || activeProfile?.name || "Friend B",
        seeds: partnerSeeds,
        spice,
        media_type: mediaType,
      });
      setBlendResult(res);
      setPendingSession(null);
    } catch (err: any) {
      setError(err?.message || "Could not join Blend session.");
    } finally {
      setIsLoading(false);
    }
  };

  const addSeed = (
    setter: React.Dispatch<React.SetStateAction<AISeedInput[]>>,
    item: AISeedInput
  ) => {
    setter((prev) => {
      if (prev.some((p) => p.title.toLowerCase() === item.title.toLowerCase())) return prev;
      return [...prev.slice(0, 4), item];
    });
  };

  const compatScore = blendResult?.compatibility_score || 0;
  const ringRadius = 42;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference - (compatScore / 100) * ringCircumference;

  const handleStartWatchParty = async (item: BlendRecommendation) => {
    const title = item.title || item.name || "Nightcast Blend Screening";
    try {
      const room = await createWatchParty({
        media_id: item.id,
        media_type: item.media_type === "tv" ? "tv" : "movie",
        title,
        poster_path: item.poster_path,
        backdrop_path: item.backdrop_path,
        host_name: activeProfile?.name || nameA || "Host",
        client_id: getPartyClientId(),
        initial_seconds: 0,
      });
      triggerToast(`Watch Party ${room.code} ready!`, "success");
      router.push(`/watch/${room.media_type}/${room.media_id}?party=${encodeURIComponent(room.code)}`);
    } catch {
      triggerToast("Could not create Watch Party room", "error");
    }
  };

  return (
    <div className="space-y-8">
      {/* Mixer Control Console */}
      <GlassSurface interactive={false} className="rounded-3xl p-5 sm:p-7 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: "quick", label: "Quick Title Mix", icon: Blend },
              { id: "profiles", label: "Account Profiles", icon: Users },
              { id: "invite", label: "Friend Invite Code", icon: Link2 },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMode(tab.id as "quick" | "profiles" | "invite")}
                  className={`relative px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                    active ? "text-[#39AEA9]" : "text-[#8FA8AD] hover:text-white"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="blend-mode-pill"
                      transition={{ type: "spring", stiffness: 360, damping: 28 }}
                      className="absolute inset-0 rounded-xl bg-[#39AEA9]/18 border border-[#39AEA9]/50 -z-0"
                    />
                  )}
                  <Icon className="relative z-10 w-3.5 h-3.5" />
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {mode === "quick" && (
            <div className="flex flex-wrap items-center gap-1.5">
              {PRESET_DUELS.map((duel) => (
                <button
                  key={duel.label}
                  type="button"
                  onClick={() => {
                    setNameA(duel.nameA);
                    setSeedsA(duel.seedsA);
                    setNameB(duel.nameB);
                    setSeedsB(duel.seedsB);
                  }}
                  className="px-3 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.09] text-[10px] font-mono text-[#A4C8E1] cursor-pointer transition"
                >
                  {duel.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Mode 1: Quick Title Mix */}
        {mode === "quick" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="p-4 rounded-2xl bg-[#39AEA9]/[0.05] border border-[#39AEA9]/25 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <input
                  type="text"
                  value={nameA}
                  onChange={(e) => setNameA(e.target.value)}
                  aria-label="Person A Name"
                  className="bg-white/[0.04] border border-[#39AEA9]/35 focus:border-[#39AEA9] rounded-lg px-2.5 py-1.5 text-base sm:text-sm font-bold text-[#39AEA9] focus:outline-none w-44 min-h-[36px]"
                />
                <span className="text-[11px] font-mono text-[#9DB4B9]">{seedsA.length}/5 titles</span>
              </div>

              <MediaPickerInput
                placeholder={`Add ${nameA}'s favorite movie or show...`}
                onSelect={(item) => addSeed(setSeedsA, item)}
              />

              <div className="flex flex-wrap gap-1.5">
                {seedsA.map((s) => (
                  <span
                    key={`a-${s.title}`}
                    className="inline-flex items-center gap-1 pl-3 pr-1 py-1 rounded-full bg-[#39AEA9]/20 border border-[#39AEA9]/40 text-xs font-medium text-white"
                  >
                    <span>{s.title}</span>
                    <button
                      type="button"
                      onClick={() => setSeedsA((prev) => prev.filter((x) => x.title !== s.title))}
                      aria-label={`Remove ${s.title}`}
                      className="w-6 h-6 rounded-full flex items-center justify-center text-white/75 hover:text-white hover:bg-white/15 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#A4C8E1]/[0.05] border border-[#A4C8E1]/25 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <input
                  type="text"
                  value={nameB}
                  onChange={(e) => setNameB(e.target.value)}
                  aria-label="Person B Name"
                  className="bg-white/[0.04] border border-[#A4C8E1]/35 focus:border-[#A4C8E1] rounded-lg px-2.5 py-1.5 text-base sm:text-sm font-bold text-[#A4C8E1] focus:outline-none w-44 min-h-[36px]"
                />
                <span className="text-[11px] font-mono text-[#9DB4B9]">{seedsB.length}/5 titles</span>
              </div>

              <MediaPickerInput
                placeholder={`Add ${nameB}'s favorite movie or show...`}
                onSelect={(item) => addSeed(setSeedsB, item)}
              />

              <div className="flex flex-wrap gap-1.5">
                {seedsB.map((s) => (
                  <span
                    key={`b-${s.title}`}
                    className="inline-flex items-center gap-1 pl-3 pr-1 py-1 rounded-full bg-[#A4C8E1]/20 border border-[#A4C8E1]/40 text-xs font-medium text-white"
                  >
                    <span>{s.title}</span>
                    <button
                      type="button"
                      onClick={() => setSeedsB((prev) => prev.filter((x) => x.title !== s.title))}
                      aria-label={`Remove ${s.title}`}
                      className="w-6 h-6 rounded-full flex items-center justify-center text-white/75 hover:text-white hover:bg-white/15 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Mode 2: Account Profiles */}
        {mode === "profiles" && (
          <div className="space-y-4">
            {!user ? (
              <div className="p-6 rounded-2xl bg-white/[0.03] border border-white/[0.08] text-center space-y-2">
                <p className="text-sm font-semibold text-white">Sign in to blend saved Nightcast profiles</p>
                <p className="text-xs text-[#8FA8AD]">
                  Or use Quick Title Mix / Friend Invite Code right away without an account.
                </p>
                <Link
                  href="/login?redirect=%2Fai%2Fblend"
                  className="inline-block mt-2 px-4 py-2 rounded-xl bg-[#39AEA9] text-[#0B131B] text-xs font-bold"
                >
                  Sign In
                </Link>
              </div>
            ) : profiles.length < 2 ? (
              <div className="p-6 rounded-2xl bg-white/[0.03] border border-white/[0.08] text-center space-y-2">
                <p className="text-sm font-semibold text-white">You currently have {profiles.length} profile</p>
                <p className="text-xs text-[#8FA8AD]">
                  Create a second profile in Profile Settings or use a Friend Invite Code to blend with someone else.
                </p>
                <Link
                  href="/profile"
                  className="inline-block mt-2 px-4 py-2 rounded-xl bg-white/[0.08] border border-white/[0.15] text-white text-xs font-semibold"
                >
                  Manage Profiles
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-2xl bg-[#39AEA9]/[0.06] border border-[#39AEA9]/30 space-y-2">
                  <label className="text-xs font-bold text-[#39AEA9] block">First Profile</label>
                  <select
                    value={profileAId}
                    onChange={(e) => setProfileAId(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-[#070D14]/85 border border-white/[0.14] text-sm text-white focus:outline-none focus:border-[#39AEA9]"
                  >
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="p-4 rounded-2xl bg-[#A4C8E1]/[0.06] border border-[#A4C8E1]/30 space-y-2">
                  <label className="text-xs font-bold text-[#A4C8E1] block">Second Profile</label>
                  <select
                    value={profileBId}
                    onChange={(e) => setProfileBId(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-[#070D14]/85 border border-white/[0.14] text-sm text-white focus:outline-none focus:border-[#A4C8E1]"
                  >
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Mode 3: Invite Link / Code */}
        {mode === "invite" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="p-4 rounded-2xl bg-[#39AEA9]/[0.05] border border-[#39AEA9]/25 space-y-3">
              <div className="text-xs font-mono font-bold text-[#39AEA9] uppercase tracking-wider flex items-center gap-1.5">
                <Share2 className="w-3.5 h-3.5" />
                <span>Option A · Create Invite Code</span>
              </div>
              <p className="text-xs text-[#8FA8AD]">
                {activeProfile
                  ? `Uses ${activeProfile.name}'s favorites/history and generates a shareable Blend link.`
                  : "Uses your Quick Mix Side A titles and generates a shareable Blend link."}
              </p>
              <button
                type="button"
                onClick={handleCreateInvite}
                disabled={isLoading}
                className="px-4 py-2.5 rounded-xl bg-[#39AEA9] hover:bg-[#46c2bd] text-[#0B131B] text-xs font-extrabold transition cursor-pointer"
              >
                Generate Blend Invite
              </button>

              {createdInviteUrl && (
                <div className="p-3 rounded-xl bg-[#070D14]/90 border border-[#39AEA9]/40 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#8FA8AD]">Invite Code:</span>
                    <span className="font-mono font-bold text-[#39AEA9]">{inviteCode}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={createdInviteUrl}
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.1] text-[11px] text-[#F0F0F0] font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(createdInviteUrl);
                        setCopiedInvite(true);
                        setTimeout(() => setCopiedInvite(false), 2000);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white/[0.1] hover:bg-white/[0.2] text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      {copiedInvite ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedInvite ? "Copied" : "Copy"}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="p-4 rounded-2xl bg-[#A4C8E1]/[0.05] border border-[#A4C8E1]/25 space-y-3">
              <div className="text-xs font-mono font-bold text-[#A4C8E1] uppercase tracking-wider flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5" />
                <span>Option B · Join a Friend&apos;s Code</span>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  placeholder="Enter code (e.g. NC-7F3A)"
                  className="flex-1 min-h-[44px] px-3 rounded-xl bg-[#070D14]/85 border border-white/[0.14] text-base sm:text-sm font-mono text-white placeholder-[#9DB4B9]/75 focus:outline-none focus:border-[#A4C8E1]"
                />
                <button
                  type="button"
                  onClick={() => loadInviteSession(inviteCode)}
                  disabled={isLoading || !inviteCode.trim()}
                  className="px-4 min-h-[44px] rounded-xl bg-white/[0.1] hover:bg-white/[0.18] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {isLoading ? "Loading..." : "Check Code"}
                </button>
              </div>

              {pendingSession && (
                <div className="p-3.5 rounded-xl bg-[#070D14]/90 border border-[#A4C8E1]/35 space-y-3">
                  <div className="text-xs text-[#F0F0F0]">
                    Blending with <strong className="text-[#39AEA9]">{pendingSession.creator_name}</strong>
                    {pendingSession.creator_seeds?.length ? (
                      <span className="text-[#9DB4B9]">
                        {" "}
                        ({pendingSession.creator_seeds.map((s: any) => s.title).slice(0, 3).join(", ")})
                      </span>
                    ) : null}
                  </div>
                  <input
                    type="text"
                    value={partnerName}
                    onChange={(e) => setPartnerName(e.target.value)}
                    placeholder="Your name"
                    className="w-full min-h-[44px] sm:min-h-[38px] px-3 rounded-lg bg-white/[0.04] border border-white/[0.12] text-base sm:text-sm text-white focus:outline-none"
                  />
                  <MediaPickerInput
                    placeholder="Pick 1-3 titles you love (or leave empty to use your profile)..."
                    onSelect={(item) => addSeed(setPartnerSeeds, item)}
                  />
                  {partnerSeeds.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {partnerSeeds.map((s) => (
                        <span
                          key={`p-${s.title}`}
                          className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-full bg-[#A4C8E1]/20 text-xs text-white"
                        >
                          {s.title}
                          <button
                            type="button"
                            onClick={() => setPartnerSeeds((prev) => prev.filter((x) => x.title !== s.title))}
                            aria-label={`Remove ${s.title}`}
                            className="w-6 h-6 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={handleJoinInvite}
                    disabled={isLoading}
                    className="w-full min-h-[44px] py-2.5 rounded-xl bg-[#A4C8E1] hover:bg-white text-[#0B131B] text-xs font-extrabold cursor-pointer disabled:opacity-50"
                  >
                    {isLoading ? "Revealing Blend..." : "Reveal Our Blend"}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Shared Spice Slider + CTA */}
        {mode !== "invite" && (
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pt-3 border-t border-white/[0.08]">
            <div className="flex flex-wrap items-center gap-6">
              <div className="space-y-2 min-w-[220px]">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white flex items-center gap-1.5">
                    <Flame className="w-3.5 h-3.5 text-[#E5B800]" />
                    Crossover Spice
                  </span>
                  <span className="text-[11px] font-mono text-[#A4C8E1]">
                    {spice < 35 ? "Safe Overlap" : spice > 70 ? "Wild Crossover" : "Balanced"}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={spice}
                  onChange={(e) => setSpice(Number(e.target.value))}
                  aria-label="Blend spice level"
                  className="cinema-range"
                />
              </div>

              <div className="flex items-center gap-1.5">
                {(["all", "movie", "tv"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setMediaType(t)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                      mediaType === t
                        ? "bg-white/15 text-white border border-white/25"
                        : "bg-white/[0.04] text-[#8FA8AD] border border-white/[0.08]"
                    }`}
                  >
                    {t === "all" ? "Both" : t === "movie" ? "Movies" : "TV Series"}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={handleRunDirectBlend}
              disabled={isLoading || (mode === "profiles" && profiles.length < 2)}
              className="h-12 px-7 rounded-2xl bg-white hover:bg-neutral-100 text-[#0B131B] text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-[0_8px_28px_rgba(255,255,255,0.2)] transition cursor-pointer active:scale-95 disabled:opacity-50"
            >
              {isLoading ? (
                <span className="w-4 h-4 border-2 border-[#0B131B]/30 border-t-[#0B131B] rounded-full animate-spin" />
              ) : (
                <Blend className="w-4 h-4" />
              )}
              <span>{isLoading ? "Mixing Tastes..." : "Mix Blend"}</span>
            </button>
          </div>
        )}
      </GlassSurface>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200 flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={mode === "invite" ? () => loadInviteSession(inviteCode) : handleRunDirectBlend}
            className="px-3.5 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 text-xs font-semibold shrink-0 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Blend Output */}
      {blendResult && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-6"
        >
          {/* Dual-Prism Compatibility Card */}
          <GlassSurface
            interactive={false}
            className="rounded-3xl p-6 sm:p-8"
            style={{
              background:
                "linear-gradient(115deg, rgba(57,174,169,0.12) 0%, rgba(7,9,13,0.92) 50%, rgba(245,158,11,0.1) 100%)",
            }}
          >
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
              <div className="md:col-span-4 text-center md:text-left space-y-1.5">
                <span className="px-2.5 py-0.5 rounded-full bg-[#39AEA9]/20 border border-[#39AEA9]/35 text-[#39AEA9] text-[10px] font-mono font-bold uppercase">
                  {blendResult.person_a.name}
                </span>
                <div className="text-2xl font-normal font-serif text-[#FAFAF9]">
                  {blendResult.person_a.vibe}
                </div>
                <p className="text-[11px] text-[#8FA8AD] line-clamp-2">
                  {blendResult.person_a.seeds?.map((s) => s.title).join(" · ")}
                </p>
              </div>

              {/* Animated SVG Compatibility Gauge */}
              <div className="md:col-span-4 flex flex-col items-center text-center space-y-2.5">
                <div className="relative w-28 h-28 flex items-center justify-center">
                  <svg className="w-28 h-28 -rotate-90" viewBox="0 0 100 100">
                    <defs>
                      <linearGradient id="blendRingGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                        <stop offset="0%" stopColor="#39AEA9" />
                        <stop offset="100%" stopColor="#A4C8E1" />
                      </linearGradient>
                    </defs>
                    <circle
                      cx="50"
                      cy="50"
                      r={ringRadius}
                      fill="rgba(7,13,20,0.7)"
                      stroke="rgba(255,255,255,0.1)"
                      strokeWidth="6"
                    />
                    <motion.circle
                      cx="50"
                      cy="50"
                      r={ringRadius}
                      fill="none"
                      stroke="url(#blendRingGrad)"
                      strokeWidth="6"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      initial={{ strokeDashoffset: ringCircumference }}
                      animate={{ strokeDashoffset: ringOffset }}
                      transition={{ duration: 1.0, ease: [0.22, 1, 0.36, 1] }}
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-2xl font-extrabold font-display text-white">
                      {compatScore}%
                    </span>
                    <span className="text-[9px] font-mono uppercase tracking-widest text-[#A4C8E1]">
                      Overlap
                    </span>
                  </div>
                </div>
                <h2 className="text-lg font-extrabold font-display text-white">
                  {blendResult.blend_title}
                </h2>
              </div>

              <div className="md:col-span-4 text-center md:text-right space-y-1.5">
                <span className="px-2.5 py-0.5 rounded-full bg-[#A4C8E1]/20 border border-[#A4C8E1]/35 text-[#A4C8E1] text-[10px] font-mono font-bold uppercase">
                  {blendResult.person_b.name}
                </span>
                <div className="text-base font-bold font-display text-white">
                  {blendResult.person_b.vibe}
                </div>
                <p className="text-[11px] text-[#8FA8AD] line-clamp-2">
                  {blendResult.person_b.seeds?.map((s) => s.title).join(" · ")}
                </p>
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs sm:text-sm text-[#F0F0F0]/90 max-w-2xl">
                {blendResult.summary}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {blendResult.shared_vibes?.map((v) => (
                  <span
                    key={v}
                    className="px-2.5 py-1 rounded-full bg-white/[0.06] border border-white/[0.1] text-[10px] font-mono text-[#A4C8E1]"
                  >
                    {v}
                  </span>
                ))}
                {blendResult.results?.[0] && (
                  <button
                    type="button"
                    onClick={() => handleStartWatchParty(blendResult.results[0])}
                    className="px-3.5 py-1.5 rounded-full bg-[#39AEA9] hover:bg-[#49c5bf] text-[#070D14] text-xs font-bold flex items-center gap-1.5 shadow-[0_0_18px_rgba(57,174,169,0.35)] transition cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5" />
                    Watch Top Match Together
                  </button>
                )}
              </div>
            </div>
          </GlassSurface>

          {/* Blend Playlist Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {blendResult.results.map((item, idx) => {
              const title = item.title || item.name || "Untitled";
              const year = (item.release_date || item.first_air_date || "").slice(0, 4);
              const matchA = item.match_a ?? 88;
              const matchB = item.match_b ?? 86;

              return (
                <motion.div
                  key={`blend-${item.media_type}-${item.id}`}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.28, delay: idx * 0.04 }}
                >
                  <GlassSurface className="h-full rounded-2xl overflow-hidden flex flex-col group">
                    <div className="relative aspect-video bg-[#142230] overflow-hidden z-10">
                      <Image
                        src={ImageService.getBackdrop(item.backdrop_path || item.poster_path, "w780", title)}
                        alt={title}
                        fill
                        sizes="(max-width: 768px) 100vw, 320px"
                        className="object-cover group-hover:scale-105 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#0B131B] via-transparent to-transparent" />
                      {item.ai_vibe_tag && (
                        <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full bg-[#0B131B]/75 backdrop-blur-md border border-white/15 text-[10px] font-mono text-[#A4C8E1]">
                          {item.ai_vibe_tag}
                        </span>
                      )}
                    </div>

                    <div className="p-4 flex-1 flex flex-col justify-between space-y-3 relative z-10">
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-sm font-bold text-white truncate">{title}</h3>
                          {year && <span className="text-[11px] font-mono text-[#8FA8AD]">{year}</span>}
                        </div>

                        {/* Split Taste Compatibility Bars */}
                        <div className="space-y-1.5 pt-0.5">
                          <div className="flex items-center gap-2 text-[11px] font-mono">
                            <span className="text-[#39AEA9] min-w-[78px] max-w-[116px] truncate">{blendResult.person_a.name}</span>
                            <div className="flex-1 h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#39AEA9]"
                                style={{ width: `${matchA}%` }}
                              />
                            </div>
                            <span className="text-white/85 w-8 text-right">{matchA}%</span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px] font-mono">
                            <span className="text-[#A4C8E1] min-w-[78px] max-w-[116px] truncate">{blendResult.person_b.name}</span>
                            <div className="flex-1 h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#A4C8E1]"
                                style={{ width: `${matchB}%` }}
                              />
                            </div>
                            <span className="text-white/85 w-8 text-right">{matchB}%</span>
                          </div>
                        </div>

                        {item.bridge_reason && (
                          <p className="text-xs text-[#8FA8AD] leading-snug line-clamp-2 pt-1">
                            {item.bridge_reason}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        <Link
                          href={`/watch/${item.media_type}/${item.id}`}
                          className="flex-1 py-2 rounded-xl bg-white hover:bg-neutral-200 text-[#0B131B] text-xs font-extrabold flex items-center justify-center gap-1.5 transition"
                        >
                          <Play className="w-3.5 h-3.5 fill-[#0B131B]" />
                          <span>Watch</span>
                        </Link>
                        <button
                          type="button"
                          onClick={() => handleStartWatchParty(item)}
                          title="Start Watch Party Together"
                          aria-label={`Start Watch Party for ${title}`}
                          className="py-2 px-3 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 text-amber-300 text-xs font-bold flex items-center justify-center gap-1 transition cursor-pointer"
                        >
                          <Users className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveBlendWatchlist(item)}
                          aria-label={savedIds[String(item.id)] ? `${title} saved in Watchlist` : `Add ${title} to Watchlist`}
                          title={savedIds[String(item.id)] ? "In Watchlist" : "Add to Watchlist"}
                          className={`py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center transition cursor-pointer ${
                            savedIds[String(item.id)]
                              ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
                              : "bg-white/[0.08] hover:bg-white/[0.15] border-white/[0.12] text-white"
                          }`}
                        >
                          {savedIds[String(item.id)] ? <Check className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
                        </button>
                        <Link
                          href={`/${item.media_type}/${item.id}`}
                          className="py-2 px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.12] text-white text-xs font-semibold flex items-center justify-center"
                          aria-label={`Details for ${title}`}
                        >
                          <Info className="w-3.5 h-3.5" />
                        </Link>
                      </div>
                    </div>
                  </GlassSurface>
                </motion.div>
              );
            })}
          </div>
        </motion.div>
      )}
    </div>
  );
}

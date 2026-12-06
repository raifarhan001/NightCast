"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  Copy,
  Crown,
  LogOut,
  Pause,
  Play,
  RotateCw,
  Send,
  Timer,
  Users,
  X,
} from "lucide-react";
import {
  getWatchParty,
  joinWatchParty,
  leaveWatchParty,
  postPartyChat,
  postPartyReaction,
  syncWatchParty,
  WatchPartyRoom,
} from "../../lib/api";
import { triggerToast } from "../common/ToastNotification";

const REACTION_EMOJIS = ["🔥", "😂", "🤯", "💔", "👏", "🍿"] as const;

export function getPartyClientId(): string {
  if (typeof window === "undefined") return "server-client";
  try {
    let cid = sessionStorage.getItem("nightcast_party_client_id");
    if (!cid) {
      cid = `nc-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
      sessionStorage.setItem("nightcast_party_client_id", cid);
    }
    return cid;
  } catch {
    return `nc-${Date.now()}`;
  }
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function buildPartyWsUrl(roomCode: string): string | null {
  const configuredWs = process.env.NEXT_PUBLIC_WS_URL?.trim();
  if (configuredWs) {
    return `${configuredWs.replace(/\/$/, "")}/api/v1/party/ws/${encodeURIComponent(roomCode)}`;
  }
  const configuredApi = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  if (configuredApi && configuredApi.startsWith("http")) {
    return `${configuredApi.replace(/^http/, "ws").replace(/\/$/, "")}/api/v1/party/ws/${encodeURIComponent(roomCode)}`;
  }
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host === "localhost" || host === "127.0.0.1") {
      return `ws://${host}:8001/api/v1/party/ws/${encodeURIComponent(roomCode)}`;
    }
    return null;
  }
  return `ws://127.0.0.1:8001/api/v1/party/ws/${encodeURIComponent(roomCode)}`;
}

export interface PartyRemoteSyncPayload {
  seconds: number;
  isPlaying: boolean;
  hostName?: string;
  forceSeek?: boolean;
}

export interface PartyLocalCue {
  id: number;
  event: "play" | "pause" | "seek";
  seconds: number;
}

interface WatchPartyPanelProps {
  roomCode: string;
  viewerName: string;
  getCurrentMediaSeconds: () => number;
  currentSeason?: number;
  currentEpisode?: number;
  isTv?: boolean;
  localCue?: PartyLocalCue | null;
  onRemoteSyncState?: (state: PartyRemoteSyncPayload) => void;
  onRemoteEpisodeChange?: (season: number, episode: number) => void;
  onClose?: () => void;
  onLeaveRoom?: () => void;
}

export default function WatchPartyPanel({
  roomCode,
  viewerName,
  getCurrentMediaSeconds,
  currentSeason = 1,
  currentEpisode = 1,
  isTv = false,
  localCue = null,
  onRemoteSyncState,
  onRemoteEpisodeChange,
  onClose,
  onLeaveRoom,
}: WatchPartyPanelProps) {
  const [clientId] = useState<string>(() => getPartyClientId());
  const [room, setRoom] = useState<WatchPartyRoom | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chatInput, setChatInput] = useState("");
  const [copiedLink, setCopiedLink] = useState(false);
  const [displaySeconds, setDisplaySeconds] = useState(0);
  const [countdownText, setCountdownText] = useState<string | null>(null);
  const [floatingReactions, setFloatingReactions] = useState<
    Array<{ id: string; emoji: string; sender: string; x: number }>
  >([]);

  const lastRevisionRef = useRef<number>(0);
  const lastPlaybackSnapshotRef = useRef<{ isPlaying: boolean; timestamp: string }>({
    isPlaying: true,
    timestamp: "",
  });
  const suppressLocalCueUntilRef = useRef<number>(0);
  const seenReactionIdsRef = useRef<Set<string>>(new Set());
  const chatEndRef = useRef<HTMLDivElement>(null);
  const lastEpisodeKeyRef = useRef<string>(`${currentSeason}:${currentEpisode}`);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const wsOpenRef = useRef<boolean>(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [myMemberId, setMyMemberId] = useState<string>("");
  const onRemoteSyncRef = useRef(onRemoteSyncState);
  const onRemoteEpisodeRef = useRef(onRemoteEpisodeChange);
  const isTvRef = useRef(isTv);
  const currentSeasonRef = useRef(currentSeason);
  const currentEpisodeRef = useRef(currentEpisode);
  const countdownTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  onRemoteSyncRef.current = onRemoteSyncState;
  onRemoteEpisodeRef.current = onRemoteEpisodeChange;
  isTvRef.current = isTv;
  currentSeasonRef.current = currentSeason;
  currentEpisodeRef.current = currentEpisode;

  useEffect(() => {
    return () => {
      countdownTimersRef.current.forEach(clearTimeout);
      countdownTimersRef.current = [];
    };
  }, []);

  const effectiveMemberId = room?.viewer_member_id || myMemberId;
  const isHost = useMemo(() => {
    return Boolean(
      room &&
        (room.is_host ||
          (effectiveMemberId && room.host_member_id && effectiveMemberId === room.host_member_id))
    );
  }, [room, effectiveMemberId]);

  const applyRoomUpdate = useCallback((full: WatchPartyRoom, isInitialJoin: boolean) => {
    const prevRev = lastRevisionRef.current;
    const prevSnapshot = lastPlaybackSnapshotRef.current;
    lastRevisionRef.current = full.revision;
    if (full.viewer_member_id) {
      setMyMemberId(full.viewer_member_id);
    }
    setRoom(full);
    setDisplaySeconds(full.estimated_position_seconds || 0);

    const playbackChanged =
      isInitialJoin ||
      full.playback_updated_at !== prevSnapshot.timestamp ||
      full.is_playing !== prevSnapshot.isPlaying;

    if (playbackChanged) {
      lastPlaybackSnapshotRef.current = {
        isPlaying: full.is_playing,
        timestamp: full.playback_updated_at,
      };
    }

    if (isInitialJoin) {
      // Jump newly joined viewer directly to the room's live playback state/timestamp
      if (!full.is_playing || (full.estimated_position_seconds || 0) > 3) {
        suppressLocalCueUntilRef.current = Date.now() + 2500;
        onRemoteSyncRef.current?.({
          seconds: full.estimated_position_seconds || 0,
          isPlaying: full.is_playing,
          hostName: full.host_name,
          forceSeek: true,
        });
      }
      (full.reactions || []).forEach((r) => seenReactionIdsRef.current.add(r.id));
      return;
    }

    if (full.revision > prevRev) {
      if (isTvRef.current && (full.season !== currentSeasonRef.current || full.episode !== currentEpisodeRef.current)) {
        onRemoteEpisodeRef.current?.(full.season, full.episode);
      }
      if (playbackChanged) {
        suppressLocalCueUntilRef.current = Date.now() + 2500;
        onRemoteSyncRef.current?.({
          seconds: full.estimated_position_seconds || 0,
          isPlaying: full.is_playing,
          hostName: full.host_name,
          forceSeek: true,
        });
      }

      const freshReactions = (full.reactions || []).filter(
        (r) => !seenReactionIdsRef.current.has(r.id)
      );
      if (freshReactions.length > 0) {
        freshReactions.forEach((r) => seenReactionIdsRef.current.add(r.id));
        setFloatingReactions((prev) => [
          ...prev.slice(-10),
          ...freshReactions.map((r) => ({
            id: r.id,
            emoji: r.emoji,
            sender: r.sender,
            x: 12 + Math.floor(Math.random() * 72),
          })),
        ]);
      }
    }
  }, []);

  // Instant multi-layer sync: FastAPI WebSocket push + BroadcastChannel (0ms tabs) + adaptive HTTP poll fallback
  useEffect(() => {
    if (!roomCode) return;
    let active = true;
    lastRevisionRef.current = 0;

    if (typeof window !== "undefined" && "BroadcastChannel" in window) {
      const bc = new BroadcastChannel(`nightcast_party_${roomCode}`);
      channelRef.current = bc;
      bc.onmessage = (ev) => {
        if (!active || !ev?.data) return;
        const payload = ev.data as { senderId?: string; room?: WatchPartyRoom };
        if (payload.senderId === clientId || !payload.room) return;
        if (payload.room.revision > lastRevisionRef.current) {
          applyRoomUpdate(payload.room, false);
        }
      };
    }

    const initJoin = async () => {
      try {
        const joined = await joinWatchParty(roomCode, {
          client_id: clientId,
          name: viewerName || "Guest",
        });
        if (!active) return;
        setError(null);
        applyRoomUpdate(joined, true);
      } catch (err: any) {
        if (!active) return;
        setError(err?.message || "Could not join Watch Party room.");
      }
    };

    initJoin();

    // Direct FastAPI WebSocket listener for millisecond playback & chat push across devices
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let reconnectAttempts = 0;

    const connectWebSocket = () => {
      if (!active || typeof window === "undefined" || !("WebSocket" in window)) return;
      const wsUrl = buildPartyWsUrl(roomCode);
      if (!wsUrl) return;
      try {
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          if (!active) {
            ws.close();
            return;
          }
          reconnectAttempts = 0;
          wsOpenRef.current = true;
          setWsConnected(true);
          if (pingTimer) clearInterval(pingTimer);
          pingTimer = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              try {
                ws.send(JSON.stringify({ action: "ping" }));
              } catch {}
            }
          }, 25000);
        };

        ws.onmessage = (event) => {
          if (!active) return;
          try {
            const msg = JSON.parse(event.data);
            if (msg?.type === "room_state" && msg.room) {
              const incoming = msg.room as WatchPartyRoom;
              if (incoming.revision > lastRevisionRef.current) {
                applyRoomUpdate(incoming, lastRevisionRef.current === 0);
              }
            }
          } catch {}
        };

        ws.onerror = () => {
          wsOpenRef.current = false;
          setWsConnected(false);
        };

        ws.onclose = () => {
          wsOpenRef.current = false;
          setWsConnected(false);
          if (pingTimer) {
            clearInterval(pingTimer);
            pingTimer = null;
          }
          if (active && reconnectAttempts < 6) {
            reconnectAttempts += 1;
            const delay = Math.min(8000, 1200 * reconnectAttempts);
            reconnectTimer = setTimeout(connectWebSocket, delay);
          }
        };
      } catch {
        wsOpenRef.current = false;
        setWsConnected(false);
      }
    };

    connectWebSocket();

    // Adaptive presence + clock heartbeat (4.5s when WS live, 1.2s fallback when WS unavailable)
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    const schedulePoll = () => {
      if (!active) return;
      pollTimer = setTimeout(async () => {
        try {
          const res = await getWatchParty(
            roomCode,
            lastRevisionRef.current,
            clientId,
            viewerName || "Guest"
          );
          if (!active) return;

          if ("unchanged" in res && res.unchanged) {
            setDisplaySeconds(res.estimated_position_seconds);
            setRoom((prev) =>
              prev
                ? {
                    ...prev,
                    is_playing: res.is_playing,
                    estimated_position_seconds: res.estimated_position_seconds,
                    participants: res.participants,
                  }
                : prev
            );
          } else {
            applyRoomUpdate(res as WatchPartyRoom, false);
          }
        } catch {
          // Silent retry on transient poll failure
        } finally {
          if (active) schedulePoll();
        }
      }, wsOpenRef.current ? 4500 : 1200);
    };

    schedulePoll();

    return () => {
      active = false;
      wsOpenRef.current = false;
      setWsConnected(false);
      if (pollTimer) clearTimeout(pollTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {}
        wsRef.current = null;
      }
      if (channelRef.current) {
        channelRef.current.close();
        channelRef.current = null;
      }
    };
  }, [roomCode, clientId, viewerName, applyRoomUpdate]);

  const broadcastRoom = useCallback(
    (updated: WatchPartyRoom) => {
      try {
        channelRef.current?.postMessage({ senderId: clientId, room: updated });
      } catch {}
    },
    [clientId]
  );

  // Smooth 1s local clock tick between polls
  useEffect(() => {
    if (!room?.is_playing) return;
    const tick = setInterval(() => {
      setDisplaySeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(tick);
  }, [room?.is_playing]);

  // Clean up popped reactions after 2.4s
  useEffect(() => {
    if (floatingReactions.length === 0) return;
    const timer = setTimeout(() => {
      setFloatingReactions((prev) => prev.slice(1));
    }, 2400);
    return () => clearTimeout(timer);
  }, [floatingReactions]);

  // Auto-scroll chat to newest message
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [room?.messages?.length]);

  // If host changes TV episode locally, broadcast episode change cleanly
  useEffect(() => {
    const key = `${currentSeason}:${currentEpisode}`;
    if (!room || !isHost || lastEpisodeKeyRef.current === key) return;
    lastEpisodeKeyRef.current = key;
    syncWatchParty(roomCode, {
      client_id: clientId,
      sender_name: viewerName || "Host",
      is_playing: true,
      position_seconds: 0,
      season: currentSeason,
      episode: currentEpisode,
      event: "episode",
    })
      .then((updated) => {
        lastRevisionRef.current = updated.revision;
        lastPlaybackSnapshotRef.current = {
          isPlaying: updated.is_playing,
          timestamp: updated.playback_updated_at,
        };
        setRoom(updated);
        broadcastRoom(updated);
      })
      .catch(() => {});
  }, [currentSeason, currentEpisode, room, isHost, roomCode, clientId, viewerName, broadcastRoom]);

  // Auto-broadcast host play/pause/seek cues detected from embed/native player
  const lastCueIdRef = useRef<number>(0);
  useEffect(() => {
    if (!localCue || localCue.id === lastCueIdRef.current || !room || !isHost) return;
    lastCueIdRef.current = localCue.id;
    if (Date.now() < suppressLocalCueUntilRef.current) return;

    const nextPlaying = localCue.event === "pause" ? false : true;
    syncWatchParty(roomCode, {
      client_id: clientId,
      sender_name: viewerName || "Host",
      is_playing: nextPlaying,
      position_seconds: localCue.seconds,
      season: isTv ? currentSeason : 1,
      episode: isTv ? currentEpisode : 1,
      event: localCue.event,
    })
      .then((updated) => {
        lastRevisionRef.current = updated.revision;
        lastPlaybackSnapshotRef.current = {
          isPlaying: updated.is_playing,
          timestamp: updated.playback_updated_at,
        };
        setRoom(updated);
        setDisplaySeconds(updated.estimated_position_seconds || localCue.seconds);
        broadcastRoom(updated);
      })
      .catch(() => {});
  }, [localCue, room, isHost, roomCode, clientId, viewerName, isTv, currentSeason, currentEpisode, broadcastRoom]);

  const handleSyncAction = async (
    event: "play" | "pause" | "seek" | "countdown",
    nextPlaying: boolean
  ) => {
    try {
      const liveSeconds = getCurrentMediaSeconds();
      const targetSeconds =
        event === "seek"
          ? Math.max(0, liveSeconds > 1 ? liveSeconds : displaySeconds)
          : displaySeconds > 1
          ? displaySeconds
          : Math.max(0, liveSeconds);

      const updated = await syncWatchParty(roomCode, {
        client_id: clientId,
        sender_name: viewerName || "Viewer",
        is_playing: nextPlaying,
        position_seconds: targetSeconds,
        season: isTv ? currentSeason : 1,
        episode: isTv ? currentEpisode : 1,
        event,
      });
      lastRevisionRef.current = updated.revision;
      lastPlaybackSnapshotRef.current = {
        isPlaying: updated.is_playing,
        timestamp: updated.playback_updated_at,
      };
      setRoom(updated);
      setDisplaySeconds(updated.estimated_position_seconds || targetSeconds);
      broadcastRoom(updated);

      // Apply to THIS viewer's player too so Host & Guest play/pause/seek at the exact same instant!
      suppressLocalCueUntilRef.current = Date.now() + 2500;
      onRemoteSyncRef.current?.({
        seconds: updated.estimated_position_seconds || targetSeconds,
        isPlaying: updated.is_playing,
        hostName: updated.host_name,
        forceSeek: event !== "pause",
      });

      if (event === "countdown") {
        countdownTimersRef.current.forEach(clearTimeout);
        setCountdownText("3");
        countdownTimersRef.current = [
          setTimeout(() => setCountdownText("2"), 700),
          setTimeout(() => setCountdownText("1"), 1400),
          setTimeout(() => setCountdownText("PLAY!"), 2100),
          setTimeout(() => setCountdownText(null), 3000),
        ];
      }
    } catch {
      triggerToast("Sync update failed", "error");
    }
  };

  const handleMatchRoomTimestamp = () => {
    suppressLocalCueUntilRef.current = Date.now() + 2500;
    onRemoteSyncRef.current?.({
      seconds: displaySeconds,
      isPlaying: room?.is_playing ?? true,
      hostName: room?.host_name,
      forceSeek: true,
    });
    triggerToast(`Synced your player to ${formatClock(displaySeconds)}`, "success");
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = chatInput.trim();
    if (!clean) return;
    setChatInput("");
    try {
      const updated = await postPartyChat(roomCode, {
        client_id: clientId,
        sender: viewerName || "Viewer",
        text: clean,
      });
      lastRevisionRef.current = updated.revision;
      setRoom(updated);
      broadcastRoom(updated);
    } catch {
      triggerToast("Message could not be sent", "error");
    }
  };

  const handleReaction = async (emoji: (typeof REACTION_EMOJIS)[number]) => {
    try {
      const updated = await postPartyReaction(roomCode, {
        client_id: clientId,
        sender: viewerName || "Viewer",
        emoji,
      });
      lastRevisionRef.current = updated.revision;
      setRoom(updated);
      broadcastRoom(updated);
      setFloatingReactions((prev) => [
        ...prev.slice(-10),
        {
          id: `local-${Date.now()}`,
          emoji,
          sender: viewerName || "You",
          x: 15 + Math.floor(Math.random() * 70),
        },
      ]);
    } catch {}
  };

  const copyInviteUrl = async () => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}/party/${roomCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      triggerToast("Watch Party link copied!", "success");
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      triggerToast(`Room Code: ${roomCode}`, "info");
    }
  };

  const handleLeave = async () => {
    try {
      await leaveWatchParty(roomCode, { client_id: clientId, name: viewerName });
    } catch {}
    onLeaveRoom?.();
  };

  const liveMediaSeconds = getCurrentMediaSeconds();
  const driftSeconds = Math.abs(Math.round(liveMediaSeconds - displaySeconds));
  const isOutOfSync = room && displaySeconds > 2 && driftSeconds > 5;

  return (
    <>
      {/* Floating 120fps Screen Reactions Overlay */}
      <div className="pointer-events-none fixed inset-x-0 bottom-24 h-64 z-[60] overflow-hidden max-w-4xl mx-auto">
        <AnimatePresence>
          {floatingReactions.map((r) => (
            <motion.div
              key={r.id}
              initial={{ opacity: 0, y: 40, scale: 0.6 }}
              animate={{ opacity: [0, 1, 1, 0], y: -180, scale: [0.6, 1.25, 1] }}
              exit={{ opacity: 0 }}
              transition={{ duration: 2.1, ease: [0.22, 1, 0.36, 1] }}
              style={{ left: `${r.x}%` }}
              className="absolute bottom-0 flex flex-col items-center gap-0.5 select-none"
            >
              <span className="text-3xl drop-shadow-[0_4px_12px_rgba(0,0,0,0.85)]">{r.emoji}</span>
              <span className="px-2 py-0.5 rounded-full bg-black/70 text-[9px] font-mono text-white/85 border border-white/10">
                {r.sender}
              </span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* Sync 3-2-1 Countdown Toast */}
      <AnimatePresence>
        {countdownText && (
          <motion.div
            initial={{ opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.2 }}
            className="pointer-events-none fixed inset-0 z-[70] flex items-center justify-center"
          >
            <div className="px-10 py-6 rounded-3xl bg-[#07090D]/90 border border-amber-400/50 backdrop-blur-2xl shadow-[0_24px_80px_rgba(0,0,0,0.95)] text-center">
              <div className="text-[10px] font-mono uppercase tracking-[0.25em] text-amber-300 mb-1">
                Sync Countdown
              </div>
              <div className="font-serif text-6xl sm:text-7xl text-white">{countdownText}</div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Obsidian Glass Watch Party Card */}
      <aside className="rounded-3xl bg-[#0B0F16]/95 backdrop-blur-xl border border-white/[0.12] shadow-[0_20px_50px_rgba(0,0,0,0.85)] flex flex-col overflow-hidden">
        {/* Header Bar */}
        <div className="p-4 border-b border-white/[0.08] flex items-center justify-between gap-2 bg-gradient-to-r from-[#39AEA9]/10 via-transparent to-amber-400/10">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              <span className="text-xs font-mono font-bold uppercase tracking-wider text-white">
                Watch Party
              </span>
              <span className="px-2 py-0.5 rounded-full bg-white/[0.08] border border-white/[0.12] text-[10px] font-mono text-amber-300">
                {roomCode}
              </span>
              {wsConnected && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-[10px] font-mono text-emerald-300 tracking-wide">
                  Live
                </span>
              )}
            </div>
            <p className="text-[11px] text-neutral-400 truncate mt-0.5">
              {room ? `${room.participants.length} watching · Host: ${room.host_name}` : "Connecting room..."}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={copyInviteUrl}
              className="px-3 min-h-[40px] sm:min-h-[32px] rounded-xl bg-amber-400 hover:bg-amber-300 text-[#07090D] font-bold text-xs inline-flex items-center gap-1.5 transition cursor-pointer active:scale-95"
              title="Copy Watch Party Invite Link"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedLink ? "Copied" : "Invite"}</span>
            </button>
            {confirmLeave ? (
              <div className="flex items-center gap-1 bg-rose-500/15 border border-rose-400/35 rounded-xl px-1.5 py-1">
                <button
                  type="button"
                  onClick={handleLeave}
                  className="px-2 py-1 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-[11px] font-bold cursor-pointer"
                >
                  Leave
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmLeave(false)}
                  className="px-2 py-1 rounded-lg text-neutral-300 hover:text-white text-[11px] cursor-pointer"
                >
                  Stay
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmLeave(true)}
                className="w-10 h-10 sm:w-8 sm:h-8 rounded-xl bg-white/[0.06] hover:bg-rose-500/20 border border-white/[0.1] text-neutral-300 hover:text-rose-300 flex items-center justify-center transition cursor-pointer"
                title="Leave Watch Party"
                aria-label="Leave Watch Party"
              >
                <LogOut className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              </button>
            )}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="w-10 h-10 sm:w-8 sm:h-8 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.1] text-neutral-300 hover:text-white flex items-center justify-center transition cursor-pointer"
                title="Minimize Panel"
                aria-label="Minimize Watch Party Panel"
              >
                <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              </button>
            )}
          </div>
        </div>

        {error ? (
          <div className="p-6 text-center text-xs text-rose-300 space-y-2">
            <p>{error}</p>
            <button
              type="button"
              onClick={handleLeave}
              className="px-4 py-1.5 rounded-full bg-white/10 text-white font-semibold cursor-pointer"
            >
              Exit Room
            </button>
          </div>
        ) : (
          <>
            {/* Playback Sync Bar */}
            <div className="p-3.5 border-b border-white/[0.08] bg-[#07090D]/70 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase ${
                      room?.is_playing
                        ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                        : "bg-amber-400/15 text-amber-300 border border-amber-400/30"
                    }`}
                  >
                    {room?.is_playing ? "Live Playing" : "Paused"}
                  </span>
                  <span className="text-sm font-mono font-bold text-white">
                    {formatClock(displaySeconds)}
                  </span>
                  {isOutOfSync ? (
                    <button
                      type="button"
                      onClick={handleMatchRoomTimestamp}
                      className="px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300 text-[10px] font-mono cursor-pointer hover:bg-amber-400/30"
                    >
                      Jump to Room
                    </button>
                  ) : (
                    <span className="text-[10px] font-mono text-emerald-400/90">In Sync</span>
                  )}
                </div>

                {isHost && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-mono text-amber-300">
                    <Crown className="w-3 h-3" />
                    Host
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSyncAction(room?.is_playing ? "pause" : "play", !room?.is_playing)}
                  className="px-3 min-h-[40px] sm:min-h-[34px] rounded-xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.1] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition"
                >
                  {room?.is_playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-white" />}
                  <span>{room?.is_playing ? "Pause All" : "Play All"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSyncAction("seek", room?.is_playing ?? true)}
                  className="px-3 min-h-[40px] sm:min-h-[34px] rounded-xl bg-[#39AEA9]/15 hover:bg-[#39AEA9]/25 border border-[#39AEA9]/35 text-[#39AEA9] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition"
                  title="Broadcast your current player timestamp to everyone"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>Sync Room to Me</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSyncAction("countdown", true)}
                  className="px-3 min-h-[40px] sm:min-h-[34px] rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 text-amber-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition"
                  title="Sync both players with a 3-2-1 Play Together countdown"
                >
                  <Timer className="w-3.5 h-3.5" />
                  <span>3-2-1 Countdown</span>
                </button>
              </div>
            </div>

            {/* Active Viewers Strip */}
            {room && room.participants.length > 0 && (
              <div className="px-3.5 py-2 border-b border-white/[0.06] flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                <Users className="w-3.5 h-3.5 text-[#39AEA9] shrink-0" />
                {room.participants.map((p, idx) => (
                  <span
                    key={`${p.member_id || p.name}-${idx}`}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-medium whitespace-nowrap border ${
                      p.is_host
                        ? "bg-amber-400/15 border-amber-400/30 text-amber-300"
                        : "bg-white/[0.05] border-white/[0.08] text-neutral-300"
                    }`}
                  >
                    {p.name}
                    {effectiveMemberId && p.member_id === effectiveMemberId ? " (You)" : ""}
                  </span>
                ))}
              </div>
            )}

            {/* Live Chat Stream */}
            <div className="flex-1 min-h-[220px] max-h-[320px] overflow-y-auto p-3.5 space-y-2.5 overscroll-contain">
              {(room?.messages || []).map((msg) =>
                msg.kind === "system" ? (
                  <div
                    key={msg.id}
                    className="text-center text-[10px] font-mono text-neutral-400 py-1 px-2 rounded-lg bg-white/[0.03]"
                  >
                    {msg.text}
                  </div>
                ) : (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      effectiveMemberId && msg.member_id === effectiveMemberId ? "items-end" : "items-start"
                    }`}
                  >
                    <span className="text-[10px] font-mono text-neutral-500 px-1 mb-0.5">
                      {msg.sender}
                    </span>
                    <div
                      className={`max-w-[85%] px-3 py-1.5 rounded-2xl text-xs leading-relaxed ${
                        effectiveMemberId && msg.member_id === effectiveMemberId
                          ? "bg-[#39AEA9]/20 border border-[#39AEA9]/35 text-white"
                          : "bg-white/[0.06] border border-white/[0.09] text-neutral-200"
                      }`}
                    >
                      {msg.text}
                    </div>
                  </div>
                )
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Reaction Bar */}
            <div className="px-3.5 py-2 border-t border-white/[0.06] flex items-center justify-between gap-1 bg-[#07090D]/50">
              {REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => handleReaction(emoji)}
                  className="flex-1 py-1 rounded-xl hover:bg-white/[0.08] text-base transition active:scale-125 cursor-pointer"
                  aria-label={`React ${emoji}`}
                >
                  {emoji}
                </button>
              ))}
            </div>

            {/* Chat Input */}
            <form onSubmit={handleSendChat} className="p-3 border-t border-white/[0.08] flex items-center gap-2">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                maxLength={400}
                placeholder="Say something to the room..."
                className="flex-1 min-h-[44px] sm:min-h-[38px] px-3 rounded-xl bg-[#07090D]/90 border border-white/[0.12] focus:border-[#39AEA9] text-base sm:text-sm text-white placeholder-neutral-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!chatInput.trim()}
                aria-label="Send chat message"
                className="w-11 h-11 sm:w-9 sm:h-9 rounded-xl bg-[#39AEA9] hover:bg-[#48c4bf] disabled:bg-white/[0.08] disabled:text-[#9DB4B9] text-[#070D14] flex items-center justify-center transition cursor-pointer disabled:cursor-not-allowed active:scale-95 shrink-0"
              >
                <Send className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              </button>
            </form>
          </>
        )}
      </aside>
    </>
  );
}

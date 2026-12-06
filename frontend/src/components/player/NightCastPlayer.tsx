"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import type Hls from "hls.js";
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Volume1,
  Maximize,
  Minimize,
  Settings,
  RotateCcw,
  Check,
  Languages,
  Gauge,
  Sliders,
  AlertTriangle
} from "lucide-react";

export interface AudioTrackData {
  id: string | number;
  language?: string;
  label: string;
  default?: boolean;
}

export interface SubtitleTrackData {
  language: string;
  url: string;
}

export interface PlaybackData {
  content_id?: string;
  type?: string;
  manifest_url?: string;
  audio_tracks?: AudioTrackData[];
  subtitles?: SubtitleTrackData[];
}

interface PlayerProps {
  streamUrl?: string;
  isHls?: boolean;
  playbackData?: PlaybackData;
  poster?: string;
  onProgress?: (currentTime: number, duration: number) => void;
  onEnded?: () => void;
  startAt?: number;
  onError?: () => void;
  onSwitchServer?: () => void;
  partySync?: {
    seq: number;
    isPlaying: boolean;
    seconds: number;
    forceSeek?: boolean;
  } | null;
}

/* Custom 10s Rewind Icon with centered "10" */
function Rewind10Icon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M3.5 10 A 8.5 8.5 0 1 1 12 20.5 A 8.5 8.5 0 0 1 4.5 15" />
      <polyline points="1.5 8.5 3.8 11.5 6.8 8.5" />
      <text
        x="12"
        y="14.5"
        fontSize="7.5"
        fontWeight="800"
        fontFamily="system-ui, -apple-system, sans-serif"
        fill="currentColor"
        stroke="none"
        textAnchor="middle"
      >
        10
      </text>
    </svg>
  );
}

/* Custom 10s Forward Icon with centered "10" */
function Forward10Icon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M20.5 10 A 8.5 8.5 0 1 0 12 20.5 A 8.5 8.5 0 0 0 19.5 15" />
      <polyline points="22.5 8.5 20.2 11.5 17.2 8.5" />
      <text
        x="12"
        y="14.5"
        fontSize="7.5"
        fontWeight="800"
        fontFamily="system-ui, -apple-system, sans-serif"
        fill="currentColor"
        stroke="none"
        textAnchor="middle"
      >
        10
      </text>
    </svg>
  );
}

/* Custom Picture-in-Picture Icon */
function PipIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <rect x="2" y="4" width="20" height="16" rx="3" />
      <rect x="12" y="11" width="7.5" height="6" rx="1.5" fill="currentColor" fillOpacity="0.3" />
    </svg>
  );
}

function formatPlayerTime(seconds: number): string {
  if (!isFinite(seconds) || isNaN(seconds) || seconds < 0) return "00:00";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) {
    return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  }
  return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

const NightCastPlayer = React.memo(function NightCastPlayer({
  streamUrl,
  isHls = true,
  playbackData,
  poster,
  onProgress,
  onEnded,
  startAt = 0,
  onError,
  onSwitchServer,
  partySync = null,
}: PlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const seekBarRef = useRef<HTMLDivElement>(null);
  const volumeBarRef = useRef<HTMLDivElement>(null);
  const controlsTimerRef = useRef<NodeJS.Timeout | null>(null);
  const clickTimerRef = useRef<NodeJS.Timeout | null>(null);
  const lastUiSecondRef = useRef<number>(-1);

  useEffect(() => {
    return () => {
      if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
      if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
    };
  }, []);

  const initialStartAtRef = useRef<number>(startAt);
  const onErrorRef = useRef(onError);
  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const onProgressRef = useRef(onProgress);
  useEffect(() => {
    onProgressRef.current = onProgress;
  }, [onProgress]);

  const rawUrl = playbackData?.manifest_url || streamUrl || "";
  const isEmbedUrl =
    rawUrl.includes("embed") ||
    rawUrl.includes("iframe") ||
    rawUrl.includes("vidprime") ||
    rawUrl.includes("vidsrc") ||
    rawUrl.includes("autoembed") ||
    rawUrl.includes("vidbolt") ||
    rawUrl.includes("vidlink") ||
    rawUrl.includes("vidking") ||
    rawUrl.includes("screenscape");

  const isEffectiveHls = (playbackData?.type === "hls" || isHls) && !isEmbedUrl && (rawUrl.includes(".m3u8") || rawUrl.includes(".mp4"));

  // Core Playback States
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retrySeed, setRetrySeed] = useState(0);
  const [showControls, setShowControls] = useState(true);

  // Scrubber & Seeking States
  const [isDraggingSeek, setIsDraggingSeek] = useState(false);
  const [seekHoverTime, setSeekHoverTime] = useState<number | null>(null);
  const [seekHoverPos, setSeekHoverPos] = useState<number>(0);

  // Settings & Menu States
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<"main" | "quality" | "speed" | "audio">("main");
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [qualityLevels, setQualityLevels] = useState<Array<{ id: number; label: string; height?: number }>>([]);
  const [currentQualityId, setCurrentQualityId] = useState<number>(-1); // -1 is Auto
  const [currentQualityLabel, setCurrentQualityLabel] = useState<string>("Auto");

  // Audio Tracks (populated dynamically from HLS manifest when available)
  const [audioTracks, setAudioTracks] = useState<AudioTrackData[]>(() => playbackData?.audio_tracks || []);
  const [currentAudio, setCurrentAudio] = useState<number | string>("en");

  // Reset & show controls on activity
  const handleUserActivity = useCallback(() => {
    setShowControls(true);
    if (controlsTimerRef.current) {
      clearTimeout(controlsTimerRef.current);
    }
    controlsTimerRef.current = setTimeout(() => {
      if (isPlaying && !isSettingsOpen) {
        setShowControls(false);
      }
    }, 3500);
  }, [isPlaying, isSettingsOpen]);

  // Zero-reload native Watch Party micro-sync for HLS streams
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !partySync || !isEffectiveHls) return;
    const drift = Math.abs((video.currentTime || 0) - (partySync.seconds || 0));
    if (partySync.forceSeek || drift > 2.2) {
      try {
        video.currentTime = Math.max(0, partySync.seconds || 0);
      } catch {}
    }
    if (partySync.isPlaying) {
      if (video.paused) video.play().catch(() => {});
    } else if (!video.paused) {
      video.pause();
    }
  }, [partySync, isEffectiveHls]);

  // HLS / Video Stream Initializer (lazy-loads hls.js only when streaming .m3u8)
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !rawUrl || !isEffectiveHls) return;

    let hls: Hls | null = null;
    let cancelled = false;
    let onLoadedMetadata: (() => void) | null = null;
    let onVideoError: (() => void) | null = null;

    setIsLoading(true);
    setErrorMsg(null);
    setQualityLevels([]);

    if (rawUrl.includes(".m3u8")) {
      import("hls.js")
        .then(({ default: HlsClass }) => {
          if (cancelled || !videoRef.current) return;
          if (!HlsClass.isSupported()) {
            // Native HLS (Safari / iOS)
            video.src = rawUrl;
            onLoadedMetadata = () => {
              setIsLoading(false);
              const seekTime = initialStartAtRef.current;
              if (seekTime > 0) {
                video.currentTime = seekTime;
                initialStartAtRef.current = 0;
              }
              setCurrentQualityLabel("Auto");
            };
            onVideoError = () => {
              setErrorMsg("Failed to load video stream.");
              onErrorRef.current?.();
            };
            video.addEventListener("loadedmetadata", onLoadedMetadata);
            video.addEventListener("error", onVideoError);
            return;
          }

          hls = new HlsClass({
            debug: false,
            enableWorker: true,
            lowLatencyMode: true,
            backBufferLength: 60,
          });

          hls.loadSource(rawUrl);
          hls.attachMedia(video);

          hls.on(HlsClass.Events.MANIFEST_PARSED, (_, data) => {
            setIsLoading(false);
            const seekTime = initialStartAtRef.current;
            if (seekTime > 0) {
              video.currentTime = seekTime;
              initialStartAtRef.current = 0;
            }

            if (data.levels && data.levels.length > 0) {
              const parsed = data.levels.map((lvl, idx) => ({
                id: idx,
                label: lvl.height ? `${lvl.height}p` : `Level ${idx + 1}`,
                height: lvl.height,
              }));
              setQualityLevels(parsed);
              const autoHeight = data.levels[0]?.height;
              setCurrentQualityLabel(autoHeight ? `${autoHeight}p` : "Auto");
            }

            if (hls && hls.audioTracks && hls.audioTracks.length > 0) {
              const parsedTracks: AudioTrackData[] = hls.audioTracks.map((t: any, idx: number) => ({
                id: idx,
                language: t.lang || "en",
                label: t.name || (t.lang ? t.lang.toUpperCase() : `Audio ${idx + 1}`),
              }));
              setAudioTracks(parsedTracks);
              setCurrentAudio(hls.audioTrack);
            }

            video.play().then(() => {
              setIsPlaying(true);
            }).catch(() => {
              setIsPlaying(false);
            });
          });

          hls.on(HlsClass.Events.LEVEL_SWITCHED, (_, data) => {
            if (hls && hls.levels && hls.levels[data.level]) {
              const lvl = hls.levels[data.level];
              setCurrentQualityLabel(lvl.height ? `${lvl.height}p` : "Auto");
            }
          });

          hls.on(HlsClass.Events.AUDIO_TRACK_SWITCHED, (_, data) => {
            setCurrentAudio(data.id);
          });

          hls.on(HlsClass.Events.ERROR, (_, data) => {
            if (data.fatal) {
              switch (data.type) {
                case HlsClass.ErrorTypes.NETWORK_ERROR:
                  hls?.startLoad();
                  break;
                case HlsClass.ErrorTypes.MEDIA_ERROR:
                  hls?.recoverMediaError();
                  break;
                default:
                  setErrorMsg("Playback error. Server source is currently unavailable.");
                  onErrorRef.current?.();
                  hls?.destroy();
                  break;
              }
            }
          });

          hlsRef.current = hls;
        })
        .catch(() => {
          if (!cancelled) {
            setErrorMsg("Failed to initialize video engine.");
            onErrorRef.current?.();
          }
        });
    } else {
      // Direct MP4 or Apple Safari native HLS
      video.src = rawUrl;
      onLoadedMetadata = () => {
        setIsLoading(false);
        const seekTime = initialStartAtRef.current;
        if (seekTime > 0) {
          video.currentTime = seekTime;
          initialStartAtRef.current = 0;
        }
        setCurrentQualityLabel("HD");
      };
      onVideoError = () => {
        setErrorMsg("Failed to load video stream.");
        onErrorRef.current?.();
      };
      video.addEventListener("loadedmetadata", onLoadedMetadata);
      video.addEventListener("error", onVideoError);
    }

    return () => {
      cancelled = true;
      if (onLoadedMetadata) video.removeEventListener("loadedmetadata", onLoadedMetadata);
      if (onVideoError) video.removeEventListener("error", onVideoError);
      if (hls) {
        hls.destroy();
        hlsRef.current = null;
      }
    };
  }, [rawUrl, isEffectiveHls, retrySeed]);

  // Video Native Event Handlers
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isEffectiveHls) return;

    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onWaiting = () => setIsLoading(true);
    const onCanPlay = () => setIsLoading(false);
    const onTimeUpdate = () => {
      if (!isDraggingSeek) {
        const floored = Math.floor(video.currentTime);
        if (floored !== lastUiSecondRef.current) {
          lastUiSecondRef.current = floored;
          setCurrentTime(video.currentTime);
        }
      }
      if (video.buffered.length > 0) {
        const nextBuf = video.buffered.end(video.buffered.length - 1);
        setBuffered((prev) => (Math.abs(nextBuf - prev) >= 1 ? nextBuf : prev));
      }
    };
    const onDurationChange = () => setDuration(video.duration || 0);
    const handleEnded = () => {
      setIsPlaying(false);
      onEnded?.();
    };

    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("waiting", onWaiting);
    video.addEventListener("canplay", onCanPlay);
    video.addEventListener("timeupdate", onTimeUpdate);
    video.addEventListener("durationchange", onDurationChange);
    video.addEventListener("ended", handleEnded);

    return () => {
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("canplay", onCanPlay);
      video.removeEventListener("timeupdate", onTimeUpdate);
      video.removeEventListener("durationchange", onDurationChange);
      video.removeEventListener("ended", handleEnded);
    };
  }, [isDraggingSeek, onEnded, isEffectiveHls]);

  // Periodic Progress Reporting for Continue Watching
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isEffectiveHls) return;

    const interval = setInterval(() => {
      if (!video.paused && video.duration > 0) {
        onProgressRef.current?.(video.currentTime, video.duration);
      }
    }, 5000);

    return () => clearInterval(interval);
  }, [isEffectiveHls]);

  // Fullscreen Detection
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  // Controls Actions
  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(console.error);
    } else {
      video.pause();
    }
    handleUserActivity();
  }, [handleUserActivity]);

  const handleSkip = useCallback((seconds: number) => {
    const video = videoRef.current;
    if (!video) return;
    const target = Math.max(0, Math.min(video.duration || 0, video.currentTime + seconds));
    video.currentTime = target;
    setCurrentTime(target);
    handleUserActivity();
  }, [handleUserActivity]);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (isMuted) {
      video.muted = false;
      setIsMuted(false);
      video.volume = volume > 0 ? volume : 1;
    } else {
      video.muted = true;
      setIsMuted(true);
    }
    handleUserActivity();
  }, [isMuted, volume, handleUserActivity]);

  const handleVolumeChange = useCallback((newVol: number) => {
    const video = videoRef.current;
    if (!video) return;
    const clamped = Math.max(0, Math.min(1, newVol));
    video.volume = clamped;
    setVolume(clamped);
    const mutedState = clamped === 0;
    video.muted = mutedState;
    setIsMuted(mutedState);
    handleUserActivity();
  }, [handleUserActivity]);

  const toggleFullscreen = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      container.requestFullscreen().catch(() => {});
    }
    handleUserActivity();
  }, [handleUserActivity]);

  const togglePip = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled) {
        await video.requestPictureInPicture();
      }
    } catch (e) {
      console.warn("PiP not supported or rejected", e);
    }
    handleUserActivity();
  }, [handleUserActivity]);

  const handleSeekFromEvent = useCallback((clientX: number) => {
    const bar = seekBarRef.current;
    const video = videoRef.current;
    if (!bar || !video || !duration) return;
    const rect = bar.getBoundingClientRect();
    const pos = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const newTime = pos * duration;
    video.currentTime = newTime;
    setCurrentTime(newTime);
  }, [duration]);

  const handleSeekMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    setIsDraggingSeek(true);
    handleSeekFromEvent(e.clientX);

    const onMouseMove = (moveEvt: MouseEvent) => {
      handleSeekFromEvent(moveEvt.clientX);
    };

    const onMouseUp = () => {
      setIsDraggingSeek(false);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }, [handleSeekFromEvent]);

  const handleSeekTouchStart = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!e.touches[0]) return;
    setIsDraggingSeek(true);
    handleSeekFromEvent(e.touches[0].clientX);

    const onTouchMove = (moveEvt: TouchEvent) => {
      if (moveEvt.touches[0]) {
        handleSeekFromEvent(moveEvt.touches[0].clientX);
      }
    };

    const onTouchEnd = () => {
      setIsDraggingSeek(false);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
    };

    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onTouchEnd);
    window.addEventListener("touchcancel", onTouchEnd);
  }, [handleSeekFromEvent]);

  const handleSeekMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const bar = seekBarRef.current;
    if (!bar || !duration) return;
    const rect = bar.getBoundingClientRect();
    const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setSeekHoverTime(pos * duration);
    setSeekHoverPos(e.clientX - rect.left);
  }, [duration]);

  const handleSeekMouseLeave = useCallback(() => {
    setSeekHoverTime(null);
  }, []);

  const handleSpeedChange = useCallback((speed: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = speed;
    setPlaybackSpeed(speed);
    setIsSettingsOpen(false);
  }, []);

  const handleQualityChange = useCallback((levelId: number, label: string) => {
    if (hlsRef.current) {
      hlsRef.current.currentLevel = levelId;
    }
    setCurrentQualityId(levelId);
    setCurrentQualityLabel(label);
    setIsSettingsOpen(false);
  }, []);

  const handleAudioTrackChange = useCallback((trackId: number | string) => {
    if (hlsRef.current && typeof trackId === "number") {
      hlsRef.current.audioTrack = trackId;
    }
    setCurrentAudio(trackId);
    setIsSettingsOpen(false);
  }, []);

  // Keyboard & Remote Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      if (
        activeEl &&
        (activeEl.tagName === "INPUT" ||
          activeEl.tagName === "TEXTAREA" ||
          activeEl.getAttribute("contenteditable") === "true")
      ) {
        return;
      }

      // If a button or link is focused (e.g. user navigating player control buttons with TV remote D-Pad),
      // let spatial navigation move focus instead of seeking
      const isControlFocused = activeEl && activeEl !== document.body && (
        activeEl.tagName === "BUTTON" ||
        activeEl.tagName === "A" ||
        activeEl.getAttribute("role") === "button"
      );

      switch (e.key.toLowerCase()) {
        case " ":
        case "k":
          e.preventDefault();
          togglePlay();
          break;
        case "arrowleft":
          if (isControlFocused) return;
          e.preventDefault();
          handleSkip(-10);
          break;
        case "j":
          e.preventDefault();
          handleSkip(-10);
          break;
        case "arrowright":
          if (isControlFocused) return;
          e.preventDefault();
          handleSkip(10);
          break;
        case "l":
          e.preventDefault();
          handleSkip(10);
          break;
        case "arrowup":
          if (isControlFocused) return;
          e.preventDefault();
          handleVolumeChange(volume + 0.1);
          break;
        case "arrowdown":
          if (isControlFocused) return;
          e.preventDefault();
          handleVolumeChange(volume - 0.1);
          break;
        case "m":
          e.preventDefault();
          toggleMute();
          break;
        case "f":
          e.preventDefault();
          toggleFullscreen();
          break;
        case "p":
          e.preventDefault();
          togglePip();
          break;
        case "escape":
          if (isSettingsOpen) {
            e.stopPropagation();
            setIsSettingsOpen(false);
          }
          break;
      }
    };

    const handleTvBack = (e: Event) => {
      if (isSettingsOpen) {
        setIsSettingsOpen(false);
        e.preventDefault();
      } else if (isFullscreen) {
        toggleFullscreen();
        e.preventDefault();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("nightcast:tv-back", handleTvBack);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("nightcast:tv-back", handleTvBack);
    };
  }, [togglePlay, handleSkip, handleVolumeChange, volume, toggleMute, toggleFullscreen, togglePip, isSettingsOpen, isFullscreen]);

  // Calculate percentages
  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;
  const bufferPercent = duration > 0 ? (buffered / duration) * 100 : 0;

  // Fallback for third-party iframe embeds
  if (!isEffectiveHls && rawUrl) {
    const isSandboxSafeEmbed = rawUrl.includes("vidprime.top");
    return (
      <div className="relative w-full h-full aspect-video bg-[#0A0F11] rounded-2xl overflow-hidden shadow-2xl border border-white/10">
        <iframe
          src={rawUrl}
          className="w-full h-full border-0"
          allowFullScreen
          scrolling="no"
          title="NightCast Media Player"
          referrerPolicy="no-referrer"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
          sandbox={
            isSandboxSafeEmbed
              ? "allow-scripts allow-same-origin allow-forms allow-presentation"
              : undefined
          }
        />
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      onMouseMove={handleUserActivity}
      onMouseLeave={() => {
        if (isPlaying && !isSettingsOpen) setShowControls(false);
      }}
      className="relative w-full h-full aspect-video bg-black rounded-2xl overflow-hidden select-none group cursor-pointer shadow-[0_25px_60px_rgba(0,0,0,0.9)]"
      onClick={(e) => {
        // Prevent click if clicking controls or menus
        if ((e.target as HTMLElement).closest("[data-player-ui]")) return;
        togglePlay();
      }}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest("[data-player-ui]")) return;
        toggleFullscreen();
      }}
    >
      {/* HTML5 Video Element */}
      <video
        ref={videoRef}
        className="w-full h-full object-contain bg-black"
        playsInline
        poster={poster}
        preload="auto"
      />

      {/* Buffering Spinner */}
      {isLoading && !errorMsg && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/50 backdrop-blur-[2px] z-20 pointer-events-none">
          <div className="flex flex-col items-center gap-3">
            <div className="w-14 h-14 rounded-full border-[3px] border-[#39AEA9]/20 border-t-[#39AEA9] animate-spin shadow-[0_0_20px_rgba(57,174,169,0.5)]" />
            <span className="text-white/80 font-mono text-xs tracking-wider uppercase">Loading Stream...</span>
          </div>
        </div>
      )}

      {/* Fatal Error State */}
      {errorMsg && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/90 z-30 p-6" role="alert">
          <div className="flex flex-col items-center gap-3 max-w-md text-center">
            <div className="w-12 h-12 rounded-full bg-rose-500/15 border border-rose-500/35 flex items-center justify-center">
              <AlertTriangle className="w-6 h-6 text-rose-400" />
            </div>
            <p className="text-white font-bold text-sm">Video Unavailable</p>
            <p className="text-white/70 text-xs">{errorMsg}</p>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setErrorMsg(null);
                  setIsLoading(true);
                  setRetrySeed((s) => s + 1);
                }}
                className="flex items-center gap-2 px-4 min-h-[40px] py-2 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-semibold cursor-pointer transition-all"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retry Video</span>
              </button>
              {onSwitchServer && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSwitchServer();
                  }}
                  className="flex items-center gap-2 px-4 min-h-[40px] py-2 rounded-full bg-[#39AEA9] hover:bg-[#49c5bf] text-[#070D14] text-xs font-bold cursor-pointer transition-all"
                >
                  <span>Switch Source</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Initial Center Play Button (Before first play or while paused) */}
      {!isPlaying && !isLoading && !errorMsg && (
        <div
          data-player-ui
          className="absolute inset-0 flex items-center justify-center z-15 pointer-events-none"
        >
          <button
            onClick={(e) => {
              e.stopPropagation();
              togglePlay();
            }}
            className="w-[72px] h-[72px] sm:w-20 sm:h-20 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md border border-white/25 flex items-center justify-center text-white shadow-[0_0_35px_rgba(0,0,0,0.8)] pointer-events-auto hover:scale-[1.08] active:scale-95 transition-all cursor-pointer group/center"
            title="Play"
          >
            <Play className="w-8 h-8 fill-white text-white ml-1 group-hover/center:scale-110 transition-transform" />
          </button>
        </div>
      )}

      {/* Top Title Overlay (Subtle) */}
      <div
        data-player-ui
        className={`absolute top-0 left-0 right-0 p-5 bg-gradient-to-b from-black/80 via-black/20 to-transparent z-25 transition-opacity duration-300 ${
          showControls ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[#39AEA9] animate-pulse" />
            <span className="text-white/90 text-xs font-semibold tracking-wide font-sans">
              NightCast Player
            </span>
          </div>
        </div>
      </div>

      {/* Modern Player Controls Overlay matching Reference Screenshot */}
      <div
        data-player-ui
        className={`absolute bottom-0 left-0 right-0 z-30 transition-all duration-300 ${
          showControls ? "opacity-100 translate-y-0" : "opacity-0 translate-y-3 pointer-events-none"
        }`}
      >
        {/* Soft Vignette Gradient */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/50 to-transparent pointer-events-none h-36 -top-12" />

        <div className="relative px-4 sm:px-6 pb-4 pt-4 flex flex-col gap-3">
          {/* Top Row: Brand Teal Scrubber Bar + Right-aligned Time */}
          <div className="w-full flex flex-col gap-1.5">
            {/* Scrubber Bar Line */}
            <div
              ref={seekBarRef}
              role="slider"
              aria-label="Timeline scrubber"
              tabIndex={0}
              aria-valuenow={Math.round(currentTime)}
              aria-valuemin={0}
              aria-valuemax={Math.round(duration || 0)}
              aria-valuetext={`${formatPlayerTime(currentTime)} of ${formatPlayerTime(duration)}`}
              onMouseDown={handleSeekMouseDown}
              onTouchStart={handleSeekTouchStart}
              onMouseMove={handleSeekMouseMove}
              onMouseLeave={handleSeekMouseLeave}
              onKeyDown={(e) => {
                if (!duration) return;
                if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  e.stopPropagation();
                  handleSkip(-10);
                } else if (e.key === "ArrowRight") {
                  e.preventDefault();
                  e.stopPropagation();
                  handleSkip(10);
                } else if (e.key === "Home") {
                  e.preventDefault();
                  e.stopPropagation();
                  if (videoRef.current) videoRef.current.currentTime = 0;
                  setCurrentTime(0);
                } else if (e.key === "End") {
                  e.preventDefault();
                  e.stopPropagation();
                  if (videoRef.current) videoRef.current.currentTime = duration;
                  setCurrentTime(duration);
                }
              }}
              className="relative w-full h-11 -my-3.5 flex items-center cursor-pointer group/scrub focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#39AEA9] rounded-full"
            >
              {/* Background Track */}
              <div className="w-full h-[3.5px] group-hover/scrub:h-[5px] bg-white/25 rounded-full overflow-hidden transition-all duration-150">
                {/* Buffer Track */}
                <div
                  className="h-full bg-white/40 transition-all duration-200 pointer-events-none"
                  style={{ width: `${bufferPercent}%` }}
                />
              </div>

              {/* Played Brand Teal Bar */}
              <div
                className="absolute top-1/2 -translate-y-1/2 left-0 h-[3.5px] group-hover/scrub:h-[5px] bg-[#39AEA9] rounded-full shadow-[0_0_12px_rgba(57,174,169,0.8)] pointer-events-none transition-all duration-75"
                style={{ width: `${progressPercent}%` }}
              />

              {/* Scrubber White Circular Thumb Knob */}
              <div
                className="absolute top-1/2 -translate-y-1/2 w-3.5 h-3.5 bg-white rounded-full shadow-[0_0_8px_rgba(255,255,255,0.9),0_2px_4px_rgba(0,0,0,0.8)] pointer-events-none transition-transform group-hover/scrub:scale-125"
                style={{ left: `calc(${progressPercent}% - 7px)` }}
              />

              {/* Hover Timestamp Tooltip */}
              {seekHoverTime !== null && (
                <div
                  className="absolute bottom-5 -translate-x-1/2 px-2 py-1 bg-black/90 backdrop-blur-md border border-white/20 text-white text-[10px] font-mono rounded shadow-lg pointer-events-none"
                  style={{ left: `${seekHoverPos}px` }}
                >
                  {formatPlayerTime(seekHoverTime)}
                </div>
              )}
            </div>

            {/* Right Aligned Time Counter (00:01 / 38:35) */}
            <div className="w-full flex justify-end">
              <span className="text-white/90 text-xs sm:text-[13px] font-mono tracking-tight select-none">
                {formatPlayerTime(currentTime)} / {formatPlayerTime(duration)}
              </span>
            </div>
          </div>

          {/* Bottom Row: Floating Dark Pill Capsule Container */}
          <div className="relative w-full flex items-center justify-between bg-[#0B131B]/75 backdrop-blur-2xl backdrop-saturate-150 border border-white/[0.12] rounded-full px-3 sm:px-4 py-2 shadow-[inset_0_1px_1px_rgba(255,255,255,0.15),0_15px_40px_rgba(0,0,0,0.85)]">
            {/* Left Controls: Play/Pause, Rewind 10s, Forward 10s, Volume + Inline Slider */}
            <div className="flex items-center gap-2 sm:gap-2.5">
              {/* White Solid Circle Play/Pause Button */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  togglePlay();
                }}
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 active:scale-95 transition-all shadow-md cursor-pointer flex-shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#39AEA9]"
                title={isPlaying ? "Pause (Space)" : "Play (Space)"}
                aria-label={isPlaying ? "Pause video" : "Play video"}
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-black text-black" />
                ) : (
                  <Play className="w-4 h-4 fill-black text-black ml-0.5" />
                )}
              </button>

              {/* 10s Rewind Button */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleSkip(-10);
                }}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white/5 hover:bg-white/15 active:scale-90 flex items-center justify-center text-white/90 hover:text-white transition-all cursor-pointer flex-shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#39AEA9]"
                title="Rewind 10s (←)"
                aria-label="Rewind 10 seconds"
              >
                <Rewind10Icon className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
              </button>

              {/* 10s Forward Button */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleSkip(10);
                }}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white/5 hover:bg-white/15 active:scale-90 flex items-center justify-center text-white/90 hover:text-white transition-all cursor-pointer flex-shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#39AEA9]"
                title="Forward 10s (→)"
                aria-label="Forward 10 seconds"
              >
                <Forward10Icon className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
              </button>

              {/* Volume Speaker Button */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleMute();
                }}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white/5 hover:bg-white/15 active:scale-90 flex items-center justify-center text-white/90 hover:text-white transition-all cursor-pointer flex-shrink-0 ml-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#39AEA9]"
                title={isMuted ? "Unmute (M)" : "Mute (M)"}
                aria-label={isMuted ? "Unmute audio" : "Mute audio"}
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="w-4 h-4 text-white/80" />
                ) : volume < 0.5 ? (
                  <Volume1 className="w-4 h-4 text-white/80" />
                ) : (
                  <Volume2 className="w-4 h-4 text-white/80" />
                )}
              </button>

              {/* Inline Volume Slider: Teal Bar + White Round Thumb (Hidden on mobile) */}
              <div
                ref={volumeBarRef}
                role="slider"
                aria-label="Volume level"
                tabIndex={0}
                aria-valuenow={Math.round((isMuted ? 0 : volume) * 100)}
                aria-valuemin={0}
                aria-valuemax={100}
                onClick={(e) => {
                  e.stopPropagation();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const pos = (e.clientX - rect.left) / rect.width;
                  handleVolumeChange(pos);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
                    e.preventDefault();
                    e.stopPropagation();
                    handleVolumeChange(volume - 0.1);
                  } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
                    e.preventDefault();
                    e.stopPropagation();
                    handleVolumeChange(volume + 0.1);
                  } else if (e.key === "Home") {
                    e.preventDefault();
                    e.stopPropagation();
                    handleVolumeChange(0);
                  } else if (e.key === "End") {
                    e.preventDefault();
                    e.stopPropagation();
                    handleVolumeChange(1);
                  }
                }}
                className="hidden sm:flex relative w-14 sm:w-20 h-4 items-center cursor-pointer group/vol focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#39AEA9] rounded-full"
                title={`Volume: ${Math.round((isMuted ? 0 : volume) * 100)}%`}
              >
                {/* Volume Track */}
                <div className="w-full h-1 bg-white/25 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#39AEA9] rounded-full transition-all duration-75"
                    style={{ width: `${(isMuted ? 0 : volume) * 100}%` }}
                  />
                </div>
                {/* Volume Thumb */}
                <div
                  className="absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 bg-white rounded-full shadow pointer-events-none group-hover/vol:scale-125 transition-transform"
                  style={{ left: `calc(${(isMuted ? 0 : volume) * 100}% - 5px)` }}
                />
              </div>
            </div>

            {/* Right Controls: Settings with Quality Badge, PiP, Fullscreen */}
            <div className="flex items-center gap-2 sm:gap-2.5 relative">
              {/* Settings Gear Button with Teal Quality Badge */}
              <div className="relative">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsSettingsOpen((prev) => !prev);
                    setSettingsTab("main");
                  }}
                  className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center transition-all cursor-pointer relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#39AEA9] ${
                    isSettingsOpen ? "bg-white/20 text-white" : "bg-white/5 hover:bg-white/15 text-white/90"
                  }`}
                  title="Playback Settings & Quality"
                  aria-label="Playback settings and quality"
                  aria-haspopup="menu"
                  aria-expanded={isSettingsOpen}
                >
                  <Settings className="w-4 h-4" />

                  {/* Teal Badge */}
                  <span className="absolute -top-1.5 -right-1.5 bg-[#39AEA9] text-[#0B131B] text-[8px] font-black px-1.5 py-0.5 rounded-full shadow-md leading-tight select-none">
                    {currentQualityLabel}
                  </span>
                </button>

                {/* Settings Popup Menu */}
                {isSettingsOpen && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute bottom-12 right-0 w-60 bg-[#0B131B]/90 backdrop-blur-3xl backdrop-saturate-150 border border-white/[0.12] rounded-2xl p-2.5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.15),0_20px_50px_rgba(0,0,0,0.95)] z-50 text-white animate-in fade-in slide-in-from-bottom-2 duration-200"
                  >
                    {settingsTab === "main" && (
                      <div className="flex flex-col gap-1">
                        <div className="px-2.5 py-1 text-[11px] font-mono uppercase tracking-wider text-white/50 border-b border-white/10 mb-1">
                          Settings
                        </div>

                        {/* Quality Option */}
                        <button
                          type="button"
                          onClick={() => setSettingsTab("quality")}
                          className="w-full px-2.5 py-2 rounded-xl flex items-center justify-between hover:bg-white/10 text-xs font-sans font-medium transition-colors cursor-pointer"
                        >
                          <span className="flex items-center gap-2">
                            <Sliders className="w-3.5 h-3.5 text-[#39AEA9]" />
                            <span>Quality</span>
                          </span>
                          <span className="text-white/60 font-mono text-[11px] bg-white/10 px-2 py-0.5 rounded-full">
                            {currentQualityLabel}
                          </span>
                        </button>

                        {/* Speed Option */}
                        <button
                          type="button"
                          onClick={() => setSettingsTab("speed")}
                          className="w-full px-2.5 py-2 rounded-xl flex items-center justify-between hover:bg-white/10 text-xs font-sans font-medium transition-colors cursor-pointer"
                        >
                          <span className="flex items-center gap-2">
                            <Gauge className="w-3.5 h-3.5 text-[#39AEA9]" />
                            <span>Speed</span>
                          </span>
                          <span className="text-white/60 font-mono text-[11px] bg-white/10 px-2 py-0.5 rounded-full">
                            {playbackSpeed === 1 ? "Normal" : `${playbackSpeed}x`}
                          </span>
                        </button>

                        {/* Audio Track Option */}
                        {audioTracks.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setSettingsTab("audio")}
                            className="w-full px-2.5 py-2 rounded-xl flex items-center justify-between hover:bg-white/10 text-xs font-sans font-medium transition-colors cursor-pointer"
                          >
                            <span className="flex items-center gap-2">
                              <Languages className="w-3.5 h-3.5 text-[#39AEA9]" />
                              <span>Audio</span>
                            </span>
                            <span className="text-white/75 font-mono text-[11px] bg-white/10 px-2.5 py-0.5 rounded-full truncate max-w-36">
                              {typeof currentAudio === "number"
                                ? audioTracks[currentAudio]?.label || "Default"
                                : currentAudio === "hi"
                                ? "Hindi"
                                : "English"}
                            </span>
                          </button>
                        )}
                      </div>
                    )}

                    {/* Quality Selection Sub-menu */}
                    {settingsTab === "quality" && (
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center justify-between px-2.5 py-1 border-b border-white/10 mb-1">
                          <span className="text-[11px] font-mono uppercase tracking-wider text-white/50">Quality</span>
                          <button
                            type="button"
                            onClick={() => setSettingsTab("main")}
                            className="text-[10px] text-[#39AEA9] hover:underline cursor-pointer"
                          >
                            Back
                          </button>
                        </div>
                        <div className="space-y-0.5 max-h-48 overflow-y-auto no-scrollbar">
                          {/* Auto Quality */}
                          <button
                            type="button"
                            onClick={() => handleQualityChange(-1, "Auto")}
                            className={`w-full px-2.5 py-1.5 rounded-xl flex items-center justify-between text-xs transition-colors cursor-pointer ${
                              currentQualityId === -1
                                ? "bg-[#39AEA9]/20 text-[#39AEA9] font-bold"
                                : "hover:bg-white/10 text-white/80"
                            }`}
                          >
                            <span>Auto (Adaptive)</span>
                            {currentQualityId === -1 && <Check className="w-3.5 h-3.5" />}
                          </button>

                          {qualityLevels.map((lvl) => (
                            <button
                              key={lvl.id}
                              type="button"
                              onClick={() => handleQualityChange(lvl.id, lvl.label)}
                              className={`w-full px-2.5 py-1.5 rounded-xl flex items-center justify-between text-xs transition-colors cursor-pointer ${
                                currentQualityId === lvl.id
                                  ? "bg-[#39AEA9]/20 text-[#39AEA9] font-bold"
                                  : "hover:bg-white/10 text-white/80"
                              }`}
                            >
                              <span>{lvl.label}</span>
                              {currentQualityId === lvl.id && <Check className="w-3.5 h-3.5" />}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Playback Speed Sub-menu */}
                    {settingsTab === "speed" && (
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center justify-between px-2.5 py-1 border-b border-white/10 mb-1">
                          <span className="text-[11px] font-mono uppercase tracking-wider text-white/50">Speed</span>
                          <button
                            type="button"
                            onClick={() => setSettingsTab("main")}
                            className="text-[10px] text-[#39AEA9] hover:underline cursor-pointer"
                          >
                            Back
                          </button>
                        </div>
                        <div className="space-y-0.5">
                          {[0.5, 0.75, 1, 1.25, 1.5, 2].map((spd) => (
                            <button
                              key={spd}
                              type="button"
                              onClick={() => handleSpeedChange(spd)}
                              className={`w-full px-2.5 py-1.5 rounded-xl flex items-center justify-between text-xs transition-colors cursor-pointer ${
                                playbackSpeed === spd
                                  ? "bg-[#39AEA9]/20 text-[#39AEA9] font-bold"
                                  : "hover:bg-white/10 text-white/80"
                              }`}
                            >
                              <span>{spd === 1 ? "1.0x (Normal)" : `${spd}x`}</span>
                              {playbackSpeed === spd && <Check className="w-3.5 h-3.5" />}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Audio Track Sub-menu */}
                    {settingsTab === "audio" && (
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center justify-between px-2.5 py-1 border-b border-white/10 mb-1">
                          <span className="text-[11px] font-mono uppercase tracking-wider text-white/50">Audio Track</span>
                          <button
                            type="button"
                            onClick={() => setSettingsTab("main")}
                            className="text-[10px] text-[#39AEA9] hover:underline cursor-pointer"
                          >
                            Back
                          </button>
                        </div>
                        <div className="space-y-0.5 max-h-48 overflow-y-auto no-scrollbar">
                          {audioTracks.map((trk) => {
                            const isSelected = currentAudio === trk.id;
                            return (
                              <button
                                key={trk.id}
                                type="button"
                                onClick={() => handleAudioTrackChange(trk.id)}
                                className={`w-full px-2.5 py-1.5 rounded-xl flex items-center justify-between text-xs transition-colors cursor-pointer ${
                                  isSelected
                                    ? "bg-[#39AEA9]/20 text-[#39AEA9] font-bold"
                                    : "hover:bg-white/10 text-white/80"
                                }`}
                              >
                                <span className="truncate">{trk.label}</span>
                                {isSelected && <Check className="w-3.5 h-3.5 flex-shrink-0" />}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Picture-in-Picture Button */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  togglePip();
                }}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white/5 hover:bg-white/15 active:scale-90 flex items-center justify-center text-white/90 hover:text-white transition-all cursor-pointer flex-shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#39AEA9]"
                title="Picture in Picture (P)"
                aria-label="Toggle Picture in Picture"
              >
                <PipIcon className="w-4 h-4" />
              </button>

              {/* Fullscreen Button */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleFullscreen();
                }}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white/5 hover:bg-white/15 active:scale-90 flex items-center justify-center text-white/90 hover:text-white transition-all cursor-pointer flex-shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#39AEA9]"
                title={isFullscreen ? "Exit Fullscreen (F)" : "Fullscreen (F)"}
                aria-label={isFullscreen ? "Exit Fullscreen" : "Enter Fullscreen"}
              >
                {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});

export default NightCastPlayer;

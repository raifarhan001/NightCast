'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { Bookmark, Clock, Compass, Sparkles, Trash2, User } from 'lucide-react';
import { useUserStore } from '../../store/userStore';
import { apiFetch } from '../../lib/api';
import {
  getCleanMediaId,
  getContinueWatchingList,
  LocalProgressItem,
  readWatchlistMap,
  removeLocalWatchlistItem,
  removeWatchProgress,
  upsertLocalWatchlistItem,
} from '../../lib/progress';
import MovieCard from '../../components/shared/MovieCard';
import AmbientGlow from '../../components/shared/AmbientGlow';
import { triggerToast } from '../../components/common/ToastNotification';

export default function WatchlistPage() {
  const queryClient = useQueryClient();
  const user = useUserStore((s) => s.user);
  const activeProfile = useUserStore((s) => s.activeProfile);

  const [localContinueWatching, setLocalContinueWatching] = useState<LocalProgressItem[]>([]);
  const [localWatchlist, setLocalWatchlist] = useState<Record<string, any>>({});

  useEffect(() => {
    const refreshLocal = () => {
      setLocalContinueWatching(getContinueWatchingList(activeProfile?.id));
      setLocalWatchlist(readWatchlistMap(activeProfile?.id));
    };
    refreshLocal();

    const handleWatchlistUpdate = () => {
      refreshLocal();
      queryClient.invalidateQueries({ queryKey: ['favorites', activeProfile?.id] });
    };

    window.addEventListener('focus', refreshLocal);
    window.addEventListener('storage', refreshLocal);
    window.addEventListener('nightcast:progress-update', refreshLocal);
    window.addEventListener('nightcast:watchlist-update', handleWatchlistUpdate);

    return () => {
      window.removeEventListener('focus', refreshLocal);
      window.removeEventListener('storage', refreshLocal);
      window.removeEventListener('nightcast:progress-update', refreshLocal);
      window.removeEventListener('nightcast:watchlist-update', handleWatchlistUpdate);
    };
  }, [activeProfile?.id, queryClient]);

  const { data: favorites = [] } = useQuery<any[]>({
    queryKey: ['favorites', activeProfile?.id],
    queryFn: () =>
      apiFetch('/api/user/favorites', {
        headers: activeProfile ? { 'X-Profile-ID': activeProfile.id } : {},
      }),
    enabled: !!activeProfile,
  });

  const { data: backendContinueWatching = [], refetch: refetchContinueWatching } = useQuery<any[]>({
    queryKey: ['continue-watching', activeProfile?.id],
    queryFn: () =>
      apiFetch('/api/progress/continue', {
        headers: activeProfile ? { 'X-Profile-ID': activeProfile.id } : {},
      }),
    enabled: !!activeProfile,
  });

  const mergedContinueWatching = useMemo(() => {
    const map = new Map<string, any>();

    const processItem = (c: any) => {
      const cleanId = getCleanMediaId(c.media_id || c.id);
      if (!cleanId) return;
      const prog = Number(c.progress_percent || 0);
      const secs = Number(c.timestamp_seconds || 0);
      const dur = Number(c.duration_seconds || 0);
      if (prog >= 90.0 || (dur > 60 && secs >= dur - 25)) return;
      if (!((c.season !== undefined && c.season !== null) && (c.episode !== undefined && c.episode !== null)) && prog <= 0 && secs <= 0) return;

      const mediaType = c.media_type === 'tv' ? 'tv' : 'movie';
      const dedupKey = `${mediaType}:${cleanId}`;
      const existing = map.get(dedupKey);
      const itemTime = c.updated_at ? new Date(c.updated_at).getTime() : 0;
      const existTime = existing?.updated_at ? new Date(existing.updated_at).getTime() : 0;
      const itemEpScore = ((c.season || 1) * 1000) + (c.episode || 1);
      const existEpScore = ((existing?.season || 1) * 1000) + (existing?.episode || 1);

      if (!existing || itemTime > existTime || (itemEpScore > existEpScore && itemTime >= existTime - 60000)) {
        map.set(dedupKey, {
          ...c,
          id: cleanId,
          media_type: mediaType,
          progress_percent: prog,
        });
      }
    };

    for (const c of backendContinueWatching) processItem(c);
    for (const lc of localContinueWatching) processItem(lc);

    return Array.from(map.values()).sort((a, b) => {
      const timeA = a.updated_at ? new Date(a.updated_at).getTime() : 0;
      const timeB = b.updated_at ? new Date(b.updated_at).getTime() : 0;
      return timeB - timeA;
    });
  }, [backendContinueWatching, localContinueWatching]);

  const mergedWatchlist = useMemo(() => {
    const map = new Map<string, any>();

    Object.entries(localWatchlist).forEach(([key, val]) => {
      if (val && typeof val === 'object') {
        const cleanId = getCleanMediaId(val.media_id || val.id || key);
        const mediaType = val.media_type === 'tv' ? 'tv' : 'movie';
        if (!cleanId) return;
        map.set(`${mediaType}:${cleanId}`, {
          id: cleanId,
          media_id: cleanId,
          media_type: mediaType,
          title: val.title || 'Untitled',
          poster_path: val.poster_path || null,
          backdrop_path: val.backdrop_path || null,
          vote_average: val.vote_average || 0,
        });
      }
    });

    for (const fav of favorites) {
      const cleanId = getCleanMediaId(fav.media_id || fav.id);
      const mediaType = fav.media_type === 'tv' ? 'tv' : 'movie';
      if (!cleanId) continue;
      map.set(`${mediaType}:${cleanId}`, {
        id: cleanId,
        media_id: cleanId,
        media_type: mediaType,
        title: fav.title || 'Untitled',
        poster_path: fav.poster_path || null,
      });
    }

    return Array.from(map.values());
  }, [localWatchlist, favorites]);

  const handleRemoveContinueWatching = async (item: any) => {
    const cleanId = getCleanMediaId(item.id);
    removeWatchProgress(cleanId, item.season, item.episode, activeProfile?.id);
    setLocalContinueWatching(getContinueWatchingList(activeProfile?.id));

    if (activeProfile) {
      try {
        const queryParams = new URLSearchParams();
        if (item.season !== undefined && item.season !== null) queryParams.set('season', String(item.season));
        if (item.episode !== undefined && item.episode !== null) queryParams.set('episode', String(item.episode));
        const qs = queryParams.toString() ? `?${queryParams.toString()}` : '';
        await apiFetch(`/api/progress/continue/${cleanId}${qs}`, {
          method: 'DELETE',
          headers: { 'X-Profile-ID': activeProfile.id },
        });
        refetchContinueWatching();
        queryClient.invalidateQueries({ queryKey: ['continue-watching', activeProfile.id] });
      } catch (err) {
        console.error('Failed to delete continue watching:', err);
      }
    }
  };

  const handleRemoveWatchlist = async (item: any) => {
    const cleanId = getCleanMediaId(item.media_id || item.id);
    const mediaType = item.media_type === 'tv' ? 'tv' : 'movie';
    removeLocalWatchlistItem(cleanId, activeProfile?.id);
    setLocalWatchlist(readWatchlistMap(activeProfile?.id));

    if (activeProfile) {
      try {
        await apiFetch(`/api/user/favorites/${cleanId}?media_type=${mediaType}`, {
          method: 'DELETE',
          headers: { 'X-Profile-ID': activeProfile.id },
        });
        queryClient.invalidateQueries({ queryKey: ['favorites', activeProfile.id] });
      } catch (err) {
        console.error('Failed to delete favorite:', err);
      }
    }
    triggerToast(`Removed "${item.title || 'Title'}" from Watchlist`, 'info', {
      label: 'Undo',
      onClick: () => {
        upsertLocalWatchlistItem({
          id: cleanId,
          media_type: mediaType,
          title: item.title || 'Title',
          poster_path: item.poster_path,
          backdrop_path: item.backdrop_path,
          vote_average: item.vote_average,
          release_date: item.release_date,
        }, activeProfile?.id);
        setLocalWatchlist(readWatchlistMap(activeProfile?.id));
        if (activeProfile) {
          apiFetch('/api/user/favorites', {
            method: 'POST',
            headers: { 'X-Profile-ID': activeProfile.id },
            body: JSON.stringify({
              media_id: cleanId,
              media_type: mediaType,
              title: item.title || 'Title',
              poster_path: item.poster_path,
            }),
          }).then(() => {
            queryClient.invalidateQueries({ queryKey: ['favorites', activeProfile.id] });
          }).catch(() => {});
        }
      },
    });
  };

  return (
    <div className="w-full min-h-screen bg-[#0B131B] text-[#F0F0F0] relative overflow-x-clip pb-28 pt-24 sm:pt-28">
      <AmbientGlow />

      <div className="max-w-7xl mx-auto px-6 sm:px-10 md:px-14 relative z-10 space-y-10">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-white/[0.08]">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl sm:text-3xl font-black text-[#F0F0F0] tracking-tight font-display">
                My Watchlist
              </h1>
              {activeProfile && (
                <span className="px-2.5 py-0.5 rounded-full bg-[#39AEA9]/20 border border-[#39AEA9]/35 text-[#39AEA9] text-[11px] font-semibold">
                  {activeProfile.name}
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-[#8FA8AD] mt-1">
              {user
                ? 'Synced across your Nightcast cloud profile and active playback queue.'
                : 'Saved locally on this device. Sign in to sync across screens and profiles.'}
            </p>
          </div>

          <div className="flex items-center gap-3">
            {!user ? (
              <Link
                href="/login?redirect=%2Fwatchlist"
                className="px-5 py-2.5 rounded-full bg-[#F0F0F0] text-[#0B131B] font-semibold text-xs tracking-wide flex items-center gap-2 hover:bg-white active:scale-95 transition-all shadow-[inset_0_1px_1px_rgba(255,255,255,0.6),0_4px_16px_rgba(240,240,240,0.3)]"
              >
                <User className="w-4 h-4" />
                <span>Sign In to Sync</span>
              </Link>
            ) : (
              <Link
                href="/profile"
                className="px-4 py-2 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.12] text-[#F0F0F0] font-medium text-xs tracking-wide flex items-center gap-2 backdrop-blur-xl transition"
              >
                <User className="w-3.5 h-3.5 text-[#39AEA9]" />
                <span>Manage Profiles</span>
              </Link>
            )}
          </div>
        </div>

        {/* Continue Watching */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Clock className="w-5 h-5 text-[#A4C8E1]" />
              <h2 className="text-lg font-bold text-[#F0F0F0] tracking-wide">Continue Watching</h2>
            </div>
            {mergedContinueWatching.length > 0 && (
              <span className="text-xs text-[#8FA8AD] font-medium">
                {mergedContinueWatching.length} {mergedContinueWatching.length === 1 ? 'title' : 'titles'}
              </span>
            )}
          </div>

          {mergedContinueWatching.length > 0 ? (
            <div className="flex flex-wrap gap-4 sm:gap-6 items-start">
              {mergedContinueWatching.map((cw) => (
                <MovieCard
                  key={`wl-cw-${cw.media_type}-${cw.id}-${cw.season || 0}-${cw.episode || 0}`}
                  item={cw}
                  onRemove={() => handleRemoveContinueWatching(cw)}
                />
              ))}
            </div>
          ) : (
            <div className="p-7 rounded-2xl bg-white/[0.04] border border-white/[0.12] text-center space-y-1.5">
              <p className="text-sm font-semibold text-[#F0F0F0]">Nothing in progress right now</p>
              <p className="text-xs text-[#8FA8AD] max-w-sm mx-auto">
                Start any movie or episode to automatically save your resume spot here.
              </p>
            </div>
          )}
        </section>

        {/* Saved Watchlist */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Bookmark className="w-5 h-5 text-[#39AEA9]" />
              <h2 className="text-lg font-bold text-[#F0F0F0] tracking-wide">Saved Titles</h2>
            </div>
            {mergedWatchlist.length > 0 && (
              <span className="text-xs text-[#8FA8AD] font-medium">
                {mergedWatchlist.length} {mergedWatchlist.length === 1 ? 'saved' : 'saved'}
              </span>
            )}
          </div>

          {mergedWatchlist.length > 0 ? (
            <div className="flex flex-wrap gap-4 sm:gap-6 items-start">
              {mergedWatchlist.map((item) => (
                <div key={`wl-${item.media_type}-${item.id}`} className="relative group/wl">
                  <MovieCard item={item} />
                  <button
                    type="button"
                    onClick={() => handleRemoveWatchlist(item)}
                    aria-label={`Remove ${item.title} from Watchlist`}
                    title="Remove from Watchlist"
                    className="mt-2 w-full py-1.5 rounded-xl bg-white/[0.05] hover:bg-rose-500/20 border border-white/[0.1] hover:border-rose-500/35 text-[11px] font-medium text-[#8FA8AD] hover:text-rose-300 transition flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Remove</span>
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-10 rounded-3xl bg-white/[0.04] border border-white/[0.12] text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[#39AEA9]/15 border border-[#39AEA9]/30 flex items-center justify-center mx-auto text-[#39AEA9]">
                <Sparkles className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <p className="text-sm font-semibold text-[#F0F0F0]">Your watchlist is empty</p>
                <p className="text-xs text-[#8FA8AD] max-w-md mx-auto">
                  Bookmark titles anywhere on Nightcast or let AI Studio curate something tailored for tonight.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <Link
                  href="/search"
                  className="px-4 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.14] text-xs font-semibold text-[#F0F0F0] flex items-center gap-1.5 transition"
                >
                  <Compass className="w-3.5 h-3.5 text-[#A4C8E1]" />
                  <span>Explore Catalog</span>
                </Link>
                <Link
                  href="/ai/pick"
                  className="px-4 py-2 rounded-full bg-[#39AEA9] hover:bg-[#49c2bc] text-[#0B131B] text-xs font-bold flex items-center gap-1.5 transition"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Try Pick For Me</span>
                </Link>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

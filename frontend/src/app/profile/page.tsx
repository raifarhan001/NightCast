'use client';

import React, { useState, useEffect, useMemo, Suspense } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bookmark, Clock, Eye, LogOut, PlayCircle, Plus, Settings as SettingsIcon, Trash2, User } from 'lucide-react';
import { useUserStore } from '../../store/userStore';
import { apiFetch } from '../../lib/api';
import {
  getCleanMediaId,
  getContinueWatchingList,
  LocalProgressItem,
  readWatchlistMap,
  removeWatchProgress,
} from '../../lib/progress';
import MovieCard from '../../components/shared/MovieCard';
import AmbientGlow from '../../components/shared/AmbientGlow';
import { triggerToast } from '../../components/common/ToastNotification';

const PROFILE_AVATAR_PRESETS = [
  { id: 'avatar://teal', label: 'Obsidian Teal', gradient: 'from-[#39AEA9] to-[#1D4E5F]' },
  { id: 'avatar://glacial', label: 'Glacial Ice', gradient: 'from-[#A4C8E1] to-[#3B6998]' },
  { id: 'avatar://amber', label: 'Cinema Amber', gradient: 'from-[#F59E0B] to-[#9A3412]' },
  { id: 'avatar://violet', label: 'Midnight Violet', gradient: 'from-[#8B5CF6] to-[#4C1D95]' },
];

function ProfileAvatarBadge({ avatarUrl, name }: { avatarUrl?: string | null; name?: string }) {
  const [imgFailed, setImgFailed] = useState(false);
  const initial = (name || 'N').trim().charAt(0).toUpperCase() || 'N';
  const preset = PROFILE_AVATAR_PRESETS.find((p) => p.id === avatarUrl);

  if (avatarUrl && !preset && avatarUrl.startsWith('http') && !imgFailed) {
    return (
      <img
        src={avatarUrl}
        alt={name || 'Profile avatar'}
        onError={() => setImgFailed(true)}
        className="w-full h-full object-cover"
      />
    );
  }

  const grad = preset?.gradient || PROFILE_AVATAR_PRESETS[(initial.charCodeAt(0) || 0) % PROFILE_AVATAR_PRESETS.length].gradient;
  return (
    <div className={`w-full h-full bg-gradient-to-br ${grad} flex items-center justify-center text-white text-xs font-bold select-none`}>
      {initial}
    </div>
  );
}

function ProfilePageContent() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const user = useUserStore((s) => s.user);
  const activeProfile = useUserStore((s) => s.activeProfile);
  const profiles = useUserStore((s) => s.profiles);
  const settings = useUserStore((s) => s.settings);
  const initialized = useUserStore((s) => s.initialized);
  const loading = useUserStore((s) => s.loading);
  const fetchProfiles = useUserStore((s) => s.fetchProfiles);
  const setActiveProfile = useUserStore((s) => s.setActiveProfile);
  const updateSettings = useUserStore((s) => s.updateSettings);
  const logout = useUserStore((s) => s.logout);

  const [newProfileName, setNewProfileName] = useState('');
  const [selectedPreset, setSelectedPreset] = useState(PROFILE_AVATAR_PRESETS[0].id);
  const [profileCreateError, setProfileCreateError] = useState('');
  const [isCreatingProfile, setIsCreatingProfile] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [localContinueWatching, setLocalContinueWatching] = useState<LocalProgressItem[]>([]);
  const [localWatchlist, setLocalWatchlist] = useState<Record<string, any>>({});

  useEffect(() => {
    if (initialized && !loading && !user) {
      router.replace('/login?redirect=%2Fprofile');
    }
  }, [initialized, loading, user, router]);

  useEffect(() => {
    const refreshList = () => {
      setLocalContinueWatching(getContinueWatchingList(activeProfile?.id));
      setLocalWatchlist(readWatchlistMap(activeProfile?.id));
    };
    refreshList();

    const handleWatchlistUpdate = () => {
      refreshList();
      queryClient.invalidateQueries({ queryKey: ['favorites', activeProfile?.id] });
    };

    window.addEventListener('focus', refreshList);
    window.addEventListener('storage', refreshList);
    window.addEventListener('nightcast:progress-update', refreshList);
    window.addEventListener('nightcast:watchlist-update', handleWatchlistUpdate);

    return () => {
      window.removeEventListener('focus', refreshList);
      window.removeEventListener('storage', refreshList);
      window.removeEventListener('nightcast:progress-update', refreshList);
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

  const { data: history = [], refetch: refetchHistory } = useQuery<any[]>({
    queryKey: ['profile-history', activeProfile?.id],
    queryFn: () =>
      apiFetch('/api/progress/history', {
        headers: activeProfile ? { 'X-Profile-ID': activeProfile.id } : {},
      }),
    enabled: !!activeProfile,
  });

  const mergedContinueWatching = useMemo(() => {
    const map = new Map<string, any>();

    const processItem = (c: any) => {
      const cleanId = getCleanMediaId(c.media_id || c.id);
      if (!cleanId) return;

      const percent = Number(c.progress_percent ?? 0);
      const seconds = Number(c.timestamp_seconds ?? 0);
      const duration = Number(c.duration_seconds ?? 0);

      if (percent >= 90.0 || (duration > 60 && seconds >= duration - 25)) return;

      const isUpNextMarker = (c.media_type === 'tv' || c.season !== undefined) && c.episode !== undefined;
      const hasWatchedContent = seconds >= 1 || percent > 0;
      if (!isUpNextMarker && !hasWatchedContent) return;

      const mType = c.media_type === 'tv' ? 'tv' : 'movie';
      const dedupKey = `${mType}:${cleanId}`;
      const existing = map.get(dedupKey);
      const cTime = c.updated_at ? new Date(c.updated_at).getTime() : 0;
      const exTime = existing?.updated_at ? new Date(existing.updated_at).getTime() : 0;

      const cEpScore = ((c.season || 1) * 1000) + (c.episode || 1);
      const exEpScore = existing ? (((existing.season || 1) * 1000) + (existing.episode || 1)) : 0;

      if (!existing || cTime > exTime || (cEpScore > exEpScore && cTime >= exTime - 60000)) {
        map.set(dedupKey, {
          id: cleanId,
          media_type: mType,
          title: c.title || existing?.title || 'Untitled',
          poster_path: c.poster_path || existing?.poster_path || null,
          backdrop_path: c.backdrop_path || existing?.backdrop_path || null,
          season: c.season,
          episode: c.episode,
          progress_percent: percent,
          timestamp_seconds: seconds,
          duration_seconds: duration,
          updated_at: c.updated_at || new Date().toISOString(),
        });
      }
    };

    for (const item of localContinueWatching) processItem(item);
    for (const c of backendContinueWatching) processItem(c);

    return Array.from(map.values()).sort((a, b) => {
      const timeA = a.updated_at ? new Date(a.updated_at).getTime() : 0;
      const timeB = b.updated_at ? new Date(b.updated_at).getTime() : 0;
      return timeB - timeA;
    });
  }, [localContinueWatching, backendContinueWatching]);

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
      const cleanId = String(fav.media_id || fav.id);
      const mediaType = fav.media_type === 'tv' ? 'tv' : 'movie';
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
        console.error('Failed to delete continue watching', err);
      }
    }
  };

  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreatingProfile) return;
    setProfileCreateError('');
    const trimmed = newProfileName.trim();
    if (!trimmed) {
      setProfileCreateError('Please enter a profile name.');
      return;
    }

    setIsCreatingProfile(true);
    try {
      await apiFetch('/api/auth/profiles', {
        method: 'POST',
        body: JSON.stringify({
          name: trimmed,
          avatar_url: selectedPreset,
        }),
      });
      setNewProfileName('');
      setShowCreateForm(false);
      await fetchProfiles();
      triggerToast(`Profile "${trimmed}" created`, 'success');
    } catch (err: any) {
      setProfileCreateError(err.message || 'Failed to create profile');
    } finally {
      setIsCreatingProfile(false);
    }
  };

  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [confirmDeleteProfileId, setConfirmDeleteProfileId] = useState<string | null>(null);

  const handleDeleteProfile = async (pId: string) => {
    try {
      await apiFetch(`/api/auth/profiles/${pId}`, { method: 'DELETE' });
      if (activeProfile?.id === pId) setActiveProfile(null);
      await fetchProfiles();
      const freshProfiles = useUserStore.getState().profiles;
      if (freshProfiles.length > 0) setActiveProfile(freshProfiles[0]);
      triggerToast('Profile deleted', 'info');
    } catch (err: any) {
      triggerToast(err?.message || 'Profile deletion failed', 'error');
    }
  };

  const clearHistoryMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/progress/history', {
        method: 'DELETE',
        headers: activeProfile ? { 'X-Profile-ID': activeProfile.id } : {},
      }),
    onSuccess: () => refetchHistory(),
  });

  const deleteHistoryItemMutation = useMutation({
    mutationFn: (historyId: string) =>
      apiFetch(`/api/progress/history/${historyId}`, {
        method: 'DELETE',
        headers: activeProfile ? { 'X-Profile-ID': activeProfile.id } : {},
      }),
    onSuccess: () => refetchHistory(),
  });

  const dedupedHistory = useMemo(() => {
    const seen = new Set<string>();
    const list: any[] = [];
    for (const h of history) {
      const rawId = String(h.media_id || h.id);
      const cleanId = rawId.split('_s')[0].split('-s')[0].split('_')[0].trim();
      const mType = h.media_type === 'tv' ? 'tv' : 'movie';
      if (Number(h.progress_percent || 0) < 1.0) continue;
      const dedupKey = `${mType}:${cleanId}`;
      if (!seen.has(dedupKey)) {
        seen.add(dedupKey);
        list.push(h);
      }
    }
    return list;
  }, [history]);

  if (!initialized || loading || !user) {
    return (
      <div className="w-full min-h-screen bg-[#0B131B] flex items-center justify-center pt-24">
        <div className="w-8 h-8 rounded-full border-2 border-[#39AEA9] border-t-transparent animate-spin" />
      </div>
    );
  }

  return (
    <div className="w-full min-h-screen bg-[#0B131B] text-[#F0F0F0] relative overflow-x-clip pb-28 pt-24 sm:pt-28">
      <AmbientGlow />

      <div className="max-w-7xl mx-auto px-6 sm:px-10 md:px-14 relative z-10 space-y-8">
        {/* Top Header Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-white/[0.08]">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl sm:text-3xl font-black text-[#F0F0F0] tracking-tight font-display">
                My Library &amp; Profile
              </h1>
              <span className="px-2.5 py-0.5 rounded-full bg-[#39AEA9]/20 border border-[#39AEA9]/35 text-[#39AEA9] text-[11px] font-semibold">
                Active
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[#8FA8AD] mt-1">
              Logged in as {user.email}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => logout()}
              className="px-5 py-2.5 rounded-full bg-white/[0.06] hover:bg-rose-500/20 hover:border-rose-500/40 hover:text-rose-300 border border-white/[0.12] text-[#F0F0F0]/80 font-medium text-xs tracking-wide flex items-center gap-2 backdrop-blur-xl transition cursor-pointer w-fit focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        {/* Continue Watching Section */}
        <div id="continue-watching" className="space-y-4">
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
                  key={`cw-${cw.media_type}-${cw.id}-${cw.season || 0}-${cw.episode || 0}`}
                  item={cw}
                  onRemove={() => handleRemoveContinueWatching(cw)}
                />
              ))}
            </div>
          ) : (
            <div className="p-8 rounded-2xl bg-white/[0.04] border border-white/[0.12] text-center space-y-1.5">
              <p className="text-sm font-semibold text-[#F0F0F0]">No in-progress titles</p>
              <p className="text-xs text-[#8FA8AD] max-w-sm mx-auto">
                Titles you begin watching will automatically remember your exact resume spot right here.
              </p>
            </div>
          )}
        </div>

        {/* Watchlist Section */}
        <div id="watchlist" className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Bookmark className="w-5 h-5 text-[#A4C8E1]" />
              <h2 className="text-lg font-bold text-[#F0F0F0] tracking-wide">Watchlist &amp; Favorites</h2>
            </div>
            <Link
              href="/watchlist"
              className="text-xs font-medium text-[#39AEA9] hover:text-[#A4C8E1] transition"
            >
              Open Watchlist View →
            </Link>
          </div>

          {mergedWatchlist.length > 0 ? (
            <div className="flex flex-wrap gap-4 sm:gap-6 items-start">
              {mergedWatchlist.map((item) => (
                <MovieCard key={`fav-${item.media_type}-${item.id}`} item={item} />
              ))}
            </div>
          ) : (
            <div className="p-8 rounded-2xl bg-white/[0.04] border border-white/[0.12] text-center space-y-1.5">
              <p className="text-sm font-semibold text-[#F0F0F0]">Your watchlist is currently empty</p>
              <p className="text-xs text-[#8FA8AD] max-w-sm mx-auto">
                Click the Bookmark icon on any movie or show to add it to your personal streaming queue.
              </p>
            </div>
          )}
        </div>

        {/* Profiles & Playback Preferences */}
        <div className="pt-8 border-t border-white/[0.08] space-y-8">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <User className="w-5 h-5 text-[#A4C8E1]" />
                <h3 className="text-base font-bold text-[#F0F0F0]">Streaming Profiles</h3>
              </div>
              {profiles.length < 5 && !showCreateForm && (
                <button
                  type="button"
                  onClick={() => setShowCreateForm(true)}
                  className="px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.14] text-[#F0F0F0] text-xs font-medium flex items-center gap-1.5 backdrop-blur-md transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Profile</span>
                </button>
              )}
            </div>

            {showCreateForm && (
              <form
                onSubmit={handleCreateProfile}
                className="max-w-md p-5 rounded-2xl bg-[#0B131B]/90 border border-white/[0.16] space-y-3 shadow-[inset_0_1px_1px_rgba(255,255,255,0.15)]"
              >
                <h4 className="text-xs font-bold uppercase text-[#F0F0F0]">Add New Profile</h4>
                {profileCreateError && (
                  <p role="alert" className="text-xs text-red-400">
                    {profileCreateError}
                  </p>
                )}
                <input
                  type="text"
                  aria-label="New Profile Name"
                  placeholder="Profile Name"
                  required
                  maxLength={32}
                  value={newProfileName}
                  onChange={(e) => setNewProfileName(e.target.value)}
                  className="w-full bg-[#0B131B]/70 border border-white/[0.14] rounded-xl px-3.5 py-2 text-xs text-[#F0F0F0] placeholder-[#8FA8AD]/80 focus:outline-none focus:border-white/[0.3]"
                />
                <div className="flex items-center gap-2 pt-1">
                  <span className="text-[11px] text-[#8FA8AD]">Theme:</span>
                  {PROFILE_AVATAR_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      aria-label={preset.label}
                      onClick={() => setSelectedPreset(preset.id)}
                      className={`w-6 h-6 rounded-full bg-gradient-to-br ${preset.gradient} border-2 transition cursor-pointer ${
                        selectedPreset === preset.id ? 'border-white scale-110' : 'border-transparent opacity-70 hover:opacity-100'
                      }`}
                    />
                  ))}
                </div>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={isCreatingProfile}
                    className="flex-grow py-2 rounded-xl bg-[#F0F0F0] disabled:opacity-50 text-[#0B131B] font-semibold text-xs cursor-pointer hover:bg-[#A4C8E1] transition"
                  >
                    {isCreatingProfile ? 'Saving...' : 'Save Profile'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(false)}
                    className="px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.16] text-[#F0F0F0] text-xs border border-white/[0.12] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {profiles.map((p) => (
                <div
                  key={p.id}
                  className={`flex items-center justify-between p-3 rounded-2xl border transition-all ${
                    activeProfile?.id === p.id
                      ? 'border-white/[0.3] bg-white/[0.1] shadow-[inset_0_1px_1px_rgba(255,255,255,0.18),0_0_20px_rgba(164,200,225,0.2)] text-[#F0F0F0]'
                      : 'border-white/[0.08] bg-white/[0.04] text-[#8FA8AD] hover:text-[#F0F0F0] hover:border-white/[0.2] hover:bg-white/[0.08]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveProfile(p)}
                    className="flex items-center gap-3 text-left focus:outline-none flex-grow cursor-pointer min-w-0"
                  >
                    <div className="relative w-8 h-8 rounded-full overflow-hidden border border-white/[0.14] shrink-0">
                      <ProfileAvatarBadge avatarUrl={p.avatar_url} name={p.name} />
                    </div>
                    <span className="text-xs font-semibold truncate">{p.name}</span>
                  </button>
                  {profiles.length > 1 && (
                    confirmDeleteProfileId === p.id ? (
                      <div className="flex items-center gap-1 bg-rose-500/15 border border-rose-400/35 rounded-lg px-1.5 py-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            handleDeleteProfile(p.id);
                            setConfirmDeleteProfileId(null);
                          }}
                          className="px-2 py-0.5 rounded bg-rose-500 text-white text-[11px] font-bold cursor-pointer"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteProfileId(null)}
                          className="px-1.5 py-0.5 text-[11px] text-neutral-300 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteProfileId(p.id)}
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-[#9DB4B9] hover:text-rose-400 transition cursor-pointer shrink-0"
                        aria-label={`Delete ${p.name}`}
                        title="Delete Profile"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )
                  )}
                </div>
              ))}
            </div>
          </div>

          {activeProfile && settings && (
            <div className="space-y-4 max-w-xl">
              <div className="flex items-center gap-2.5">
                <SettingsIcon className="w-5 h-5 text-[#A4C8E1]" />
                <h3 className="text-base font-bold text-[#F0F0F0]">Playback Preferences</h3>
              </div>
              <div className="p-5 rounded-2xl bg-white/[0.04] border border-white/[0.12] space-y-4 text-xs">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-[#F0F0F0] font-medium">Autoplay Next Episode</span>
                  <input
                    type="checkbox"
                    checked={settings.autoplay}
                    onChange={(e) => updateSettings({ autoplay: e.target.checked })}
                    className="w-4 h-4 accent-[#A4C8E1] rounded cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-[#F0F0F0] font-medium">Subtitles Enabled by Default</span>
                  <input
                    type="checkbox"
                    checked={settings.subtitles_enabled}
                    onChange={(e) => updateSettings({ subtitles_enabled: e.target.checked })}
                    className="w-4 h-4 accent-[#A4C8E1] rounded cursor-pointer"
                  />
                </label>
                <div className="space-y-1.5 pt-1">
                  <label htmlFor="pref-audio-lang" className="text-[#8FA8AD] block">
                    Preferred Audio Language
                  </label>
                  <select
                    id="pref-audio-lang"
                    value={settings.preferred_language}
                    onChange={(e) => updateSettings({ preferred_language: e.target.value })}
                    className="w-full bg-[#0B131B]/70 border border-white/[0.14] rounded-xl px-3 py-2 text-[#F0F0F0] focus:outline-none focus:border-white/[0.3] cursor-pointer"
                  >
                    <option value="en">English (US)</option>
                    <option value="hi">Hindi</option>
                    <option value="de">Deutsch</option>
                    <option value="es">Español</option>
                    <option value="fr">Français</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* Watch History */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Eye className="w-5 h-5 text-[#A4C8E1]" />
                <h3 className="text-base font-bold text-[#F0F0F0]">Watch History</h3>
              </div>
              {dedupedHistory.length > 0 && (
                confirmClearHistory ? (
                  <div className="flex items-center gap-2 bg-rose-500/15 border border-rose-400/35 rounded-xl px-2.5 py-1">
                    <span className="text-[11px] text-rose-200 font-medium">Clear all history?</span>
                    <button
                      type="button"
                      onClick={() => {
                        clearHistoryMutation.mutate();
                        setConfirmClearHistory(false);
                        triggerToast('Watch history cleared', 'info');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearHistory(false)}
                      className="px-2 py-1 text-[11px] text-neutral-300 hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearHistory(true)}
                    className="px-2.5 min-h-[36px] text-xs text-[#9DB4B9] hover:text-rose-400 transition cursor-pointer font-medium"
                  >
                    Clear History
                  </button>
                )
              )}
            </div>
            {dedupedHistory.length > 0 ? (
              <div className="space-y-2">
                {dedupedHistory.map((h) => {
                  const rawId = String(h.media_id || h.id);
                  const cleanId = rawId.split('_s')[0].split('-s')[0].split('_')[0].trim();
                  const mType = h.media_type === 'tv' ? 'tv' : 'movie';
                  const epMatch = rawId.match(/[_-]s(\d+)e(\d+)/i);
                  const seasonParam = h.season ?? (epMatch ? epMatch[1] : undefined);
                  const episodeParam = h.episode ?? (epMatch ? epMatch[2] : undefined);
                  const watchUrl =
                    mType === 'tv' && seasonParam && episodeParam
                      ? `/watch/tv/${cleanId}?season=${seasonParam}&episode=${episodeParam}`
                      : `/watch/${mType}/${cleanId}`;
                  return (
                    <div
                      key={h.id}
                      className="p-3.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.1] hover:border-white/[0.22] flex items-center justify-between transition group"
                    >
                      <Link href={watchUrl} className="flex items-center gap-3 min-w-0 flex-grow hover:opacity-90">
                        <div className="w-8 h-8 bg-white/[0.08] rounded-lg flex items-center justify-center text-[#A4C8E1] shrink-0 group-hover:bg-[#39AEA9]/20 group-hover:text-[#39AEA9] transition-colors border border-white/[0.1]">
                          <PlayCircle className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <h4 className="text-xs font-semibold text-[#F0F0F0] truncate max-w-sm group-hover:text-[#A4C8E1] transition-colors">
                            {h.title}
                          </h4>
                          <p className="text-[10px] text-[#8FA8AD] uppercase tracking-wider">
                            {mType} &middot; {Math.max(1, Math.round(Number(h.progress_percent || 0)))}% watched
                          </p>
                        </div>
                      </Link>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-[11px] text-[#8FA8AD] font-mono">
                          {new Date(h.watched_at).toLocaleDateString()}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteHistoryItemMutation.mutate(h.id);
                            triggerToast(`Removed "${h.title}" from history`, 'info');
                          }}
                          className="w-9 h-9 flex items-center justify-center rounded-lg text-[#9DB4B9] hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                          aria-label={`Remove ${h.title} from history`}
                          title="Remove from history"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="p-6 rounded-2xl bg-white/[0.03] border border-white/[0.08] text-center text-xs text-[#8FA8AD]">
                No watch history recorded yet.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ProfilePage() {
  return (
    <Suspense fallback={null}>
      <ProfilePageContent />
    </Suspense>
  );
}

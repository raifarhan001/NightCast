'use client';

import React, { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { useUserStore } from '../../../store/userStore';
import { apiFetch, TvDetail, ReviewItem, MediaItem, TrailerVideo } from '../../../lib/api';
import { ImageService } from '../../../lib/ImageService';
import { getSafeYouTubeKey } from '../../../lib/urlSafety';
import { DetailsSkeleton } from '../../../components/shared/Skeletons';
import { TvErrorBoundary } from '../../../components/shared/ErrorBoundaries';
import MovieRow from '../../../components/shared/MovieRow';
import EpisodeCard from '../../../components/shared/EpisodeCard';
import { Play, Star, Bookmark, BookmarkCheck, Clock, Calendar, Languages, Send, Sparkles, RotateCcw, Tv, Plus, Check, Clapperboard, Download, Share2, X, ListOrdered, Blend } from 'lucide-react';

function TvDetailsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { id } = useParams() as { id: string };
  const user = useUserStore((s) => s.user);
  const activeProfile = useUserStore((s) => s.activeProfile);

  const [activeSeason, setActiveSeason] = useState(1);
  const [ratingInput, setRatingInput] = useState(8.0);
  const [reviewInput, setReviewInput] = useState('');
  const [reviewSuccess, setReviewSuccess] = useState(false);
  const [showTrailerModal, setShowTrailerModal] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!showTrailerModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowTrailerModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showTrailerModal]);

  const { data: tv, isLoading, refetch: refetchTv } = useQuery<TvDetail>({
    queryKey: ['tv-details', id],
    queryFn: () => apiFetch(`/api/tmdb/tv/${id}`)
  });

  const { data: recommendations = [] } = useQuery<MediaItem[]>({
    queryKey: ['tv-recommendations', id],
    queryFn: () => apiFetch(`/api/tmdb/tv/${id}/recommendations`)
  });

  const { data: reviews = [], refetch: refetchReviews } = useQuery<ReviewItem[]>({
    queryKey: ['reviews-tv', id],
    queryFn: () => apiFetch(`/api/user/reviews/${id}`)
  });

  const { data: favorites = [] } = useQuery<any[]>({
    queryKey: ['favorites', activeProfile?.id],
    queryFn: () => apiFetch('/api/user/favorites', {
      headers: activeProfile ? { 'X-Profile-ID': activeProfile.id } : {}
    }),
    enabled: !!activeProfile
  });

  const { data: seasonDetails } = useQuery<any>({
    queryKey: ['tv-season', id, activeSeason],
    queryFn: () => apiFetch(`/api/tmdb/tv/${id}/season/${activeSeason}`),
    enabled: !!id
  });

  const isFavorite = favorites.some(fav => fav.media_id === id);

  const toggleFavoriteMutation = useMutation({
    mutationFn: () => {
      const headers: Record<string, string> = activeProfile ? { 'X-Profile-ID': activeProfile.id } : {};
      if (isFavorite) {
        return apiFetch(`/api/user/favorites/${id}`, { method: 'DELETE', headers });
      } else {
        return apiFetch('/api/user/favorites', {
          method: 'POST', headers,
          body: JSON.stringify({ media_id: id, media_type: 'tv', title: tv?.name || '', poster_path: tv?.poster_path || '' })
        });
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['favorites', activeProfile?.id] })
  });

  const createReviewMutation = useMutation({
    mutationFn: () => {
      const headers: Record<string, string> = activeProfile ? { 'X-Profile-ID': activeProfile.id } : {};
      return apiFetch('/api/user/reviews', {
        method: 'POST', headers,
        body: JSON.stringify({ media_id: id, media_type: 'tv', rating: ratingInput, review_text: reviewInput })
      });
    },
    onSuccess: () => {
      setReviewInput(''); setReviewSuccess(true); refetchReviews();
      setTimeout(() => setReviewSuccess(false), 3000);
    }
  });

  const handleReviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProfile) { router.push('/profile'); return; }
    createReviewMutation.mutate();
  };

  if (isLoading) return <DetailsSkeleton />;
  if (!tv) {
    return (
      <div className="w-full min-h-screen bg-[#0B131B] flex flex-col justify-center items-center text-center px-6">
        <div className="w-16 h-16 rounded-3xl bg-white/[0.04] backdrop-blur-2xl border border-white/[0.15] flex items-center justify-center text-[#A4C8E1] mb-5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.15),0_10px_30px_rgba(0,0,0,0.7)]">
          <Tv className="w-8 h-8 opacity-80" />
        </div>
        <h2 className="text-2xl font-bold font-display text-[#F0F0F0] mb-2">Show Details Not Found</h2>
        <p className="text-xs font-sans text-[#8FA8AD] max-w-sm mb-6">
          We couldn't load information for this TV series. It may have been removed or TMDB is temporarily unreachable.
        </p>
        <div className="flex items-center gap-3">
          <button
            onClick={() => refetchTv()}
            className="px-5 py-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[#F0F0F0] border border-white/[0.15] backdrop-blur-xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.15)] text-xs font-medium transition cursor-pointer flex items-center gap-2 active:scale-95"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Try Again</span>
          </button>
          <Link
            href="/"
            className="px-5 py-2.5 rounded-full bg-[#F0F0F0]/95 hover:bg-white text-[#0B131B] text-xs font-semibold backdrop-blur-xl border border-white/40 shadow-[inset_0_1px_1px_rgba(255,255,255,0.6),0_4px_20px_rgba(255,255,255,0.2)] transition cursor-pointer active:scale-95"
          >
            Explore Home
          </Link>
        </div>
      </div>
    );
  }

  const backdropUrl = ImageService.getBackdrop(tv.backdrop_path, 'w1280', tv.name);
  const posterUrl = ImageService.getPoster(tv.poster_path, 'w500', tv.name);
  const releaseYear = (tv.first_air_date || '').split('-')[0] || 'Upcoming';
  const isFutureRelease = tv.first_air_date ? new Date(tv.first_air_date).getTime() > Date.now() : false;
  const formattedReleaseDate = tv.first_air_date
    ? new Date(tv.first_air_date).toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' })
    : null;
  const rating = tv.vote_average && tv.vote_average > 0 ? tv.vote_average.toFixed(1) : null;
  const trailerKey = tv.videos?.results?.find((v: TrailerVideo) => v.type === 'Trailer' && v.site === 'YouTube')?.key;
  const languageName = tv.original_language === 'en'
    ? 'English'
    : (tv.spoken_languages?.[0]?.english_name || tv.original_language?.toUpperCase() || 'English');

  const seasons = tv.seasons || [{"season_number": 1, "episode_count": 8, "name": "Season 1"}];
  const selectedSeasonData = seasons.find((s) => s.season_number === activeSeason) || seasons[0];
  const episodes = seasonDetails?.episodes || selectedSeasonData?.episodes || Array.from({ length: selectedSeasonData?.episode_count || 8 }).map((_, i) => ({
    episode_number: i + 1,
    name: `Episode ${i + 1}`,
    overview: tv.overview ? `${tv.overview.slice(0, 140)}...` : `Episode ${i + 1} of Season ${activeSeason}.`,
    runtime: tv.episode_run_time?.[0] || null,
    still_path: tv.backdrop_path || null
  }));

  const handleShare = async () => {
    if (typeof window !== 'undefined') {
      if (navigator.share) {
        try {
          await navigator.share({
            title: tv?.name || 'Nightcast',
            text: `Watch ${tv?.name || 'this show'} on Nightcast`,
            url: window.location.href,
          });
          return;
        } catch {
          // User dismissed
        }
      }
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(window.location.href);
        setToastMessage('Link copied to clipboard!');
        setTimeout(() => setToastMessage(null), 2500);
      }
    }
  };

  const handleToggleFavorite = () => {
    if (!activeProfile) {
      router.push('/profile');
      return;
    }
    toggleFavoriteMutation.mutate();
  };

  return (
    <div className="w-full min-h-screen bg-[#07090D] text-[#F4F4F5] pb-28">
      {/* Cinematic Editorial Hero Banner */}
      <div className="relative w-full min-h-[72vh] md:min-h-[82vh] flex items-center select-none overflow-hidden pt-28 pb-16 md:py-32">
        {/* Full-bleed Backdrop Artwork */}
        <Image
          src={backdropUrl}
          alt={`${tv.name} backdrop`}
          fill
          priority
          placeholder="blur"
          blurDataURL={ImageService.getBlurHash()}
          className="object-cover object-top opacity-60 md:opacity-75"
        />

        {/* Seamless Vignettes */}
        {/* Left Dark Vignette */}
        <div className="absolute inset-0 bg-gradient-to-r from-[#07090D] via-[#07090D]/90 md:via-[#07090D]/75 to-transparent z-[1]" />
        {/* Bottom Smooth Blend */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#07090D] via-[#07090D]/60 to-transparent z-[1]" />
        {/* Top Navbar Shadow */}
        <div className="absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-[#07090D]/85 to-transparent z-[1]" />

        {/* Hero Content Overlay */}
        <div className="max-w-7xl mx-auto px-6 sm:px-8 md:px-12 w-full relative z-10">
          <div className="max-w-2xl space-y-4 md:space-y-5">
            {/* Editorial Display Serif Title */}
            <h1 className="font-serif text-4xl sm:text-6xl md:text-7xl font-normal tracking-[-0.02em] text-[#FAFAF9] drop-shadow-[0_6px_30px_rgba(0,0,0,0.92)] leading-[0.98]">
              {tv.name}
            </h1>

            {/* Rating Badge OR Clean Release Status Callout */}
            {rating ? (
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.06] border border-white/[0.12] text-xs font-mono">
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                <span className="text-white font-bold">{rating}</span>
                <span className="text-neutral-400">/ 10</span>
              </div>
            ) : isFutureRelease && formattedReleaseDate ? (
              <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/[0.05] border border-amber-400/25 text-xs text-neutral-200 backdrop-blur-md">
                <Calendar className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>
                  Scheduled series premiere: <strong className="text-amber-300 font-semibold">{formattedReleaseDate}</strong>
                </span>
              </div>
            ) : null}

            {/* Metadata Row: Year • Seasons • Language */}
            <div className="flex items-center gap-2.5 text-xs md:text-sm text-neutral-300 font-medium tracking-wide">
              <span>{releaseYear}</span>
              <span className="text-neutral-500">•</span>
              <span>{seasons.length} Season{seasons.length > 1 ? 's' : ''}</span>
              <span className="text-neutral-500">•</span>
              <span>{languageName}</span>
            </div>

            {/* Synopsis */}
            {tv.overview && (
              <p className="text-sm md:text-base text-neutral-300/90 leading-relaxed font-normal line-clamp-3 md:line-clamp-4 max-w-xl">
                {tv.overview}
              </p>
            )}

            {/* Genres Row */}
            {tv.genres && tv.genres.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {tv.genres.map((g: any) => (
                  <span
                    key={g.id}
                    className="px-3 py-1 rounded-full text-xs font-medium text-neutral-200 bg-white/[0.06] border border-white/[0.1] hover:border-[#39AEA9]/45 transition-colors"
                  >
                    {g.name}
                  </span>
                ))}
              </div>
            )}

            {/* Action Buttons Bar */}
            <div className="flex flex-wrap items-center gap-3 pt-3">
              {/* Watch Now Button */}
              <Link
                href={`/watch/tv/${id}?season=${activeSeason}&episode=1`}
                data-tv-initial="true"
                data-tv-card="true"
                className="inline-flex items-center gap-2.5 px-7 sm:px-8 py-3.5 bg-white hover:bg-neutral-200 text-black font-extrabold text-sm rounded-2xl shadow-[0_4px_24px_rgba(255,255,255,0.25)] transition-all cursor-pointer active:scale-95"
              >
                <Play className="w-5 h-5 fill-black text-black ml-0.5" />
                <span>Watch S{activeSeason} E1</span>
              </Link>

              {/* Watchlist (+ / ✓) */}
              <button
                onClick={handleToggleFavorite}
                disabled={toggleFavoriteMutation.isPending}
                title={isFavorite ? "In Watchlist" : "Add to Watchlist"}
                aria-label={isFavorite ? "In Watchlist" : "Add to Watchlist"}
                className={`w-12 h-12 rounded-2xl border flex items-center justify-center transition-all cursor-pointer active:scale-95 ${
                  isFavorite
                    ? "bg-[#39AEA9]/20 text-[#39AEA9] border-[#39AEA9]/50 shadow-[0_0_20px_rgba(57,174,169,0.3)]"
                    : "bg-white/[0.08] hover:bg-white/[0.16] border-white/15 text-white backdrop-blur-xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.15)]"
                }`}
              >
                {isFavorite ? <Check className="w-5 h-5" /> : <Plus className="w-5 h-5" />}
              </button>

              {/* Trailer Clapperboard */}
              {trailerKey && (
                <button
                  onClick={() => setShowTrailerModal(true)}
                  title="Watch Trailer Preview"
                  aria-label="Watch Trailer Preview"
                  className="w-12 h-12 rounded-2xl bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 backdrop-blur-xl flex items-center justify-center text-white transition-all cursor-pointer active:scale-95 shadow-[inset_0_1px_1px_rgba(255,255,255,0.15)]"
                >
                  <Clapperboard className="w-5 h-5 text-white/90" />
                </button>
              )}

              {/* Download */}
              <a
                href={`https://web.screenscape.fun/download/tv/${id}`}
                target="_blank"
                rel="noopener noreferrer"
                title="Download Options"
                aria-label="Download Options"
                className="w-12 h-12 rounded-2xl bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 backdrop-blur-xl flex items-center justify-center text-white transition-all cursor-pointer active:scale-95 shadow-[inset_0_1px_1px_rgba(255,255,255,0.15)]"
              >
                <Download className="w-5 h-5 text-white/90" />
              </a>

              {/* Share */}
              <button
                onClick={handleShare}
                title="Share Series"
                aria-label="Share Series"
                className="w-12 h-12 rounded-2xl bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 backdrop-blur-xl flex items-center justify-center text-white transition-all cursor-pointer active:scale-95 shadow-[inset_0_1px_1px_rgba(255,255,255,0.15)]"
              >
                <Share2 className="w-5 h-5 text-white/90" />
              </button>

              {/* Movie Order */}
              <Link
                href={`/ai/order?type=tv&id=${id}`}
                title="View Series & Universe Watch Order"
                className="h-12 px-4 rounded-2xl obsidian-glass hover:border-amber-400/55 inline-flex items-center gap-2 text-xs font-bold text-amber-300 hover:text-white transition-all cursor-pointer active:scale-95"
              >
                <ListOrdered className="w-4 h-4" />
                <span>Watch Order</span>
              </Link>

              {/* Blend */}
              <Link
                href={`/ai/blend?type=tv&id=${id}&title=${encodeURIComponent(tv.name || "")}`}
                title="Blend with another series or friend"
                className="h-12 px-4 rounded-2xl obsidian-glass hover:border-[#A4C8E1]/55 inline-flex items-center gap-2 text-xs font-bold text-[#A4C8E1] hover:text-white transition-all cursor-pointer active:scale-95"
              >
                <Blend className="w-4 h-4" />
                <span>Blend</span>
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* Trailer Modal */}
      {showTrailerModal && getSafeYouTubeKey(trailerKey) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Official Trailer"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 sm:p-6"
          onClick={() => setShowTrailerModal(false)}
        >
          <div
            className="relative w-full max-w-4xl aspect-video rounded-3xl overflow-hidden border border-white/20 bg-black shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setShowTrailerModal(false)}
              className="absolute top-4 right-4 z-10 w-10 h-10 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center border border-white/20 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#39AEA9]"
              title="Close Preview"
              aria-label="Close trailer modal"
            >
              <X className="w-5 h-5" />
            </button>
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${getSafeYouTubeKey(trailerKey)}?autoplay=1&controls=1`}
              title="Official Trailer"
              className="w-full h-full"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 px-4 py-2.5 rounded-xl bg-white text-black font-semibold text-xs shadow-2xl flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-600" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Chapter / Episode Selection */}
      <section className="max-w-7xl mx-auto px-6 md:px-12 mt-20 space-y-6">
        <div className="border-t border-white/[0.08] pt-10 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-5 w-1.5 rounded-full bg-gradient-to-b from-[#A4C8E1] to-[#39AEA9] shadow-[0_0_10px_rgba(57,174,169,0.7)]" />
            <div>
              <h3 className="font-display text-xl font-bold tracking-tight text-[#F0F0F0]">Episodes</h3>
              <p className="text-[10px] text-[#8FA8AD] font-mono font-medium tracking-[0.15em] uppercase mt-0.5">Chapter Selection</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 p-1 bg-white/[0.05] border border-white/[0.12] rounded-2xl backdrop-blur-xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.1)] overflow-x-auto no-scrollbar max-w-full">
            {seasons.map((s: any) => (
              <button
                key={s.season_number}
                onClick={() => setActiveSeason(s.season_number)}
                className={`px-4 py-2 rounded-xl text-xs font-mono font-bold tracking-wider transition-all border cursor-pointer active:scale-95 ${
                  activeSeason === s.season_number
                    ? 'bg-[#F0F0F0]/95 border-white/40 text-[#0B131B] backdrop-blur-xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.6),0_2px_10px_rgba(255,255,255,0.2)]'
                    : 'border-transparent bg-transparent text-[#8FA8AD] hover:text-[#F0F0F0] hover:bg-white/[0.08]'
                }`}
              >
                {s.name || `S${s.season_number}`}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3.5">
          {episodes.map((ep: any) => (
            <EpisodeCard
              key={ep.episode_number}
              episode={ep}
              seasonNumber={activeSeason}
              fallbackBackdrop={tv.backdrop_path || tv.poster_path}
              defaultRuntime={tv.episode_run_time?.[0]}
              href={`/watch/tv/${id}?season=${activeSeason}&episode=${ep.episode_number}`}
            />
          ))}
        </div>
      </section>

      {/* Cast Showcase */}
      {tv.cast && tv.cast.length > 0 && (
        <section className="max-w-7xl mx-auto px-6 md:px-12 mt-20">
          <div className="flex items-center gap-3 mb-6">
            <div className="h-5 w-1.5 rounded-full bg-gradient-to-b from-[#A4C8E1] to-[#39AEA9] shadow-[0_0_10px_rgba(57,174,169,0.7)]" />
            <div>
              <h3 className="font-display text-xl font-bold tracking-tight text-[#F0F0F0]">Cast</h3>
              <p className="text-[10px] text-[#8FA8AD] font-mono font-medium tracking-[0.15em] uppercase mt-0.5">Actors &amp; Roles</p>
            </div>
          </div>
          <div className="flex gap-5 overflow-x-auto no-scrollbar pb-2">
            {tv.cast.map((c: any, idx: number) => {
              const avatar = ImageService.getProfile(c.profile_path, c.name);
              return (
                <div key={idx} className="flex flex-col items-center shrink-0 w-28 gap-2 text-center">
                  <div className="relative w-16 h-16 rounded-2xl overflow-hidden border border-white/[0.15] bg-[#0F1622] shadow-md">
                    <Image src={avatar} alt={c.name} fill sizes="64px" className="object-cover" />
                  </div>
                  <div className="space-y-0.5 w-full">
                    <p className="text-xs font-bold text-[#F0F0F0] line-clamp-1">{c.name}</p>
                    <p className="text-[11px] font-sans text-[#9DB4B9] line-clamp-1">{c.character}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Official Preview */}
      {trailerKey && (
        <section className="max-w-7xl mx-auto px-6 md:px-12 mt-20">
          <div className="flex items-center gap-3 mb-6">
            <div className="h-5 w-1.5 rounded-full bg-gradient-to-b from-[#A4C8E1] to-[#39AEA9] shadow-[0_0_10px_rgba(57,174,169,0.7)]" />
            <div>
              <h3 className="font-display text-xl font-bold tracking-tight text-[#F0F0F0]">Official Preview</h3>
              <p className="text-[10px] text-[#8FA8AD] font-mono font-medium tracking-[0.15em] uppercase mt-0.5">Trailer</p>
            </div>
          </div>
          <div className="relative w-full aspect-video rounded-3xl overflow-hidden border border-white/[0.15] bg-[#0B131B]/70 backdrop-blur-3xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.15),0_25px_60px_rgba(0,0,0,0.9)]">
            <iframe
              src={`https://www.youtube.com/embed/${trailerKey}?autoplay=0&mute=1&controls=1`}
              title="Official Trailer"
              className="absolute top-0 left-0 w-full h-full"
              frameBorder="0"
              allowFullScreen
              style={{ border: 'none' }}
            />
          </div>
        </section>
      )}

      {/* Recommendations */}
      {recommendations.length > 0 && (
        <div className="mt-20">
          <MovieRow
            title="Recommended Masterpieces"
            items={recommendations.map(m => ({ ...m, media_type: 'tv' }))}
          />
        </div>
      )}

      {/* Editorial Critiques */}
      <section className="max-w-4xl mx-auto px-6 md:px-12 mt-20 space-y-8">
        <div className="border-t border-white/[0.08] pt-12">
          <div className="flex items-center gap-3 mb-2">
            <div className="h-5 w-1.5 rounded-full bg-gradient-to-b from-[#A4C8E1] to-[#39AEA9] shadow-[0_0_10px_rgba(57,174,169,0.7)]" />
            <h3 className="font-display text-2xl font-bold tracking-tight text-[#F0F0F0]">Editorial Critiques</h3>
          </div>
          <p className="text-xs text-[#9DB4B9] font-sans ml-4">Viewer Reviews</p>
        </div>

        {user && activeProfile ? (
          <form onSubmit={handleReviewSubmit} className="bg-[#0F1622] rounded-3xl p-6 sm:p-8 space-y-5 border border-white/[0.1] shadow-[0_20px_50px_rgba(0,0,0,0.6)]">
            <div className="flex items-center justify-between pb-4 border-b border-white/[0.08]">
              <div className="flex items-center gap-2 text-xs font-sans font-semibold text-[#A4C8E1]">
                <Sparkles className="w-4 h-4 text-[#A4C8E1]" />
                <span>Review as {activeProfile.name}</span>
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="tv-score-select" className="text-xs font-sans text-[#9DB4B9] cursor-pointer">
                  Score:
                </label>
                <select
                  id="tv-score-select"
                  aria-label="Score rating out of 10"
                  value={ratingInput}
                  onChange={(e) => setRatingInput(parseFloat(e.target.value))}
                  className="bg-[#07090D] border border-white/[0.15] text-[#F0F0F0] rounded-xl px-3 py-1.5 text-xs font-mono focus:outline-none focus:border-[#39AEA9] focus:ring-1 focus:ring-[#39AEA9]"
                >
                  {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map(v => (
                    <option key={v} value={v.toFixed(1)}>{v.toFixed(1)}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="tv-review-textarea" className="sr-only">
                Write your review
              </label>
              <textarea
                id="tv-review-textarea"
                value={reviewInput}
                onChange={(e) => setReviewInput(e.target.value)}
                placeholder="Share your thoughts on the series..."
                required
                rows={4}
                className="w-full bg-[#07090D]/90 border border-white/[0.15] rounded-2xl p-4 text-base sm:text-sm text-[#F0F0F0] placeholder-[#9DB4B9]/80 focus:outline-none focus:border-[#39AEA9] focus:ring-1 focus:ring-[#39AEA9] resize-none font-sans"
              />
            </div>
            <div className="flex items-center justify-between">
              {reviewSuccess ? (
                <span className="text-xs font-sans text-[#39AEA9] font-semibold">Review saved successfully.</span>
              ) : (
                <span />
              )}
              <button
                type="submit"
                disabled={createReviewMutation.isPending}
                className="flex items-center gap-2 px-6 min-h-[44px] py-2.5 rounded-full bg-[#F0F0F0] hover:bg-white text-[#0B131B] font-sans font-bold text-xs shadow-[0_4px_16px_rgba(240,240,240,0.25)] transition-all active:scale-[0.98] disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#39AEA9]"
              >
                <span>Submit Review</span>
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        ) : (
          <div className="bg-[#0F1622] rounded-2xl p-8 text-center border border-white/[0.1]">
            <p className="text-xs font-sans text-[#9DB4B9]">Sign in with a profile to publish a review.</p>
          </div>
        )}

        <div className="space-y-4">
          {reviews.length > 0 ? (
            reviews.map((r) => (
              <div key={r.id} className="bg-[#0F1622] rounded-2xl p-5 space-y-3.5 border border-white/[0.09] shadow-[0_10px_30px_rgba(0,0,0,0.4)]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-white/[0.07] border border-white/[0.12] flex items-center justify-center text-xs font-mono font-bold text-[#A4C8E1] uppercase">
                      {r.profile_name?.charAt(0) || 'A'}
                    </div>
                    <div>
                      <p className="text-xs font-bold text-[#F0F0F0]">{r.profile_name || 'Anonymous'}</p>
                      <p className="text-[11px] font-mono text-[#9DB4B9]">
                        {new Date(r.created_at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-400/10 border border-amber-400/25 text-amber-300 text-xs font-mono font-bold">
                    <Star className="w-3 h-3 fill-current" />
                    <span>{r.rating?.toFixed(1)}</span>
                  </div>
                </div>
                <p className="text-sm font-normal text-[#F0F0F0]/90 leading-relaxed font-sans">{r.review_text}</p>
              </div>
            ))
          ) : (
            <p className="text-xs font-sans text-[#9DB4B9] text-center py-8">No editorial reviews yet.</p>
          )}
        </div>
      </section>
    </div>
  );
}

export default function TvDetailsWrapper() {
  return (
    <TvErrorBoundary>
      <TvDetailsPage />
    </TvErrorBoundary>
  );
}

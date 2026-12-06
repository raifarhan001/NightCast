import { ZodMovieDetailSchema, ZodTvDetailSchema, ZodMediaListSchema, ZodTvSeasonDetailSchema } from './validation';
import { readWatchlistMap } from './progress';
const IS_SERVER = typeof window === 'undefined';

export const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://127.0.0.1:8001';

export interface MediaItem {
  id: string | number;
  media_type: 'movie' | 'tv';
  title?: string;
  name?: string;
  overview?: string;
  backdrop_path?: string;
  clean_backdrop_path?: string;
  logo_path?: string;
  has_en_title_backdrop?: boolean;
  poster_path?: string;
  vote_average?: number;
  release_date?: string;
  first_air_date?: string;
  genre_ids?: number[];
  score?: number; // AI score
  season?: number;
  episode?: number;
  progress_percent?: number;
  tagline?: string;
  ai_pitch?: string;
  ai_vibe_tag?: string;
}

export interface Profile {
  id: string;
  name: string;
  avatar_url: string;
}

export interface ContinueWatchingItem {
  id: string;
  media_id: string;
  media_type: 'movie' | 'tv';
  title: string;
  poster_path: string;
  season?: number;
  episode?: number;
  progress_percent: number;
  timestamp_seconds: number;
  duration_seconds: number;
  updated_at: string;
}

export interface Settings {
  theme: string;
  autoplay: boolean;
  subtitles_enabled: boolean;
  preferred_language: string;
}

export interface CastMember {
  name: string;
  character: string;
  profile_path: string | null;
}

export interface CrewMember {
  name: string;
  job: string;
}

export interface TrailerVideo {
  key: string;
  site: string;
  type: string;
}

export interface MovieDetail {
  id: number;
  imdb_id?: string | null;
  title: string;
  tagline?: string;
  overview: string;
  backdrop_path: string | null;
  poster_path: string | null;
  release_date: string;
  vote_average: number;
  runtime: number | null;
  genres: Array<{ id: number; name: string }>;
  original_language?: string;
  spoken_languages?: Array<{ english_name: string; name: string }>;
  cast?: CastMember[];
  crew?: CrewMember[];
  videos?: { results: TrailerVideo[] };
}

export interface TvEpisode {
  episode_number: number;
  name: string;
  overview: string;
}

export interface TvSeason {
  season_number: number;
  episode_count: number;
  name?: string;
  episodes?: TvEpisode[];
}

export interface TvDetail {
  id: number;
  name: string;
  tagline?: string;
  overview: string;
  backdrop_path: string | null;
  poster_path: string | null;
  first_air_date: string;
  vote_average: number;
  episode_run_time?: number[];
  genres: Array<{ id: number; name: string }>;
  original_language?: string;
  spoken_languages?: Array<{ english_name: string; name: string }>;
  cast?: CastMember[];
  crew?: CrewMember[];
  seasons?: TvSeason[];
  videos?: { results: TrailerVideo[] };
}

export interface ReviewItem {
  id: string;
  profile_id: string;
  profile_name?: string;
  media_id: string;
  media_type: string;
  rating: number;
  review_text: string;
  created_at: string;
}

export interface UserAccount {
  id: string;
  email: string;
  is_active: boolean;
  is_admin: boolean;
  created_at: string;
  profile_count: number;
  profiles: Array<{ id: string; name: string }>;
}

export interface UserStats {
  users: number;
  profiles: number;
  plays: number;
  reviews: number;
  favorites: number;
}

export interface SystemLog {
  timestamp: string;
  level: string;
  message: string;
}

// Token storage for cross-origin auth (SameSite=Lax blocks cookie on fetch)
const TOKEN_KEY = 'nightcast_token';

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const fromStorage = localStorage.getItem(TOKEN_KEY) || localStorage.getItem('nightcast_access_token') || localStorage.getItem('vidking_access_token');
    if (fromStorage) return fromStorage;

    // Check cookie fallback if storage is empty
    if (typeof document !== 'undefined') {
      const match = document.cookie.match(/(?:^|;\s*)nightcast_token=([^;]+)/);
      if (match) return decodeURIComponent(match[1]);
    }
    return null;
  } catch { return null; }
}

export function setStoredToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const isHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';
    const sec = isHttps ? '; Secure; SameSite=None' : '; SameSite=Lax';

    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem('nightcast_access_token', token);
      localStorage.setItem('nightcast_logged_in', '1');
      // Synchronize client-side cookies so Next.js Edge Middleware and server can see it immediately
      document.cookie = `nightcast_token=${encodeURIComponent(token)}; path=/; max-age=2592000${sec}`;
      document.cookie = `access_token=${encodeURIComponent(`Bearer ${token}`)}; path=/; max-age=2592000${sec}`;
    } else {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem('nightcast_access_token');
      localStorage.removeItem('vidking_access_token');
      localStorage.removeItem('nightcast_logged_in');
      // Expire the cookies across both names
      document.cookie = `nightcast_token=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT${sec}`;
      document.cookie = `access_token=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT${sec}`;
    }
  } catch {}
}

export function getBaseUrl(): string {
  // On server-side (SSR), use absolute API_BASE_URL to communicate directly with backend
  if (IS_SERVER) {
    return API_BASE_URL;
  }
  // On client-side (browser), use relative URL so calls route through Next.js proxy without CORS or cookie issues
  return '';
}

export async function apiFetch(endpoint: string, options: RequestInit = {}): Promise<any> {
  // Gracefully rewrite old api endpoints to API v1 prefix
  const cleanEndpoint = endpoint.startsWith('/api/') && !endpoint.startsWith('/api/v1/')
    ? endpoint.replace('/api/', '/api/v1/')
    : endpoint;
    
  const url = `${getBaseUrl()}${cleanEndpoint}`;
  
  options.credentials = 'include';
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> || {}),
  };
  
  // Attach stored token as Authorization header (works cross-origin without SameSite issues)
  const storedToken = getStoredToken();
  if (storedToken && !headers['Authorization']) {
    headers['Authorization'] = `Bearer ${storedToken}`;
  }

  // Attach active profile ID header if available so all backend calls are reliably profile-scoped
  if (!headers['X-Profile-ID'] && typeof window !== 'undefined') {
    try {
      const storedProfile = localStorage.getItem('active_profile');
      if (storedProfile) {
        const parsed = JSON.parse(storedProfile);
        if (parsed?.id) {
          headers['X-Profile-ID'] = String(parsed.id);
        }
      }
    } catch {}
  }
  options.headers = headers;

  const response = await fetch(url, options);
  
    if (!response.ok) {
    let errorDetail = 'API Request Failed';
    try {
      const errJson = await response.json();
      if (typeof errJson.detail === 'string') {
        errorDetail = errJson.detail;
      } else if (Array.isArray(errJson.detail)) {
        errorDetail = errJson.detail.map((e: any) => e.msg || JSON.stringify(e)).join(', ');
      } else if (errJson.detail) {
        errorDetail = JSON.stringify(errJson.detail);
      }
    } catch (_) {}

    // Clear stale stored token and profile state on any 401 auth failure (not login/register attempts)
    if (response.status === 401 && !cleanEndpoint.includes('/auth/login') && !cleanEndpoint.includes('/auth/register')) {
      setStoredToken(null);
      if (typeof window !== 'undefined') {
        const sec = window.location.protocol === 'https:' ? '; Secure; SameSite=None' : '; SameSite=Lax';
        localStorage.removeItem('active_profile');
        localStorage.removeItem('nightcast_logged_in');
        document.cookie = `profile_id=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT${sec}`;
        window.dispatchEvent(new CustomEvent('nightcast:auth-expired'));
      }
    }

    throw new Error(errorDetail);
  }
  
  if (response.status === 204) return null;
  const rawData = await response.json();
  
  if (rawData && typeof rawData === 'object' && rawData.status === 'error') {
    const errorMsg = rawData.message || rawData.detail || 'API Error';
    throw new Error(errorMsg);
  }
  
  // Apply Zod validation schemas to protect the UI components from undefined keys
  if (cleanEndpoint.includes('/tmdb/')) {
    // 0. TV Season Detail endpoint (must precede generic /tmdb/tv/ check)
    if (cleanEndpoint.includes('/season/')) {
      const itemData = (rawData && typeof rawData === 'object' && 'data' in rawData && rawData.data) ? rawData.data : rawData;
      const result = ZodTvSeasonDetailSchema.safeParse(itemData);
      if (result.success) return result.data;
      return itemData;
    }

    // 1. Movie Detail endpoint
    if (cleanEndpoint.includes('/tmdb/movie/') && !cleanEndpoint.includes('/recommendations') && !cleanEndpoint.includes('/streams')) {
      const itemData = (rawData && typeof rawData === 'object' && 'data' in rawData && rawData.data) ? rawData.data : rawData;
      const result = ZodMovieDetailSchema.safeParse(itemData);
      if (result.success) return result.data;
      const pathSegments = cleanEndpoint.split('/').filter(Boolean);
      const idIndex = pathSegments.findIndex(s => s === 'movie');
      const idString = idIndex !== -1 ? pathSegments[idIndex + 1] : '0';
      const parsedId = parseInt(idString, 10);
      return ZodMovieDetailSchema.parse({ id: isNaN(parsedId) ? 0 : parsedId });
    }
    
    // 2. TV Detail endpoint
    if (cleanEndpoint.includes('/tmdb/tv/') && !cleanEndpoint.includes('/recommendations') && !cleanEndpoint.includes('/streams') && !cleanEndpoint.includes('/season/')) {
      const itemData = (rawData && typeof rawData === 'object' && 'data' in rawData && rawData.data) ? rawData.data : rawData;
      const result = ZodTvDetailSchema.safeParse(itemData);
      if (result.success) return result.data;
      const pathSegments = cleanEndpoint.split('/').filter(Boolean);
      const idIndex = pathSegments.findIndex(s => s === 'tv');
      const idString = idIndex !== -1 ? pathSegments[idIndex + 1] : '0';
      const parsedId = parseInt(idString, 10);
      return ZodTvDetailSchema.parse({ id: isNaN(parsedId) ? 0 : parsedId });
    }
    
    // 3. Lists endpoints
    if (
      cleanEndpoint.includes('/trending') ||
      cleanEndpoint.includes('/popular') ||
      cleanEndpoint.includes('/top_rated') ||
      cleanEndpoint.includes('/search') ||
      cleanEndpoint.includes('/recommendations') ||
      cleanEndpoint.includes('/discover') ||
      Array.isArray(rawData) ||
      Array.isArray(rawData?.results) ||
      Array.isArray(rawData?.data)
    ) {
      const listData = Array.isArray(rawData)
        ? rawData
        : (Array.isArray(rawData?.results) ? rawData.results : (Array.isArray(rawData?.data) ? rawData.data : []));

      const result = ZodMediaListSchema.safeParse(listData);
      if (result.success) return result.data;

      if (Array.isArray(listData) && listData.length > 0) {
        return listData.map((item: any) => {
          const mType = item?.media_type === 'tv' ? 'tv' : 'movie';
          const fallbackDate = item?.release_date || item?.first_air_date || '';
          return {
            id: item?.id || Math.floor(Math.random() * 100000),
            media_type: mType,
            title: item?.title || item?.name || 'Untitled',
            name: item?.name || item?.title || 'Untitled',
            overview: item?.overview || '',
            backdrop_path: item?.backdrop_path || null,
            poster_path: item?.poster_path || null,
            vote_average: item?.vote_average || 0,
            release_date: item?.release_date || (mType === 'movie' ? fallbackDate : ''),
            first_air_date: mType === 'tv' ? (item?.first_air_date || fallbackDate) : '',
          };
        });
      }
      return [];
    }
  }
  
  return rawData;
}

// ---------------------------------------------------------------------------
// Nightcast AI Studio Types & Client Helpers
// ---------------------------------------------------------------------------

export interface AISeedInput {
  id?: string | number;
  media_type?: 'movie' | 'tv';
  title: string;
  poster_path?: string | null;
}

export interface MovieOrderEntry extends MediaItem {
  release_rank: number;
  chronological_rank: number;
  era_label: string;
  importance: 'essential' | 'recommended' | 'optional';
  importance_label: string;
  importance_color: string;
  why_watch_here: string;
  watch_note: string;
  is_seed?: boolean;
}

export interface MovieOrderResponse {
  seed: MediaItem & {
    genres?: string[];
    collection_name?: string | null;
  };
  universe_name: string;
  universe_summary: string;
  has_timeline_difference: boolean;
  recommended_mode: 'release' | 'chronological';
  generation_source?: 'gemini' | 'curated' | 'tmdb_fallback';
  total_entries: number;
  essential_count: number;
  entries: MovieOrderEntry[];
}

export interface MoodMatchPayload {
  mood?: string;
  goal?: 'match' | 'shift';
  pace?: number;
  darkness?: number;
  context?: string;
  media_type?: 'all' | 'movie' | 'tv';
  max_runtime?: number | null;
  language?: string;
  prompt?: string;
  refinement?: string;
  limit?: number;
}

export interface MoodMatchResponse {
  vibe: string;
  reasoning: string;
  mood_color?: string;
  playlist_tags?: string[];
  generation_source?: 'gemini' | 'curated' | 'tmdb_fallback';
  results: Array<MediaItem & { match_score?: number }>;
}

export interface PickForMePayload {
  time_budget: 'quick' | 'standard' | 'epic' | 'binge';
  company: 'solo' | 'date' | 'friends' | 'family';
  risk_mode: 'history' | 'masterpiece' | 'hidden_gem' | 'wildcard';
  exclude_ids?: Array<string | number>;
  seed_favorites?: AISeedInput[];
}

export interface PickedTitle extends MediaItem {
  runtime?: number | null;
  match_score?: number;
  headline?: string;
  reasons?: string[];
}

export interface PickForMeResponse {
  personal_note: string;
  generation_source?: 'gemini' | 'curated' | 'tmdb_fallback';
  spotlight: PickedTitle | null;
  backups: PickedTitle[];
}

export interface BlendRequestPayload {
  profile_a_id?: string;
  profile_b_id?: string;
  name_a?: string;
  name_b?: string;
  seeds_a?: AISeedInput[];
  seeds_b?: AISeedInput[];
  spice?: number;
  media_type?: 'all' | 'movie' | 'tv';
  limit?: number;
}

export interface BlendRecommendation extends MediaItem {
  match_a?: number;
  match_b?: number;
  bridge_reason?: string;
}

export interface BlendResponse {
  code?: string;
  status?: 'waiting' | 'completed';
  blend_title: string;
  compatibility_score: number;
  summary: string;
  generation_source?: 'gemini' | 'curated' | 'tmdb_fallback';
  person_a: {
    name: string;
    vibe: string;
    seeds: AISeedInput[];
  };
  person_b: {
    name: string;
    vibe: string;
    seeds: AISeedInput[];
  };
  shared_vibes: string[];
  results: BlendRecommendation[];
}

export interface BlendInviteResponse {
  code: string;
  status: string;
  creator_name: string;
  creator_seeds: AISeedInput[];
  spice_level: number;
  share_path: string;
}

export function getLocalGuestSeeds(maxItems: number = 8): AISeedInput[] {
  if (typeof window === 'undefined') return [];
  const seeds: AISeedInput[] = [];
  const seen = new Set<string>();
  try {
    const parsed = readWatchlistMap();
    const list = Object.values(parsed || {});
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const title = item.title;
      const id = String(item.media_id || item.id || '');
      if (title && !seen.has(title.toLowerCase())) {
        seen.add(title.toLowerCase());
        seeds.push({
          id: id || undefined,
          media_type: item.media_type === 'tv' ? 'tv' : 'movie',
          title,
          poster_path: item.poster_path || null,
        });
      }
      if (seeds.length >= maxItems) return seeds;
    }
  } catch {}
  return seeds;
}

export async function fetchMovieOrder(mediaType: 'movie' | 'tv', tmdbId: string | number): Promise<MovieOrderResponse> {
  return apiFetch(`/api/v1/ai/movie-order/${mediaType}/${tmdbId}`);
}

export async function fetchMoodMatch(payload: MoodMatchPayload): Promise<MoodMatchResponse> {
  return apiFetch('/api/v1/ai/mood-match', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchPickForMe(payload: PickForMePayload): Promise<PickForMeResponse> {
  return apiFetch('/api/v1/ai/pick-for-me', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchBlend(payload: BlendRequestPayload): Promise<BlendResponse> {
  return apiFetch('/api/v1/ai/blend', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function createBlendInvite(payload: {
  profile_id?: string;
  creator_name?: string;
  seeds?: AISeedInput[];
  spice?: number;
}): Promise<BlendInviteResponse> {
  return apiFetch('/api/v1/ai/blend/invite', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function joinBlendInvite(
  code: string,
  payload: {
    profile_id?: string;
    partner_name?: string;
    seeds?: AISeedInput[];
    spice?: number;
    media_type?: 'all' | 'movie' | 'tv';
  }
): Promise<BlendResponse> {
  return apiFetch(`/api/v1/ai/blend/join/${encodeURIComponent(code.trim())}`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function getBlendSession(code: string): Promise<any> {
  return apiFetch(`/api/v1/ai/blend/${encodeURIComponent(code.trim())}`);
}

// --- Watch Party Types & Client ---
export interface WatchPartyParticipant {
  member_id: string;
  name: string;
  is_host: boolean;
  last_seen: string;
}

export interface WatchPartyMessage {
  id: string;
  member_id: string;
  sender: string;
  text: string;
  kind: 'chat' | 'system';
  created_at: string;
}

export interface WatchPartyReactionItem {
  id: string;
  emoji: string;
  sender: string;
  ts: number;
}

export interface WatchPartyRoom {
  code: string;
  media_id: string;
  media_type: 'movie' | 'tv' | 'anime';
  title: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  season: number;
  episode: number;
  host_name: string;
  host_member_id: string;
  viewer_member_id?: string;
  is_host?: boolean;
  is_playing: boolean;
  position_seconds: number;
  estimated_position_seconds: number;
  playback_updated_at: string;
  revision: number;
  participants: WatchPartyParticipant[];
  messages: WatchPartyMessage[];
  reactions: WatchPartyReactionItem[];
  expires_at?: string | null;
  server_now: string;
}

export interface WatchPartyUnchangedPoll {
  unchanged: true;
  revision: number;
  is_playing: boolean;
  estimated_position_seconds: number;
  participants: WatchPartyParticipant[];
  server_now: string;
}

export async function createWatchParty(payload: {
  media_id: string | number;
  media_type: 'movie' | 'tv' | 'anime';
  title: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  season?: number;
  episode?: number;
  host_name?: string;
  client_id: string;
  initial_seconds?: number;
}): Promise<WatchPartyRoom> {
  return apiFetch('/api/v1/party/create', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function getWatchParty(
  code: string,
  sinceRev: number = 0,
  clientId: string = '',
  viewerName: string = ''
): Promise<WatchPartyRoom | WatchPartyUnchangedPoll> {
  const qs = new URLSearchParams();
  if (sinceRev > 0) qs.set('since_rev', String(sinceRev));
  if (clientId) qs.set('client_id', clientId);
  if (viewerName) qs.set('viewer_name', viewerName);
  const query = qs.toString();
  return apiFetch(`/api/v1/party/${encodeURIComponent(code.trim())}${query ? `?${query}` : ''}`);
}

export async function joinWatchParty(
  code: string,
  payload: { client_id: string; name?: string }
): Promise<WatchPartyRoom> {
  return apiFetch(`/api/v1/party/${encodeURIComponent(code.trim())}/join`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function syncWatchParty(
  code: string,
  payload: {
    client_id: string;
    sender_name?: string;
    is_playing: boolean;
    position_seconds: number;
    season?: number;
    episode?: number;
    event: 'play' | 'pause' | 'seek' | 'episode' | 'countdown' | 'heartbeat';
  }
): Promise<WatchPartyRoom> {
  return apiFetch(`/api/v1/party/${encodeURIComponent(code.trim())}/sync`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function postPartyChat(
  code: string,
  payload: { client_id: string; sender: string; text: string }
): Promise<WatchPartyRoom> {
  return apiFetch(`/api/v1/party/${encodeURIComponent(code.trim())}/chat`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function postPartyReaction(
  code: string,
  payload: { client_id: string; sender?: string; emoji: '🔥' | '😂' | '🤯' | '💔' | '👏' | '🍿' }
): Promise<WatchPartyRoom> {
  return apiFetch(`/api/v1/party/${encodeURIComponent(code.trim())}/react`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function leaveWatchParty(
  code: string,
  payload: { client_id: string; name?: string }
): Promise<void> {
  await apiFetch(`/api/v1/party/${encodeURIComponent(code.trim())}/leave`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}



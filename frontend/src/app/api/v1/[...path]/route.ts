import { NextRequest, NextResponse } from 'next/server';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

const BACKEND_URL = (
  process.env.BACKEND_URL ||
  process.env.NEXT_PUBLIC_API_BASE_URL ||
  'http://127.0.0.1:8001'
).replace(/\/+$/, '');

function isSafeProxyPath(pathname: string): boolean {
  if (!pathname.startsWith('/api/v1/')) return false;
  if (pathname.includes('..') || pathname.includes('\\') || /%2e|%5c/i.test(pathname)) {
    return false;
  }
  return true;
}

function buildForwardHeaders(req: NextRequest, hasBody: boolean = false): Record<string, string> {
  const headers: Record<string, string> = {};

  const incomingContentType = req.headers.get('content-type');
  if (incomingContentType) {
    headers['Content-Type'] = incomingContentType;
  } else if (hasBody) {
    headers['Content-Type'] = 'application/json';
  }

  const auth = req.headers.get('authorization');
  if (auth) headers['Authorization'] = auth;

  const profileId = req.headers.get('x-profile-id');
  if (profileId) headers['X-Profile-ID'] = profileId;

  const cookie = req.headers.get('cookie');
  if (cookie) headers['Cookie'] = cookie;

  const vercelIp = req.headers.get('x-vercel-forwarded-for');
  if (vercelIp) {
    headers['x-vercel-forwarded-for'] = vercelIp;
  }

  return headers;
}

function copyResponseHeaders(res: Response, target: Headers): void {
  if (typeof (res.headers as any).getSetCookie === 'function') {
    const cookies: string[] = (res.headers as any).getSetCookie();
    cookies.forEach((cookie) => target.append('set-cookie', cookie));
  } else {
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) target.set('set-cookie', setCookie);
  }

  const cacheControl = res.headers.get('cache-control');
  if (cacheControl) target.set('cache-control', cacheControl);

  const contentType = res.headers.get('content-type');
  if (contentType) target.set('content-type', contentType);
}

function createProxiedResponse(res: Response, data: any, status: number) {
  let nextRes: NextResponse;
  if (status === 204 || status === 205 || data === null) {
    nextRes = new NextResponse(null, { status });
  } else {
    nextRes = NextResponse.json(data, { status });
  }
  copyResponseHeaders(res, nextRes.headers);
  return nextRes;
}

const TMDB_API_KEY = process.env.TMDB_API_KEY || '';

const SAFE_TMDB_PATH_REGEX =
  /^\/(trending(\/(all|movie|tv)(\/(day|week))?)?|popular|(movie|tv)\/(popular|top_rated|now_playing)|top_rated|search(\/(multi|movie|tv|person))?|discover\/(movie|tv)|(movie|tv)\/\d+(\/recommendations|\/similar|\/season\/\d+)?)$/;

let _EDGE_FEED_CACHE: { data: any; timestamp: number } | null = null;

async function buildDirectHomeFeed() {
  if (!TMDB_API_KEY) return null;
  if (_EDGE_FEED_CACHE && Date.now() - _EDGE_FEED_CACHE.timestamp < 1000 * 60 * 15) {
    return _EDGE_FEED_CACHE.data;
  }

  const categories: Record<string, string> = {
    top_picks: '/trending/all/week',
    new_movies: '/movie/now_playing',
    popular_tv: '/tv/popular',
    action_movies: '/discover/movie?with_genres=28',
    comedy_movies: '/discover/movie?with_genres=35',
    drama_movies: '/discover/movie?with_genres=18',
    horror_movies: '/discover/movie?with_genres=27',
    scifi_movies: '/discover/movie?with_genres=878',
    thriller_movies: '/discover/movie?with_genres=53',
    romance_movies: '/discover/movie?with_genres=10749',
    animation_movies: '/discover/movie?with_genres=16',
    crime_movies: '/discover/movie?with_genres=80',
    documentary_movies: '/discover/movie?with_genres=99',
    ai_movie_suggestions: '/discover/movie?sort_by=vote_average.desc&vote_count.gte=2500',
    ai_series_suggestions: '/discover/tv?sort_by=vote_average.desc&vote_count.gte=1000',
  };

  const results: Record<string, any[]> = {};
  await Promise.all(
    Object.entries(categories).map(async ([key, path]) => {
      try {
        const sep = path.includes('?') ? '&' : '?';
        const url = `https://api.themoviedb.org/3${path}${sep}api_key=${encodeURIComponent(TMDB_API_KEY)}`;
        const res = await fetch(url, {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
          signal: AbortSignal.timeout(6000),
        });
        if (res.ok) {
          const json = await res.json();
          results[key] = json.results || [];
        } else {
          results[key] = [];
        }
      } catch {
        results[key] = [];
      }
    })
  );

  if (results.top_picks && results.top_picks.length > 0) {
    _EDGE_FEED_CACHE = { data: results, timestamp: Date.now() };
  }
  return results;
}

async function fetchFromTmdbDirect(pathname: string, searchParams: URLSearchParams) {
  if (!TMDB_API_KEY) return null;
  try {
    if (pathname === '/api/v1/tmdb/home_feed') {
      return await buildDirectHomeFeed();
    }

    if (!pathname.startsWith('/api/v1/tmdb/')) return null;
    let tmdbSubPath = pathname.slice('/api/v1/tmdb'.length);
    if (!SAFE_TMDB_PATH_REGEX.test(tmdbSubPath)) {
      return null;
    }

    const forwardParams = new URLSearchParams();
    searchParams.forEach((val, key) => {
      if (key !== 'api_key') {
        forwardParams.set(key, val);
      }
    });

    // Map NightCast backend convenience endpoints to official TMDB v3 paths
    let returnResultsArray = false;
    if (tmdbSubPath === '/popular') {
      const mtype = searchParams.get('media_type') === 'tv' ? 'tv' : 'movie';
      tmdbSubPath = `/${mtype}/popular`;
      forwardParams.delete('media_type');
      returnResultsArray = true;
    } else if (tmdbSubPath === '/top_rated') {
      const mtype = searchParams.get('media_type') === 'tv' ? 'tv' : 'movie';
      tmdbSubPath = `/${mtype}/top_rated`;
      forwardParams.delete('media_type');
      returnResultsArray = true;
    } else if (tmdbSubPath === '/trending') {
      const mtype = ['movie', 'tv', 'all'].includes(searchParams.get('media_type') || '')
        ? searchParams.get('media_type')
        : 'all';
      const win = searchParams.get('time_window') === 'week' ? 'week' : 'day';
      tmdbSubPath = `/trending/${mtype}/${win}`;
      forwardParams.delete('media_type');
      forwardParams.delete('time_window');
      returnResultsArray = true;
    } else if (tmdbSubPath === '/search') {
      const mtype = ['movie', 'tv', 'person', 'multi'].includes(searchParams.get('media_type') || '')
        ? searchParams.get('media_type')
        : 'multi';
      tmdbSubPath = `/search/${mtype}`;
      forwardParams.delete('media_type');
      returnResultsArray = true;
    } else if (/^\/(movie|tv)\/\d+$/.test(tmdbSubPath)) {
      forwardParams.set('append_to_response', 'credits,videos');
    }

    const url = new URL(`https://api.themoviedb.org/3${tmdbSubPath}`);
    forwardParams.forEach((val, key) => url.searchParams.set(key, val));
    url.searchParams.set('api_key', TMDB_API_KEY);

    const tmdbRes = await fetch(url.toString(), {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (!tmdbRes.ok) return null;
    const json = await tmdbRes.json();
    if (returnResultsArray && json && Array.isArray(json.results)) {
      return json.results;
    }
    return json;
  } catch (err) {
    console.warn('Direct TMDB fallback failed:', err);
    return null;
  }
}

export async function GET(req: NextRequest) {
  const pathname = req.nextUrl.pathname;
  if (!isSafeProxyPath(pathname)) {
    return NextResponse.json({ detail: 'Invalid API path' }, { status: 400 });
  }
  const search = req.nextUrl.search;
  const isTmdbRoute = pathname.startsWith('/api/v1/tmdb/');
  const isAiRoute = pathname.startsWith('/api/v1/ai/');

  try {
    const backendUrl = `${BACKEND_URL}${pathname}${search}`;
    const isHomeFeed = pathname.includes('/tmdb/home_feed');
    const fetchTimeout = isAiRoute ? 45000 : isHomeFeed ? 15000 : isTmdbRoute ? 10000 : 12000;

    const res = await fetch(backendUrl, {
      headers: buildForwardHeaders(req, false),
      cache: 'no-store',
      signal: AbortSignal.timeout(fetchTimeout),
    });

    if (res.status === 204 || res.status === 205) {
      return createProxiedResponse(res, null, res.status);
    }

    if (res.ok) {
      // Stream body directly without redundant JSON parse/re-stringify
      const headers = new Headers();
      copyResponseHeaders(res, headers);
      if (!headers.has('content-type')) {
        headers.set('content-type', 'application/json');
      }
      return new NextResponse(res.body, { status: res.status, headers });
    }

    if (isTmdbRoute && res.status >= 500) {
      const directData = await fetchFromTmdbDirect(pathname, req.nextUrl.searchParams);
      if (directData) return NextResponse.json(directData);
    }

    const data = await res.json().catch(() => ({ detail: res.statusText }));
    return createProxiedResponse(res, data, res.status);
  } catch (err: any) {
    if (isTmdbRoute) {
      const directData = await fetchFromTmdbDirect(pathname, req.nextUrl.searchParams);
      if (directData) return NextResponse.json(directData);
    }

    console.error('Proxy GET error:', err);
    return NextResponse.json({ detail: 'Backend service unavailable', results: [] }, { status: 502 });
  }
}

async function forwardWithBody(req: NextRequest, method: 'POST' | 'PUT' | 'PATCH') {
  try {
    const pathname = req.nextUrl.pathname;
    if (!isSafeProxyPath(pathname)) {
      return NextResponse.json({ detail: 'Invalid API path' }, { status: 400 });
    }
    const search = req.nextUrl.search;
    const rawBody = await req.text();
    const backendUrl = `${BACKEND_URL}${pathname}${search}`;
    const timeoutMs = pathname.includes('/ai/') ? 50000 : 20000;

    const res = await fetch(backendUrl, {
      method,
      headers: buildForwardHeaders(req, true),
      body: rawBody || '{}',
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status === 204 || res.status === 205) {
      return createProxiedResponse(res, null, res.status);
    }

    const data = await res.json().catch(() => ({ detail: res.statusText }));
    return createProxiedResponse(res, data, res.status);
  } catch (err: any) {
    console.error(`Proxy ${method} error:`, err);
    return NextResponse.json({ detail: 'Backend service unavailable', status: 'error' }, { status: 502 });
  }
}

export async function POST(req: NextRequest) {
  return forwardWithBody(req, 'POST');
}

export async function PUT(req: NextRequest) {
  return forwardWithBody(req, 'PUT');
}

export async function PATCH(req: NextRequest) {
  return forwardWithBody(req, 'PATCH');
}

export async function DELETE(req: NextRequest) {
  try {
    const pathname = req.nextUrl.pathname;
    if (!isSafeProxyPath(pathname)) {
      return NextResponse.json({ detail: 'Invalid API path' }, { status: 400 });
    }
    const search = req.nextUrl.search;
    const backendUrl = `${BACKEND_URL}${pathname}${search}`;
    const res = await fetch(backendUrl, {
      method: 'DELETE',
      headers: buildForwardHeaders(req, false),
      signal: AbortSignal.timeout(15000),
    });

    if (res.status === 204 || res.status === 205) {
      return createProxiedResponse(res, null, res.status);
    }

    const data = await res.json().catch(() => ({ detail: res.statusText }));
    return createProxiedResponse(res, data, res.status);
  } catch (err: any) {
    console.error('Proxy DELETE error:', err);
    return NextResponse.json({ detail: 'Backend service unavailable', status: 'error' }, { status: 502 });
  }
}

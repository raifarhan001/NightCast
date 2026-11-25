import { NextRequest, NextResponse } from 'next/server';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

const BACKEND_URL = (
  process.env.NEXT_PUBLIC_API_BASE_URL ||
  process.env.BACKEND_URL ||
  'http://127.0.0.1:8001'
).replace(/\/+$/, '');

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

  // Forward only platform-verified client IP, never arbitrary client-spoofable X-Forwarded-For
  const vercelIp = req.headers.get('x-vercel-forwarded-for');
  if (vercelIp) {
    headers['x-vercel-forwarded-for'] = vercelIp;
  }
  const realIp = (req as any).ip;
  if (realIp) {
    headers['X-Real-IP'] = String(realIp);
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
  /^\/(trending\/(all|movie|tv)\/(day|week)|(movie|tv)\/(popular|top_rated|now_playing)|discover\/(movie|tv)|search\/(multi|movie|tv|person)|(movie|tv)\/\d+(\/recommendations|\/similar|\/season\/\d+)?)$/;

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
    if (pathname.includes('/tmdb/home_feed')) {
      return await buildDirectHomeFeed();
    }

    const tmdbPrefixIndex = pathname.indexOf('/tmdb/');
    if (tmdbPrefixIndex === -1) return null;
    const tmdbSubPath = pathname.slice(tmdbPrefixIndex + 5);
    if (!SAFE_TMDB_PATH_REGEX.test(tmdbSubPath)) {
      return null;
    }

    const url = new URL(`https://api.themoviedb.org/3${tmdbSubPath}`);
    searchParams.forEach((val, key) => {
      if (key !== 'api_key') {
        url.searchParams.set(key, val);
      }
    });
    url.searchParams.set('api_key', TMDB_API_KEY);

    const tmdbRes = await fetch(url.toString(), {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (!tmdbRes.ok) return null;
    return await tmdbRes.json();
  } catch (err) {
    console.warn('Direct TMDB fallback failed:', err);
    return null;
  }
}

export async function GET(req: NextRequest) {
  const pathname = req.nextUrl.pathname;
  const search = req.nextUrl.search;
  const isTmdbRoute = pathname.includes('/tmdb/');
  const isAiRoute = pathname.includes('/ai/');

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
    return NextResponse.json({ detail: err?.message || 'Proxy GET failed', results: [] }, { status: 502 });
  }
}

async function forwardWithBody(req: NextRequest, method: 'POST' | 'PUT' | 'PATCH') {
  try {
    const pathname = req.nextUrl.pathname;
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
    return NextResponse.json({ detail: err?.message || `Proxy ${method} failed`, status: 'error' }, { status: 502 });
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
    return NextResponse.json({ detail: err?.message || 'Proxy DELETE failed', status: 'error' }, { status: 502 });
  }
}

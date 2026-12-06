import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

function decodeBase64Url(input: string): Uint8Array<ArrayBuffer> {
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
  const binary = atob(padded);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(new ArrayBuffer(view.byteLength));
  copy.set(view);
  return copy.buffer;
}

async function verifyJwtAndExtractPayload(rawToken: string | undefined | null): Promise<Record<string, any> | null> {
  if (!rawToken || rawToken === 'null' || rawToken === 'undefined') return null;
  let token = rawToken.trim();
  if (token.startsWith('Bearer ')) {
    token = token.slice(7).trim();
  } else if (token.startsWith('Bearer%20')) {
    token = token.slice(9).trim();
  }
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const headerBytes = decodeBase64Url(parts[0]);
    const header = JSON.parse(new TextDecoder().decode(headerBytes));
    if (!header || header.alg !== 'HS256') return null;

    const payloadBytes = decodeBase64Url(parts[1]);
    const payload = JSON.parse(new TextDecoder().decode(payloadBytes));
    if (!payload || typeof payload !== 'object' || !payload.sub) return null;

    // Require numeric expiration claim
    if (typeof payload.exp !== 'number') return null;
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (nowSeconds >= payload.exp) return null;

    // Fail-closed in production when JWT_SECRET is absent; verify HS256 cryptographic signature
    const secret = process.env.JWT_SECRET?.trim();
    if (!secret) {
      if (process.env.NODE_ENV === 'production') return null;
      return payload;
    }

    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      toArrayBuffer(encoder.encode(secret)),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const signatureBytes = decodeBase64Url(parts[2]);
    const dataBytes = encoder.encode(`${parts[0]}.${parts[1]}`);
    const verified = await crypto.subtle.verify(
      'HMAC',
      key,
      signatureBytes.buffer,
      toArrayBuffer(dataBytes)
    );
    if (!verified) return null;

    return payload;
  } catch {
    return null;
  }
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  const rawToken =
    request.cookies.get('access_token')?.value ||
    request.cookies.get('nightcast_token')?.value;

  const payload = await verifyJwtAndExtractPayload(rawToken);
  const isAuthenticated = Boolean(payload);

  const isAuthRoute = pathname === '/login' || pathname === '/signup' || pathname === '/register';
  const isProtectedRoute = pathname.startsWith('/profile') || pathname.startsWith('/admin');

  if (isAuthenticated && pathname.startsWith('/admin') && payload?.is_admin !== true) {
    return NextResponse.redirect(new URL('/', request.url));
  }

  if (isAuthenticated && isAuthRoute) {
    return NextResponse.redirect(new URL('/', request.url));
  }

  if (!isAuthenticated && isProtectedRoute) {
    const returnUrl = encodeURIComponent(`${pathname}${search}`);
    const loginUrl = new URL(`/login?redirect=${returnUrl}`, request.url);
    const response = NextResponse.redirect(loginUrl);
    if (rawToken) {
      response.cookies.delete('nightcast_token');
      response.cookies.delete('access_token');
    }
    return response;
  }

  if (!isAuthenticated && isAuthRoute && rawToken) {
    const response = NextResponse.next();
    response.cookies.delete('nightcast_token');
    response.cookies.delete('access_token');
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/profile/:path*',
    '/profile',
    '/admin/:path*',
    '/admin',
    '/login',
    '/signup',
    '/register',
  ],
};

/**
 * Shared client/server URL & embed safety helpers.
 */

export function getSafeRedirectTarget(rawReturnUrl: string | null | undefined): string {
  if (!rawReturnUrl) return "/";
  try {
    const decoded = decodeURIComponent(rawReturnUrl).trim();
    // Reject protocol-relative (//evil.com), backslash (/\evil.com), absolute URLs, and auth loops
    if (
      !decoded.startsWith("/") ||
      decoded.startsWith("//") ||
      decoded.startsWith("/\\") ||
      decoded.startsWith("/login") ||
      decoded.startsWith("/signup") ||
      decoded.startsWith("/register")
    ) {
      return "/";
    }
    return decoded;
  } catch {
    return "/";
  }
}

const YOUTUBE_ID_REGEX = /^[A-Za-z0-9_-]{6,20}$/;

export function getSafeYouTubeKey(rawKey: string | null | undefined): string | null {
  if (!rawKey || typeof rawKey !== "string") return null;
  const trimmed = rawKey.trim();
  return YOUTUBE_ID_REGEX.test(trimmed) ? trimmed : null;
}

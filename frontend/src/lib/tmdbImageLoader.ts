import type { ImageLoaderProps } from "next/image";

const TMDB_PREFIX = "https://image.tmdb.org/t/p/";

export default function tmdbImageLoader({ src, width }: ImageLoaderProps): string {
  if (!src || !src.startsWith(TMDB_PREFIX)) {
    return src;
  }

  // Extract file path after /t/p/<size>/
  const rest = src.slice(TMDB_PREFIX.length);
  const slashIndex = rest.indexOf("/");
  if (slashIndex === -1) return src;
  const filePath = rest.slice(slashIndex); // includes leading '/'

  // Preserve SVG/transparent logos at appropriate widths
  let targetSize = "w1280";
  if (width <= 185) targetSize = "w185";
  else if (width <= 342) targetSize = "w300";
  else if (width <= 500) targetSize = "w500";
  else if (width <= 780) targetSize = "w780";

  return `${TMDB_PREFIX}${targetSize}${filePath}`;
}

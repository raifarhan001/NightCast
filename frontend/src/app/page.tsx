import React from "react";
import HomePageClient from "../components/home/HomePageClient";

export const dynamic = "force-dynamic";

async function fetchInitialHomeFeed(): Promise<any> {
  const baseUrl =
    process.env.BACKEND_URL ||
    process.env.NEXT_PUBLIC_API_BASE_URL ||
    "http://127.0.0.1:8001";
  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/api/v1/tmdb/home_feed`, {
      cache: "no-store",
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export default async function HomePage() {
  const initialFeed = await fetchInitialHomeFeed();
  return <HomePageClient initialFeed={initialFeed} />;
}

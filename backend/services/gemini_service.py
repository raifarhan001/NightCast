import asyncio
import hashlib
import json
import logging
import random
from typing import Any, Dict, List, Optional, Set
import httpx

from config import settings
from services.redis_service import redis_cache
from services.tmdb_service import MOCK_MOVIES, MOCK_TV, tmdb_client

logger = logging.getLogger("nightcast_gemini")

GEMINI_MODEL_CANDIDATES = [
    "gemini-3.5-flash-lite",
    "gemini-flash-lite-latest",
]

_gemini_client: Optional[httpx.AsyncClient] = None
_gemini_client_loop: Optional[asyncio.AbstractEventLoop] = None


def _get_gemini_client() -> httpx.AsyncClient:
    global _gemini_client, _gemini_client_loop
    loop = asyncio.get_running_loop()
    if _gemini_client is None or _gemini_client.is_closed or _gemini_client_loop is not loop:
        _gemini_client = httpx.AsyncClient(timeout=25.0)
        _gemini_client_loop = loop
    return _gemini_client


async def close_gemini_client() -> None:
    """Close shared Gemini httpx.AsyncClient during application shutdown."""
    global _gemini_client, _gemini_client_loop
    client = _gemini_client
    _gemini_client = None
    _gemini_client_loop = None
    if client is not None and not client.is_closed:
        try:
            await client.aclose()
        except Exception:
            pass


def _safe_int(value: Any, default: int, lo: Optional[int] = None, hi: Optional[int] = None) -> int:
    """Parse potentially messy LLM/numeric outputs into bounded integers without raising."""
    try:
        if isinstance(value, bool) or value is None:
            parsed = default
        elif isinstance(value, (int, float)):
            parsed = int(round(value))
        else:
            cleaned = str(value).strip().rstrip("%")
            parsed = int(round(float(cleaned)))
    except Exception:
        parsed = default
    if lo is not None:
        parsed = max(lo, parsed)
    if hi is not None:
        parsed = min(hi, parsed)
    return parsed


def _stable_cache_key(prefix: str, payload: Any) -> str:
    raw = json.dumps(payload, sort_keys=True, default=str)
    digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]
    return f"{prefix}:{digest}"


def _gemini_url(model: str) -> str:
    return f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"

# Shared TMDB Genre IDs for deterministic fallbacks
GENRE_IDS = {
    "action": "28",
    "adventure": "12",
    "animation": "16",
    "comedy": "35",
    "crime": "80",
    "documentary": "99",
    "drama": "18",
    "family": "10751",
    "fantasy": "14",
    "horror": "27",
    "mystery": "9648",
    "romance": "10749",
    "scifi": "878",
    "thriller": "53",
}

LANGUAGE_CODES = {
    "english": "en",
    "en": "en",
    "hindi": "hi",
    "hi": "hi",
    "korean": "ko",
    "ko": "ko",
    "japanese": "ja",
    "ja": "ja",
    "spanish": "es",
    "es": "es",
}

MOOD_GENRE_FALLBACKS = {
    "stressed": {"match": ["53", "18"], "shift": ["35", "16", "10751"], "color": "#39AEA9"},
    "melancholy": {"match": ["18", "10749"], "shift": ["35", "12"], "color": "#6495ED"},
    "hyped": {"match": ["28", "12", "878"], "shift": ["18", "99"], "color": "#F59E0B"},
    "mind_bending": {"match": ["878", "9648", "53"], "shift": ["35", "10749"], "color": "#8B5CF6"},
    "nostalgic": {"match": ["12", "10751", "35"], "shift": ["878", "28"], "color": "#EC4899"},
    "cozy": {"match": ["35", "10751", "16"], "shift": ["53", "80"], "color": "#10B981"},
    "heartbroken": {"match": ["18", "10749"], "shift": ["35", "28"], "color": "#F43F5E"},
    "dark": {"match": ["80", "53", "27"], "shift": ["35", "16"], "color": "#EF4444"},
}


def _strip_json_fences(raw_text: str) -> str:
    clean = (raw_text or "").strip()
    if clean.startswith("```json"):
        clean = clean[7:]
    elif clean.startswith("```"):
        clean = clean[3:]
    if clean.endswith("```"):
        clean = clean[:-3]
    return clean.strip()


async def call_gemini_api(
    prompt: str,
    system_instruction: str = "",
    *,
    json_mode: bool = False,
    temperature: float = 0.7,
    max_tokens: int = 2048,
) -> Optional[str]:
    """Asynchronously calls Gemini Flash Lite via httpx with optional native JSON output."""
    api_key = settings.GEMINI_API_KEY
    if not api_key or api_key == "your_gemini_api_key_here":
        logger.debug("GEMINI_API_KEY is not configured; using fallback engine.")
        return None

    generation_config: Dict[str, Any] = {
        "temperature": temperature,
        "maxOutputTokens": max_tokens,
    }
    if json_mode:
        generation_config["responseMimeType"] = "application/json"

    payload: Dict[str, Any] = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": generation_config,
    }
    if system_instruction:
        payload["systemInstruction"] = {"parts": [{"text": system_instruction}]}

    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": api_key,
    }

    client = _get_gemini_client()
    for model in GEMINI_MODEL_CANDIDATES:
        try:
            resp = await client.post(_gemini_url(model), json=payload, headers=headers)
            if resp.status_code in (401, 403):
                logger.warning(f"Gemini authentication/permission error {resp.status_code} on '{model}'; aborting fallback.")
                return None
            if resp.status_code in (404, 429, 500, 502, 503, 504):
                logger.warning(f"Gemini model '{model}' returned status {resp.status_code}; trying fallback.")
                continue
            resp.raise_for_status()
            data = resp.json()
            candidates = data.get("candidates", [])
            if not candidates:
                return None
            parts = candidates[0].get("content", {}).get("parts", [])
            for part in parts:
                if "text" in part:
                    return part["text"]
            return None
        except httpx.HTTPStatusError as exc:
            logger.warning(f"Gemini HTTP error on '{model}': status={exc.response.status_code}")
        except Exception as exc:
            logger.warning(f"Gemini request error on '{model}': {type(exc).__name__}")
    return None


async def call_gemini_json(
    prompt: str,
    system_instruction: str = "",
    *,
    temperature: float = 0.65,
    max_tokens: int = 2048,
) -> Optional[Dict[str, Any]]:
    raw = await call_gemini_api(
        prompt,
        system_instruction=system_instruction,
        json_mode=True,
        temperature=temperature,
        max_tokens=max_tokens,
    )
    if not raw:
        return None
    try:
        parsed = json.loads(_strip_json_fences(raw))
        return parsed if isinstance(parsed, dict) else None
    except Exception as exc:
        logger.warning(f"Failed parsing Gemini JSON output: {exc}")
        return None


def _normalize_media_item(item: Dict[str, Any], media_type_hint: Optional[str] = None) -> Dict[str, Any]:
    raw_type = item.get("media_type") or media_type_hint
    if raw_type not in ("movie", "tv"):
        raw_type = "tv" if item.get("first_air_date") and not item.get("title") else "movie"

    title = item.get("title") or item.get("name") or "Untitled"
    resolved_date = item.get("release_date") or item.get("first_air_date") or ""
    return {
        "id": item.get("id"),
        "media_type": raw_type,
        "title": title,
        "name": item.get("name") or title,
        "overview": item.get("overview") or "",
        "poster_path": item.get("poster_path"),
        "backdrop_path": item.get("backdrop_path"),
        "clean_backdrop_path": item.get("clean_backdrop_path"),
        "logo_path": item.get("logo_path"),
        "vote_average": item.get("vote_average") or 0.0,
        "release_date": item.get("release_date") or (resolved_date if raw_type == "movie" else ""),
        "first_air_date": (item.get("first_air_date") or resolved_date) if raw_type == "tv" else "",
        "runtime": item.get("runtime"),
        "genres": item.get("genres") or [],
        "genre_ids": item.get("genre_ids") or [],
    }


def _pick_best_search_match(
    results: List[Dict[str, Any]],
    target_title: str,
    target_year: Optional[str] = None,
    target_type: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    valid = [r for r in results if isinstance(r, dict) and r.get("media_type") in (None, "movie", "tv")]
    if not valid:
        return None

    clean_title = target_title.strip().lower()
    clean_year = str(target_year or "")[:4]

    def score_match(candidate: Dict[str, Any]) -> float:
        score = 0.0
        cand_title = (candidate.get("title") or candidate.get("name") or "").strip().lower()
        cand_type = candidate.get("media_type") or ("tv" if candidate.get("first_air_date") else "movie")
        cand_year = str(candidate.get("release_date") or candidate.get("first_air_date") or "")[:4]

        if cand_title == clean_title:
            score += 5.0
        elif clean_title in cand_title or cand_title in clean_title:
            score += 2.0
        if target_type in ("movie", "tv") and cand_type == target_type:
            score += 3.0
        if clean_year and cand_year == clean_year:
            score += 3.0
        if candidate.get("poster_path") or candidate.get("backdrop_path"):
            score += 1.5
        score += min(float(candidate.get("vote_average") or 0), 10.0) * 0.1
        return score

    valid.sort(key=score_match, reverse=True)
    return valid[0]


async def _resolve_tmdb_candidate(
    rec: Dict[str, Any],
    *,
    preferred_type: str = "all",
    fetch_details: bool = False,
    exclude_ids: Optional[Set[str]] = None,
) -> Optional[Dict[str, Any]]:
    title = str(rec.get("title") or "").strip()
    if not title:
        return None

    rec_type = rec.get("type") if rec.get("type") in ("movie", "tv") else None
    search_type = preferred_type if preferred_type in ("movie", "tv") else (rec_type or "multi")

    try:
        results = await tmdb_client.search(title, media_type=search_type)
        if not results and search_type != "multi":
            results = await tmdb_client.search(title, media_type="multi")
        top = _pick_best_search_match(results, title, rec.get("year"), rec_type or (preferred_type if preferred_type in ("movie", "tv") else None))
        if not top or not top.get("id"):
            return None

        media_id = str(top["id"])
        media_type = top.get("media_type") or rec_type or ("tv" if preferred_type == "tv" else "movie")
        if media_type not in ("movie", "tv"):
            media_type = "movie"
        if exclude_ids and (media_id in exclude_ids or f"{media_type}:{media_id}" in exclude_ids):
            return None

        base = _normalize_media_item(top, media_type)

        if fetch_details:
            try:
                details = await tmdb_client.get_details(media_type, media_id)
                if details:
                    enriched = _normalize_media_item(details, media_type)
                    if not enriched.get("backdrop_path") and base.get("backdrop_path"):
                        enriched["backdrop_path"] = base["backdrop_path"]
                    if not enriched.get("poster_path") and base.get("poster_path"):
                        enriched["poster_path"] = base["poster_path"]
                    base = enriched
            except Exception:
                pass

        return base
    except Exception as exc:
        logger.warning(f"Error resolving TMDB candidate '{title}': {exc}")
        return None


# ---------------------------------------------------------------------------
# 0. Existing Quick Header Mood Search (Preserved & Upgraded)
# ---------------------------------------------------------------------------

async def search_by_mood_and_prompt(user_query: str, limit: int = 8) -> Dict[str, Any]:
    clean_query = user_query.strip()
    cache_key = f"gemini:mood_search:{clean_query.lower()}"
    try:
        cached = await redis_cache.get(cache_key)
        if cached:
            return cached
    except Exception:
        pass

    system_instruction = (
        "You are Nightcast AI, an elite cinema curator and film critic. "
        "The user is searching for movies or TV series using a mood, feeling, plot scenario, or conversational phrase "
        "(which could be in English, Urdu, Roman Urdu, or Hindi).\n"
        "1. Understand the core emotional tone, theme, and genre.\n"
        "2. Recommend 6 to 8 celebrated, real movies or TV shows that perfectly fit.\n"
        "3. Output STRICT JSON with keys: vibe, reasoning, recommendations[{title, year, type, vibe_tag, pitch}]."
    )

    parsed = await call_gemini_json(f"Find titles for: {clean_query}", system_instruction=system_instruction)
    if not parsed:
        standard_results = await tmdb_client.search(clean_query)
        return {
            "vibe": f"Results for '{clean_query}'",
            "reasoning": "Direct TMDB catalog search matches (AI unavailable).",
            "generation_source": "tmdb_fallback",
            "results": [_normalize_media_item(r) for r in standard_results[:limit]],
        }

    recs = parsed.get("recommendations", [])
    vibe = parsed.get("vibe", f"Vibe: {clean_query}")
    reasoning = parsed.get("reasoning", "Specially curated selections based on your mood.")

    async def resolve_one(rec: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        item = await _resolve_tmdb_candidate(rec)
        if not item:
            return None
        item["ai_vibe_tag"] = rec.get("vibe_tag")
        item["ai_pitch"] = rec.get("pitch")
        return item

    resolved = await asyncio.gather(*[resolve_one(r) for r in recs])
    valid_items = [item for item in resolved if item is not None]
    gen_source = "gemini"
    if not valid_items:
        fallback = await tmdb_client.search(clean_query)
        valid_items = [_normalize_media_item(r) for r in fallback]
        gen_source = "tmdb_fallback"

    response_data = {
        "vibe": vibe,
        "reasoning": reasoning,
        "generation_source": gen_source,
        "results": valid_items[:limit],
    }

    try:
        await redis_cache.set(cache_key, response_data, expire_seconds=3600)
    except Exception:
        pass
    return response_data


# ---------------------------------------------------------------------------
# 1. Movie Order — Franchise & Chronological vs Release Watch Order Engine
# ---------------------------------------------------------------------------

ORDER_IMPORTANCE_META = {
    "essential": {"label": "Essential", "color": "#F59E0B"},
    "recommended": {"label": "Core Entry", "color": "#39AEA9"},
    "optional": {"label": "Bonus / Side Story", "color": "#94A3B8"},
}

# Verified cross-franchise / cross-media watch-order universes (handles prequels & TV+Movie crossovers cleanly)
CURATED_FRANCHISE_UNIVERSES: List[Dict[str, Any]] = [
    {
        "universe_name": "Marvel Cinematic Universe · Infinity Saga",
        "universe_summary": (
            "Chronological order starts in 1943 WWII (Captain America: The First Avenger) and 1995 (Captain Marvel), "
            "whereas Release order lets post-credits stingers build organically from 2008 Iron Man."
        ),
        "recommended_mode": "release",
        "has_timeline_difference": True,
        "alias_ids": {"1724", "68721", "76338", "284054", "315635", "284052", "284053", "505642", "634649", "533535"},
        "entries": [
            ("1726", "movie", "Iron Man", "2008", 1, 3, "Phase 1 · 2008", "essential", "Launched the MCU and introduced Tony Stark.", "1 post-credits scene"),
            ("10138", "movie", "Iron Man 2", "2010", 2, 4, "Phase 1 · 2010", "recommended", "Introduces Black Widow and deepens S.H.I.E.L.D. lore.", "Mjolnir tease after credits"),
            ("10195", "movie", "Thor", "2011", 3, 5, "Phase 1 · 2011", "essential", "Establishes Asgard, Loki, and the Nine Realms.", "Hawkeye cameo"),
            ("1771", "movie", "Captain America: The First Avenger", "2011", 4, 1, "1943 · WWII Origin", "essential", "Chronologically Chapter #1 of the MCU, set during WWII around the Tesseract.", "Start #1 for timeline order"),
            ("24428", "movie", "The Avengers", "2012", 5, 6, "Phase 1 · Battle of NY", "essential", "Unites the original six Avengers against Loki and the Chitauri.", "Iconic team-up"),
            ("100402", "movie", "Captain America: The Winter Soldier", "2014", 6, 7, "Phase 2 · Fall of SHIELD", "essential", "Shatters S.H.I.E.L.D. and reshapes the global chessboard.", "Tight espionage thriller"),
            ("118340", "movie", "Guardians of the Galaxy", "2014", 7, 8, "Phase 2 · Cosmic", "essential", "Introduces the Power Stone and cosmic Thanos storyline.", "Infinity Stone lore"),
            ("99861", "movie", "Avengers: Age of Ultron", "2015", 8, 9, "Phase 2 · Mind Stone", "essential", "Creates Vision, introduces Wanda, and sparks the Sokovia Accords.", "Sets up Civil War"),
            ("271110", "movie", "Captain America: Civil War", "2016", 9, 10, "Phase 3 · Fracture", "essential", "Divides Earth's mightiest heroes before Thanos arrives.", "Black Panther & Spider-Man debut"),
            ("299536", "movie", "Avengers: Infinity War", "2018", 10, 11, "Phase 3 · The Snap", "essential", "Thanos hunts all six Infinity Stones across Earth and space.", "Watch right before Endgame"),
            ("299537", "movie", "Captain Marvel", "2019", 11, 2, "1995 · Kree-Skrull War", "recommended", "Released between Infinity War and Endgame, chronologically set in 1995 explaining Nick Fury's pager.", "Chapter #2 chronologically"),
            ("299534", "movie", "Avengers: Endgame", "2019", 12, 12, "Phase 3 · Grand Finale", "essential", "Culmination of the 11-year Infinity Saga timeline.", "3h theatrical culmination"),
        ],
    },
    {
        "universe_name": "Star Wars · The Skywalker Saga",
        "universe_summary": (
            "Release order begins with 1977 A New Hope to preserve classic plot twists, while Chronological order "
            "follows Anakin's fall from The Phantom Menace through Rogue One into the Original and Sequel trilogies."
        ),
        "recommended_mode": "release",
        "has_timeline_difference": True,
        "alias_ids": {"348350"},
        "entries": [
            ("11", "movie", "Star Wars: Episode IV - A New Hope", "1977", 1, 5, "Original Trilogy", "essential", "The 1977 classic that launched the galaxy far, far away.", "Best first-time entry"),
            ("1891", "movie", "The Empire Strikes Back", "1980", 2, 6, "Original Trilogy", "essential", "Expands the Force mythology and delivers cinema's most iconic twist.", "Peak chapter"),
            ("1892", "movie", "Return of the Jedi", "1983", 3, 7, "Original Trilogy", "essential", "Concludes the original Galactic Civil War.", "Original trilogy finale"),
            ("1893", "movie", "Episode I - The Phantom Menace", "1999", 4, 1, "Prequel · 32 BBY", "recommended", "Chronologically starts the Skywalker Saga on Tatooine and Naboo.", "Chapter #1 chronologically"),
            ("1894", "movie", "Episode II - Attack of the Clones", "2002", 5, 2, "Prequel · 22 BBY", "recommended", "Traces the outbreak of the Clone Wars and Anakin's fall.", "Clone Wars ignition"),
            ("1895", "movie", "Episode III - Revenge of the Sith", "2005", 6, 3, "Prequel · 19 BBY", "essential", "The fall of the Republic and birth of Darth Vader.", "Bridges prequel to original"),
            ("140607", "movie", "Star Wars: The Force Awakens", "2015", 7, 8, "Sequel Trilogy", "essential", "Introduces Rey, Finn, and Kylo Ren thirty years after Endor.", "New generation begins"),
            ("330457", "movie", "Rogue One: A Star Wars Story", "2016", 8, 4, "Anthology · 0 BBY", "essential", "Direct prequel ending minutes before A New Hope begins.", "Seamless lead-in to Ep. IV"),
            ("181808", "movie", "Star Wars: The Last Jedi", "2017", 9, 9, "Sequel Trilogy", "recommended", "Challenges Jedi legacy with Rey's training under Luke.", "Sequel Act II"),
            ("181812", "movie", "Star Wars: The Rise of Skywalker", "2019", 10, 10, "Sequel Finale", "recommended", "Closes the nine-episode Skywalker Saga.", "Saga conclusion"),
        ],
    },
    {
        "universe_name": "Breaking Bad & Albuquerque Universe",
        "universe_summary": (
            "Combines TV and film: Breaking Bad launched first, Better Call Saul plays mostly 6 years prior "
            "(with post-Breaking Bad flashforwards), and El Camino picks up the exact second Breaking Bad ends."
        ),
        "recommended_mode": "release",
        "has_timeline_difference": True,
        "alias_ids": set(),
        "entries": [
            ("1396", "tv", "Breaking Bad", "2008", 1, 2, "Core Series · 2008–2010", "essential", "Walter White's transformation across five taut seasons in Albuquerque.", "Watch first for full impact"),
            ("60059", "tv", "Better Call Saul", "2015", 2, 1, "Prequel + Epilogue · 2002+", "essential", "Chronologically begins 6 years before Breaking Bad, then wraps up after Gene's timeline.", "Best prequel in TV"),
            ("559969", "movie", "El Camino: A Breaking Bad Movie", "2019", 3, 3, "Direct Film Sequel", "essential", "Follows Jesse Pinkman immediately after the Breaking Bad finale.", "Requires Breaking Bad S5"),
        ],
    },
    {
        "universe_name": "Middle-earth Saga · Tolkien Legendarium",
        "universe_summary": (
            "Peter Jackson released The Lord of the Rings trilogy first; The Hobbit trilogy serves as a "
            "chronological prequel set 60 years earlier around Bilbo Baggins and the One Ring."
        ),
        "recommended_mode": "release",
        "has_timeline_difference": True,
        "alias_ids": set(),
        "entries": [
            ("120", "movie", "The Fellowship of the Ring", "2001", 1, 4, "Third Age · 3018", "essential", "Forms the Fellowship and sets the quest to Mount Doom in motion.", "Classic release start"),
            ("121", "movie", "The Two Towers", "2002", 2, 5, "Third Age · War", "essential", "Splits the Fellowship across Rohan, Isengard, and Mordor.", "Helm's Deep landmark"),
            ("122", "movie", "The Return of the King", "2003", 3, 6, "Third Age · Finale", "essential", "Oscar-sweeping culmination of the War of the Ring.", "LOTR trilogy finale"),
            ("49051", "movie", "The Hobbit: An Unexpected Journey", "2012", 4, 1, "Prequel · 60 Years Prior", "recommended", "Bilbo joins Thorin Oakenshield and discovers Gollum's ring.", "Chronological Chapter #1"),
            ("57158", "movie", "The Hobbit: The Desolation of Smaug", "2013", 5, 2, "Prequel · Erebor", "recommended", "Confronts Smaug beneath the Lonely Mountain.", "Smaug encounter"),
            ("122917", "movie", "The Hobbit: The Battle of the Five Armies", "2014", 6, 3, "Prequel · Finale", "recommended", "Bridges directly into Frodo's era in The Shire.", "Leads into Fellowship"),
        ],
    },
    {
        "universe_name": "The Conjuring Horror Universe",
        "universe_summary": (
            "Chronological viewing rewinds to 1952 Romania (The Nun) and 1955 (Annabelle: Creation) before "
            "reaching Ed and Lorraine Warren's 1971 Perron farmhouse case."
        ),
        "recommended_mode": "chronological",
        "has_timeline_difference": True,
        "alias_ids": {"521029", "615656", "968051", "480414"},
        "entries": [
            ("138843", "movie", "The Conjuring", "2013", 1, 4, "1971 · Perron Case", "essential", "The flagship 2013 film introducing Ed & Lorraine Warren and Annabelle.", "Original release starter"),
            ("250546", "movie", "Annabelle", "2014", 2, 3, "1967 · Doll Origin", "optional", "Follows the Form family's encounter right before the Warrens lock the doll.", "Directly precedes Conjuring opening"),
            ("259693", "movie", "The Conjuring 2", "2016", 3, 5, "1977 · Enfield", "essential", "Deepens Valak lore in the Enfield poltergeist investigation.", "Introduces Valak / The Nun"),
            ("396422", "movie", "Annabelle: Creation", "2017", 4, 2, "1955 · Doll Creation", "recommended", "Reveals the creation of the haunted doll two decades before The Conjuring.", "Timeline Chapter #2"),
            ("439079", "movie", "The Nun", "2018", 5, 1, "1952 · Valak Origin", "recommended", "Earliest chronological entry, exploring Carta Monastery in 1952.", "Earliest in timeline"),
            ("423108", "movie", "The Conjuring: The Devil Made Me Do It", "2021", 6, 6, "1981 · Case File", "recommended", "Brings demonic possession evidence into an American courtroom.", "Modern Warren case"),
        ],
    },
    {
        "universe_name": "The Dark Knight Trilogy",
        "universe_summary": (
            "Christopher Nolan's grounded Batman trilogy flows identically in Release and Chronological order across "
            "Gotham's origin, escalation, and redemption."
        ),
        "recommended_mode": "release",
        "has_timeline_difference": False,
        "alias_ids": set(),
        "entries": [
            ("272", "movie", "Batman Begins", "2005", 1, 1, "Act I · Origin", "essential", "Bruce Wayne trains with the League of Shadows and creates Batman.", "Essential origin"),
            ("155", "movie", "The Dark Knight", "2008", 2, 2, "Act II · Escalation", "essential", "Batman and Harvey Dent face the Joker's anarchy.", "Crime-drama peak"),
            ("49026", "movie", "The Dark Knight Rises", "2012", 3, 3, "Act III · Legacy", "essential", "Eight years later, Bane forces Bruce Wayne out of exile.", "Trilogy finale"),
        ],
    },
    {
        "universe_name": "Dune · Denis Villeneuve Saga",
        "universe_summary": (
            "Adapts Frank Herbert's Arrakis epic in direct sequential chapters following Paul Atreides from fall to prophecy."
        ),
        "recommended_mode": "release",
        "has_timeline_difference": False,
        "alias_ids": set(),
        "entries": [
            ("438631", "movie", "Dune", "2021", 1, 1, "Part One · Fall of Atreides", "essential", "House Atreides arrives on Arrakis and Paul meets Chani and the Fremen.", "Part I"),
            ("693134", "movie", "Dune: Part Two", "2024", 2, 2, "Part Two · Rise of Muad'Dib", "essential", "Continues the exact moment Part One ends as Paul embraces Fremen prophecy.", "Seamless continuation"),
        ],
    },
    {
        "universe_name": "Spider-Verse Animated Saga",
        "universe_summary": (
            "Follows Miles Morales across Earth-1610 and the Multiverse Society in direct continuous sequence."
        ),
        "recommended_mode": "release",
        "has_timeline_difference": False,
        "alias_ids": set(),
        "entries": [
            ("324857", "movie", "Spider-Man: Into the Spider-Verse", "2018", 1, 1, "Chapter 1 · Earth-1610", "essential", "Miles Morales gains spider powers and unites multiverse Spider-heroes.", "Origin film"),
            ("569094", "movie", "Spider-Man: Across the Spider-Verse", "2023", 2, 2, "Chapter 2 · Multiverse", "essential", "Miles confronts Miguel O'Hara and the Spider-Society over canon events.", "Part 2 of 3"),
        ],
    },
    {
        "universe_name": "Wizarding World · Harry Potter Saga",
        "universe_summary": (
            "Follows Harry Potter's seven-year Hogwarts journey in exact chronological and release sequence."
        ),
        "recommended_mode": "release",
        "has_timeline_difference": False,
        "alias_ids": {"259316", "338952", "338953"},
        "entries": [
            ("671", "movie", "Harry Potter and the Philosopher's Stone", "2001", 1, 1, "Year 1 · Hogwarts", "essential", "Introduces Harry Potter and the Wizarding World.", "Original entry"),
            ("672", "movie", "Harry Potter and the Chamber of Secrets", "2002", 2, 2, "Year 2 · Chamber", "essential", "Reveals Voldemort's Horcrux origins.", "Year 2"),
            ("673", "movie", "Harry Potter and the Prisoner of Azkaban", "2004", 3, 3, "Year 3 · Sirius Black", "essential", "Turning point in tone, time-turners, and Marauders lore.", "Fan favorite"),
            ("674", "movie", "Harry Potter and the Goblet of Fire", "2005", 4, 4, "Year 4 · Triwizard", "essential", "Marks Voldemort's physical return.", "Darker shift"),
            ("675", "movie", "Harry Potter and the Order of the Phoenix", "2007", 5, 5, "Year 5 · Rebellion", "recommended", "Dumbledore's Army forms against Ministry denial.", "Year 5"),
            ("767", "movie", "Harry Potter and the Half-Blood Prince", "2009", 6, 6, "Year 6 · Horcruxes", "essential", "Dumbledore and Harry uncover Voldemort's past.", "Crucial setup"),
            ("12444", "movie", "Harry Potter and the Deathly Hallows: Part 1", "2010", 7, 7, "Year 7 · The Hunt", "essential", "The trio leave Hogwarts to destroy the remaining Horcruxes.", "Finale Part 1"),
            ("12445", "movie", "Harry Potter and the Deathly Hallows: Part 2", "2011", 8, 8, "Year 7 · Battle of Hogwarts", "essential", "Final confrontation between Harry Potter and Lord Voldemort.", "Grand finale"),
        ],
    },
]


def _find_curated_universe(mtype: str, tmdb_id: str) -> Optional[Dict[str, Any]]:
    tid = str(tmdb_id).strip()
    for universe in CURATED_FRANCHISE_UNIVERSES:
        if tid in universe.get("alias_ids", set()):
            return universe
        for entry in universe["entries"]:
            if entry[0] == tid and (entry[1] == mtype or mtype == "movie"):
                return universe
    return None


async def generate_movie_order(media_type: str, tmdb_id: str) -> Dict[str, Any]:
    mtype = "tv" if media_type == "tv" else "movie"
    cache_key = f"ai:movie_order:v3:{mtype}:{tmdb_id}"
    try:
        cached = await redis_cache.get(cache_key)
        if cached and isinstance(cached, dict) and cached.get("entries"):
            return cached
    except Exception:
        pass

    curated_universe = _find_curated_universe(mtype, tmdb_id)
    seed_details = await tmdb_client.get_details(mtype, tmdb_id)
    seed_item = _normalize_media_item(seed_details or {"id": tmdb_id}, mtype)

    if curated_universe:
        async def _load_curated_entry(row: tuple) -> Dict[str, Any]:
            eid, etype, fallback_title, year_str, rel_r, chr_r, era, imp, why, note = row
            if eid == str(tmdb_id) and etype == mtype:
                base = dict(seed_item)
            else:
                details = await tmdb_client.get_details(etype, eid)
                base = _normalize_media_item(
                    details or {"id": eid, "title": fallback_title, "name": fallback_title, "release_date": f"{year_str}-01-01"},
                    etype,
                )
            meta = ORDER_IMPORTANCE_META.get(imp, ORDER_IMPORTANCE_META["recommended"])
            return {
                **base,
                "release_rank": rel_r,
                "chronological_rank": chr_r,
                "era_label": era,
                "importance": imp if imp in ORDER_IMPORTANCE_META else "recommended",
                "importance_label": meta["label"],
                "importance_color": meta["color"],
                "why_watch_here": why,
                "watch_note": "Selected Title" if (eid == str(tmdb_id) and etype == mtype) else note,
                "is_seed": eid == str(tmdb_id) and etype == mtype,
            }

        curated_entries = list(await asyncio.gather(*[_load_curated_entry(r) for r in curated_universe["entries"]]))
        if not any(e.get("is_seed") for e in curated_entries):
            seed_rank = len(curated_entries) + 1
            curated_entries.append({
                **seed_item,
                "release_rank": seed_rank,
                "chronological_rank": seed_rank,
                "era_label": "Selected Universe Chapter",
                "importance": "recommended",
                "importance_label": ORDER_IMPORTANCE_META["recommended"]["label"],
                "importance_color": ORDER_IMPORTANCE_META["recommended"]["color"],
                "why_watch_here": f"{seed_item['title']} connects directly to {curated_universe['universe_name']}.",
                "watch_note": "Selected Title",
                "is_seed": True,
            })

        result = {
            "seed": seed_item,
            "universe_name": curated_universe["universe_name"],
            "universe_summary": curated_universe["universe_summary"],
            "has_timeline_difference": bool(curated_universe.get("has_timeline_difference")),
            "recommended_mode": curated_universe.get("recommended_mode", "release"),
            "generation_source": "curated",
            "entries": curated_entries,
        }
        try:
            await redis_cache.set(cache_key, result, expire_seconds=21600)
        except Exception:
            pass
        return result

    seed_genres = [g.get("name") for g in (seed_details.get("genres") or []) if isinstance(g, dict) and g.get("name")]

    collection_meta = seed_details.get("belongs_to_collection") if isinstance(seed_details, dict) else None
    collection_id = str(collection_meta.get("id")) if isinstance(collection_meta, dict) and collection_meta.get("id") else None
    collection_name = str(collection_meta.get("name")) if isinstance(collection_meta, dict) and collection_meta.get("name") else ""

    collection_data: Dict[str, Any] = {}
    rec_pool: List[Dict[str, Any]] = []
    if collection_id:
        collection_data, rec_pool = await asyncio.gather(
            tmdb_client.get_collection(collection_id),
            tmdb_client.get_recommendations(mtype, tmdb_id),
        )
    else:
        rec_pool = await tmdb_client.get_recommendations(mtype, tmdb_id)

    collection_parts_raw = collection_data.get("parts") or []
    collection_parts: Dict[str, Dict[str, Any]] = {}
    for part in collection_parts_raw:
        if not isinstance(part, dict) or not part.get("id"):
            continue
        norm_part = _normalize_media_item(part, "movie")
        collection_parts[str(part["id"])] = norm_part

    # Guarantee seed title is always present in lookup map
    collection_parts[str(seed_item["id"])] = seed_item

    sorted_parts = sorted(
        collection_parts.values(),
        key=lambda x: str(x.get("release_date") or "9999-99-99"),
    )

    part_lines = [
        f"- id:{p['id']} | type:{p['media_type']} | title:{p['title']} ({str(p.get('release_date') or 'TBA')[:10]})"
        for p in sorted_parts
    ]
    rec_lines = [
        f"- id:{r.get('id')} | title:{r.get('title') or r.get('name')} ({str(r.get('release_date') or r.get('first_air_date') or '')[:4]})"
        for r in (rec_pool or [])[:10]
        if isinstance(r, dict) and r.get("id")
    ]

    system_instruction = (
        "You are Nightcast Cinema Order Architect. Given a seed movie or TV show (and any official TMDB collection parts), "
        "determine the definitive watch order for its franchise, cinematic universe, prequel/sequel lineage, or closely linked series.\n"
        "Return BOTH exact release order ranks AND in-universe chronological story timeline ranks.\n"
        "Output STRICT JSON:\n"
        "{\n"
        '  "universe_name": "Franchise or Universe Title (e.g. Marvel Infinity Saga, Middle-earth Saga, Breaking Bad Universe)",\n'
        '  "universe_summary": "1-2 concise sentences explaining how Release Order differs from Chronological Order and the best way to watch.",\n'
        '  "has_timeline_difference": true,\n'
        '  "recommended_mode": "release or chronological",\n'
        '  "entries": [\n'
        "    {\n"
        '      "id": "Exact numeric TMDB id if known, else null",\n'
        '      "title": "Exact English title",\n'
        '      "year": "YYYY",\n'
        '      "type": "movie or tv",\n'
        '      "release_rank": 1,\n'
        '      "chronological_rank": 1,\n'
        '      "era_label": "Short phase/timeline tag (e.g. Phase 1, Prequel Era, Timeline 1943)",\n'
        '      "importance": "essential | recommended | optional",\n'
        '      "why_watch_here": "1 crisp spoiler-free sentence explaining why it belongs at this spot.",\n'
        '      "watch_note": "Short viewer tip (e.g. 2 post-credits scenes, Origin film, Essential finale)"\n'
        "    }\n"
        "  ]\n"
        "}\n"
        "Rules: Include the seed title itself! If this is a standalone film without official sequels/prequels, build a curated 4-6 entry "
        "Director / Spiritual Lineage Watch Progression leading into and expanding from the seed film. Max 12 entries."
    )

    prompt = (
        f"Seed Title: {seed_item['title']} ({str(seed_item.get('release_date') or '')[:4]}) [type={mtype}, id={seed_item['id']}]\n"
        f"TMDB Collection: {collection_name or 'None listed'}\n"
        f"Genres: {', '.join(seed_genres) or 'Cinema'}\n"
        f"Overview: {(seed_item.get('overview') or '')[:240]}\n\n"
        f"Official Collection Parts ({len(part_lines)}):\n"
        + ("\n".join(part_lines) if part_lines else "None")
        + "\n\nRelated Titles:\n"
        + ("\n".join(rec_lines) if rec_lines else "None")
    )

    parsed = await call_gemini_json(prompt, system_instruction=system_instruction, temperature=0.35)
    resolved_entries: List[Dict[str, Any]] = []
    used_keys: Set[str] = set()

    if parsed and isinstance(parsed.get("entries"), list):
        async def resolve_entry(idx: int, raw_entry: Dict[str, Any]) -> Optional[Dict[str, Any]]:
            cid = str(raw_entry.get("id") or "").strip()
            matched: Optional[Dict[str, Any]] = None
            if cid and cid in collection_parts:
                matched = dict(collection_parts[cid])
            elif str(raw_entry.get("title") or "").strip().lower() == str(seed_item.get("title") or "").strip().lower():
                matched = dict(seed_item)
            else:
                matched = await _resolve_tmdb_candidate(
                    {
                        "title": raw_entry.get("title"),
                        "year": raw_entry.get("year"),
                        "type": raw_entry.get("type") or mtype,
                    },
                    preferred_type=raw_entry.get("type") or mtype,
                    fetch_details=False,
                )
            if not matched or not matched.get("id"):
                return None

            imp = str(raw_entry.get("importance") or "essential").lower()
            if imp not in ORDER_IMPORTANCE_META:
                imp = "recommended"

            return {
                **matched,
                "release_rank": _safe_int(raw_entry.get("release_rank"), idx + 1, 1, 50),
                "chronological_rank": _safe_int(raw_entry.get("chronological_rank"), idx + 1, 1, 50),
                "era_label": str(raw_entry.get("era_label") or f"Entry #{idx + 1}")[:48],
                "importance": imp,
                "importance_label": ORDER_IMPORTANCE_META[imp]["label"],
                "importance_color": ORDER_IMPORTANCE_META[imp]["color"],
                "why_watch_here": str(raw_entry.get("why_watch_here") or f"Key chapter connected to {seed_item['title']}."),
                "watch_note": str(raw_entry.get("watch_note") or ("Start / Seed Title" if str(matched["id"]) == str(seed_item["id"]) else "Core viewing")),
                "is_seed": str(matched["id"]) == str(seed_item["id"]),
            }

        resolved_raw = await asyncio.gather(
            *[resolve_entry(i, e) for i, e in enumerate(parsed["entries"][:12]) if isinstance(e, dict)]
        )
        for item in resolved_raw:
            if not item:
                continue
            dedup_key = f"{item.get('media_type', 'movie')}:{item['id']}"
            if dedup_key not in used_keys:
                used_keys.add(dedup_key)
                resolved_entries.append(item)

    # Guarantee seed inclusion + clean deterministic collection/recommendation fallback
    if len(resolved_entries) < 2:
        fallback_items = list(sorted_parts)
        if len(fallback_items) < 2:
            for r in (rec_pool or [])[:5]:
                if isinstance(r, dict) and r.get("id"):
                    fallback_items.append(_normalize_media_item(r, mtype))
        if len(fallback_items) < 2:
            pool_mock = list(MOCK_MOVIES.values()) if mtype == "movie" else list(MOCK_TV.values())
            for mk in pool_mock[:4]:
                fallback_items.append(_normalize_media_item(mk, mtype))

        fallback_items.sort(key=lambda x: str(x.get("release_date") or "9999-99-99"))
        for idx, cand in enumerate(fallback_items[:10]):
            dedup_key = f"{cand.get('media_type', mtype)}:{cand['id']}"
            if dedup_key in used_keys:
                continue
            used_keys.add(dedup_key)
            is_seed = str(cand["id"]) == str(seed_item["id"])
            year_str = str(cand.get("release_date") or "TBA")[:4]
            resolved_entries.append({
                **cand,
                "release_rank": idx + 1,
                "chronological_rank": idx + 1,
                "era_label": collection_name or f"Chapter {idx + 1} · {year_str}",
                "importance": "essential" if (idx < 3 or is_seed) else "recommended",
                "importance_label": "Essential" if (idx < 3 or is_seed) else "Core Entry",
                "importance_color": "#F59E0B" if (idx < 3 or is_seed) else "#39AEA9",
                "why_watch_here": (
                    f"Released in {year_str} as part of {collection_name or seed_item['title']}'s viewing progression."
                ),
                "watch_note": "Selected Title" if is_seed else (f"Released {year_str}" if year_str != "TBA" else "Upcoming Entry"),
                "is_seed": is_seed,
            })

    # Re-normalize sequential ranks cleanly (1..N) to avoid duplicates/gaps from filtering
    by_release = sorted(resolved_entries, key=lambda x: (x["release_rank"], str(x.get("release_date") or "9999")))
    for i, item in enumerate(by_release):
        item["release_rank"] = i + 1
    by_chrono = sorted(resolved_entries, key=lambda x: (x["chronological_rank"], x["release_rank"]))
    for i, item in enumerate(by_chrono):
        item["chronological_rank"] = i + 1

    has_diff = bool(
        (parsed or {}).get("has_timeline_difference")
        and any(item["release_rank"] != item["chronological_rank"] for item in resolved_entries)
    )
    rec_mode = str((parsed or {}).get("recommended_mode") or "release").lower()
    if rec_mode not in ("release", "chronological"):
        rec_mode = "release"

    result = {
        "seed": {
            **seed_item,
            "genres": seed_genres,
            "collection_name": collection_name or None,
        },
        "universe_name": (parsed or {}).get("universe_name") or collection_name or f"{seed_item['title']} Watch Order",
        "universe_summary": (parsed or {}).get("universe_summary")
        or (
            f"Complete viewing roadmap for {collection_name or seed_item['title']}, organized by theatrical release and story chronology."
        ),
        "has_timeline_difference": has_diff,
        "recommended_mode": rec_mode,
        "generation_source": "gemini" if (parsed and parsed.get("entries")) else "tmdb_fallback",
        "total_entries": len(resolved_entries),
        "essential_count": sum(1 for e in resolved_entries if e.get("importance") == "essential"),
        "entries": by_release,
    }

    is_gemini = bool(parsed and parsed.get("entries"))
    result["generation_source"] = "gemini" if is_gemini else "tmdb_fallback"
    try:
        await redis_cache.set(cache_key, result, expire_seconds=86400 if is_gemini else 300)
    except Exception:
        pass
    return result


# ---------------------------------------------------------------------------
# 2. Mood Match — Multi-Dimensional Vibe Studio
# ---------------------------------------------------------------------------

async def generate_mood_match(payload: Dict[str, Any]) -> Dict[str, Any]:
    mood = str(payload.get("mood") or "").strip()
    goal = str(payload.get("goal") or "match")
    pace = _safe_int(payload.get("pace"), 50, 0, 100)
    darkness = _safe_int(payload.get("darkness"), 50, 0, 100)
    context = str(payload.get("context") or "").strip()
    media_type = str(payload.get("media_type") or "all")
    max_runtime_raw = payload.get("max_runtime")
    max_runtime = _safe_int(max_runtime_raw, 0, 30, 360) if max_runtime_raw is not None else None
    language = str(payload.get("language") or "any").lower()
    free_prompt = str(payload.get("prompt") or "").strip()
    refinement = str(payload.get("refinement") or "").strip()
    limit = _safe_int(payload.get("limit"), 10, 1, 20)

    cache_key = _stable_cache_key(
        "gemini:mood_match:v1",
        {
            "mood": mood.lower(),
            "goal": goal,
            "pace": pace,
            "darkness": darkness,
            "context": context.lower(),
            "media_type": media_type,
            "max_runtime": max_runtime,
            "language": language,
            "prompt": free_prompt.lower(),
            "refinement": refinement.lower(),
            "limit": limit,
        },
    )
    try:
        cached = await redis_cache.get(cache_key)
        if cached:
            return cached
    except Exception:
        pass

    pace_desc = "slow-burn atmospheric" if pace < 35 else ("balanced pacing" if pace <= 65 else "fast-paced kinetic")
    tone_desc = "lighthearted warm" if darkness < 35 else ("bittersweet grounded" if darkness <= 65 else "dark gritty intense")
    goal_desc = "shift and uplift/escape their current mood" if goal == "shift" else "lean into and match their current mood"

    system_instruction = (
        "You are Nightcast Mood Match Concierge. Translate emotional states, pace/darkness sliders, "
        "constraints, and multilingual natural-language prompts (English, Urdu, Roman Urdu, Hindi) into spot-on cinema recommendations.\n"
        "Output STRICT JSON:\n"
        "{\n"
        '  "vibe": "Poetic 3-6 word vibe prescription",\n'
        '  "reasoning": "2 warm sentences explaining this emotional curation",\n'
        '  "mood_color": "#39AEA9",\n'
        '  "playlist_tags": ["Tag 1", "Tag 2", "Tag 3"],\n'
        '  "recommendations": [\n'
        "    {\n"
        '      "title": "Exact English title",\n'
        '      "year": "YYYY",\n'
        '      "type": "movie or tv",\n'
        '      "vibe_tag": "2-3 word badge",\n'
        '      "match_score": 94,\n'
        '      "pitch": "1 concise sentence explaining why it matches this exact mood & constraint"\n'
        "    }\n"
        "  ]\n"
        "}\n"
        "Return 10 to 12 recommendations that strictly respect media_type, language, and max_runtime constraints."
    )

    user_brief = (
        f"Current Mood: {mood or 'Open / Exploratory'}\n"
        f"Goal: {goal_desc}\n"
        f"Pacing Preference: {pace_desc} ({pace}/100)\n"
        f"Tone Preference: {tone_desc} ({darkness}/100)\n"
        f"Watch Context: {context or 'General'}\n"
        f"Format: {media_type}\n"
        f"Max Runtime (minutes): {max_runtime or 'Any'}\n"
        f"Language Preference: {language}\n"
        f"User Prompt: {free_prompt or 'None'}\n"
        f"Follow-up Refinement: {refinement or 'None'}"
    )

    parsed = await call_gemini_json(user_brief, system_instruction=system_instruction, temperature=0.72)
    valid_items: List[Dict[str, Any]] = []
    seen_ids: Set[str] = set()

    if parsed and isinstance(parsed.get("recommendations"), list):
        need_details = bool(max_runtime) or language != "any"

        async def resolve_mood_rec(rec: Dict[str, Any]) -> Optional[Dict[str, Any]]:
            item = await _resolve_tmdb_candidate(
                rec,
                preferred_type=media_type,
                fetch_details=need_details,
            )
            if not item or not item.get("id"):
                return None
            if media_type in ("movie", "tv") and item["media_type"] != media_type:
                return None
            if max_runtime and item["media_type"] == "movie" and item.get("runtime"):
                if _safe_int(item["runtime"], 0) > max_runtime + 12:
                    return None
            item["ai_vibe_tag"] = rec.get("vibe_tag")
            item["ai_pitch"] = rec.get("pitch")
            item["match_score"] = _safe_int(rec.get("match_score"), 89, 70, 99)
            return item

        resolved = await asyncio.gather(*[resolve_mood_rec(r) for r in parsed["recommendations"][:14]])
        for item in resolved:
            if item and str(item["id"]) not in seen_ids:
                seen_ids.add(str(item["id"]))
                valid_items.append(item)

    # Fallback via TMDB Discover if Gemini unavailable or yielded too few items
    if len(valid_items) < 4:
        mood_key = mood.lower() if mood.lower() in MOOD_GENRE_FALLBACKS else "mind_bending"
        cfg = MOOD_GENRE_FALLBACKS[mood_key]
        genres = cfg["shift"] if goal == "shift" else cfg["match"]
        if darkness >= 70 and "53" not in genres:
            genres = ["53", "80"]
        elif darkness <= 30 and "35" not in genres:
            genres = ["35", "10749"]

        discover_params: Dict[str, Any] = {
            "with_genres": ",".join(genres[:2]),
            "sort_by": "popularity.desc" if pace > 60 else "vote_average.desc",
            "vote_count.gte": "250",
        }
        if max_runtime and media_type != "tv":
            discover_params["with_runtime.lte"] = str(max_runtime)
        lang_code = LANGUAGE_CODES.get(language)
        if lang_code:
            discover_params["with_original_language"] = lang_code

        target_types = ["tv"] if media_type == "tv" else (["movie"] if media_type == "movie" else ["movie", "tv"])
        pools = await asyncio.gather(*[tmdb_client.discover_by_filters(t, discover_params) for t in target_types])
        combined = [item for pool in pools for item in pool]
        for idx, raw in enumerate(combined):
            norm = _normalize_media_item(raw)
            if not norm.get("id") or str(norm["id"]) in seen_ids:
                continue
            seen_ids.add(str(norm["id"]))
            norm["ai_vibe_tag"] = mood.replace("_", " ").title() if mood else "Mood Match"
            norm["ai_pitch"] = f"Curated for a {pace_desc}, {tone_desc} watch."
            norm["match_score"] = max(72, 92 - idx * 2)
            valid_items.append(norm)
            if len(valid_items) >= limit:
                break

    raw_color = str((parsed or {}).get("mood_color") or "").strip()
    fallback_color = MOOD_GENRE_FALLBACKS.get(mood.lower(), {}).get("color", "#39AEA9")
    mood_color = raw_color if re.fullmatch(r"#[0-9a-fA-F]{6}", raw_color) else fallback_color
    is_gemini = bool(parsed)
    response_payload = {
        "vibe": (parsed or {}).get("vibe") or f"{(mood or 'Custom').replace('_', ' ').title()} Session",
        "reasoning": (parsed or {}).get("reasoning")
        or f"Catalog matches filtered for {goal_desc} with {pace_desc} pacing (TMDB fallback).",
        "mood_color": mood_color,
        "playlist_tags": (parsed or {}).get("playlist_tags") or [pace_desc.title(), tone_desc.title()],
        "generation_source": "gemini" if is_gemini else "tmdb_fallback",
        "results": valid_items[:limit],
    }
    try:
        await redis_cache.set(cache_key, response_payload, expire_seconds=1800 if is_gemini else 300)
    except Exception:
        pass
    return response_payload


# ---------------------------------------------------------------------------
# 3. Pick For Me — Decision-Fatigue Concierge (1 Spotlight + 2 Backups)
# ---------------------------------------------------------------------------

async def generate_pick_for_me(taste_context: Dict[str, Any], payload: Dict[str, Any]) -> Dict[str, Any]:
    time_budget = str(payload.get("time_budget") or "standard")
    company = str(payload.get("company") or "solo")
    risk_mode = str(payload.get("risk_mode") or "history")

    exclude_ids: Set[str] = {str(x) for x in (payload.get("exclude_ids") or [])}
    exclude_ids.update(str(x) for x in (taste_context.get("exclude_ids") or []))

    seed_favs = list(taste_context.get("favorite_titles") or [])
    for s in payload.get("seed_favorites") or []:
        title = s.get("title") if isinstance(s, dict) else getattr(s, "title", None)
        if title and title not in seed_favs:
            seed_favs.append(title)

    watched_titles = list(taste_context.get("watched_titles") or [])
    avoid_titles = (seed_favs[:8] + watched_titles[:10]) if risk_mode != "history" else watched_titles[:10]

    time_rules = {
        "quick": "Movie strictly under 100 minutes runtime (light, tight pacing)",
        "standard": "Feature movie around 100-135 minutes",
        "epic": "Sweeping epic movie 140+ minutes",
        "binge": "Addictive TV Series / Mini-series (type must be tv)",
    }
    company_rules = {
        "solo": "Solo immersive viewing (can be complex, dark, or deeply personal)",
        "date": "Date night friendly (engaging, stylish, great chemistry, not overly bleak)",
        "friends": "Group watch with friends (crowd-pleasing, exciting, funny, or thrilling)",
        "family": "Family-friendly accessible pick (avoid extreme gore or explicit content)",
    }
    risk_rules = {
        "history": "Strongly aligned with the viewer's taste profile",
        "masterpiece": "Critically acclaimed masterpiece (IMDb/TMDB 8.0+)",
        "hidden_gem": "Underseen hidden gem or cult favorite (not an obvious blockbuster)",
        "wildcard": "Surprising genre-bending wildcard outside their usual comfort zone",
    }

    preferred_type = "tv" if time_budget == "binge" else "movie"

    is_guest_uncached_key = (
        not seed_favs
        and not watched_titles
        and not exclude_ids
    )
    pick_cache_key = None
    if is_guest_uncached_key:
        pick_cache_key = _stable_cache_key(
            "gemini:pick_for_me:v1",
            {"time_budget": time_budget, "company": company, "risk_mode": risk_mode},
        )
        try:
            cached_pick = await redis_cache.get(pick_cache_key)
            if cached_pick:
                return cached_pick
        except Exception:
            pass

    system_instruction = (
        "You are Nightcast's Decision Concierge. A user has decision fatigue and wants ONE unmistakable Spotlight pick "
        "plus 2 Backup picks—never an overwhelming list.\n"
        "Output STRICT JSON:\n"
        "{\n"
        '  "personal_note": "1 warm sentence addressing why tonight\'s picks fit their profile & situation",\n'
        '  "picks": [\n'
        "    {\n"
        '      "title": "Exact English title",\n'
        '      "year": "YYYY",\n'
        '      "type": "movie or tv",\n'
        '      "match_score": 96,\n'
        '      "headline": "Short punchy tagline (4-7 words)",\n'
        '      "reasons": ["Reason 1", "Reason 2", "Reason 3"]\n'
        "    }\n"
        "  ]\n"
        "}\n"
        "Provide 6 strong ranked candidates (best first) so we can filter out anything already watched or mismatched in runtime."
    )

    prompt = (
        f"Time Budget: {time_rules.get(time_budget, time_rules['standard'])}\n"
        f"Company: {company_rules.get(company, company_rules['solo'])}\n"
        f"Selection Mode: {risk_rules.get(risk_mode, risk_rules['history'])}\n"
        f"Viewer Taste Seeds (Likes/Favorites): {', '.join(seed_favs[:10]) or 'Varied mainstream & acclaimed cinema'}\n"
        f"Do NOT suggest these already-watched titles: {', '.join(avoid_titles) or 'None'}"
    )

    parsed = await call_gemini_json(prompt, system_instruction=system_instruction, temperature=0.75)
    resolved_picks: List[Dict[str, Any]] = []
    seen_ids: Set[str] = set(exclude_ids)

    if parsed and isinstance(parsed.get("picks"), list):
        async def resolve_pick(pick: Dict[str, Any]) -> Optional[Dict[str, Any]]:
            item = await _resolve_tmdb_candidate(
                pick,
                preferred_type=preferred_type,
                fetch_details=True,
                exclude_ids=exclude_ids,
            )
            if not item or not item.get("id"):
                return None
            if time_budget == "binge" and item["media_type"] != "tv":
                return None
            if time_budget != "binge" and item["media_type"] != "movie":
                return None
            if time_budget == "quick" and item["media_type"] == "movie" and item.get("runtime"):
                if _safe_int(item["runtime"], 0) > 108:
                    return None
            item["match_score"] = _safe_int(pick.get("match_score"), 92, 78, 99)
            item["headline"] = pick.get("headline") or "Tonight's Top Recommendation"
            item["reasons"] = [str(r) for r in (pick.get("reasons") or [])[:3]] or [
                f"Tailored for {company} viewing",
                "Fits your time window cleanly",
            ]
            return item

        raw_picks = await asyncio.gather(*[resolve_pick(p) for p in parsed["picks"][:6]])
        for item in raw_picks:
            if item:
                cid = str(item["id"])
                typed_cid = f"{item['media_type']}:{cid}"
                if cid not in seen_ids and typed_cid not in seen_ids:
                    seen_ids.add(cid)
                    seen_ids.add(typed_cid)
                    resolved_picks.append(item)

    # Fallback via TMDB Discover if Gemini absent or < 3 valid items
    if len(resolved_picks) < 3:
        discover_params: Dict[str, Any] = {
            "sort_by": "vote_average.desc" if risk_mode == "masterpiece" else "popularity.desc",
            "vote_count.gte": "1500" if risk_mode == "masterpiece" else "300",
        }
        if time_budget == "quick":
            discover_params["with_runtime.lte"] = "100"
        elif time_budget == "epic":
            discover_params["with_runtime.gte"] = "135"
        if company == "family":
            discover_params["with_genres"] = "10751|16"
        elif company == "date":
            discover_params["with_genres"] = "10749|35"

        fallback_pool = await tmdb_client.discover_by_filters(preferred_type, discover_params)
        if not fallback_pool:
            src = MOCK_TV if preferred_type == "tv" else MOCK_MOVIES
            fallback_pool = [_normalize_media_item(v, preferred_type) for v in src.values()]

        rng = random.Random()
        shuffled = list(fallback_pool)
        rng.shuffle(shuffled)
        for idx, raw in enumerate(shuffled):
            norm = _normalize_media_item(raw, preferred_type)
            cid = str(norm.get("id"))
            typed_cid = f"{norm['media_type']}:{cid}"
            if not cid or cid in seen_ids or typed_cid in seen_ids:
                continue
            try:
                details = await tmdb_client.get_details(norm["media_type"], cid)
                if details:
                    norm = _normalize_media_item(details, norm["media_type"])
            except Exception:
                pass
            if time_budget == "quick" and norm.get("media_type") == "movie" and norm.get("runtime"):
                if _safe_int(norm["runtime"], 0) > 108:
                    continue
            seen_ids.add(cid)
            seen_ids.add(typed_cid)
            norm["match_score"] = max(80, 94 - idx * 3)
            norm["headline"] = "Curated Tonight Pick"
            norm["reasons"] = [
                f"Strong fit for {company} watch session",
                f"High audience score ({round(float(norm.get('vote_average') or 7.5), 1)}/10)",
                "Matches your selected watch time",
            ]
            resolved_picks.append(norm)
            if len(resolved_picks) >= 3:
                break

    spotlight = resolved_picks[0] if resolved_picks else None
    if spotlight and spotlight.get("id"):
        try:
            assets = await tmdb_client.get_hero_assets(_safe_int(spotlight["id"], 0), spotlight["media_type"])
            if assets.get("clean_backdrop_path"):
                spotlight["clean_backdrop_path"] = assets["clean_backdrop_path"]
            if assets.get("logo_path"):
                spotlight["logo_path"] = assets["logo_path"]
        except Exception:
            pass

    result = {
        "personal_note": (parsed or {}).get("personal_note")
        or f"Catalog pick selected for your {company} session (TMDB fallback).",
        "generation_source": "gemini" if parsed else "tmdb_fallback",
        "spotlight": spotlight,
        "backups": resolved_picks[1:3],
    }
    if pick_cache_key and spotlight:
        try:
            await redis_cache.set(pick_cache_key, result, expire_seconds=600)
        except Exception:
            pass
    return result


# ---------------------------------------------------------------------------
# 4. Blend — Dual-Taste Cinema Mixer
# ---------------------------------------------------------------------------

async def generate_blend(
    seeds_a: List[Dict[str, Any]],
    seeds_b: List[Dict[str, Any]],
    name_a: str = "Viewer A",
    name_b: str = "Viewer B",
    spice: int = 45,
    media_type: str = "all",
    limit: int = 8,
) -> Dict[str, Any]:
    titles_a = [s.get("title") for s in seeds_a if s.get("title")][:10]
    titles_b = [s.get("title") for s in seeds_b if s.get("title")][:10]

    blend_cache_key = _stable_cache_key(
        "gemini:blend:v1",
        {
            "seeds_a": sorted(f"{s.get('media_type', 'movie')}:{s.get('id') or s.get('title', '').lower()}" for s in seeds_a),
            "seeds_b": sorted(f"{s.get('media_type', 'movie')}:{s.get('id') or s.get('title', '').lower()}" for s in seeds_b),
            "name_a": name_a.strip(),
            "name_b": name_b.strip(),
            "spice": _safe_int(spice, 45, 0, 100),
            "media_type": media_type,
            "limit": _safe_int(limit, 8, 1, 20),
        },
    )
    try:
        cached_blend = await redis_cache.get(blend_cache_key)
        if cached_blend:
            return cached_blend
    except Exception:
        pass

    spice_desc = (
        "safe high-overlap crowd pleasers that guarantee comfort for both"
        if spice < 35
        else ("balanced bridge picks mixing both tastes seamlessly" if spice <= 70 else "adventurous genre-bending wild compromises")
    )

    system_instruction = (
        "You are Nightcast Blend AI, a cinema taste-mixer like Spotify Blend. "
        "Given two viewers' favorite/watched movies or shows, compute their taste overlap and recommend titles they will BOTH love watching together.\n"
        "Output STRICT JSON:\n"
        "{\n"
        '  "blend_title": "Catchy 3-5 word blend title (e.g. Cosmic Thrills & Sharp Wit)",\n'
        '  "compatibility_score": 82,\n'
        '  "summary": "2 witty, warm sentences summarizing how their two tastes intersect",\n'
        '  "person_a_vibe": "2-4 word summary of Viewer A\'s taste",\n'
        '  "person_b_vibe": "2-4 word summary of Viewer B\'s taste",\n'
        '  "shared_vibes": ["Shared DNA 1", "Shared DNA 2", "Shared DNA 3"],\n'
        '  "recommendations": [\n'
        "    {\n"
        '      "title": "Exact English title",\n'
        '      "year": "YYYY",\n'
        '      "type": "movie or tv",\n'
        '      "match_a": 91,\n'
        '      "match_b": 87,\n'
        '      "vibe_tag": "2-3 word bridge tag",\n'
        '      "bridge_reason": "1 punchy sentence explaining what it gives Viewer A AND Viewer B"\n'
        "    }\n"
        "  ]\n"
        "}\n"
        "Return 10 diverse recommendations that do not repeat the viewers' input seed titles."
    )

    prompt = (
        f"Viewer A ({name_a}) Taste Seeds: {', '.join(titles_a) or 'Sci-Fi, Epic Thrillers'}\n"
        f"Viewer B ({name_b}) Taste Seeds: {', '.join(titles_b) or 'Comedy, Feel-Good Drama'}\n"
        f"Blend Mode / Spice Level ({spice}/100): {spice_desc}\n"
        f"Requested Format: {media_type}"
    )

    parsed = await call_gemini_json(prompt, system_instruction=system_instruction, temperature=0.7)
    seed_titles_lower = {t.strip().lower() for t in titles_a + titles_b if t}
    valid_items: List[Dict[str, Any]] = []
    seen_ids: Set[str] = set()

    if parsed and isinstance(parsed.get("recommendations"), list):
        async def resolve_blend_rec(rec: Dict[str, Any]) -> Optional[Dict[str, Any]]:
            if str(rec.get("title") or "").strip().lower() in seed_titles_lower:
                return None
            item = await _resolve_tmdb_candidate(rec, preferred_type=media_type)
            if not item or not item.get("id"):
                return None
            if media_type in ("movie", "tv") and item["media_type"] != media_type:
                return None
            item["match_a"] = _safe_int(rec.get("match_a"), 86, 65, 99)
            item["match_b"] = _safe_int(rec.get("match_b"), 84, 65, 99)
            item["ai_vibe_tag"] = rec.get("vibe_tag")
            item["bridge_reason"] = rec.get("bridge_reason")
            item["ai_pitch"] = rec.get("bridge_reason")
            return item

        resolved = await asyncio.gather(*[resolve_blend_rec(r) for r in parsed["recommendations"][:12]])
        for item in resolved:
            if item and str(item["id"]) not in seen_ids:
                seen_ids.add(str(item["id"]))
                valid_items.append(item)

    # Fallback: cross-pollinate TMDB recommendations from seeds_a and seeds_b
    if len(valid_items) < 4:
        rec_tasks = []
        for s in (seeds_a[:2] + seeds_b[:2]):
            sid = str(s.get("id") or "").strip()
            stype = s.get("media_type") if s.get("media_type") in ("movie", "tv") else "movie"
            if sid.isdigit() and len(sid) <= 12:
                rec_tasks.append(tmdb_client.get_recommendations(stype, sid))
        if not rec_tasks:
            rec_tasks.append(tmdb_client.get_trending("all" if media_type == "all" else media_type, "week"))
        pools = await asyncio.gather(*rec_tasks)
        for idx, raw in enumerate(item for p in pools for item in p):
            norm = _normalize_media_item(raw)
            cid = str(norm.get("id"))
            if not cid or cid in seen_ids or norm["title"].strip().lower() in seed_titles_lower:
                continue
            if media_type in ("movie", "tv") and norm["media_type"] != media_type:
                continue
            seen_ids.add(cid)
            norm["match_a"] = max(72, 92 - idx * 2)
            norm["match_b"] = max(70, 90 - idx * 2)
            norm["ai_vibe_tag"] = "Taste Bridge"
            norm["bridge_reason"] = f"Balances {name_a}'s favorites with {name_b}'s cinema vibe."
            norm["ai_pitch"] = norm["bridge_reason"]
            valid_items.append(norm)
            if len(valid_items) >= limit:
                break

    overlap = len({t.lower() for t in titles_a} & {t.lower() for t in titles_b})
    fallback_compat = min(96, 68 + overlap * 8)

    result = {
        "blend_title": (parsed or {}).get("blend_title") or f"{name_a} × {name_b} Cinema Blend",
        "compatibility_score": _safe_int((parsed or {}).get("compatibility_score"), fallback_compat, 45, 99),
        "summary": (parsed or {}).get("summary")
        or f"Catalog crossover blending {name_a}'s taste with {name_b}'s favorites (TMDB fallback).",
        "generation_source": "gemini" if parsed else "tmdb_fallback",
        "person_a": {
            "name": name_a,
            "vibe": (parsed or {}).get("person_a_vibe") or "Bold & Curated",
            "seeds": seeds_a[:4],
        },
        "person_b": {
            "name": name_b,
            "vibe": (parsed or {}).get("person_b_vibe") or "Fresh & Expressive",
            "seeds": seeds_b[:4],
        },
        "shared_vibes": (parsed or {}).get("shared_vibes") or ["Shared Narrative", "High Engagement", "Watch-Together Fit"],
        "results": valid_items[:limit],
    }
    try:
        await redis_cache.set(blend_cache_key, result, expire_seconds=1800)
    except Exception:
        pass
    return result

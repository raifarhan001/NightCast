import asyncio
import json
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

import auth
import models
import schemas
from database import get_db
from services.ai_service import (
    build_profile_taste_context,
    get_ai_recommendations,
    search_semantic_media,
)
from services.gemini_service import (
    generate_blend,
    generate_mood_match,
    generate_movie_order,
    generate_pick_for_me,
    search_by_mood_and_prompt,
)
from services.tmdb_service import tmdb_client

router = APIRouter(prefix="/ai", tags=["ai"])

_ENRICH_SEMAPHORE = asyncio.Semaphore(6)
_BLEND_TTL_DAYS = 7


def _safe_json_loads(raw: Optional[str], fallback: Any) -> Any:
    if not raw:
        return fallback
    try:
        return json.loads(raw)
    except Exception:
        return fallback


def _is_blend_expired(session: models.BlendSession) -> bool:
    now = datetime.now(timezone.utc)
    expires_at = getattr(session, "expires_at", None)
    if expires_at is None and session.created_at is not None:
        created = session.created_at
        if created.tzinfo is None:
            created = created.replace(tzinfo=timezone.utc)
        expires_at = created + timedelta(days=_BLEND_TTL_DAYS)
    if expires_at is None:
        return False
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    return now > expires_at


@router.get("/mood-search")
async def ai_mood_search(
    q: str = Query(
        ...,
        min_length=1,
        max_length=500,
        description="Natural language search, mood, feeling, or plot description",
    ),
    limit: int = Query(8, ge=1, le=20),
):
    """
    Translates user emotions, moods, or complex conversational requests
    into curated movie and TV show recommendations with custom AI reasoning.
    """
    clean_q = q.strip()
    if not clean_q:
        raise HTTPException(status_code=400, detail="Query cannot be empty")
    return await search_by_mood_and_prompt(clean_q, limit)


async def _enrich_hit(hit: Dict[str, Any]) -> Dict[str, Any]:
    async with _ENRICH_SEMAPHORE:
        try:
            details = await tmdb_client.get_details(hit["media_type"], hit["media_id"])
            return {
                "id": hit["media_id"],
                "media_type": hit["media_type"],
                "title": details.get("title") or details.get("name") or hit.get("title"),
                "overview": details.get("overview") or hit.get("description"),
                "backdrop_path": details.get("backdrop_path"),
                "poster_path": details.get("poster_path"),
                "vote_average": details.get("vote_average"),
                "release_date": details.get("release_date") or details.get("first_air_date"),
                "score": hit.get("score", 0.0),
            }
        except Exception:
            return {
                "id": hit["media_id"],
                "media_type": hit["media_type"],
                "title": hit.get("title", ""),
                "overview": hit.get("description", ""),
                "backdrop_path": None,
                "poster_path": None,
                "vote_average": None,
                "release_date": None,
                "score": hit.get("score", 0.0),
            }


@router.get("/search")
async def semantic_search(
    query: str = Query(
        ...,
        min_length=1,
        max_length=500,
        description="The natural language query, e.g. 'mind bending space movies'",
    ),
    limit: int = Query(12, ge=1, le=50),
    db: Session = Depends(get_db),
):
    clean_query = query.strip()
    if not clean_query:
        raise HTTPException(status_code=400, detail="Query string cannot be empty")

    hits = await search_semantic_media(db, clean_query, limit)
    enriched_results = await asyncio.gather(*[_enrich_hit(hit) for hit in hits])
    return list(enriched_results)


@router.get("/recommendations")
async def personalized_recommendations(
    limit: int = Query(12, ge=1, le=50),
    active_profile: models.Profile = Depends(auth.get_active_profile),
    db: Session = Depends(get_db),
):
    hits = await get_ai_recommendations(db, active_profile.id, limit)
    enriched_results = await asyncio.gather(*[_enrich_hit(hit) for hit in hits])
    return list(enriched_results)


# ---------------------------------------------------------------------------
# 1. Movie Order (Release & Chronological Franchise Roadmap)
# ---------------------------------------------------------------------------

@router.get("/movie-order/{media_type}/{tmdb_id}")
async def ai_movie_order(media_type: str, tmdb_id: str):
    if media_type not in ("movie", "tv"):
        raise HTTPException(status_code=400, detail="media_type must be 'movie' or 'tv'")
    clean_id = tmdb_id.strip()
    if not clean_id.isdigit():
        raise HTTPException(status_code=400, detail="tmdb_id must be numeric")
    return await generate_movie_order(media_type, clean_id)


# ---------------------------------------------------------------------------
# 2. Mood Match (Multi-Dimensional Studio)
# ---------------------------------------------------------------------------

@router.post("/mood-match")
async def ai_mood_match(payload: schemas.MoodMatchRequest):
    return await generate_mood_match(payload.model_dump())


# ---------------------------------------------------------------------------
# 3. Pick For Me (Decision Concierge)
# ---------------------------------------------------------------------------

@router.post("/pick-for-me")
async def ai_pick_for_me(
    payload: schemas.PickForMeRequest,
    active_profile: Optional[models.Profile] = Depends(auth.get_optional_active_profile),
    db: Session = Depends(get_db),
):
    taste_context: Dict[str, Any] = {
        "favorite_titles": [],
        "watched_titles": [],
        "exclude_ids": [],
    }
    if active_profile:
        taste_context = await asyncio.to_thread(build_profile_taste_context, db, active_profile.id)

    return await generate_pick_for_me(taste_context, payload.model_dump())


# ---------------------------------------------------------------------------
# 4. Blend (Profile-to-Profile, Quick Mix, and Friend Invite Codes)
# ---------------------------------------------------------------------------

def _serialize_seeds(seeds: List[schemas.AISeedItem]) -> List[Dict[str, Any]]:
    return [
        {
            "id": str(s.id) if s.id is not None else None,
            "media_type": s.media_type or "movie",
            "title": s.title.strip(),
            "poster_path": s.poster_path,
        }
        for s in seeds
        if s.title and s.title.strip()
    ]


def _resolve_blend_party(
    db: Session,
    *,
    profile_id: Optional[UUID],
    provided_name: Optional[str],
    provided_seeds: List[schemas.AISeedItem],
    default_name: str,
    current_user: Optional[models.User],
) -> Tuple[str, List[Dict[str, Any]], Optional[UUID]]:
    """
    Resolves either an owned Nightcast profile's taste seeds or manually chosen guest seeds.
    Enforces ownership checks whenever a profile_id is supplied.
    """
    if profile_id:
        if not current_user:
            raise HTTPException(status_code=401, detail="Sign in required to blend using a saved profile")
        profile = (
            db.query(models.Profile)
            .filter(models.Profile.id == profile_id, models.Profile.user_id == current_user.id)
            .first()
        )
        if not profile:
            raise HTTPException(status_code=404, detail="Profile not found for current user")
        taste = build_profile_taste_context(db, profile.id)
        seeds = taste["seed_titles"] or _serialize_seeds(provided_seeds)
        return (provided_name or profile.name or default_name), seeds, profile.id

    clean_seeds = _serialize_seeds(provided_seeds)
    return (provided_name or default_name), clean_seeds, None


def _generate_blend_code(db: Session) -> str:
    for _ in range(8):
        code = f"NC-{secrets.token_urlsafe(8)}"
        exists = db.query(models.BlendSession.id).filter(models.BlendSession.code == code).first()
        if not exists:
            return code
    return f"NC-{secrets.token_urlsafe(9)}"[:16]


def _lookup_blend_session(db: Session, raw_code: str) -> Optional[models.BlendSession]:
    clean_code = raw_code.strip()
    if not clean_code or len(clean_code) > 32:
        return None
    session = db.query(models.BlendSession).filter(models.BlendSession.code == clean_code).first()
    if not session and len(clean_code) <= 10 and clean_code.upper() != clean_code:
        # Backward compatibility for legacy short uppercase codes (e.g., NC-ABCD)
        session = db.query(models.BlendSession).filter(models.BlendSession.code == clean_code.upper()).first()
    return session


@router.post("/blend")
async def ai_blend(
    payload: schemas.BlendRequest,
    current_user: Optional[models.User] = Depends(auth.get_optional_current_user),
    db: Session = Depends(get_db),
):
    name_a, seeds_a, _ = await asyncio.to_thread(
        _resolve_blend_party,
        db,
        profile_id=payload.profile_a_id,
        provided_name=payload.name_a,
        provided_seeds=payload.seeds_a,
        default_name="Viewer A",
        current_user=current_user,
    )
    name_b, seeds_b, _ = await asyncio.to_thread(
        _resolve_blend_party,
        db,
        profile_id=payload.profile_b_id,
        provided_name=payload.name_b,
        provided_seeds=payload.seeds_b,
        default_name="Viewer B",
        current_user=current_user,
    )

    if not seeds_a and not seeds_b:
        raise HTTPException(status_code=400, detail="Provide at least one profile or seed title on each side")

    return await generate_blend(
        seeds_a=seeds_a,
        seeds_b=seeds_b,
        name_a=name_a,
        name_b=name_b,
        spice=payload.spice,
        media_type=payload.media_type,
        limit=payload.limit,
    )


@router.post("/blend/invite")
async def create_blend_invite(
    payload: schemas.BlendInviteCreate,
    current_user: Optional[models.User] = Depends(auth.get_optional_current_user),
    active_profile: Optional[models.Profile] = Depends(auth.get_optional_active_profile),
    db: Session = Depends(get_db),
):
    target_profile_id = payload.profile_id or (active_profile.id if active_profile and not payload.seeds else None)
    creator_name, creator_seeds, resolved_profile_id = await asyncio.to_thread(
        _resolve_blend_party,
        db,
        profile_id=target_profile_id,
        provided_name=payload.creator_name,
        provided_seeds=payload.seeds,
        default_name="Friend A",
        current_user=current_user,
    )

    if not creator_seeds:
        raise HTTPException(
            status_code=400,
            detail="Add at least 1 favorite movie/show (or watch something first) before creating a Blend invite",
        )

    def _persist_session() -> models.BlendSession:
        code = _generate_blend_code(db)
        session = models.BlendSession(
            code=code,
            creator_profile_id=resolved_profile_id,
            creator_name=creator_name,
            creator_seeds_json=json.dumps(creator_seeds),
            spice_level=payload.spice,
            status="waiting",
            expires_at=datetime.now(timezone.utc) + timedelta(days=_BLEND_TTL_DAYS),
        )
        db.add(session)
        db.commit()
        db.refresh(session)
        return session

    session = await asyncio.to_thread(_persist_session)
    return {
        "code": session.code,
        "status": session.status,
        "creator_name": session.creator_name,
        "creator_seeds": creator_seeds,
        "spice_level": session.spice_level,
        "expires_at": session.expires_at.isoformat() if session.expires_at else None,
        "share_path": f"/ai/blend?code={session.code}",
    }


@router.post("/blend/join/{code}")
async def join_blend_invite(
    code: str,
    payload: schemas.BlendInviteJoin,
    current_user: Optional[models.User] = Depends(auth.get_optional_current_user),
    active_profile: Optional[models.Profile] = Depends(auth.get_optional_active_profile),
    db: Session = Depends(get_db),
):
    def _load_and_resolve():
        session = _lookup_blend_session(db, code)
        if not session:
            raise HTTPException(status_code=404, detail="Blend invite code not found")
        if _is_blend_expired(session):
            raise HTTPException(status_code=410, detail="Blend invite code has expired")
        if session.status != "waiting":
            raise HTTPException(status_code=409, detail="This blend invite has already been joined and completed")

        target_profile_id = payload.profile_id or (active_profile.id if active_profile and not payload.seeds else None)
        partner_name, partner_seeds, resolved_partner_id = _resolve_blend_party(
            db,
            profile_id=target_profile_id,
            provided_name=payload.partner_name,
            provided_seeds=payload.seeds,
            default_name="Friend B",
            current_user=current_user,
        )
        if not partner_seeds:
            raise HTTPException(status_code=400, detail="Pick at least 1 movie or TV show to blend with")

        # Atomically claim the invite before invoking Gemini to prevent concurrent double-execution
        claimed = (
            db.query(models.BlendSession)
            .filter(models.BlendSession.id == session.id, models.BlendSession.status == "waiting")
            .update({"status": "processing"}, synchronize_session=False)
        )
        db.commit()
        if claimed != 1:
            raise HTTPException(status_code=409, detail="This blend invite has already been joined and completed")

        creator_seeds = _safe_json_loads(session.creator_seeds_json, [])
        spice = payload.spice if payload.spice is not None else (session.spice_level or 45)
        return session, partner_name, partner_seeds, resolved_partner_id, creator_seeds, spice

    session, partner_name, partner_seeds, resolved_partner_id, creator_seeds, spice = await asyncio.to_thread(
        _load_and_resolve
    )

    try:
        blend_result = await generate_blend(
            seeds_a=creator_seeds,
            seeds_b=partner_seeds,
            name_a=session.creator_name,
            name_b=partner_name,
            spice=spice,
            media_type=payload.media_type,
            limit=8,
        )
    except Exception:
        def _revert_waiting():
            db.query(models.BlendSession).filter(
                models.BlendSession.id == session.id,
                models.BlendSession.status == "processing",
            ).update({"status": "waiting"}, synchronize_session=False)
            db.commit()
        await asyncio.to_thread(_revert_waiting)
        raise

    def _finalize_session():
        db.refresh(session)
        if session.status != "processing":
            raise HTTPException(status_code=409, detail="This blend invite has already been joined and completed")
        session.partner_profile_id = resolved_partner_id
        session.partner_name = partner_name
        session.partner_seeds_json = json.dumps(partner_seeds)
        session.spice_level = spice
        session.compatibility_score = blend_result.get("compatibility_score")
        session.result_json = json.dumps(blend_result)
        session.status = "completed"
        db.commit()

    await asyncio.to_thread(_finalize_session)

    return {
        "code": session.code,
        "status": session.status,
        **blend_result,
    }


@router.get("/blend/{code}")
async def get_blend_session(code: str, db: Session = Depends(get_db)):
    def _load_session():
        session = _lookup_blend_session(db, code)
        if not session:
            raise HTTPException(status_code=404, detail="Blend session not found")
        if _is_blend_expired(session):
            raise HTTPException(status_code=410, detail="Blend session has expired")
        return session

    session = await asyncio.to_thread(_load_session)
    creator_seeds = _safe_json_loads(session.creator_seeds_json, [])
    if session.status == "completed" and session.result_json:
        result = _safe_json_loads(session.result_json, {})
        if isinstance(result, dict):
            return {
                "code": session.code,
                "status": session.status,
                "spice_level": session.spice_level,
                **result,
            }

    return {
        "code": session.code,
        "status": session.status,
        "creator_name": session.creator_name,
        "creator_seeds": creator_seeds,
        "spice_level": session.spice_level,
        "expires_at": session.expires_at.isoformat() if getattr(session, "expires_at", None) else None,
    }

from datetime import datetime, timezone
from typing import List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

import auth
import models
import schemas
from database import get_db

router = APIRouter(prefix="/progress", tags=["progress"])


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


@router.post("/update", status_code=status.HTTP_200_OK)
def update_progress(
    payload: schemas.ProgressUpdatePayload,
    active_profile: models.Profile = Depends(auth.get_active_profile),
    db: Session = Depends(get_db),
):
    clean_id = str(payload.id).split("_s")[0].split("-s")[0].split("_")[0].strip()
    s_num = int(payload.season) if payload.season is not None and str(payload.season).isdigit() else None
    ep_num = int(payload.episode) if payload.episode is not None and str(payload.episode).isdigit() else None
    eff_media_type = payload.media_type or ("tv" if s_num is not None else "movie")
    clean_title = payload.title.strip() if isinstance(payload.title, str) and payload.title.strip() else None
    if clean_title == "Untitled":
        clean_title = None

    # Upsert continue watching list - Database Agnostic ORM
    if s_num is None and ep_num is None:
        existing = db.query(models.ContinueWatching).filter(
            models.ContinueWatching.profile_id == active_profile.id,
            (models.ContinueWatching.media_id == clean_id) | (models.ContinueWatching.media_id == str(payload.id)),
            (models.ContinueWatching.season.is_(None)) | (models.ContinueWatching.season == 0),
        ).first()
    else:
        existing = db.query(models.ContinueWatching).filter(
            models.ContinueWatching.profile_id == active_profile.id,
            (models.ContinueWatching.media_id == clean_id) | (models.ContinueWatching.media_id == str(payload.id)),
            models.ContinueWatching.season == s_num,
            models.ContinueWatching.episode == ep_num,
        ).first()

    prog_val = float(payload.progress or 0.0)
    curr_val = float(payload.current_time or 0.0)
    dur_val = float(payload.duration or 0.0)

    if existing:
        existing.media_id = clean_id
        existing.media_type = eff_media_type
        existing.season = s_num
        existing.episode = ep_num
        existing.progress_percent = prog_val
        existing.timestamp_seconds = curr_val
        existing.duration_seconds = dur_val
        if clean_title:
            existing.title = clean_title
        if payload.poster_path:
            existing.poster_path = payload.poster_path
        if payload.backdrop_path:
            existing.backdrop_path = payload.backdrop_path

        # Purge any redundant/older rows for this title
        db.query(models.ContinueWatching).filter(
            models.ContinueWatching.profile_id == active_profile.id,
            (models.ContinueWatching.media_id == clean_id) | (models.ContinueWatching.media_id == str(payload.id)),
            models.ContinueWatching.id != existing.id,
        ).delete(synchronize_session=False)
    else:
        new_cw = models.ContinueWatching(
            profile_id=active_profile.id,
            media_id=clean_id,
            media_type=eff_media_type,
            title=clean_title or f"TMDB {clean_id}",
            poster_path=payload.poster_path,
            backdrop_path=payload.backdrop_path,
            season=s_num,
            episode=ep_num,
            progress_percent=prog_val,
            timestamp_seconds=curr_val,
            duration_seconds=dur_val,
        )
        db.add(new_cw)
        db.flush()
        db.query(models.ContinueWatching).filter(
            models.ContinueWatching.profile_id == active_profile.id,
            (models.ContinueWatching.media_id == clean_id) | (models.ContinueWatching.media_id == str(payload.id)),
            models.ContinueWatching.id != new_cw.id,
        ).delete(synchronize_session=False)
    db.commit()

    # Log into watch history when content was engaged with (>= 1.5% or >= 25s) or ended/skipped
    if prog_val >= 1.5 or curr_val >= 25.0 or payload.event in ("ended", "skipped"):
        existing_history = db.query(models.WatchHistory).filter(
            models.WatchHistory.profile_id == active_profile.id,
            models.WatchHistory.media_type == eff_media_type,
            (models.WatchHistory.media_id == clean_id) | (models.WatchHistory.media_id == str(payload.id)),
        ).first()

        eff_progress = 100.0 if payload.event in ("ended", "skipped") else max(prog_val, 0.0)
        now_utc = datetime.now(timezone.utc)

        if existing_history:
            existing_history.media_id = clean_id
            existing_history.progress_percent = max(existing_history.progress_percent or 0.0, eff_progress)
            existing_history.watched_at = now_utc
            if clean_title:
                existing_history.title = clean_title
            if payload.poster_path:
                existing_history.poster_path = payload.poster_path
        else:
            history_entry = models.WatchHistory(
                profile_id=active_profile.id,
                media_id=clean_id,
                media_type=eff_media_type,
                title=clean_title or f"TMDB {clean_id}",
                poster_path=payload.poster_path,
                progress_percent=eff_progress,
                watched_at=now_utc,
            )
            db.add(history_entry)
        db.commit()

    # Handle completion (progress >= 90% or ended/skipped event)
    is_completed = (
        prog_val >= 90.0
        or (dur_val > 60 and curr_val >= dur_val - 25)
        or payload.event in ("ended", "skipped")
    )
    if is_completed:
        has_next_ep = (
            (s_num is not None or eff_media_type == "tv")
            and payload.next_season is not None
            and payload.next_episode is not None
        )
        if has_next_ep:
            now_utc = datetime.now(timezone.utc)
            existing_next = db.query(models.ContinueWatching).filter(
                models.ContinueWatching.profile_id == active_profile.id,
                (models.ContinueWatching.media_id == clean_id) | (models.ContinueWatching.media_id == str(payload.id)),
            ).first()
            if existing_next:
                existing_next.media_id = clean_id
                existing_next.media_type = "tv"
                existing_next.season = payload.next_season
                existing_next.episode = payload.next_episode
                existing_next.progress_percent = 0.5
                existing_next.timestamp_seconds = 0.0
                existing_next.updated_at = now_utc
                if clean_title:
                    existing_next.title = clean_title
                if payload.poster_path:
                    existing_next.poster_path = payload.poster_path
                if payload.backdrop_path:
                    existing_next.backdrop_path = payload.backdrop_path
            else:
                next_cw = models.ContinueWatching(
                    profile_id=active_profile.id,
                    media_id=clean_id,
                    media_type="tv",
                    title=clean_title or f"TMDB {clean_id}",
                    poster_path=payload.poster_path,
                    backdrop_path=payload.backdrop_path,
                    season=payload.next_season,
                    episode=payload.next_episode,
                    progress_percent=0.5,
                    timestamp_seconds=0.0,
                    duration_seconds=dur_val,
                    updated_at=now_utc,
                )
                db.add(next_cw)
            db.commit()
        else:
            cw_delete_query = db.query(models.ContinueWatching).filter(
                models.ContinueWatching.profile_id == active_profile.id,
                (models.ContinueWatching.media_id == clean_id) | (models.ContinueWatching.media_id == str(payload.id)),
            )
            if s_num is not None or ep_num is not None:
                cw_delete_query = cw_delete_query.filter(
                    models.ContinueWatching.season == s_num,
                    models.ContinueWatching.episode == ep_num,
                )
            else:
                cw_delete_query = cw_delete_query.filter(
                    (models.ContinueWatching.season.is_(None)) | (models.ContinueWatching.season == 0)
                )
            cw_delete_query.delete(synchronize_session=False)
            db.commit()

    return {"status": "success"}


@router.get("/continue", response_model=List[schemas.ContinueWatchingResponse])
def get_continue_watching(
    active_profile: models.Profile = Depends(auth.get_active_profile),
    db: Session = Depends(get_db),
):
    items = (
        db.query(models.ContinueWatching)
        .filter(models.ContinueWatching.profile_id == active_profile.id)
        .order_by(models.ContinueWatching.updated_at.desc())
        .all()
    )

    seen_media = set()
    consolidated = []
    for item in items:
        clean_id = item.media_id.split("_s")[0].split("-s")[0].split("_")[0].strip()
        if (item.progress_percent or 0.0) >= 90.0:
            continue
        is_up_next = item.season is not None and item.episode is not None
        has_watched = (item.progress_percent or 0.0) > 0 or (item.timestamp_seconds or 0.0) > 0
        if not is_up_next and not has_watched:
            continue
        dedup_key = f"{item.media_type}:{clean_id}"
        if dedup_key not in seen_media:
            seen_media.add(dedup_key)
            item.media_id = clean_id
            consolidated.append(item)
    return consolidated


@router.get("/history", response_model=List[schemas.WatchHistoryResponse])
def get_history(
    active_profile: models.Profile = Depends(auth.get_active_profile),
    db: Session = Depends(get_db),
):
    items = (
        db.query(models.WatchHistory)
        .filter(
            models.WatchHistory.profile_id == active_profile.id,
            models.WatchHistory.progress_percent >= 1.0,
        )
        .order_by(models.WatchHistory.watched_at.desc())
        .all()
    )

    seen_media = set()
    deduped = []
    for item in items:
        clean_id = str(item.media_id).split("_s")[0].split("-s")[0].split("_")[0].strip()
        dedup_key = f"{item.media_type}:{clean_id}"
        if dedup_key not in seen_media:
            seen_media.add(dedup_key)
            deduped.append(item)
            if len(deduped) >= 50:
                break
    return deduped


@router.delete("/continue/{media_id}")
def delete_continue_item(
    media_id: str,
    season: Optional[int] = Query(None, ge=0),
    episode: Optional[int] = Query(None, ge=0),
    active_profile: models.Profile = Depends(auth.get_active_profile),
    db: Session = Depends(get_db),
):
    clean_id = media_id.split("_s")[0].split("-s")[0].split("_")[0].strip()
    escaped = _escape_like(clean_id)
    query = db.query(models.ContinueWatching).filter(
        models.ContinueWatching.profile_id == active_profile.id,
        (models.ContinueWatching.media_id == media_id)
        | (models.ContinueWatching.media_id == clean_id)
        | (models.ContinueWatching.media_id.like(f"{escaped}\\_%", escape="\\"))
        | (models.ContinueWatching.media_id.like(f"{escaped}-%", escape="\\")),
    )
    if season is not None:
        query = query.filter(models.ContinueWatching.season == season)
    if episode is not None:
        query = query.filter(models.ContinueWatching.episode == episode)
    query.delete(synchronize_session=False)
    db.commit()
    return {"status": "deleted"}


@router.delete("/history")
def clear_history(
    active_profile: models.Profile = Depends(auth.get_active_profile),
    db: Session = Depends(get_db),
):
    db.query(models.WatchHistory).filter(models.WatchHistory.profile_id == active_profile.id).delete()
    db.commit()
    return {"message": "Watch history cleared"}


@router.delete("/history/{item_id}")
def delete_single_history(
    item_id: str,
    active_profile: models.Profile = Depends(auth.get_active_profile),
    db: Session = Depends(get_db),
):
    clean_id = item_id.split("_s")[0].split("-s")[0].split("_")[0].strip()
    filters = [
        models.WatchHistory.media_id == item_id,
        models.WatchHistory.media_id == clean_id,
    ]
    try:
        uuid_val = UUID(item_id)
        filters.append(models.WatchHistory.id == uuid_val)
    except (ValueError, TypeError, AttributeError):
        pass

    db.query(models.WatchHistory).filter(
        models.WatchHistory.profile_id == active_profile.id,
        or_(*filters),
    ).delete(synchronize_session=False)
    db.commit()
    return {"message": "Item deleted from history"}

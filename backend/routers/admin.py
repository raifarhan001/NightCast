import logging
from collections import deque
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session, joinedload

from database import get_db, is_sqlite
from services.redis_service import redis_cache
import models
import auth

router = APIRouter(prefix="/admin", tags=["admin"])

_LOG_BUFFER: deque = deque(maxlen=100)


class _RingBufferLogHandler(logging.Handler):
    def emit(self, record: logging.LogRecord) -> None:
        try:
            _LOG_BUFFER.append({
                "timestamp": datetime.fromtimestamp(record.created, tz=timezone.utc).isoformat(),
                "level": record.levelname,
                "logger": record.name,
                "message": record.getMessage(),
            })
        except Exception:
            pass


_ring_handler = _RingBufferLogHandler(level=logging.INFO)
_root_logger = logging.getLogger()
if not any(isinstance(h, _RingBufferLogHandler) for h in _root_logger.handlers):
    _root_logger.addHandler(_ring_handler)


@router.get("/stats")
def get_stats(
    current_admin: models.User = Depends(auth.get_current_admin),
    db: Session = Depends(get_db),
):
    return {
        "users": db.query(models.User).count(),
        "profiles": db.query(models.Profile).count(),
        "plays": db.query(models.WatchHistory).count(),
        "reviews": db.query(models.Review).count(),
        "favorites": db.query(models.Favorite).count(),
    }


@router.get("/users")
def get_users_list(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    current_admin: models.User = Depends(auth.get_current_admin),
    db: Session = Depends(get_db),
):
    users = (
        db.query(models.User)
        .options(joinedload(models.User.profiles))
        .order_by(models.User.created_at.desc())
        .offset(skip)
        .limit(limit)
        .all()
    )
    seen = set()
    unique_users = []
    for u in users:
        if u.id not in seen:
            seen.add(u.id)
            unique_users.append(u)

    results = []
    for u in unique_users:
        profiles = u.profiles or []
        results.append({
            "id": u.id,
            "email": u.email,
            "is_active": u.is_active,
            "is_admin": u.is_admin,
            "created_at": u.created_at,
            "profile_count": len(profiles),
            "profiles": [{"id": p.id, "name": p.name} for p in profiles],
        })
    return results


@router.get("/logs")
def get_system_logs(
    limit: int = Query(50, ge=1, le=100),
    current_admin: models.User = Depends(auth.get_current_admin),
):
    entries = list(_LOG_BUFFER)[-limit:]
    if not entries:
        entries = [{
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "level": "INFO",
            "logger": "nightcast_admin",
            "message": f"Backend active (db={'sqlite' if is_sqlite else 'postgres'}, cache={'redis' if redis_cache.enabled else 'local_lru'})",
        }]
    return list(reversed(entries))

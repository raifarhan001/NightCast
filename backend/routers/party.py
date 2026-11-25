import asyncio
import json
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Set

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session

import models
import schemas
from database import SessionLocal, get_db
from services.redis_service import redis_cache

router = APIRouter(prefix="/party", tags=["party"])

_ROOM_TTL_HOURS = 24
_PARTICIPANT_STALE_SECONDS = 90
_REACTION_TTL_SECONDS = 12
_MAX_MESSAGES = 60
_ROOM_LOCKS: Dict[str, asyncio.Lock] = {}
_WS_ROOMS: Dict[str, Set[WebSocket]] = {}


async def _publish_room_snapshot(code: str, snapshot: Dict[str, Any]) -> None:
    clean_code = code.strip()
    try:
        await redis_cache.set(f"party:room:{clean_code}", snapshot, expire_seconds=86400)
    except Exception:
        pass
    sockets = list(_WS_ROOMS.get(clean_code) or ())
    if not sockets:
        return
    payload = json.dumps({"type": "room_state", "room": snapshot})
    dead: List[WebSocket] = []
    for ws in sockets:
        try:
            await ws.send_text(payload)
        except Exception:
            dead.append(ws)
    if dead and clean_code in _WS_ROOMS:
        for ws in dead:
            _WS_ROOMS[clean_code].discard(ws)
        if not _WS_ROOMS[clean_code]:
            _WS_ROOMS.pop(clean_code, None)


def _get_room_lock(code: str) -> asyncio.Lock:
    lock = _ROOM_LOCKS.get(code)
    if lock is None:
        if len(_ROOM_LOCKS) > 512:
            # Prune unlocked stale entries to keep memory bounded
            stale = [k for k, v in _ROOM_LOCKS.items() if not v.locked()][:256]
            for k in stale:
                _ROOM_LOCKS.pop(k, None)
        lock = asyncio.Lock()
        _ROOM_LOCKS[code] = lock
    return lock


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(dt: Any) -> datetime:
    if not isinstance(dt, datetime):
        return _utc_now()
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _loads(raw: Any, default: Any) -> Any:
    if not raw:
        return default
    try:
        return json.loads(raw)
    except Exception:
        return default


def _prune_participants(participants: List[Dict[str, Any]], now: datetime) -> List[Dict[str, Any]]:
    cutoff = now - timedelta(seconds=_PARTICIPANT_STALE_SECONDS)
    kept: List[Dict[str, Any]] = []
    for p in participants:
        if not isinstance(p, dict) or not p.get("client_id"):
            continue
        try:
            seen = datetime.fromisoformat(str(p.get("last_seen", "")))
            if seen.tzinfo is None:
                seen = seen.replace(tzinfo=timezone.utc)
        except Exception:
            seen = now
        if seen >= cutoff:
            kept.append(p)
    return kept[-25:]


def _prune_reactions(reactions: List[Dict[str, Any]], now: datetime) -> List[Dict[str, Any]]:
    cutoff = now.timestamp() - _REACTION_TTL_SECONDS
    return [r for r in reactions if isinstance(r, dict) and float(r.get("ts", 0)) >= cutoff][-20:]


def _serialize_room(room: models.WatchPartyRoom) -> Dict[str, Any]:
    now = _utc_now()
    participants = _prune_participants(_loads(room.participants_json, []), now)
    messages = _loads(room.messages_json, [])[-_MAX_MESSAGES:]
    reactions = _prune_reactions(_loads(room.reactions_json, []), now)

    base_pos = float(room.position_seconds or 0.0)
    updated_at = _as_utc(room.playback_updated_at or room.updated_at or now)
    elapsed = max(0.0, (now - updated_at).total_seconds())
    estimated_pos = base_pos + elapsed if room.is_playing else base_pos

    return {
        "code": room.code,
        "media_id": room.media_id,
        "media_type": room.media_type,
        "title": room.title,
        "poster_path": room.poster_path,
        "backdrop_path": room.backdrop_path,
        "season": int(room.season or 1),
        "episode": int(room.episode or 1),
        "host_name": room.host_name,
        "host_client_id": room.host_client_id,
        "is_playing": bool(room.is_playing),
        "position_seconds": round(base_pos, 2),
        "estimated_position_seconds": round(estimated_pos, 2),
        "playback_updated_at": updated_at.isoformat(),
        "revision": int(room.revision or 1),
        "participants": participants,
        "messages": messages,
        "reactions": reactions,
        "expires_at": _as_utc(room.expires_at).isoformat() if room.expires_at else None,
        "server_now": now.isoformat(),
    }


def _get_active_room(db: Session, code: str) -> models.WatchPartyRoom:
    clean_code = code.strip()
    room = db.query(models.WatchPartyRoom).filter(models.WatchPartyRoom.code == clean_code).first()
    if not room:
        raise HTTPException(status_code=404, detail="Watch Party room not found.")
    if room.expires_at and _utc_now() > _as_utc(room.expires_at):
        raise HTTPException(status_code=410, detail="This Watch Party room has expired.")
    return room


def _touch_participant(
    participants: List[Dict[str, Any]],
    client_id: str,
    name: str,
    is_host: bool,
    now: datetime,
) -> tuple[List[Dict[str, Any]], bool]:
    pruned = _prune_participants(participants, now)
    joined_fresh = True
    updated: List[Dict[str, Any]] = []
    for p in pruned:
        if p["client_id"] == client_id:
            joined_fresh = False
            updated.append({
                "client_id": client_id,
                "name": name or p.get("name") or "Viewer",
                "is_host": is_host or bool(p.get("is_host")),
                "last_seen": now.isoformat(),
            })
        else:
            updated.append(p)
    if joined_fresh:
        updated.append({
            "client_id": client_id,
            "name": name or "Viewer",
            "is_host": is_host,
            "last_seen": now.isoformat(),
        })
    return updated, joined_fresh


@router.post("/create")
async def create_watch_party(payload: schemas.WatchPartyCreate, db: Session = Depends(get_db)):
    clean_id = str(payload.media_id).strip()
    if not clean_id or not clean_id.isdigit():
        raise HTTPException(status_code=400, detail="media_id must be numeric")

    host_name = (payload.host_name or "Host").strip() or "Host"
    now = _utc_now()
    code = f"WP-{secrets.token_urlsafe(5)}"

    participants = [{
        "client_id": payload.client_id,
        "name": host_name,
        "is_host": True,
        "last_seen": now.isoformat(),
    }]
    messages = [{
        "id": secrets.token_hex(6),
        "client_id": payload.client_id,
        "sender": "Nightcast",
        "text": f"{host_name} started a Watch Party for {payload.title.strip()}.",
        "kind": "system",
        "created_at": now.isoformat(),
    }]

    def _create_sync() -> models.WatchPartyRoom:
        room = models.WatchPartyRoom(
            code=code,
            media_id=clean_id,
            media_type=payload.media_type,
            title=payload.title.strip(),
            poster_path=payload.poster_path,
            backdrop_path=payload.backdrop_path,
            season=payload.season,
            episode=payload.episode,
            host_name=host_name,
            host_client_id=payload.client_id,
            is_playing=True,
            position_seconds=float(payload.initial_seconds or 0.0),
            playback_updated_at=now,
            revision=1,
            participants_json=json.dumps(participants),
            messages_json=json.dumps(messages),
            reactions_json="[]",
            expires_at=now + timedelta(hours=_ROOM_TTL_HOURS),
        )
        db.add(room)
        db.commit()
        db.refresh(room)
        return room

    room = await asyncio.to_thread(_create_sync)
    snapshot = _serialize_room(room)
    await _publish_room_snapshot(code, snapshot)
    return snapshot


@router.get("/{code}")
async def get_watch_party(
    code: str,
    since_rev: int = Query(0, ge=0),
    client_id: str = Query("", max_length=80),
    viewer_name: str = Query("", max_length=40),
    db: Session = Depends(get_db),
):
    lock = _get_room_lock(code.strip())
    async with lock:
        def _read_sync() -> Dict[str, Any]:
            room = _get_active_room(db, code)
            if client_id.strip():
                now = _utc_now()
                participants, _ = _touch_participant(
                    _loads(room.participants_json, []),
                    client_id.strip(),
                    viewer_name.strip() or "Viewer",
                    client_id.strip() == room.host_client_id,
                    now,
                )
                room.participants_json = json.dumps(participants)
                db.commit()

            if since_rev > 0 and since_rev == int(room.revision or 1):
                now = _utc_now()
                base_pos = float(room.position_seconds or 0.0)
                updated_at = _as_utc(room.playback_updated_at or now)
                est = base_pos + max(0.0, (now - updated_at).total_seconds()) if room.is_playing else base_pos
                return {
                    "unchanged": True,
                    "revision": int(room.revision or 1),
                    "is_playing": bool(room.is_playing),
                    "estimated_position_seconds": round(est, 2),
                    "participants": _prune_participants(_loads(room.participants_json, []), now),
                    "server_now": now.isoformat(),
                }
            return _serialize_room(room)

        return await asyncio.to_thread(_read_sync)


@router.post("/{code}/join")
async def join_watch_party(code: str, payload: schemas.WatchPartyJoin, db: Session = Depends(get_db)):
    lock = _get_room_lock(code.strip())
    async with lock:
        def _join_sync() -> Dict[str, Any]:
            room = _get_active_room(db, code)
            now = _utc_now()
            name = (payload.name or "Guest").strip() or "Guest"
            participants, joined_fresh = _touch_participant(
                _loads(room.participants_json, []),
                payload.client_id,
                name,
                payload.client_id == room.host_client_id,
                now,
            )
            room.participants_json = json.dumps(participants)
            if joined_fresh:
                messages = _loads(room.messages_json, [])
                messages.append({
                    "id": secrets.token_hex(6),
                    "client_id": payload.client_id,
                    "sender": "Nightcast",
                    "text": f"{name} joined the watch party.",
                    "kind": "system",
                    "created_at": now.isoformat(),
                })
                room.messages_json = json.dumps(messages[-_MAX_MESSAGES:])
                room.revision = int(room.revision or 1) + 1
            db.commit()
            db.refresh(room)
            return _serialize_room(room)

        snapshot = await asyncio.to_thread(_join_sync)
        await _publish_room_snapshot(code, snapshot)
        return snapshot


@router.post("/{code}/sync")
async def sync_watch_party(code: str, payload: schemas.WatchPartySync, db: Session = Depends(get_db)):
    lock = _get_room_lock(code.strip())
    async with lock:
        def _sync_state() -> Dict[str, Any]:
            room = _get_active_room(db, code)
            now = _utc_now()
            actor = (payload.sender_name or room.host_name or "Viewer").strip()

            room.is_playing = payload.is_playing
            room.position_seconds = float(payload.position_seconds or 0.0)
            room.playback_updated_at = now
            if payload.season is not None:
                room.season = payload.season
            if payload.episode is not None:
                room.episode = payload.episode

            if payload.event != "heartbeat":
                messages = _loads(room.messages_json, [])
                mins = int(room.position_seconds // 60)
                secs = int(room.position_seconds % 60)
                ts_label = f"{mins:02d}:{secs:02d}"
                if payload.event == "countdown":
                    note = f"{actor} triggered a 3-2-1 Sync Countdown at {ts_label}."
                elif payload.event == "episode":
                    note = f"{actor} switched to S{room.season} E{room.episode}."
                elif payload.event == "pause":
                    note = f"{actor} paused at {ts_label}."
                elif payload.event == "play":
                    note = f"{actor} resumed playback at {ts_label}."
                else:
                    note = f"{actor} synced timestamp to {ts_label}."
                messages.append({
                    "id": secrets.token_hex(6),
                    "client_id": payload.client_id,
                    "sender": "Sync",
                    "text": note,
                    "kind": "system",
                    "created_at": now.isoformat(),
                })
                room.messages_json = json.dumps(messages[-_MAX_MESSAGES:])

            room.revision = int(room.revision or 1) + 1
            db.commit()
            db.refresh(room)
            return _serialize_room(room)

        snapshot = await asyncio.to_thread(_sync_state)
        await _publish_room_snapshot(code, snapshot)
        return snapshot


@router.post("/{code}/chat")
async def post_watch_party_chat(code: str, payload: schemas.WatchPartyChatMessage, db: Session = Depends(get_db)):
    lock = _get_room_lock(code.strip())
    async with lock:
        def _chat_sync() -> Dict[str, Any]:
            room = _get_active_room(db, code)
            now = _utc_now()
            clean_text = payload.text.strip()
            if not clean_text:
                raise HTTPException(status_code=400, detail="Message cannot be empty.")
            sender = payload.sender.strip() or "Viewer"

            participants, _ = _touch_participant(
                _loads(room.participants_json, []),
                payload.client_id,
                sender,
                payload.client_id == room.host_client_id,
                now,
            )
            messages = _loads(room.messages_json, [])
            messages.append({
                "id": secrets.token_hex(6),
                "client_id": payload.client_id,
                "sender": sender,
                "text": clean_text,
                "kind": "chat",
                "created_at": now.isoformat(),
            })
            room.participants_json = json.dumps(participants)
            room.messages_json = json.dumps(messages[-_MAX_MESSAGES:])
            room.revision = int(room.revision or 1) + 1
            db.commit()
            db.refresh(room)
            return _serialize_room(room)

        snapshot = await asyncio.to_thread(_chat_sync)
        await _publish_room_snapshot(code, snapshot)
        return snapshot


@router.post("/{code}/react")
async def post_watch_party_reaction(code: str, payload: schemas.WatchPartyReaction, db: Session = Depends(get_db)):
    lock = _get_room_lock(code.strip())
    async with lock:
        def _react_sync() -> Dict[str, Any]:
            room = _get_active_room(db, code)
            now = _utc_now()
            reactions = _prune_reactions(_loads(room.reactions_json, []), now)
            reactions.append({
                "id": secrets.token_hex(6),
                "emoji": payload.emoji,
                "sender": (payload.sender or "Viewer").strip()[:30],
                "ts": now.timestamp(),
            })
            room.reactions_json = json.dumps(reactions[-20:])
            room.revision = int(room.revision or 1) + 1
            db.commit()
            db.refresh(room)
            return _serialize_room(room)

        snapshot = await asyncio.to_thread(_react_sync)
        await _publish_room_snapshot(code, snapshot)
        return snapshot


@router.post("/{code}/leave")
async def leave_watch_party(code: str, payload: schemas.WatchPartyJoin, db: Session = Depends(get_db)):
    lock = _get_room_lock(code.strip())
    async with lock:
        def _leave_sync() -> Dict[str, Any]:
            room = _get_active_room(db, code)
            participants = [
                p for p in _loads(room.participants_json, [])
                if isinstance(p, dict) and p.get("client_id") != payload.client_id
            ]
            room.participants_json = json.dumps(participants)
            room.revision = int(room.revision or 1) + 1
            db.commit()
            db.refresh(room)
            return _serialize_room(room)

        snapshot = await asyncio.to_thread(_leave_sync)
        await _publish_room_snapshot(code, snapshot)
        return {"status": "left", "code": snapshot["code"]}


def _ws_read_room_snapshot(clean_code: str) -> Optional[Dict[str, Any]]:
    db = SessionLocal()
    try:
        room = _get_active_room(db, clean_code)
        return _serialize_room(room)
    except HTTPException:
        return None
    finally:
        db.close()


def _ws_apply_action(clean_code: str, msg: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    action = str(msg.get("action") or "").strip().lower()
    client_id = str(msg.get("client_id") or "").strip()
    if not client_id:
        return None
    db = SessionLocal()
    try:
        room = _get_active_room(db, clean_code)
        now = _utc_now()
        if action == "sync":
            actor = (str(msg.get("sender_name") or room.host_name or "Viewer")).strip()
            room.is_playing = bool(msg.get("is_playing", True))
            room.position_seconds = max(0.0, float(msg.get("position_seconds") or 0.0))
            room.playback_updated_at = now
            if msg.get("season") is not None:
                room.season = max(1, int(msg["season"]))
            if msg.get("episode") is not None:
                room.episode = max(1, int(msg["episode"]))
            event = str(msg.get("event") or "sync")
            if event != "heartbeat":
                messages = _loads(room.messages_json, [])
                mins = int(room.position_seconds // 60)
                secs = int(room.position_seconds % 60)
                ts_label = f"{mins:02d}:{secs:02d}"
                note_map = {
                    "countdown": f"{actor} triggered a 3-2-1 Sync Countdown at {ts_label}.",
                    "episode": f"{actor} switched to S{room.season} E{room.episode}.",
                    "pause": f"{actor} paused at {ts_label}.",
                    "play": f"{actor} resumed playback at {ts_label}.",
                }
                messages.append({
                    "id": secrets.token_hex(6),
                    "client_id": client_id,
                    "sender": "Sync",
                    "text": note_map.get(event, f"{actor} synced timestamp to {ts_label}."),
                    "kind": "system",
                    "created_at": now.isoformat(),
                })
                room.messages_json = json.dumps(messages[-_MAX_MESSAGES:])
            room.revision = int(room.revision or 1) + 1
            db.commit()
            db.refresh(room)
            return _serialize_room(room)
        if action == "chat":
            clean_text = str(msg.get("text") or "").strip()[:400]
            if not clean_text:
                return None
            sender = (str(msg.get("sender") or "Viewer")).strip()[:40] or "Viewer"
            participants, _ = _touch_participant(
                _loads(room.participants_json, []),
                client_id,
                sender,
                client_id == room.host_client_id,
                now,
            )
            messages = _loads(room.messages_json, [])
            messages.append({
                "id": secrets.token_hex(6),
                "client_id": client_id,
                "sender": sender,
                "text": clean_text,
                "kind": "chat",
                "created_at": now.isoformat(),
            })
            room.participants_json = json.dumps(participants)
            room.messages_json = json.dumps(messages[-_MAX_MESSAGES:])
            room.revision = int(room.revision or 1) + 1
            db.commit()
            db.refresh(room)
            return _serialize_room(room)
        if action == "react":
            emoji = str(msg.get("emoji") or "").strip()[:16]
            if not emoji:
                return None
            reactions = _prune_reactions(_loads(room.reactions_json, []), now)
            reactions.append({
                "id": secrets.token_hex(6),
                "emoji": emoji,
                "sender": (str(msg.get("sender") or "Viewer")).strip()[:30],
                "ts": now.timestamp(),
            })
            room.reactions_json = json.dumps(reactions[-20:])
            room.revision = int(room.revision or 1) + 1
            db.commit()
            db.refresh(room)
            return _serialize_room(room)
        return None
    except Exception:
        return None
    finally:
        db.close()


@router.websocket("/ws/{code}")
async def watch_party_websocket(websocket: WebSocket, code: str):
    clean_code = code.strip()
    await websocket.accept()
    _WS_ROOMS.setdefault(clean_code, set()).add(websocket)
    try:
        initial = await asyncio.to_thread(_ws_read_room_snapshot, clean_code)
        if initial is None:
            await websocket.send_text(json.dumps({"type": "error", "detail": "Watch Party room not found or expired."}))
            await websocket.close(code=4404)
            return
        await websocket.send_text(json.dumps({"type": "room_state", "room": initial}))

        while True:
            raw = await websocket.receive_text()
            try:
                msg = json.loads(raw)
            except Exception:
                continue
            if not isinstance(msg, dict):
                continue
            if str(msg.get("action") or "").lower() == "ping":
                await websocket.send_text(json.dumps({"type": "pong"}))
                continue

            lock = _get_room_lock(clean_code)
            async with lock:
                snapshot = await asyncio.to_thread(_ws_apply_action, clean_code, msg)
            if snapshot is not None:
                await _publish_room_snapshot(clean_code, snapshot)
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        room_set = _WS_ROOMS.get(clean_code)
        if room_set is not None:
            room_set.discard(websocket)
            if not room_set:
                _WS_ROOMS.pop(clean_code, None)

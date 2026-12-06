import asyncio
import json
import logging
import threading
import uuid
import numpy as np
import httpx
from sqlalchemy.orm import Session
from sqlalchemy import text
from typing import List, Dict, Any, Optional, Tuple

from config import settings
import models
from services.tmdb_service import MOCK_MOVIES, MOCK_TV
from database import is_sqlite


logger = logging.getLogger("nightcast_ai")

# Deduplicated 384-dimensional vocabulary mapping for local offline semantic search
_RAW_VOCABULARY = [
    "space", "interstellar", "galaxy", "universe", "time", "astronaut", "nasa", "wormhole", "physics", "sci-fi",
    "science", "fiction", "mars", "alien", "star", "planet", "future", "futuristic", "apocalypse", "earth",
    "dune", "desert", "spice", "sand", "empire", "messiah", "prophecy", "war", "battle", "combat",
    "nuclear", "atomic", "bomb", "oppenheimer", "physicist", "history", "biography", "warfare", "military", "weapon",
    "creature", "monster", "vampire", "horror", "scary", "ghost", "dark", "supernatural", "mystery", "detective",
    "murder", "crime", "police", "sheriff", "school", "academy", "boarding", "magic", "gothic", "spooky",
    "family", "media", "billionaire", "corporate", "succession", "power", "money", "greed", "business",
    "sibling", "rivalry", "father", "son", "daughter", "office", "work", "job", "memory", "severance",
    "corporation", "surgical", "division", "work-life", "balance", "conspiracy", "thriller", "suspense", "mind", "bending",
    "inception", "dream", "subconscious", "heist", "maze", "reality", "illusion", "nolan", "villeneuve", "burton",
    "action", "adventure", "drama", "comedy", "romance", "fantasy", "superhero", "marvel", "avengers", "endgame",
]
VOCABULARY = list(dict.fromkeys(w.lower().strip() for w in _RAW_VOCABULARY if w and w.strip()))

while len(VOCABULARY) < 384:
    VOCABULARY.append(f"pad_keyword_{len(VOCABULARY)}")
VOCABULARY = VOCABULARY[:384]

VOCAB_MAP = {word: idx for idx, word in enumerate(VOCABULARY)}

_VECTOR_LOCK = threading.Lock()
_VECTOR_CACHE: Dict[str, Any] = {
    "signature": None,
    "items": [],       # list of metadata dicts
    "matrix": None,    # L2-normalized (N, 384) float32 ndarray
}


def invalidate_vector_cache() -> None:
    with _VECTOR_LOCK:
        _VECTOR_CACHE["signature"] = None
        _VECTOR_CACHE["items"] = []
        _VECTOR_CACHE["matrix"] = None

def get_local_embedding(text_content: str) -> List[float]:
    """
    Produces a 384-dimensional vector based on vocabulary term weights
    and TF-IDF like representation. Smooths and normalizes the vector.
    """
    text_lower = text_content.lower()
    vector = np.zeros(384, dtype=float)
    
    # Calculate word hits
    for word, idx in VOCAB_MAP.items():
        count = text_lower.count(word)
        if count > 0:
            # log-scale weight + higher weight for exact boundary matches
            vector[idx] = 1.0 + np.log(count)
            if f" {word} " in f" {text_lower} ":
                vector[idx] += 0.5
                
    # L2 Normalization
    norm = np.linalg.norm(vector)
    if norm > 0:
        vector = vector / norm
        
    return vector.tolist()

async def get_openai_embedding(text_content: str) -> Optional[List[float]]:
    if not settings.OPENAI_API_KEY:
        return None
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            headers = {"Authorization": f"Bearer {settings.OPENAI_API_KEY}"}
            payload = {
                "input": text_content,
                "model": "text-embedding-3-small"
            }
            res = await client.post("https://api.openai.com/v1/embeddings", json=payload, headers=headers)
            res.raise_for_status()
            emb = res.json()["data"][0]["embedding"]
            # project 1536 OpenAI embedding to 384 dimensions to match DB columns
            # using simple slicing/pooling
            projected = []
            for i in range(384):
                # average 4 components
                projected.append(sum(emb[i*4:(i+1)*4]) / 4.0)
            # Normalize projected vector
            arr = np.array(projected)
            norm = np.linalg.norm(arr)
            if norm > 0:
                arr = arr / norm
            return arr.tolist()
    except Exception as e:
        logger.error(f"OpenAI embedding retrieval failed: {e}")
        return None

async def get_embedding(text_content: str) -> List[float]:
    emb = await get_openai_embedding(text_content)
    if emb is not None:
        return emb
    return get_local_embedding(text_content)

def _parse_embedding_vector(emb_val: Any) -> Optional[np.ndarray]:
    if not emb_val:
        return None
    try:
        if isinstance(emb_val, str):
            parsed = json.loads(emb_val.strip())
            arr = np.asarray(parsed, dtype=np.float32)
        else:
            arr = np.asarray(emb_val, dtype=np.float32)
    except Exception:
        return None
    if arr.shape != (384,) or not np.all(np.isfinite(arr)):
        return None
    norm = float(np.linalg.norm(arr))
    if norm <= 0.0:
        return None
    return arr / norm


def _load_cached_matrix(db: Session) -> Tuple[List[Dict[str, str]], Optional[np.ndarray]]:
    rows = db.query(
        models.SemanticMetadata.media_id,
        models.SemanticMetadata.media_type,
        models.SemanticMetadata.title,
        models.SemanticMetadata.description,
        models.SemanticMetadata.updated_at,
    ).all()
    sig = (
        len(rows),
        max((str(r.updated_at or "") for r in rows), default=""),
    )
    with _VECTOR_LOCK:
        if _VECTOR_CACHE["signature"] == sig and _VECTOR_CACHE["matrix"] is not None:
            return _VECTOR_CACHE["items"], _VECTOR_CACHE["matrix"]

    # Cache miss: fetch full embeddings once and pre-normalize (N, 384) matrix
    full_rows = db.query(models.SemanticMetadata).all()
    items: List[Dict[str, str]] = []
    vectors: List[np.ndarray] = []
    for item in full_rows:
        vec = _parse_embedding_vector(item.embedding)
        if vec is None:
            continue
        items.append({
            "media_id": item.media_id,
            "media_type": item.media_type,
            "title": item.title,
            "description": item.description,
        })
        vectors.append(vec)

    matrix = np.vstack(vectors) if vectors else None
    with _VECTOR_LOCK:
        _VECTOR_CACHE["signature"] = sig
        _VECTOR_CACHE["items"] = items
        _VECTOR_CACHE["matrix"] = matrix
    return items, matrix


def local_cosine_similarity(query_vector: List[float], metadata_list: List[models.SemanticMetadata], limit: int) -> List[Dict[str, Any]]:
    """Vectorized cosine similarity over raw SemanticMetadata ORM list (kept for backwards compatibility)."""
    q_arr = np.asarray(query_vector, dtype=np.float32)
    if q_arr.shape != (384,) or not np.all(np.isfinite(q_arr)):
        return []
    norm_q = float(np.linalg.norm(q_arr))
    if norm_q <= 0.0:
        return []
    q_norm = q_arr / norm_q

    items: List[Dict[str, str]] = []
    vecs: List[np.ndarray] = []
    for item in metadata_list:
        vec = _parse_embedding_vector(item.embedding)
        if vec is None:
            continue
        items.append({
            "media_id": item.media_id,
            "media_type": item.media_type,
            "title": item.title,
            "description": item.description,
        })
        vecs.append(vec)

    if not vecs:
        return []
    mat = np.vstack(vecs)
    sims = np.nan_to_num(mat @ q_norm, nan=-1.0)
    top_idx = np.argsort(-sims)[:max(limit, 0)]
    return [
        {
            **items[i],
            "distance": float(1.0 - float(sims[i])),
        }
        for i in top_idx
    ]


def _query_vectors_sync(db: Session, query_vector: List[float], limit: int) -> List[Dict[str, Any]]:
    if is_sqlite:
        q_arr = np.asarray(query_vector, dtype=np.float32)
        if q_arr.shape != (384,) or not np.all(np.isfinite(q_arr)):
            return []
        norm_q = float(np.linalg.norm(q_arr))
        if norm_q <= 0.0:
            return []
        q_norm = q_arr / norm_q

        items, matrix = _load_cached_matrix(db)
        if matrix is None or not items:
            return []
        sims = np.nan_to_num(matrix @ q_norm, nan=-1.0)
        top_idx = np.argsort(-sims)[:max(limit, 0)]
        return [
            {
                **items[i],
                "score": float(sims[i]),
            }
            for i in top_idx
        ]

    # Postgres pgvector path with explicit CAST(:vector AS vector)
    sql = text(
        """
        SELECT media_id, media_type, title, description, (embedding <=> CAST(:vector AS vector)) AS distance
        FROM semantic_metadata
        ORDER BY distance ASC
        LIMIT :limit
        """
    )
    vector_str = "[" + ",".join(f"{float(x):.6f}" for x in query_vector) + "]"
    results = db.execute(sql, {"vector": vector_str, "limit": limit}).fetchall()
    return [
        {
            "media_id": r.media_id,
            "media_type": r.media_type,
            "title": r.title,
            "description": r.description,
            "score": float(1.0 - float(r.distance or 0.0)),
        }
        for r in results
    ]


async def search_semantic_media(db: Session, query: str, limit: int = 12) -> List[Dict[str, Any]]:
    query_vector = await get_embedding(query)
    return await asyncio.to_thread(_query_vectors_sync, db, query_vector, limit)

async def ingest_media_metadata(db: Session, media_id: str, media_type: str, title: str, overview: str, genres: List[str]):
    description = f"Title: {title}. Overview: {overview}. Genres: {', '.join(genres)}."
    vector = await get_embedding(description)
    
    existing = db.query(models.SemanticMetadata).filter(
        models.SemanticMetadata.media_id == str(media_id),
        models.SemanticMetadata.media_type == media_type
    ).first()
    
    if existing:
        existing.title = title
        existing.description = description
        existing.embedding = vector
    else:
        new_meta = models.SemanticMetadata(
            media_id=str(media_id),
            media_type=media_type,
            title=title,
            description=description,
            embedding=vector
        )
        db.add(new_meta)
    db.commit()
    invalidate_vector_cache()


def populate_mock_embeddings_sync(db: Session):
    """Synchronous startup helper offloaded to a worker thread so it never blocks the event loop."""
    try:
        existing_count = db.query(models.SemanticMetadata.media_id).count()
        if existing_count >= (len(MOCK_MOVIES) + len(MOCK_TV)):
            logger.info("Semantic metadata already populated, skipping mock insertion.")
            return

        for _, m in MOCK_MOVIES.items():
            genres = [g["name"] for g in m.get("genres", [])]
            desc = f"Title: {m['title']}. Overview: {m['overview']}. Genres: {', '.join(genres)}."
            vector = get_local_embedding(desc)
            existing = db.query(models.SemanticMetadata).filter(
                models.SemanticMetadata.media_id == str(m["id"]),
                models.SemanticMetadata.media_type == "movie",
            ).first()
            if existing:
                existing.title, existing.description, existing.embedding = m["title"], desc, vector
            else:
                db.add(models.SemanticMetadata(
                    media_id=str(m["id"]), media_type="movie", title=m["title"], description=desc, embedding=vector
                ))

        for _, t in MOCK_TV.items():
            genres = [g["name"] for g in t.get("genres", [])]
            desc = f"Title: {t['name']}. Overview: {t['overview']}. Genres: {', '.join(genres)}."
            vector = get_local_embedding(desc)
            existing = db.query(models.SemanticMetadata).filter(
                models.SemanticMetadata.media_id == str(t["id"]),
                models.SemanticMetadata.media_type == "tv",
            ).first()
            if existing:
                existing.title, existing.description, existing.embedding = t["name"], desc, vector
            else:
                db.add(models.SemanticMetadata(
                    media_id=str(t["id"]), media_type="tv", title=t["name"], description=desc, embedding=vector
                ))
        db.commit()
        invalidate_vector_cache()
        logger.info("Successfully pre-populated vector database.")
    except Exception as e:
        db.rollback()
        logger.error(f"Failed to pre-populate database: {e}")


async def populate_mock_embeddings(db: Session):
    """Pre-populates the vector index with mock catalog items so semantic search is instantly live."""
    try:
        existing_count = db.query(models.SemanticMetadata.media_id).count()
        if existing_count >= (len(MOCK_MOVIES) + len(MOCK_TV)):
            logger.info("Semantic metadata already populated, skipping mock insertion.")
            return

        for m_id, m in MOCK_MOVIES.items():
            genres = [g["name"] for g in m.get("genres", [])]
            await ingest_media_metadata(db, str(m["id"]), "movie", m["title"], m["overview"], genres)
        for t_id, t in MOCK_TV.items():
            genres = [g["name"] for g in t.get("genres", [])]
            await ingest_media_metadata(db, str(t["id"]), "tv", t["name"], t["overview"], genres)
        logger.info("Successfully pre-populated vector database.")
    except Exception as e:
        logger.error(f"Failed to pre-populate database: {e}")

def _normalize_uuid(profile_id: Any) -> Any:
    if isinstance(profile_id, str):
        try:
            return uuid.UUID(profile_id)
        except (ValueError, TypeError):
            return profile_id
    return profile_id


def build_profile_taste_context(db: Session, profile_id: Any) -> Dict[str, Any]:
    """
    Extracts structured taste signals (favorites, watch history, continue watching, and reviews)
    for a given profile so Pick For Me, Blend, and Recommendations share one single source of truth.
    """
    target_profile_id = _normalize_uuid(profile_id)
    profile = db.query(models.Profile).filter(models.Profile.id == target_profile_id).first()
    profile_name = profile.name if profile else "Viewer"

    favorites = (
        db.query(models.Favorite)
        .filter(models.Favorite.profile_id == target_profile_id)
        .order_by(models.Favorite.created_at.desc())
        .limit(20)
        .all()
    )
    history = (
        db.query(models.WatchHistory)
        .filter(models.WatchHistory.profile_id == target_profile_id)
        .order_by(models.WatchHistory.watched_at.desc())
        .limit(20)
        .all()
    )
    continue_items = (
        db.query(models.ContinueWatching)
        .filter(models.ContinueWatching.profile_id == target_profile_id)
        .order_by(models.ContinueWatching.updated_at.desc())
        .limit(10)
        .all()
    )
    reviews = (
        db.query(models.Review)
        .filter(models.Review.profile_id == target_profile_id)
        .order_by(models.Review.rating.desc(), models.Review.created_at.desc())
        .limit(10)
        .all()
    )

    seed_titles: List[Dict[str, Any]] = []
    seen_keys = set()
    exclude_ids = set()

    for f in favorites:
        mtype = f.media_type or "movie"
        key = f"{mtype}:{f.media_id}"
        exclude_ids.add(key)
        if key not in seen_keys:
            seen_keys.add(key)
            seed_titles.append({
                "id": str(f.media_id),
                "media_type": mtype,
                "title": f.title,
                "poster_path": f.poster_path,
                "source": "favorite",
            })

    for h in history:
        mtype = h.media_type or "movie"
        key = f"{mtype}:{h.media_id}"
        if (h.progress_percent or 0) >= 85:
            exclude_ids.add(key)
        if key not in seen_keys and len(seed_titles) < 16:
            seen_keys.add(key)
            seed_titles.append({
                "id": str(h.media_id),
                "media_type": mtype,
                "title": h.title,
                "poster_path": h.poster_path,
                "source": "history",
            })

    for c in continue_items:
        mtype = c.media_type or "movie"
        exclude_ids.add(f"{mtype}:{c.media_id}")

    high_rated_ids = [f"{r.media_type or 'movie'}:{r.media_id}" for r in reviews if (r.rating or 0) >= 7.5]
    low_rated_ids = [f"{r.media_type or 'movie'}:{r.media_id}" for r in reviews if (r.rating or 0) < 5.0]
    exclude_ids.update(low_rated_ids)

    pref_texts = [f"Favorite: {f.title}" for f in favorites[:10]]
    pref_texts.extend(f"Watched: {h.title}" for h in history[:10])

    return {
        "profile_id": str(target_profile_id),
        "profile_name": profile_name,
        "seed_titles": seed_titles,
        "favorite_titles": [f.title for f in favorites],
        "watched_titles": [h.title for h in history],
        "high_rated_ids": high_rated_ids,
        "exclude_ids": list(exclude_ids),
        "summary_text": ". ".join(pref_texts),
    }


async def get_ai_recommendations(db: Session, profile_id: Any, limit: int = 12) -> List[Dict[str, Any]]:
    """
    Builds profile-oriented semantic matches.
    It compiles a user profile embedding based on their history and favorites,
    then queries pgvector / local vector store for matching movies/TV.
    """
    taste = await asyncio.to_thread(build_profile_taste_context, db, profile_id)
    profile_summary = taste["summary_text"]

    if not profile_summary:
        return await search_semantic_media(db, "space movie Christopher Nolan Mind-Bending", limit)

    profile_vector = await get_embedding(profile_summary)
    return await asyncio.to_thread(_query_vectors_sync, db, profile_vector, limit)


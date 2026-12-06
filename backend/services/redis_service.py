import asyncio
import copy
import json
import logging
import os
import threading
import time
from collections import OrderedDict
from typing import Any, Optional, Tuple
import redis.asyncio as aioredis
from config import settings

logger = logging.getLogger("nightcast_redis")

CACHE_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".cache_store.json")
STALE_RETENTION_SECONDS = 604800  # 7 days
_IS_SERVERLESS = bool(os.environ.get("VERCEL") or os.environ.get("AWS_LAMBDA_FUNCTION_NAME"))


class BoundedTTLCache:
    """Bounded in-memory LRU cache with thread-safe coalesced disk persistence and SWR support."""

    def __init__(self, maxsize: int = 1000, persist_delay: float = 2.0):
        self.maxsize = maxsize
        self._persist_delay = persist_delay
        self._cache: OrderedDict[str, tuple[Any, float]] = OrderedDict()
        self._lock = threading.RLock()
        self._dump_lock = threading.Lock()
        self._dirty = False
        self._flush_timer: Optional[threading.Timer] = None
        if not _IS_SERVERLESS:
            self._load_from_disk()

    def _load_from_disk(self):
        if _IS_SERVERLESS:
            return
        try:
            if os.path.exists(CACHE_FILE):
                with open(CACHE_FILE, "r", encoding="utf-8") as f:
                    data = json.load(f)
                now = time.time()
                with self._lock:
                    for k, item in data.items():
                        if isinstance(item, dict):
                            val = item.get("val")
                            exp = float(item.get("exp", 0))
                            if exp > (now - STALE_RETENTION_SECONDS):
                                self._cache[k] = (val, exp)
                logger.info("Loaded %d cached entries from disk store.", len(self._cache))
        except Exception as e:
            logger.warning("Failed loading disk cache store: %s", e)

    def _schedule_flush(self):
        if _IS_SERVERLESS:
            return
        with self._lock:
            self._dirty = True
            if self._flush_timer is not None and self._flush_timer.is_alive():
                return
            timer = threading.Timer(self._persist_delay, self._dump_to_disk)
            timer.daemon = True
            self._flush_timer = timer
            timer.start()

    def _dump_to_disk(self):
        if _IS_SERVERLESS:
            return
        with self._dump_lock:
            with self._lock:
                if not self._dirty:
                    return
                self._dirty = False
                self._flush_timer = None
                snapshot = [(k, (copy.deepcopy(val), exp)) for k, (val, exp) in list(self._cache.items())[-500:]]
            try:
                data = {k: {"val": val, "exp": exp} for k, (val, exp) in snapshot}
                tmp_file = CACHE_FILE + ".tmp"
                with open(tmp_file, "w", encoding="utf-8") as f:
                    json.dump(data, f)
                if os.path.exists(tmp_file):
                    os.replace(tmp_file, CACHE_FILE)
            except Exception as e:
                logger.debug("Disk cache flush skipped: %s", e)

    def flush_sync(self):
        """Flush any pending cache mutations to disk synchronously (called on shutdown)."""
        with self._lock:
            if self._flush_timer is not None:
                self._flush_timer.cancel()
                self._flush_timer = None
            has_dirty = self._dirty
        if has_dirty and not _IS_SERVERLESS:
            self._dump_to_disk()

    def get(self, key: str) -> Optional[Any]:
        with self._lock:
            if key not in self._cache:
                return None
            val, expire_at = self._cache[key]
            if time.time() > expire_at:
                return None
            self._cache.move_to_end(key)
            return val

    def get_with_stale(self, key: str) -> Tuple[Optional[Any], bool]:
        """Returns (value, is_stale). If expired, returns value with is_stale=True."""
        with self._lock:
            if key not in self._cache:
                return None, True
            val, expire_at = self._cache[key]
            is_stale = time.time() > expire_at
            self._cache.move_to_end(key)
            return val, is_stale

    def set(self, key: str, value: Any, expire_seconds: int = 3600):
        now = time.time()
        with self._lock:
            if key in self._cache:
                del self._cache[key]
            elif len(self._cache) >= self.maxsize:
                keys_to_delete = [
                    k for k, (_, exp) in self._cache.items()
                    if now > (exp + STALE_RETENTION_SECONDS)
                ]
                if not keys_to_delete:
                    keys_to_delete = [k for k, (_, exp) in self._cache.items() if now > exp]
                for k in keys_to_delete:
                    del self._cache[k]
                while len(self._cache) >= self.maxsize:
                    self._cache.popitem(last=False)
            self._cache[key] = (value, now + expire_seconds)
        self._schedule_flush()

    def delete(self, key: str) -> bool:
        with self._lock:
            if key not in self._cache:
                return False
            del self._cache[key]
        self._schedule_flush()
        return True

    def clear(self):
        with self._lock:
            if self._flush_timer is not None:
                self._flush_timer.cancel()
                self._flush_timer = None
            self._dirty = False
            self._cache.clear()
        if not _IS_SERVERLESS:
            with self._dump_lock:
                if os.path.exists(CACHE_FILE):
                    try:
                        os.remove(CACHE_FILE)
                    except Exception:
                        pass


class RedisCache:
    """Async Redis cache with per-loop locking, reconnect backoff, and SWR metadata wrapper."""

    _RETRY_BACKOFF_SECONDS = 30.0

    def __init__(self):
        self.enabled = False
        self.client: Optional[aioredis.Redis] = None
        self.local_fallback = BoundedTTLCache(maxsize=1000)
        self._last_attempt_at: float = 0.0
        self._loop: Optional[asyncio.AbstractEventLoop] = None
        self._connect_lock: Optional[asyncio.Lock] = None
        self._logged_fallback = False

    def _get_lock(self) -> asyncio.Lock:
        loop = asyncio.get_running_loop()
        if self._loop is not loop or self._connect_lock is None:
            # Event loop changed (e.g., pytest / FastAPI TestClient): reset loop-bound client state.
            self._loop = loop
            self._connect_lock = asyncio.Lock()
            self.client = None
            self.enabled = False
            self._last_attempt_at = 0.0
        return self._connect_lock

    async def _ensure_connected(self):
        if self.enabled and self.client is not None:
            # Verify loop hasn't changed before short-circuiting.
            if self._loop is asyncio.get_running_loop():
                return
        lock = self._get_lock()
        async with lock:
            if self.enabled and self.client is not None:
                return
            now = time.monotonic()
            if self._last_attempt_at > 0 and (now - self._last_attempt_at) < self._RETRY_BACKOFF_SECONDS:
                return
            self._last_attempt_at = now
            redis_url = (settings.REDIS_URL or "").strip()
            if not redis_url:
                self.enabled = False
                self.client = None
                return
            try:
                client = aioredis.from_url(
                    redis_url,
                    socket_timeout=0.5,
                    socket_connect_timeout=0.5,
                    decode_responses=True,
                )
                await client.ping()
                self.client = client
                self.enabled = True
                self._logged_fallback = False
                logger.info("Connected to Redis asynchronously.")
            except Exception:
                self.enabled = False
                self.client = None
                if not self._logged_fallback:
                    self._logged_fallback = True
                    logger.info("Redis not available, using persistent local LRU cache.")

    def _mark_disconnected(self):
        self.enabled = False
        self.client = None
        self._last_attempt_at = time.monotonic()

    @staticmethod
    def _decode_payload(raw: str) -> Tuple[Any, bool]:
        parsed = json.loads(raw)
        if isinstance(parsed, dict) and "__nc_v" in parsed and "exp" in parsed:
            val = parsed["__nc_v"]
            exp = float(parsed["exp"])
            return val, time.time() > exp
        return parsed, False

    async def get(self, key: str) -> Optional[Any]:
        await self._ensure_connected()
        if self.enabled and self.client:
            try:
                data = await self.client.get(key)
                if data:
                    val, is_stale = self._decode_payload(data)
                    if not is_stale:
                        return val
                    return None
            except Exception as e:
                logger.warning("Redis get error: %s", e)
                self._mark_disconnected()
        return self.local_fallback.get(key)

    async def get_with_stale(self, key: str) -> Tuple[Optional[Any], bool]:
        await self._ensure_connected()
        if self.enabled and self.client:
            try:
                data = await self.client.get(key)
                if data:
                    return self._decode_payload(data)
            except Exception as e:
                logger.warning("Redis get_with_stale error: %s", e)
                self._mark_disconnected()
        return self.local_fallback.get_with_stale(key)

    async def set(self, key: str, value: Any, expire_seconds: int = 3600) -> bool:
        await self._ensure_connected()
        if self.enabled and self.client:
            try:
                wrapper = {"__nc_v": value, "exp": time.time() + expire_seconds}
                serialized = json.dumps(wrapper)
                redis_ttl = max(int(expire_seconds) + STALE_RETENTION_SECONDS, 3600)
                await self.client.set(key, serialized, ex=redis_ttl)
                return True
            except Exception as e:
                logger.warning("Redis set error: %s", e)
                self._mark_disconnected()
        self.local_fallback.set(key, value, expire_seconds=expire_seconds)
        return True

    async def delete(self, key: str) -> bool:
        await self._ensure_connected()
        deleted_remote = False
        if self.enabled and self.client:
            try:
                await self.client.delete(key)
                deleted_remote = True
            except Exception as e:
                logger.warning("Redis delete error: %s", e)
                self._mark_disconnected()
        deleted_local = self.local_fallback.delete(key)
        return deleted_remote or deleted_local

    async def clear(self):
        await self._ensure_connected()
        if self.enabled and self.client:
            try:
                await self.client.flushdb()
            except Exception as e:
                logger.warning("Redis flush error: %s", e)
                self._mark_disconnected()
        self.local_fallback.clear()

    async def close(self):
        client = self.client
        self.client = None
        self.enabled = False
        if client:
            try:
                await client.aclose()
            except Exception:
                pass


redis_cache = RedisCache()

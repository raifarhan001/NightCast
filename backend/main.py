import asyncio
import logging
import os
import sys
import time
from contextlib import asynccontextmanager

sys_path_dir = os.path.dirname(os.path.abspath(__file__))
if sys_path_dir not in sys.path:
    sys.path.insert(0, sys_path_dir)

from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

import auth as auth_deps
import models
from config import WEAK_JWT_SECRETS, settings
from database import SessionLocal, init_db, is_sqlite
from routers import admin, ai, auth, party, progress, tmdb, user
from services.ai_service import populate_mock_embeddings
from services.gemini_service import close_gemini_client
from services.redis_service import redis_cache
from services.tmdb_service import tmdb_client

logger = logging.getLogger("nightcast_main")


@asynccontextmanager
async def lifespan(app: FastAPI):
    from routers.tmdb import warm_up_home_feed_cache

    jwt_secret = settings.JWT_SECRET.strip()
    if settings.is_production and (
        jwt_secret in WEAK_JWT_SECRETS or len(jwt_secret.encode("utf-8")) < 32
    ):
        raise RuntimeError(
            "SECURITY ERROR: A strong JWT_SECRET (>= 32 bytes) must be set in production."
        )
    if jwt_secret in WEAK_JWT_SECRETS or len(jwt_secret.encode("utf-8")) < 32:
        logger.warning(
            "SECURITY WARNING: JWT_SECRET is missing or < 32 bytes. Configure a strong random secret in .env."
        )

    # Ensure DB schema exists before serving requests to prevent cold-boot 500s
    try:
        await asyncio.to_thread(init_db)
    except Exception as e:
        logger.warning(f"init_db startup warning: {e}")

    async def background_startup():
        def _seed_sync():
            db = SessionLocal()
            try:
                return populate_mock_embeddings_sync(db)
            finally:
                db.close()

        try:
            from services.ai_service import populate_mock_embeddings_sync
            await asyncio.to_thread(_seed_sync)
        except Exception as e:
            logger.warning(f"Background embeddings task warning: {e}")

    asyncio.create_task(warm_up_home_feed_cache())
    asyncio.create_task(background_startup())

    yield

    # Clean shutdown: flush disk cache, close Redis & pooled HTTP clients
    try:
        redis_cache.local_fallback.flush_sync()
        await redis_cache.close()
        await tmdb_client.close()
        await close_gemini_client()
    except Exception as e:
        logger.warning(f"Shutdown cleanup warning: {e}")


app = FastAPI(
    title="NightCast Streaming API",
    description="FastAPI service for the NightCast streaming and discovery platform.",
    version="1.0.0",
    lifespan=lifespan,
)


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    if isinstance(exc, (HTTPException, StarletteHTTPException)):
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": exc.detail},
            headers=getattr(exc, "headers", None),
        )
    if isinstance(exc, RequestValidationError):
        sanitized_errors = [
            {k: v for k, v in err.items() if k != "input"}
            for err in exc.errors()
        ]
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            content={"detail": sanitized_errors},
        )
    logger.error(f"Unhandled Error on {request.url.path}: {exc}", exc_info=True)
    return JSONResponse(
        status_code=500,
        content={
            "status": "error",
            "results": [],
            "detail": "Internal server error. Please try again later.",
            "message": "An unexpected error occurred.",
        },
    )


def _extract_client_ip(headers: dict[bytes, bytes], client_host: str) -> str:
    if os.getenv("VERCEL"):
        vercel_ip = headers.get(b"x-vercel-forwarded-for")
        if vercel_ip:
            return vercel_ip.decode("latin1").split(",")[0].strip()
    if os.getenv("RENDER"):
        xff = headers.get(b"x-forwarded-for")
        if xff:
            # Render appends the real client IP on the right; taking rightmost prevents spoofing
            parts = [p.strip() for p in xff.decode("latin1").split(",") if p.strip()]
            if parts:
                return parts[-1]
    if headers.get(b"cf-ray") and headers.get(b"cf-connecting-ip"):
        return headers[b"cf-connecting-ip"].decode("latin1").strip()
    if client_host in ("127.0.0.1", "::1", "localhost"):
        real_ip = headers.get(b"x-real-ip")
        if real_ip:
            return real_ip.decode("latin1").strip()
    return client_host or "unknown"


class PureASGIRateLimitMiddleware:
    """Zero-buffer pure ASGI rate limiter backed by Redis when available, falling back to bounded process memory."""

    def __init__(self, app: ASGIApp, limit_seconds: int = 60):
        self.app = app
        self.limit_seconds = limit_seconds
        self.requests: dict[str, list[float]] = {}

    async def _is_rate_limited(self, bucket: str, limit: int) -> bool:
        try:
            await redis_cache._ensure_connected()
        except Exception:
            pass
        if redis_cache.enabled and redis_cache.client:
            try:
                key = f"rl:{bucket}"
                async with redis_cache.client.pipeline(transaction=True) as pipe:
                    pipe.incr(key)
                    pipe.expire(key, self.limit_seconds, nx=True)
                    res = await pipe.execute()
                count = int(res[0] or 0)
                return count > limit
            except Exception:
                redis_cache._mark_disconnected()

        now = time.time()
        timestamps = [t for t in self.requests.get(bucket, []) if now - t < self.limit_seconds]
        if len(timestamps) >= limit:
            self.requests[bucket] = timestamps
            return True
        timestamps.append(now)
        self.requests[bucket] = timestamps

        if len(self.requests) > 1000:
            self.requests = {
                k: ts for k, ts in self.requests.items()
                if any(now - t < self.limit_seconds for t in ts)
            }
            if len(self.requests) > 1000:
                # Hard-cap active buckets to prevent memory exhaustion under spoofed bursts
                for k in list(self.requests.keys())[: len(self.requests) - 900]:
                    self.requests.pop(k, None)
        return False

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path: str = scope.get("path", "")
        method: str = scope.get("method", "GET")
        headers = dict(scope.get("headers") or [])
        client = scope.get("client")
        client_ip = _extract_client_ip(headers, client[0] if client else "unknown")

        bucket = None
        limit = 30
        if "/auth/login" in path or "/auth/register" in path:
            bucket = f"auth:{client_ip}"
            limit = 20
        elif "/api/v1/ai/" in path and method in ("GET", "POST"):
            bucket = f"ai:{client_ip}"
            limit = 35
        elif "/api/v1/user/sync" in path and method == "POST":
            bucket = f"sync:{client_ip}"
            limit = 45
        elif "/api/v1/user/reviews" in path and method == "POST":
            bucket = f"review:{client_ip}"
            limit = 20
        elif "/api/v1/party/" in path and method in ("GET", "POST"):
            bucket = f"party:{client_ip}"
            limit = 90
        elif "/api/v1/progress/update" in path and method == "POST":
            bucket = f"progress:{client_ip}"
            limit = 60
        elif ("/api/v1/tmdb/search" in path or "/streams" in path) and method == "GET":
            bucket = f"tmdb:{client_ip}"
            limit = 60

        if bucket and await self._is_rate_limited(bucket, limit):
            body = b'{"detail": "Rate limit exceeded. Please wait a moment before retrying."}'
            await send({
                "type": "http.response.start",
                "status": 429,
                "headers": [
                    (b"content-type", b"application/json"),
                    (b"retry-after", str(self.limit_seconds).encode("ascii")),
                ],
            })
            await send({"type": "http.response.body", "body": body})
            return

        await self.app(scope, receive, send)


class PureASGISecurityHeadersMiddleware:
    """Zero-buffer pure ASGI security header injector."""

    CSP = (
        b"default-src 'self'; "
        b"script-src 'self' https://www.youtube.com; "
        b"style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
        b"img-src 'self' data: https://images.unsplash.com https://image.tmdb.org; "
        b"font-src 'self' https://fonts.gstatic.com; "
        b"frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://vidprime.top https://vidbolt.st https://web.screenscape.fun https://vidstuck.cc; "
        b"frame-ancestors 'self'; "
        b"object-src 'none'; "
        b"base-uri 'self'; "
        b"connect-src 'self' https: http: ws: wss:;"
    )

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_wrapper(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = list(message.get("headers") or [])
                headers.extend([
                    (b"x-content-type-options", b"nosniff"),
                    (b"x-frame-options", b"SAMEORIGIN"),
                    (b"referrer-policy", b"strict-origin-when-cross-origin"),
                    (b"content-security-policy", self.CSP),
                ])
                if settings.is_production:
                    headers.append((b"strict-transport-security", b"max-age=31536000; includeSubDomains"))
                message["headers"] = headers
            await send(message)

        await self.app(scope, receive, send_wrapper)


app.add_middleware(PureASGIRateLimitMiddleware)
app.add_middleware(PureASGISecurityHeadersMiddleware)

cors_env_origins = os.getenv("CORS_ORIGINS", settings.CORS_ORIGINS or "")
EXTRA_ORIGINS = [o.strip() for o in cors_env_origins.split(",") if o.strip()]

DEV_ORIGINS = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:8000",
    "http://127.0.0.1:8000",
    "http://localhost:8001",
    "http://127.0.0.1:8001",
]
ALLOWED_ORIGINS = (
    (["https://night-cast.vercel.app"] + EXTRA_ORIGINS)
    if settings.is_production
    else (DEV_ORIGINS + ["https://night-cast.vercel.app"] + EXTRA_ORIGINS)
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Profile-ID"],
)

app.include_router(auth.router, prefix="/api/v1")
app.include_router(tmdb.router, prefix="/api/v1")
app.include_router(progress.router, prefix="/api/v1")
app.include_router(user.router, prefix="/api/v1")
app.include_router(ai.router, prefix="/api/v1")
app.include_router(admin.router, prefix="/api/v1")
app.include_router(party.router, prefix="/api/v1")


@app.get("/api/health")
def api_health_simple():
    return {"status": "ok"}


@app.get("/api/v1/health")
def health_check(
    current_admin: models.User = Depends(auth_deps.get_current_admin),
):
    db_status = "healthy"
    db_latency = 0.0
    start = time.time()
    db = SessionLocal()
    try:
        db.execute(text("SELECT 1"))
        db_latency = round((time.time() - start) * 1000, 2)
    except Exception as e:
        logger.warning(f"Health check DB error: {e}")
        db_status = "unhealthy"
    finally:
        db.close()

    redis_status = "healthy" if redis_cache.enabled else "degraded (in-memory fallback)"

    try:
        load = os.getloadavg()
        cpu_load = f"{round(load[0] * 100, 1)}%"
    except (AttributeError, OSError):
        cpu_load = "N/A"

    mem_usage = "N/A"
    try:
        if os.path.exists("/proc/self/statm"):
            with open("/proc/self/statm", "r", encoding="utf-8") as f:
                rss_pages = int(f.read().split()[1])
            rss_mb = (rss_pages * os.sysconf("SC_PAGE_SIZE")) / (1024 * 1024)
            mem_usage = f"{round(rss_mb, 1)} MB"
    except Exception:
        mem_usage = "N/A"

    return {
        "status": "healthy" if db_status == "healthy" else "degraded",
        "timestamp": time.time(),
        "components": {
            "database": {
                "status": db_status,
                "latency_ms": db_latency,
                "driver": "sqlite" if is_sqlite else "postgresql",
            },
            "redis_cache": {
                "status": redis_status,
                "driver": "redis-py" if redis_cache.enabled else "local-dict",
            },
            "external_tmdb": {
                "status": "active" if settings.TMDB_API_KEY else "fallback",
                "mode": "live" if settings.TMDB_API_KEY else "mock-database",
            },
        },
        "system": {
            "cpu_utilization": cpu_load,
            "memory_usage": mem_usage,
        },
    }


@app.api_route("/", methods=["GET", "HEAD"])
def read_root():
    return {
        "status": "healthy",
        "service": "NightCast Streaming Engine",
        "version": "1.0.0",
    }


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", 8000))
    host = os.environ.get("HOST", "0.0.0.0")
    uvicorn.run("main:app", host=host, port=port, reload=False)

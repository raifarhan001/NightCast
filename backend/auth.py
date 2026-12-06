from datetime import datetime, timedelta, timezone
from typing import Optional
import uuid
from uuid import UUID
from urllib.parse import unquote
from fastapi import Depends, HTTPException, status, Request
from fastapi.security import OAuth2PasswordBearer
import jwt
import bcrypt
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from config import settings
from database import get_db
from services.redis_service import redis_cache
import models

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login", auto_error=False)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        pwd_bytes = plain_password.encode("utf-8")[:72]
        hash_bytes = hashed_password.encode("utf-8") if isinstance(hashed_password, str) else hashed_password
        return bcrypt.checkpw(pwd_bytes, hash_bytes)
    except Exception:
        return False


def get_password_hash(password: str) -> str:
    pwd_bytes = password.encode("utf-8")[:72]
    salt = bcrypt.gensalt()
    return bcrypt.hashpw(pwd_bytes, salt).decode("utf-8")


_ALLOWED_JWT_ALGORITHMS = {"HS256", "HS384", "HS512"}


def _jwt_algorithm() -> str:
    alg = (settings.JWT_ALGORITHM or "HS256").strip().upper()
    return alg if alg in _ALLOWED_JWT_ALGORITHMS else "HS256"


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    now_utc = datetime.now(timezone.utc)
    expire = now_utc + (expires_delta or timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES))
    to_encode.update({"exp": expire, "jti": uuid.uuid4().hex})
    return jwt.encode(to_encode, settings.effective_jwt_secret, algorithm=_jwt_algorithm())


async def revoke_token(raw_token: Optional[str]) -> None:
    if not raw_token:
        return
    token = raw_token.strip()
    if token.lower().startswith("bearer "):
        token = token[7:].strip()
    try:
        payload = jwt.decode(
            token,
            settings.effective_jwt_secret,
            algorithms=[_jwt_algorithm()],
            options={"verify_exp": False},
        )
        jti = payload.get("jti")
        exp = payload.get("exp")
        if jti:
            now_ts = int(datetime.now(timezone.utc).timestamp())
            ttl = max(60, int(exp) - now_ts) if isinstance(exp, (int, float)) else 86400
            await redis_cache.set(f"revoked:jti:{jti}", "1", expire_seconds=ttl)
    except Exception:
        pass


def extract_all_tokens(request: Request) -> list[str]:
    """Collect both header and cookie tokens so logout revokes every active credential."""
    tokens: list[str] = []
    seen: set[str] = set()

    def _push(raw: Optional[str]) -> None:
        if not raw:
            return
        val = unquote(raw).strip()
        if val.lower().startswith("bearer "):
            val = val[7:].strip()
        elif val.lower().startswith("bearer%20"):
            val = val[9:].strip()
        if val and val not in seen:
            seen.add(val)
            tokens.append(val)

    _push(request.headers.get("Authorization") or request.headers.get("authorization"))
    _push(request.cookies.get("nightcast_token"))
    _push(request.cookies.get("access_token"))
    return tokens


def extract_bearer_or_cookie_token(request: Request, header_token: Optional[str] = None) -> Optional[str]:
    if header_token:
        return header_token.strip()

    auth_header = request.headers.get("Authorization") or request.headers.get("authorization")
    if auth_header:
        val = auth_header.strip()
        if val.lower().startswith("bearer "):
            return val[7:].strip()
        if val.lower().startswith("bearer%20"):
            return val[9:].strip()
        # Reject malformed Authorization schemes
        return None

    raw_cookie = request.cookies.get("nightcast_token") or request.cookies.get("access_token")
    if raw_cookie:
        cookie_val = unquote(raw_cookie).strip()
        if cookie_val.lower().startswith("bearer "):
            return cookie_val[7:].strip()
        if cookie_val.lower().startswith("bearer%20"):
            return cookie_val[9:].strip()
        return cookie_val
    return None


async def get_current_user_from_token(token: str, db: Session) -> models.User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, settings.effective_jwt_secret, algorithms=[_jwt_algorithm()])
        email: str = payload.get("sub")
        jti: Optional[str] = payload.get("jti")
        if email is None:
            raise credentials_exception
    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired. Please sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    except jwt.PyJWTError:
        raise credentials_exception

    if jti:
        try:
            if await redis_cache.get(f"revoked:jti:{jti}"):
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Session revoked. Please sign in again.",
                    headers={"WWW-Authenticate": "Bearer"},
                )
        except HTTPException:
            raise
        except Exception:
            pass

    clean_email = email.strip().lower()
    user = db.query(models.User).filter(func.lower(models.User.email) == clean_email).first()
    if user is None:
        raise credentials_exception
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is disabled",
        )
    return user


async def get_current_user(
    request: Request,
    token: Optional[str] = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
) -> models.User:
    actual_token = extract_bearer_or_cookie_token(request, token)
    if not actual_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return await get_current_user_from_token(actual_token, db)


def get_current_admin(current_user: models.User = Depends(get_current_user)) -> models.User:
    if not current_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin privileges required",
        )
    return current_user


def _get_or_create_default_profile(db: Session, user: models.User) -> models.Profile:
    profile = db.query(models.Profile).filter(models.Profile.user_id == user.id).first()
    if profile:
        return profile

    try:
        profile = models.Profile(
            user_id=user.id,
            name="Primary Profile",
            avatar_url="https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=256&h=256",
        )
        db.add(profile)
        db.flush()
        db.add(models.Setting(profile_id=profile.id))
        db.commit()
        db.refresh(profile)
        return profile
    except IntegrityError:
        db.rollback()
        existing = db.query(models.Profile).filter(models.Profile.user_id == user.id).first()
        if existing:
            return existing
        raise


def get_active_profile(
    request: Request,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> models.Profile:
    profile_id_str = request.headers.get("X-Profile-ID") or request.cookies.get("profile_id")
    if not profile_id_str:
        return _get_or_create_default_profile(db, current_user)

    try:
        profile_uuid = UUID(str(profile_id_str).strip())
    except (ValueError, TypeError, AttributeError):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid Profile ID format",
        )

    profile = (
        db.query(models.Profile)
        .filter(models.Profile.id == profile_uuid, models.Profile.user_id == current_user.id)
        .first()
    )
    if not profile:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Profile not found",
        )
    return profile


async def get_optional_current_user(
    request: Request,
    token: Optional[str] = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
) -> Optional[models.User]:
    """Returns the authenticated User or None for guest requests."""
    try:
        return await get_current_user(request=request, token=token, db=db)
    except HTTPException:
        return None


async def get_optional_active_profile(
    request: Request,
    current_user: Optional[models.User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
) -> Optional[models.Profile]:
    """
    Returns the active Profile when valid credentials are present, or None for guests.
    Rejects cross-user profile lookups cleanly by returning None if X-Profile-ID is invalid/unowned.
    """
    if not current_user:
        return None

    profile_id_str = request.headers.get("X-Profile-ID") or request.cookies.get("profile_id")
    if not profile_id_str:
        return db.query(models.Profile).filter(models.Profile.user_id == current_user.id).first()

    try:
        profile_uuid = UUID(str(profile_id_str).strip())
    except (ValueError, TypeError, AttributeError):
        return None

    return (
        db.query(models.Profile)
        .filter(models.Profile.id == profile_uuid, models.Profile.user_id == current_user.id)
        .first()
    )

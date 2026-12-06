from datetime import datetime
from typing import List, Literal, Optional, Union
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


# --- Token & Auth Schemas ---
class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    email: EmailStr
    is_active: bool
    is_admin: bool
    created_at: datetime


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"
    is_admin: bool = False
    user: Optional[UserResponse] = None


class TokenData(BaseModel):
    email: Optional[str] = None


class UserLogin(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1, max_length=72, description="Password cannot be empty")


class UserCreate(BaseModel):
    email: EmailStr
    password: str = Field(
        ...,
        min_length=8,
        max_length=72,
        description="Password must be between 8 and 72 bytes",
    )

    @field_validator("password")
    @classmethod
    def validate_password_strength(cls, v: str) -> str:
        if len(v.encode("utf-8")) < 8:
            raise ValueError("Password must be at least 8 characters long")
        if len(v.encode("utf-8")) > 72:
            raise ValueError("Password must not exceed 72 bytes")
        if not v.strip():
            raise ValueError("Password cannot be blank")
        return v


# --- Settings Schemas ---
class SettingBase(BaseModel):
    theme: str = Field("dark", max_length=24)
    autoplay: bool = True
    subtitles_enabled: bool = True
    preferred_language: str = Field("en", max_length=16)


class SettingUpdate(BaseModel):
    theme: Optional[str] = Field(None, max_length=24)
    autoplay: Optional[bool] = None
    subtitles_enabled: Optional[bool] = None
    preferred_language: Optional[str] = Field(None, max_length=16)


class SettingResponse(SettingBase):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    profile_id: UUID


# --- Profile Schemas ---
class ProfileCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=40)
    avatar_url: Optional[str] = Field(None, max_length=512)


class ProfileResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    name: str
    avatar_url: Optional[str] = None
    created_at: datetime
    settings: Optional[SettingResponse] = None


# --- Favorite Schemas ---
class FavoriteCreate(BaseModel):
    media_id: str = Field(..., min_length=1, max_length=64)
    media_type: Literal["movie", "tv"]
    title: str = Field(..., min_length=1, max_length=240)
    poster_path: Optional[str] = Field(None, max_length=512)


class FavoriteResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    profile_id: UUID
    media_id: str
    media_type: str
    title: str
    poster_path: Optional[str] = None
    created_at: datetime


# --- Review Schemas ---
class ReviewCreate(BaseModel):
    media_id: str = Field(..., min_length=1, max_length=64)
    media_type: Literal["movie", "tv"]
    rating: float = Field(..., ge=0.0, le=10.0)
    review_text: Optional[str] = Field(None, max_length=2000)

    @field_validator("media_id")
    @classmethod
    def _clean_media_id(cls, v: str) -> str:
        clean = v.strip()
        if not clean:
            raise ValueError("media_id cannot be blank")
        return clean


class ReviewResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    profile_id: UUID
    profile_name: Optional[str] = None
    media_id: str
    media_type: str
    rating: float
    review_text: Optional[str] = None
    created_at: datetime


# --- Continue Watching & History Schemas ---
class ProgressUpdatePayload(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    media_type: Optional[Literal["movie", "tv", "anime"]] = Field(None, alias="mediaType")
    id: Union[str, int]
    current_time: Optional[float] = Field(0.0, alias="currentTime", ge=0.0)
    duration: Optional[float] = Field(0.0, ge=0.0)
    progress: Optional[float] = Field(0.0, ge=0.0, le=100.0)
    season: Optional[int] = Field(None, ge=0)
    episode: Optional[int] = Field(None, ge=0)
    next_season: Optional[int] = Field(None, alias="nextSeason", ge=0)
    next_episode: Optional[int] = Field(None, alias="nextEpisode", ge=0)
    event: Optional[str] = Field("progress", max_length=32)
    title: Optional[str] = Field(None, max_length=240)
    poster_path: Optional[str] = Field(None, alias="posterPath", max_length=512)
    backdrop_path: Optional[str] = Field(None, alias="backdropPath", max_length=512)

    @field_validator("id")
    @classmethod
    def _validate_progress_id(cls, v: Union[str, int]) -> Union[str, int]:
        clean = str(v).strip()
        if not clean or len(clean) > 64:
            raise ValueError("id must be a non-empty identifier")
        return clean


class ContinueWatchingResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    profile_id: UUID
    media_id: str
    media_type: str
    title: str
    poster_path: Optional[str] = None
    backdrop_path: Optional[str] = None
    season: Optional[int] = None
    episode: Optional[int] = None
    progress_percent: float
    timestamp_seconds: float
    duration_seconds: float
    updated_at: datetime


class WatchHistoryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    profile_id: UUID
    media_id: str
    media_type: str
    title: str
    poster_path: Optional[str] = None
    progress_percent: float
    watched_at: datetime


# --- AI & Search Schemas ---
class AISeedItem(BaseModel):
    id: Optional[Union[str, int]] = None
    media_type: Optional[Literal["movie", "tv"]] = "movie"
    title: str = Field(..., min_length=1, max_length=160)
    poster_path: Optional[str] = Field(None, max_length=512)

    @field_validator("id")
    @classmethod
    def _validate_seed_id(cls, v: Optional[Union[str, int]]) -> Optional[str]:
        if v is None:
            return None
        clean = str(v).strip()
        if not clean:
            return None
        if not clean.isdigit() or len(clean) > 12:
            raise ValueError("seed id must be numeric")
        return clean


class MoodMatchRequest(BaseModel):
    mood: Optional[str] = Field("", max_length=64)
    goal: Literal["match", "shift"] = "match"
    pace: int = Field(50, ge=0, le=100)
    darkness: int = Field(50, ge=0, le=100)
    context: Optional[str] = Field("", max_length=80)
    media_type: Literal["all", "movie", "tv"] = "all"
    max_runtime: Optional[int] = Field(None, ge=30, le=300)
    language: str = Field("any", max_length=32)
    prompt: Optional[str] = Field("", max_length=300)
    refinement: Optional[str] = Field("", max_length=120)
    limit: int = Field(10, ge=1, le=20)


class PickForMeRequest(BaseModel):
    time_budget: Literal["quick", "standard", "epic", "binge"] = "standard"
    company: Literal["solo", "date", "friends", "family"] = "solo"
    risk_mode: Literal["history", "masterpiece", "hidden_gem", "wildcard"] = "history"
    exclude_ids: List[Union[str, int]] = Field(default_factory=list, max_length=100)
    seed_favorites: List[AISeedItem] = Field(default_factory=list, max_length=20)


class BlendRequest(BaseModel):
    profile_a_id: Optional[UUID] = None
    profile_b_id: Optional[UUID] = None
    name_a: Optional[str] = Field(None, max_length=40)
    name_b: Optional[str] = Field(None, max_length=40)
    seeds_a: List[AISeedItem] = Field(default_factory=list, max_length=15)
    seeds_b: List[AISeedItem] = Field(default_factory=list, max_length=15)
    spice: int = Field(45, ge=0, le=100)
    media_type: Literal["all", "movie", "tv"] = "all"
    limit: int = Field(8, ge=4, le=16)


class BlendInviteCreate(BaseModel):
    profile_id: Optional[UUID] = None
    creator_name: Optional[str] = Field(None, max_length=40)
    seeds: List[AISeedItem] = Field(default_factory=list, max_length=15)
    spice: int = Field(45, ge=0, le=100)


class BlendInviteJoin(BaseModel):
    profile_id: Optional[UUID] = None
    partner_name: Optional[str] = Field(None, max_length=40)
    seeds: List[AISeedItem] = Field(default_factory=list, max_length=15)
    spice: Optional[int] = Field(None, ge=0, le=100)
    media_type: Literal["all", "movie", "tv"] = "all"


# --- Watch Party Schemas ---
class WatchPartyCreate(BaseModel):
    media_id: Union[str, int]
    media_type: Literal["movie", "tv", "anime"] = "movie"
    title: str = Field(..., min_length=1, max_length=240)
    poster_path: Optional[str] = Field(None, max_length=512)
    backdrop_path: Optional[str] = Field(None, max_length=512)
    season: int = Field(1, ge=1, le=200)
    episode: int = Field(1, ge=1, le=2000)
    host_name: Optional[str] = Field("Host", max_length=40)
    client_id: str = Field(..., min_length=4, max_length=80)
    initial_seconds: float = Field(0.0, ge=0.0, le=86400.0)


class WatchPartyJoin(BaseModel):
    name: Optional[str] = Field("Guest", max_length=40)
    client_id: str = Field(..., min_length=4, max_length=80)


class WatchPartySync(BaseModel):
    client_id: str = Field(..., min_length=4, max_length=80)
    sender_name: Optional[str] = Field(None, max_length=40)
    is_playing: bool = True
    position_seconds: float = Field(0.0, ge=0.0, le=86400.0)
    season: Optional[int] = Field(None, ge=1, le=200)
    episode: Optional[int] = Field(None, ge=1, le=2000)
    event: Literal["play", "pause", "seek", "episode", "countdown", "heartbeat"] = "seek"


class WatchPartyChatMessage(BaseModel):
    client_id: str = Field(..., min_length=4, max_length=80)
    sender: str = Field(..., min_length=1, max_length=40)
    text: str = Field(..., min_length=1, max_length=400)


class WatchPartyReaction(BaseModel):
    client_id: str = Field(..., min_length=4, max_length=80)
    sender: Optional[str] = Field("Viewer", max_length=40)
    emoji: Literal["🔥", "😂", "🤯", "💔", "👏", "🍿"] = "🔥"


# --- Bidirectional Cloud Sync Schemas ---
class SyncItem(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: Optional[Union[str, int, float]] = None
    media_id: Optional[Union[str, int, float]] = None
    media_type: Optional[str] = Field("movie", max_length=16)
    title: Optional[str] = Field("Untitled", max_length=240)
    poster_path: Optional[str] = Field(None, max_length=512)
    backdrop_path: Optional[str] = Field(None, max_length=512)
    season: Optional[Union[int, str]] = None
    episode: Optional[Union[int, str]] = None
    progress_percent: Optional[Union[float, int]] = 0.0
    timestamp_seconds: Optional[Union[float, int]] = 0.0
    duration_seconds: Optional[Union[float, int]] = 0.0
    updated_at: Optional[str] = Field(None, max_length=64)


class UserSyncPayload(BaseModel):
    continue_watching: Optional[List[SyncItem]] = Field(default_factory=list, max_length=200)
    watchlist: Optional[List[SyncItem]] = Field(default_factory=list, max_length=200)
    dismissed_ids: Optional[List[str]] = Field(default_factory=list, max_length=200)


class UserSyncResponse(BaseModel):
    continue_watching: List[ContinueWatchingResponse] = []
    watchlist: List[FavoriteResponse] = []

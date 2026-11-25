import uuid
from sqlalchemy import Column, String, Boolean, DateTime, Float, Integer, ForeignKey, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from pgvector.sqlalchemy import Vector as PGVector
from sqlalchemy.types import TypeDecorator, CHAR
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from database import Base, is_sqlite


class UUID(TypeDecorator):
    """Platform-independent UUID type."""
    impl = CHAR
    cache_ok = True

    def __init__(self, as_uuid: bool = True):
        self.as_uuid = as_uuid
        super().__init__()

    def load_dialect_impl(self, dialect):
        if dialect.name == "postgresql":
            return dialect.type_descriptor(PG_UUID(as_uuid=True))
        return dialect.type_descriptor(CHAR(36))

    def process_bind_param(self, value, dialect):
        if value is None:
            return value
        if dialect.name == "postgresql":
            return str(value)
        if not isinstance(value, uuid.UUID):
            return str(uuid.UUID(str(value)))
        return str(value)

    def process_result_value(self, value, dialect):
        if value is None:
            return value
        if not isinstance(value, uuid.UUID):
            return uuid.UUID(str(value))
        return value


class Vector(TypeDecorator):
    """Platform-independent Vector type. Uses pgvector on Postgres and Text on SQLite."""
    impl = Text
    cache_ok = True

    def __init__(self, dim=384):
        self.dim = dim
        super().__init__()

    def load_dialect_impl(self, dialect):
        if dialect.name == "postgresql" and not is_sqlite:
            return dialect.type_descriptor(PGVector(self.dim))
        return dialect.type_descriptor(Text())

    def process_bind_param(self, value, dialect):
        if value is None:
            return value
        if dialect.name == "postgresql" and not is_sqlite:
            return value
        return str(value)

    def process_result_value(self, value, dialect):
        return value


class User(Base):
    __tablename__ = "users"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email = Column(String, unique=True, index=True, nullable=False)
    hashed_password = Column(String, nullable=False)
    is_active = Column(Boolean, default=True)
    is_admin = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    profiles = relationship("Profile", back_populates="user", cascade="all, delete-orphan")


class Profile(Base):
    __tablename__ = "profiles"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String, nullable=False)
    avatar_url = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    user = relationship("User", back_populates="profiles")
    continue_watching = relationship("ContinueWatching", back_populates="profile", cascade="all, delete-orphan")
    favorites = relationship("Favorite", back_populates="profile", cascade="all, delete-orphan")
    history = relationship("WatchHistory", back_populates="profile", cascade="all, delete-orphan")
    reviews = relationship("Review", back_populates="profile", cascade="all, delete-orphan")
    settings = relationship("Setting", back_populates="profile", uselist=False, cascade="all, delete-orphan")


class ContinueWatching(Base):
    __tablename__ = "continue_watching"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    profile_id = Column(UUID(as_uuid=True), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    media_id = Column(String, nullable=False, index=True)  # tmdbId
    media_type = Column(String, nullable=False)  # 'movie' or 'tv'
    title = Column(String, nullable=False)
    poster_path = Column(String, nullable=True)
    backdrop_path = Column(String, nullable=True)
    season = Column(Integer, nullable=True)      # TV only
    episode = Column(Integer, nullable=True)     # TV only
    progress_percent = Column(Float, default=0.0)
    timestamp_seconds = Column(Float, default=0.0)
    duration_seconds = Column(Float, default=0.0)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), index=True)

    profile = relationship("Profile", back_populates="continue_watching")

    __table_args__ = (
        UniqueConstraint('profile_id', 'media_id', 'season', 'episode', name='uq_profile_media_episode'),
    )


class Favorite(Base):
    __tablename__ = "favorites"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    profile_id = Column(UUID(as_uuid=True), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    media_id = Column(String, nullable=False, index=True)
    media_type = Column(String, nullable=False)
    title = Column(String, nullable=False)
    poster_path = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    profile = relationship("Profile", back_populates="favorites")

    __table_args__ = (
        UniqueConstraint('profile_id', 'media_id', 'media_type', name='uq_profile_favorite_media_type'),
    )


class WatchHistory(Base):
    __tablename__ = "watch_history"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    profile_id = Column(UUID(as_uuid=True), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    media_id = Column(String, nullable=False, index=True)
    media_type = Column(String, nullable=False)
    title = Column(String, nullable=False)
    poster_path = Column(String, nullable=True)
    progress_percent = Column(Float, default=0.0)
    watched_at = Column(DateTime(timezone=True), server_default=func.now(), index=True)

    profile = relationship("Profile", back_populates="history")


class Review(Base):
    __tablename__ = "reviews"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    profile_id = Column(UUID(as_uuid=True), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    media_id = Column(String, nullable=False, index=True)
    media_type = Column(String, nullable=False)
    rating = Column(Float, nullable=False)
    review_text = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    profile = relationship("Profile", back_populates="reviews")

    __table_args__ = (
        UniqueConstraint('profile_id', 'media_id', 'media_type', name='uq_profile_review_media_type'),
    )


class Setting(Base):
    __tablename__ = "settings"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    profile_id = Column(UUID(as_uuid=True), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, unique=True)
    theme = Column(String, default="dark")
    autoplay = Column(Boolean, default=True)
    subtitles_enabled = Column(Boolean, default=True)
    preferred_language = Column(String, default="en")

    profile = relationship("Profile", back_populates="settings")


class SemanticMetadata(Base):
    __tablename__ = "semantic_metadata"

    media_id = Column(String, primary_key=True)
    media_type = Column(String, primary_key=True)
    title = Column(String, nullable=False)
    description = Column(Text, nullable=False)
    embedding = Column(Vector(384), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class BlendSession(Base):
    __tablename__ = "blend_sessions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    code = Column(String(16), unique=True, index=True, nullable=False)
    creator_profile_id = Column(UUID(as_uuid=True), ForeignKey("profiles.id", ondelete="SET NULL"), nullable=True, index=True)
    partner_profile_id = Column(UUID(as_uuid=True), ForeignKey("profiles.id", ondelete="SET NULL"), nullable=True, index=True)
    creator_name = Column(String, nullable=False, default="Viewer A")
    partner_name = Column(String, nullable=True)
    creator_seeds_json = Column(Text, nullable=False, default="[]")
    partner_seeds_json = Column(Text, nullable=True)
    spice_level = Column(Integer, default=45)
    compatibility_score = Column(Float, nullable=True)
    result_json = Column(Text, nullable=True)
    status = Column(String(24), nullable=False, default="waiting")
    expires_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class WatchPartyRoom(Base):
    __tablename__ = "watch_party_rooms"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    code = Column(String(24), unique=True, index=True, nullable=False)
    media_id = Column(String(32), nullable=False, index=True)
    media_type = Column(String(16), nullable=False, default="movie")
    title = Column(String(240), nullable=False)
    poster_path = Column(String, nullable=True)
    backdrop_path = Column(String, nullable=True)
    season = Column(Integer, nullable=False, default=1)
    episode = Column(Integer, nullable=False, default=1)
    host_name = Column(String(40), nullable=False, default="Host")
    host_client_id = Column(String(80), nullable=False)
    is_playing = Column(Boolean, nullable=False, default=True)
    position_seconds = Column(Float, nullable=False, default=0.0)
    playback_updated_at = Column(DateTime(timezone=True), server_default=func.now())
    revision = Column(Integer, nullable=False, default=1)
    participants_json = Column(Text, nullable=False, default="[]")
    messages_json = Column(Text, nullable=False, default="[]")
    reactions_json = Column(Text, nullable=False, default="[]")
    expires_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

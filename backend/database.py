import os
import tempfile
import logging
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import declarative_base, sessionmaker
from config import settings

logger = logging.getLogger("nightcast_db")
if not logger.handlers:
    logging.basicConfig(level=logging.INFO)

DATABASE_URL = settings.DATABASE_URL
is_sqlite = False


def get_db_engine():
    global is_sqlite
    if "postgresql" in DATABASE_URL:
        try:
            logger.info("Connecting to PostgreSQL...")
            eng = create_engine(
                DATABASE_URL,
                pool_size=10,
                max_overflow=5,
                pool_pre_ping=True,
                pool_recycle=1800,
                connect_args={"connect_timeout": 3},
            )
            # Test connection eagerly so we fail-fast and fallback to SQLite if host is unreachable
            with eng.connect() as conn:
                conn.execute(text("SELECT 1"))
            logger.info("Connected to PostgreSQL database successfully.")
            is_sqlite = False
            return eng
        except Exception as e:
            logger.warning(f"PostgreSQL connection failed: {e}")
        logger.warning("PostgreSQL unreachable or timed out. Falling back immediately to SQLite.")

    is_sqlite = True
    backend_dir = os.path.dirname(os.path.abspath(__file__))
    default_sqlite = os.path.join(backend_dir, "vidking.db")

    sqlite_args = {"check_same_thread": False, "timeout": 30}
    if os.getenv("VERCEL") or os.getenv("AWS_LAMBDA_FUNCTION_NAME"):
        tmp_db = os.path.join(tempfile.gettempdir(), "vidking.db")
        return create_engine(f"sqlite:///{tmp_db}", connect_args=sqlite_args)

    try:
        if DATABASE_URL.startswith("sqlite:///"):
            raw_path = DATABASE_URL.replace("sqlite:///", "", 1)
            if raw_path == ":memory:":
                return create_engine("sqlite:///:memory:", connect_args=sqlite_args)
            if os.path.isabs(raw_path):
                db_file = raw_path
            else:
                # Preserve relative subdirectories rather than flattening to basename
                db_file = os.path.normpath(os.path.join(backend_dir, raw_path))
                parent = os.path.dirname(db_file)
                if parent:
                    os.makedirs(parent, exist_ok=True)
            return create_engine(f"sqlite:///{db_file}", connect_args=sqlite_args)
        eng = create_engine(f"sqlite:///{default_sqlite}", connect_args=sqlite_args)
        return eng
    except Exception:
        return create_engine(f"sqlite:///{default_sqlite}", connect_args=sqlite_args)


engine = get_db_engine()

if is_sqlite:
    from sqlalchemy import event

    @event.listens_for(engine, "connect")
    def set_sqlite_pragma(dbapi_connection, connection_record):
        try:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.execute("PRAGMA synchronous=NORMAL")
            cursor.execute("PRAGMA busy_timeout=30000")
            cursor.close()
        except Exception:
            pass


SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _ensure_column(conn, inspector, table_name: str, column_name: str, ddl_type: str) -> None:
    try:
        cols = {col["name"] for col in inspector.get_columns(table_name)}
        if column_name not in cols:
            conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {column_name} {ddl_type}"))
            conn.commit()
    except Exception as exc:
        logger.debug(f"Column check skipped for {table_name}.{column_name}: {exc}")


def init_db():
    try:
        if not is_sqlite:
            try:
                with engine.connect() as conn:
                    conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
                    conn.commit()
            except Exception as e:
                logger.warning(f"Could not enable pgvector: {e}")

        Base.metadata.create_all(bind=engine)

        # Safe additive schema upgrades for existing databases without clobbering existing rows
        inspector = inspect(engine)
        ts_type = "DATETIME" if is_sqlite else "TIMESTAMPTZ"
        index_statements = [
            "CREATE INDEX IF NOT EXISTS ix_users_email_lower ON users (LOWER(email))",
            "CREATE INDEX IF NOT EXISTS ix_profiles_user_id ON profiles (user_id)",
            "CREATE INDEX IF NOT EXISTS ix_continue_watching_profile_updated ON continue_watching (profile_id, updated_at DESC)",
            "CREATE INDEX IF NOT EXISTS ix_continue_watching_media_id ON continue_watching (media_id)",
            "CREATE INDEX IF NOT EXISTS ix_favorites_profile_created ON favorites (profile_id, created_at DESC)",
            "CREATE INDEX IF NOT EXISTS ix_favorites_media_id ON favorites (media_id)",
            "CREATE INDEX IF NOT EXISTS ix_watch_history_profile_watched ON watch_history (profile_id, watched_at DESC)",
            "CREATE INDEX IF NOT EXISTS ix_watch_history_media_id ON watch_history (media_id)",
            "CREATE INDEX IF NOT EXISTS ix_reviews_profile_id ON reviews (profile_id)",
            "CREATE INDEX IF NOT EXISTS ix_reviews_media_created ON reviews (media_type, media_id, created_at DESC)",
            "CREATE INDEX IF NOT EXISTS ix_blend_sessions_creator_profile_id ON blend_sessions (creator_profile_id)",
            "CREATE INDEX IF NOT EXISTS ix_blend_sessions_partner_profile_id ON blend_sessions (partner_profile_id)",
            "CREATE INDEX IF NOT EXISTS ix_blend_sessions_expires_at ON blend_sessions (expires_at)",
            "CREATE INDEX IF NOT EXISTS ix_watch_party_rooms_expires_at ON watch_party_rooms (expires_at)",
        ]

        with engine.connect() as conn:
            _ensure_column(conn, inspector, "continue_watching", "backdrop_path", "VARCHAR")
            _ensure_column(conn, inspector, "blend_sessions", "expires_at", ts_type)
            for stmt in index_statements:
                try:
                    conn.execute(text(stmt))
                    conn.commit()
                except Exception as idx_err:
                    logger.debug(f"Index DDL skipped ({stmt}): {idx_err}")
    except Exception as e:
        logger.warning(f"init_db handled exception: {e}")

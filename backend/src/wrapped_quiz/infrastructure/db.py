from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import (
    JSON,
    Boolean,
    Connection,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    inspect,
    text,
)
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class HostSessionORM(Base):
    __tablename__ = "host_sessions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    host_id: Mapped[str] = mapped_column(String(128), index=True)
    display_name: Mapped[str] = mapped_column(String(120))
    auth_mode: Mapped[str] = mapped_column(String(24))  # "spotify" or "dev"
    access_token_enc: Mapped[str | None] = mapped_column(Text, nullable=True)
    refresh_token_enc: Mapped[str | None] = mapped_column(Text, nullable=True)
    token_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )


class OAuthStateORM(Base):
    __tablename__ = "oauth_states"

    state: Mapped[str] = mapped_column(String(128), primary_key=True)
    code_verifier_enc: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )


class QuizORM(Base):
    __tablename__ = "quizzes"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    host_id: Mapped[str] = mapped_column(String(128), index=True)
    title: Mapped[str] = mapped_column(String(160))
    intake_token: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    submissions_open: Mapped[bool] = mapped_column(Boolean, default=True)
    scoring_json: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class SubmissionORM(Base):
    __tablename__ = "submissions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    quiz_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("quizzes.id", ondelete="CASCADE"), index=True
    )
    nickname: Mapped[str] = mapped_column(String(60))
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    stats_json: Mapped[dict] = mapped_column(JSON, default=dict)


class QuestionORM(Base):
    __tablename__ = "questions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    quiz_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("quizzes.id", ondelete="CASCADE"), index=True
    )
    position: Mapped[int] = mapped_column(Integer, default=0)
    category: Mapped[str] = mapped_column(String(40))
    kind: Mapped[str] = mapped_column(String(32))
    prompt: Mapped[str] = mapped_column(Text)
    subtitle: Mapped[str | None] = mapped_column(Text, nullable=True)
    options_json: Mapped[list] = mapped_column(JSON, default=list)
    correct_option_index: Mapped[int | None] = mapped_column(Integer, nullable=True)
    correct_numeric_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    numeric_unit: Mapped[str | None] = mapped_column(String(32), nullable=True)
    numeric_min: Mapped[float | None] = mapped_column(Float, nullable=True)
    numeric_max: Mapped[float | None] = mapped_column(Float, nullable=True)
    reveal_detail: Mapped[str | None] = mapped_column(Text, nullable=True)
    spoiler_shield: Mapped[bool] = mapped_column(Boolean, default=False)
    track_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    timer_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    subject_nickname: Mapped[str | None] = mapped_column(String(60), nullable=True)
    extra_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)


def _apply_additive_migrations(sync_conn: Connection) -> None:
    inspector = inspect(sync_conn)
    if "questions" not in inspector.get_table_names():
        return
    columns = {col["name"] for col in inspector.get_columns("questions")}
    if "extra_json" not in columns:
        sync_conn.execute(text("ALTER TABLE questions ADD COLUMN extra_json JSON"))


class Database:
    def __init__(self, database_url: str) -> None:
        connect_args = {}
        if database_url.startswith("sqlite"):
            connect_args = {"check_same_thread": False}
        self.engine: AsyncEngine = create_async_engine(
            database_url,
            connect_args=connect_args,
            pool_pre_ping=True,
        )
        self.session_factory: async_sessionmaker[AsyncSession] = async_sessionmaker(
            self.engine, expire_on_commit=False
        )

    async def create_tables(self) -> None:
        async with self.engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
            await conn.run_sync(_apply_additive_migrations)

    async def dispose(self) -> None:
        await self.engine.dispose()

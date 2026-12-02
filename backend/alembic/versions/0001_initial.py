"""Initial WrappedButVibed schema.

Revision ID: 0001_initial
Revises:
Create Date: 2026-12-02
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0001_initial"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "host_sessions",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("host_id", sa.String(128), nullable=False, index=True),
        sa.Column("display_name", sa.String(120), nullable=False),
        sa.Column("auth_mode", sa.String(24), nullable=False),
        sa.Column("access_token_enc", sa.Text(), nullable=True),
        sa.Column("refresh_token_enc", sa.Text(), nullable=True),
        sa.Column("token_expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "oauth_states",
        sa.Column("state", sa.String(128), primary_key=True),
        sa.Column("code_verifier_enc", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "quizzes",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("host_id", sa.String(128), nullable=False, index=True),
        sa.Column("title", sa.String(160), nullable=False),
        sa.Column("intake_token", sa.String(64), nullable=False, unique=True, index=True),
        sa.Column("submissions_open", sa.Boolean(), nullable=False),
        sa.Column("scoring_json", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "submissions",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column(
            "quiz_id",
            sa.String(64),
            sa.ForeignKey("quizzes.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("nickname", sa.String(60), nullable=False),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("stats_json", sa.JSON(), nullable=False),
    )
    op.create_table(
        "questions",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column(
            "quiz_id",
            sa.String(64),
            sa.ForeignKey("quizzes.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("category", sa.String(40), nullable=False),
        sa.Column("kind", sa.String(32), nullable=False),
        sa.Column("prompt", sa.Text(), nullable=False),
        sa.Column("subtitle", sa.Text(), nullable=True),
        sa.Column("options_json", sa.JSON(), nullable=False),
        sa.Column("correct_option_index", sa.Integer(), nullable=True),
        sa.Column("correct_numeric_value", sa.Float(), nullable=True),
        sa.Column("numeric_unit", sa.String(32), nullable=True),
        sa.Column("numeric_min", sa.Float(), nullable=True),
        sa.Column("numeric_max", sa.Float(), nullable=True),
        sa.Column("reveal_detail", sa.Text(), nullable=True),
        sa.Column("spoiler_shield", sa.Boolean(), nullable=False),
        sa.Column("track_json", sa.JSON(), nullable=True),
        sa.Column("timer_seconds", sa.Integer(), nullable=True),
        sa.Column("subject_nickname", sa.String(60), nullable=True),
    )


def downgrade() -> None:
    op.drop_table("questions")
    op.drop_table("submissions")
    op.drop_table("quizzes")
    op.drop_table("oauth_states")
    op.drop_table("host_sessions")

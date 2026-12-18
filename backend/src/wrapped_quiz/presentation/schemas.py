from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

from wrapped_quiz.domain.data_quality import (
    FormatHint,
    FuzzyCluster,
    FuzzyVariant,
    SpotifyCheckItem,
    SubmissionAuditReport,
)
from wrapped_quiz.domain.entities import (
    ProfileClue,
    ProfileDossier,
    Question,
    QuestionKind,
    QuestionMix,
    Quiz,
    RoundCategory,
    ScoringConfig,
    TrackRef,
    WrappedSubmission,
)


class ScoringConfigSchema(BaseModel):
    speed_bonus_enabled: bool = True
    timer_enabled: bool = True
    default_timer_seconds: int = Field(default=30, ge=5, le=120)
    base_points: int = Field(default=1000, ge=100, le=10000)
    max_speed_bonus: int = Field(default=500, ge=0, le=5000)
    numeric_tolerance_pct: float = Field(default=0.25, ge=0.05, le=1.0)

    def to_domain(self) -> ScoringConfig:
        return ScoringConfig(
            speed_bonus_enabled=self.speed_bonus_enabled,
            timer_enabled=self.timer_enabled,
            default_timer_seconds=self.default_timer_seconds,
            base_points=self.base_points,
            max_speed_bonus=self.max_speed_bonus,
            numeric_tolerance_pct=self.numeric_tolerance_pct,
        )

    @classmethod
    def from_domain(cls, sc: ScoringConfig) -> ScoringConfigSchema:
        return cls(
            speed_bonus_enabled=sc.speed_bonus_enabled,
            timer_enabled=sc.timer_enabled,
            default_timer_seconds=sc.default_timer_seconds,
            base_points=sc.base_points,
            max_speed_bonus=sc.max_speed_bonus,
            numeric_tolerance_pct=sc.numeric_tolerance_pct,
        )


class TrackRefSchema(BaseModel):
    uri: str
    name: str
    artist: str
    album_image_url: str | None = None
    start_ms: int = Field(default=0, ge=0)
    external_url: str | None = None
    album_name: str | None = None

    def to_domain(self) -> TrackRef:
        return TrackRef(
            uri=self.uri,
            name=self.name,
            artist=self.artist,
            album_image_url=self.album_image_url,
            start_ms=self.start_ms,
            external_url=self.external_url,
            album_name=self.album_name,
        )

    @classmethod
    def from_domain(cls, t: TrackRef) -> TrackRefSchema:
        return cls(
            uri=t.uri,
            name=t.name,
            artist=t.artist,
            album_image_url=t.album_image_url,
            start_ms=t.start_ms,
            external_url=t.external_url,
            album_name=t.album_name,
        )


class QuizCreateSchema(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    scoring: ScoringConfigSchema | None = None


class QuizUpdateSchema(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    submissions_open: bool | None = None
    scoring: ScoringConfigSchema | None = None


class QuizResponseSchema(BaseModel):
    id: str
    title: str
    intake_token: str
    submissions_open: bool
    scoring: ScoringConfigSchema
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_domain(cls, q: Quiz) -> QuizResponseSchema:
        return cls(
            id=q.id,
            title=q.title,
            intake_token=q.intake_token,
            submissions_open=q.submissions_open,
            scoring=ScoringConfigSchema.from_domain(q.scoring),
            created_at=q.created_at,
            updated_at=q.updated_at,
        )


class SubmissionCreateSchema(BaseModel):
    nickname: str = Field(min_length=1, max_length=40)
    top_songs: list[str] = Field(default_factory=list, max_length=5)
    top_song_play_count: int | None = Field(default=None, ge=0, le=100000)
    top_artists: list[str] = Field(default_factory=list, max_length=5)
    top_genres: list[str] = Field(default_factory=list, max_length=5)
    genres_count: int | None = Field(default=None, ge=0, le=10000)
    songs_count: int | None = Field(default=None, ge=0, le=500000)
    artists_count: int | None = Field(default=None, ge=0, le=500000)
    minutes_listened: int | None = Field(default=None, ge=0, le=527040)
    top_album: str | None = Field(default=None, max_length=160)
    top_podcast: str | None = Field(default=None, max_length=160)
    intro_track: str | None = Field(default=None, max_length=160)
    listening_age: int | None = Field(default=None, ge=5, le=120)
    sound_status: str | None = Field(default=None, max_length=80)
    listening_place: str | None = Field(default=None, max_length=120)
    year_as_book: str | None = Field(default=None, max_length=160)
    listening_power: int | None = Field(default=None, ge=1, le=1000)
    top_artist_rank_pct: float | None = Field(default=None, gt=0.0, le=100.0)
    top_artist_global_fan_rank: int | None = Field(default=None, ge=1, le=500000000)
    audio_twin_location: str | None = Field(default=None, max_length=120)
    audio_twin_gift_song: str | None = Field(default=None, max_length=160)

    def to_domain(self) -> WrappedSubmission:
        return WrappedSubmission(
            id="",
            quiz_id="",
            nickname=self.nickname,
            top_songs=self.top_songs,
            top_song_play_count=self.top_song_play_count,
            top_artists=self.top_artists,
            top_genres=self.top_genres,
            genres_count=self.genres_count,
            songs_count=self.songs_count,
            artists_count=self.artists_count,
            minutes_listened=self.minutes_listened,
            top_album=self.top_album or None,
            top_podcast=self.top_podcast or None,
            intro_track=self.intro_track or None,
            listening_age=self.listening_age,
            sound_status=self.sound_status or None,
            listening_place=self.listening_place or None,
            year_as_book=self.year_as_book or None,
            listening_power=self.listening_power,
            top_artist_rank_pct=self.top_artist_rank_pct,
            top_artist_global_fan_rank=self.top_artist_global_fan_rank,
            audio_twin_location=self.audio_twin_location or None,
            audio_twin_gift_song=self.audio_twin_gift_song or None,
        )


class SubmissionUpdateSchema(BaseModel):
    nickname: str | None = Field(default=None, min_length=1, max_length=40)
    top_songs: list[str] | None = Field(default=None, max_length=5)
    top_song_play_count: int | None = Field(default=None, ge=0, le=100000)
    top_artists: list[str] | None = Field(default=None, max_length=5)
    top_genres: list[str] | None = Field(default=None, max_length=5)
    genres_count: int | None = Field(default=None, ge=0, le=10000)
    songs_count: int | None = Field(default=None, ge=0, le=500000)
    artists_count: int | None = Field(default=None, ge=0, le=500000)
    minutes_listened: int | None = Field(default=None, ge=0, le=527040)
    top_album: str | None = Field(default=None, max_length=160)
    top_podcast: str | None = Field(default=None, max_length=160)
    intro_track: str | None = Field(default=None, max_length=160)
    listening_age: int | None = Field(default=None, ge=5, le=120)
    sound_status: str | None = Field(default=None, max_length=80)
    listening_place: str | None = Field(default=None, max_length=120)
    year_as_book: str | None = Field(default=None, max_length=160)
    listening_power: int | None = Field(default=None, ge=1, le=1000)
    top_artist_rank_pct: float | None = Field(default=None, gt=0.0, le=100.0)
    top_artist_global_fan_rank: int | None = Field(default=None, ge=1, le=500000000)
    audio_twin_location: str | None = Field(default=None, max_length=120)
    audio_twin_gift_song: str | None = Field(default=None, max_length=160)


class SubmissionResponseSchema(SubmissionCreateSchema):
    id: str
    quiz_id: str
    submitted_at: datetime

    @classmethod
    def from_domain(cls, s: WrappedSubmission) -> SubmissionResponseSchema:
        return cls(
            id=s.id,
            quiz_id=s.quiz_id,
            submitted_at=s.submitted_at,
            nickname=s.nickname,
            top_songs=s.top_songs,
            top_song_play_count=s.top_song_play_count,
            top_artists=s.top_artists,
            top_genres=s.top_genres,
            genres_count=s.genres_count,
            songs_count=s.songs_count,
            artists_count=s.artists_count,
            minutes_listened=s.minutes_listened,
            top_album=s.top_album,
            top_podcast=s.top_podcast,
            intro_track=s.intro_track,
            listening_age=s.listening_age,
            sound_status=s.sound_status,
            listening_place=s.listening_place,
            year_as_book=s.year_as_book,
            listening_power=s.listening_power,
            top_artist_rank_pct=s.top_artist_rank_pct,
            top_artist_global_fan_rank=s.top_artist_global_fan_rank,
            audio_twin_location=s.audio_twin_location,
            audio_twin_gift_song=s.audio_twin_gift_song,
        )


class ProfileClueSchema(BaseModel):
    label: str = Field(min_length=1, max_length=60)
    value: str = Field(min_length=1, max_length=160)
    stage: int = Field(ge=1, le=3)

    def to_domain(self) -> ProfileClue:
        return ProfileClue(label=self.label, value=self.value, stage=self.stage)

    @classmethod
    def from_domain(cls, c: ProfileClue) -> ProfileClueSchema:
        return cls(label=c.label, value=c.value, stage=c.stage)


class ProfileDossierSchema(BaseModel):
    clues: list[ProfileClueSchema] = Field(default_factory=list)
    top_artist: str | None = None
    top_song: str | None = None
    minutes_listened: int | None = None
    avatar_initial: str | None = None

    def to_domain(self) -> ProfileDossier:
        return ProfileDossier(
            clues=[c.to_domain() for c in self.clues],
            top_artist=self.top_artist,
            top_song=self.top_song,
            minutes_listened=self.minutes_listened,
            avatar_initial=self.avatar_initial,
        )

    @classmethod
    def from_domain(cls, d: ProfileDossier) -> ProfileDossierSchema:
        return cls(
            clues=[ProfileClueSchema.from_domain(c) for c in d.clues],
            top_artist=d.top_artist,
            top_song=d.top_song,
            minutes_listened=d.minutes_listened,
            avatar_initial=d.avatar_initial,
        )


class QuestionInputSchema(BaseModel):
    category: RoundCategory = RoundCategory.TOP_SONG_MYSTERY
    kind: QuestionKind = QuestionKind.MULTIPLE_CHOICE
    prompt: str = Field(min_length=1, max_length=300)
    subtitle: str | None = Field(default=None, max_length=200)
    options: list[str] = Field(default_factory=list)
    correct_option_index: int | None = None
    correct_numeric_value: float | None = None
    numeric_unit: str | None = Field(default=None, max_length=32)
    numeric_min: float | None = None
    numeric_max: float | None = None
    reveal_detail: str | None = Field(default=None, max_length=300)
    spoiler_shield: bool = False
    track: TrackRefSchema | None = None
    timer_seconds: int | None = Field(default=None, ge=5, le=120)
    subject_nickname: str | None = Field(default=None, max_length=60)
    position: int = 0
    points_multiplier: int = Field(default=1, ge=1, le=5)
    profile_dossier: ProfileDossierSchema | None = None

    def to_domain(self, question_id: str = "", quiz_id: str = "") -> Question:
        return Question(
            id=question_id,
            quiz_id=quiz_id,
            position=self.position,
            category=self.category,
            kind=self.kind,
            prompt=self.prompt,
            subtitle=self.subtitle,
            options=self.options,
            correct_option_index=self.correct_option_index,
            correct_numeric_value=self.correct_numeric_value,
            numeric_unit=self.numeric_unit,
            numeric_min=self.numeric_min,
            numeric_max=self.numeric_max,
            reveal_detail=self.reveal_detail,
            spoiler_shield=self.spoiler_shield,
            track=self.track.to_domain() if self.track else None,
            timer_seconds=self.timer_seconds,
            subject_nickname=self.subject_nickname,
            points_multiplier=self.points_multiplier,
            profile_dossier=self.profile_dossier.to_domain() if self.profile_dossier else None,
        )


class QuestionResponseSchema(QuestionInputSchema):
    id: str
    quiz_id: str

    @classmethod
    def from_domain(cls, q: Question) -> QuestionResponseSchema:
        return cls(
            id=q.id,
            quiz_id=q.quiz_id,
            position=q.position,
            category=q.category,
            kind=q.kind,
            prompt=q.prompt,
            subtitle=q.subtitle,
            options=q.options,
            correct_option_index=q.correct_option_index,
            correct_numeric_value=q.correct_numeric_value,
            numeric_unit=q.numeric_unit,
            numeric_min=q.numeric_min,
            numeric_max=q.numeric_max,
            reveal_detail=q.reveal_detail,
            spoiler_shield=q.spoiler_shield,
            track=TrackRefSchema.from_domain(q.track) if q.track else None,
            timer_seconds=q.timer_seconds,
            subject_nickname=q.subject_nickname,
            points_multiplier=q.points_multiplier,
            profile_dossier=(
                ProfileDossierSchema.from_domain(q.profile_dossier)
                if q.profile_dossier
                else None
            ),
        )


class GenerateQuestionsSchema(BaseModel):
    max_questions: int = Field(default=15, ge=1, le=60)
    replace_existing: bool = True
    playlist_id: str | None = None
    seed: int | None = None
    auto_search_spotify: bool = True
    question_mix: QuestionMix = QuestionMix.ALL_MUSIC


class ReorderQuestionsSchema(BaseModel):
    ordered_ids: list[str]


class DevLoginSchema(BaseModel):
    passphrase: str
    display_name: str = Field(default="Local Host", min_length=1, max_length=60)


class HostRegisterSchema(BaseModel):
    username: str = Field(min_length=3, max_length=40)
    password: str = Field(min_length=8, max_length=128)
    display_name: str = Field(default="", max_length=60)
    invite_code: str = Field(default="", max_length=128)


class HostLoginSchema(BaseModel):
    username: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=1, max_length=128)


class CreateGameSchema(BaseModel):
    quiz_id: str


class JoinGameSchema(BaseModel):
    nickname: str = Field(default="", max_length=24)
    reconnect_token: str | None = None


class ImportPreviewResponse(BaseModel):
    headers: list[str]
    sample_rows: list[dict[str, str]]
    total_rows: int
    suggested_mapping: dict[str, str]


class ImportCommitResponse(BaseModel):
    imported_count: int
    row_errors: list[dict[str, Any]]


class AuditSubmissionsRequestSchema(BaseModel):
    verify_spotify: bool | None = None
    submission_ids: list[str] | None = None


class FuzzyVariantSchema(BaseModel):
    value: str
    count: int
    submission_ids: list[str]
    nicknames: list[str]

    @classmethod
    def from_domain(cls, v: FuzzyVariant) -> FuzzyVariantSchema:
        return cls(
            value=v.value,
            count=v.count,
            submission_ids=v.submission_ids,
            nicknames=v.nicknames,
        )


class FuzzyClusterSchema(BaseModel):
    field: str
    suggested_canonical: str
    variants: list[FuzzyVariantSchema]
    reason: str

    @classmethod
    def from_domain(cls, c: FuzzyCluster) -> FuzzyClusterSchema:
        return cls(
            field=c.field,
            suggested_canonical=c.suggested_canonical,
            variants=[FuzzyVariantSchema.from_domain(v) for v in c.variants],
            reason=c.reason,
        )


class FormatHintSchema(BaseModel):
    submission_id: str
    nickname: str
    field: str
    item_index: int | None = None
    raw_value: str
    hint: str

    @classmethod
    def from_domain(cls, h: FormatHint) -> FormatHintSchema:
        return cls(
            submission_id=h.submission_id,
            nickname=h.nickname,
            field=h.field,
            item_index=h.item_index,
            raw_value=h.raw_value,
            hint=h.hint,
        )


class SpotifyCheckItemSchema(BaseModel):
    submission_id: str
    nickname: str
    field: str
    item_index: int | None = None
    raw_value: str
    status: Literal["matched", "spelling_diff", "unmatched"]
    matched_track: TrackRefSchema | None = None
    suggested_value: str | None = None

    @classmethod
    def from_domain(cls, item: SpotifyCheckItem) -> SpotifyCheckItemSchema:
        return cls(
            submission_id=item.submission_id,
            nickname=item.nickname,
            field=item.field,
            item_index=item.item_index,
            raw_value=item.raw_value,
            status=item.status,
            matched_track=(
                TrackRefSchema.from_domain(item.matched_track) if item.matched_track else None
            ),
            suggested_value=item.suggested_value,
        )


class SubmissionAuditResponseSchema(BaseModel):
    spotify_connected: bool
    rate_limited: bool
    fuzzy_clusters: list[FuzzyClusterSchema]
    format_hints: list[FormatHintSchema]
    spotify_checks: list[SpotifyCheckItemSchema]
    matched_count: int
    spelling_diff_count: int
    unmatched_count: int

    @classmethod
    def from_domain(cls, r: SubmissionAuditReport) -> SubmissionAuditResponseSchema:
        return cls(
            spotify_connected=r.spotify_connected,
            rate_limited=r.rate_limited,
            fuzzy_clusters=[FuzzyClusterSchema.from_domain(c) for c in r.fuzzy_clusters],
            format_hints=[FormatHintSchema.from_domain(h) for h in r.format_hints],
            spotify_checks=[SpotifyCheckItemSchema.from_domain(i) for i in r.spotify_checks],
            matched_count=r.matched_count,
            spelling_diff_count=r.spelling_diff_count,
            unmatched_count=r.unmatched_count,
        )


class UnifySubmissionsRequestSchema(BaseModel):
    field: str = Field(min_length=1, max_length=60)
    from_values: list[str] = Field(min_length=1)
    to_value: str = Field(min_length=1, max_length=160)
    submission_ids: list[str] | None = None


class UnifySubmissionsResponseSchema(BaseModel):
    updated_count: int
    submissions: list[SubmissionResponseSchema]


class CopySubmissionsRequestSchema(BaseModel):
    source_quiz_id: str = Field(min_length=1)
    submission_ids: list[str] = Field(min_length=1)
    on_duplicate: Literal["skip", "replace"] = "skip"


class CopySubmissionsResponseSchema(BaseModel):
    copied_count: int
    updated_count: int
    skipped_count: int
    skipped_nicknames: list[str]
    submissions: list[SubmissionResponseSchema]

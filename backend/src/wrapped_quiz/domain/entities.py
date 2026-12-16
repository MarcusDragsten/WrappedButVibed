from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, datetime
from enum import StrEnum


class RoundCategory(StrEnum):
    TOP_SONG_MYSTERY = "top_song_mystery"
    TOP_ARTIST = "top_artist"
    MINUTES_AND_AGE = "minutes_and_age"
    VIBE_CARDS = "vibe_cards"
    SUPERLATIVES_GENRES = "superlatives_genres"
    MYSTERY_PROFILE = "mystery_profile"


class QuestionMix(StrEnum):
    MUSIC_HEAVY = "music_heavy"
    ALL_MUSIC = "all_music"
    BALANCED = "balanced"


class QuestionKind(StrEnum):
    MULTIPLE_CHOICE = "multiple_choice"
    NUMERIC_GUESS = "numeric_guess"


class GamePhase(StrEnum):
    LOBBY = "LOBBY"
    QUESTION_INTRO = "QUESTION_INTRO"
    QUESTION_ACTIVE = "QUESTION_ACTIVE"
    QUESTION_REVEAL = "QUESTION_REVEAL"
    LEADERBOARD = "LEADERBOARD"
    PODIUM = "PODIUM"


SOUND_STATUS_CHOICES = (
    "Single",
    "Married",
    "Love Triangle",
    "Open Relationship",
    "Long-Distance Relationship",
    "It's Complicated",
)


@dataclass(frozen=True)
class ScoringConfig:
    speed_bonus_enabled: bool = True
    timer_enabled: bool = True
    default_timer_seconds: int = 30
    base_points: int = 1000
    max_speed_bonus: int = 500
    numeric_tolerance_pct: float = 0.25

    def __post_init__(self) -> None:
        if not 5 <= self.default_timer_seconds <= 120:
            raise ValueError("default_timer_seconds must be between 5 and 120")
        if not 100 <= self.base_points <= 10000:
            raise ValueError("base_points must be between 100 and 10000")
        if not 0 <= self.max_speed_bonus <= 5000:
            raise ValueError("max_speed_bonus must be between 0 and 5000")
        if not 0.05 <= self.numeric_tolerance_pct <= 1.0:
            raise ValueError("numeric_tolerance_pct must be between 0.05 and 1.0")


@dataclass(frozen=True)
class TrackRef:
    uri: str
    name: str
    artist: str
    album_image_url: str | None = None
    start_ms: int = 0
    external_url: str | None = None
    album_name: str | None = None

    def __post_init__(self) -> None:
        if self.start_ms < 0:
            raise ValueError("start_ms must be >= 0")


@dataclass(frozen=True)
class ProfileClue:
    label: str
    value: str
    stage: int

    def __post_init__(self) -> None:
        if self.stage not in (1, 2, 3):
            raise ValueError("ProfileClue stage must be 1, 2, or 3")


@dataclass(frozen=True)
class ProfileDossier:
    clues: list[ProfileClue] = field(default_factory=list)
    top_artist: str | None = None
    top_song: str | None = None
    minutes_listened: int | None = None
    avatar_initial: str | None = None


@dataclass
class WrappedSubmission:
    id: str
    quiz_id: str
    nickname: str
    submitted_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    top_songs: list[str] = field(default_factory=list)
    top_song_play_count: int | None = None
    top_artists: list[str] = field(default_factory=list)
    top_genres: list[str] = field(default_factory=list)
    genres_count: int | None = None
    songs_count: int | None = None
    artists_count: int | None = None
    minutes_listened: int | None = None
    top_album: str | None = None
    top_podcast: str | None = None
    intro_track: str | None = None
    listening_age: int | None = None
    sound_status: str | None = None
    listening_place: str | None = None
    year_as_book: str | None = None
    listening_power: int | None = None
    top_artist_rank_pct: float | None = None
    top_artist_global_fan_rank: int | None = None
    audio_twin_location: str | None = None
    audio_twin_gift_song: str | None = None

    def validate(self) -> None:
        self.nickname = self.nickname.strip()
        if not self.nickname or len(self.nickname) > 40:
            raise ValueError("Nickname must be 1 to 40 characters.")
        self.top_songs = [s.strip() for s in self.top_songs if s and s.strip()][:5]
        self.top_artists = [a.strip() for a in self.top_artists if a and a.strip()][:5]
        self.top_genres = [g.strip() for g in self.top_genres if g and g.strip()][:5]

        if self.genres_count is not None and not 0 <= self.genres_count <= 10000:
            raise ValueError("genres_count must be between 0 and 10000.")
        if self.songs_count is not None and not 0 <= self.songs_count <= 500000:
            raise ValueError("songs_count must be between 0 and 500000.")
        if self.artists_count is not None and not 0 <= self.artists_count <= 500000:
            raise ValueError("artists_count must be between 0 and 500000.")
        if self.minutes_listened is not None and not 0 <= self.minutes_listened <= 527040:
            raise ValueError("minutes_listened must be between 0 and 527040.")
        if self.top_song_play_count is not None and not 0 <= self.top_song_play_count <= 100000:
            raise ValueError("top_song_play_count must be between 0 and 100000.")
        if self.listening_age is not None and not 5 <= self.listening_age <= 120:
            raise ValueError("listening_age must be between 5 and 120.")
        if self.listening_power is not None and not 1 <= self.listening_power <= 1000:
            raise ValueError("listening_power must be between 1 and 1000.")
        if self.top_artist_rank_pct is not None and not 0.0 < self.top_artist_rank_pct <= 100.0:
            raise ValueError("top_artist_rank_pct must be between 0 and 100.")
        if (
            self.top_artist_global_fan_rank is not None
            and not 1 <= self.top_artist_global_fan_rank <= 500000000
        ):
            raise ValueError("top_artist_global_fan_rank must be between 1 and 500000000.")

        has_stat = any(
            [
                self.top_songs,
                self.top_artists,
                self.top_genres,
                self.genres_count is not None,
                self.songs_count is not None,
                self.artists_count is not None,
                self.minutes_listened is not None,
                self.top_album,
                self.top_podcast,
                self.intro_track,
                self.listening_age is not None,
                self.sound_status,
                self.listening_place,
                self.year_as_book,
                self.listening_power is not None,
                self.top_artist_global_fan_rank is not None,
                self.audio_twin_location,
                self.audio_twin_gift_song,
            ]
        )
        if not has_stat:
            raise ValueError("Provide at least one Spotify Wrapped 2026 stat.")


@dataclass
class Question:
    id: str
    quiz_id: str
    position: int
    category: RoundCategory
    kind: QuestionKind
    prompt: str
    options: list[str] = field(default_factory=list)
    correct_option_index: int | None = None
    correct_numeric_value: float | None = None
    numeric_unit: str | None = None
    numeric_min: float | None = None
    numeric_max: float | None = None
    subtitle: str | None = None
    reveal_detail: str | None = None
    spoiler_shield: bool = False
    track: TrackRef | None = None
    timer_seconds: int | None = None
    subject_nickname: str | None = None
    points_multiplier: int = 1
    profile_dossier: ProfileDossier | None = None

    def validate(self) -> None:
        self.prompt = self.prompt.strip()
        if not self.prompt:
            raise ValueError("Question prompt is required.")
        if self.kind == QuestionKind.MULTIPLE_CHOICE:
            if len(self.options) < 2 or len(self.options) > 4:
                raise ValueError("Multiple-choice questions require 2 to 4 options.")
            if self.correct_option_index is None or not (
                0 <= self.correct_option_index < len(self.options)
            ):
                raise ValueError("correct_option_index out of range.")
        elif self.kind == QuestionKind.NUMERIC_GUESS and self.correct_numeric_value is None:
            raise ValueError("Numeric guess questions require correct_numeric_value.")
        if self.timer_seconds is not None and not 5 <= self.timer_seconds <= 120:
            raise ValueError("timer_seconds must be between 5 and 120.")
        if not 1 <= self.points_multiplier <= 5:
            raise ValueError("points_multiplier must be between 1 and 5.")


@dataclass
class Quiz:
    id: str
    host_id: str
    title: str
    intake_token: str
    wrapped_share_token: str | None = None
    submissions_open: bool = True
    scoring: ScoringConfig = field(default_factory=ScoringConfig)
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = field(default_factory=lambda: datetime.now(UTC))


@dataclass
class PlayerState:
    id: str
    nickname: str
    reconnect_token: str
    score: int = 0
    previous_rank: int | None = None
    streak: int = 0
    connected: bool = True


@dataclass
class PlayerAnswer:
    player_id: str
    question_id: str
    option_index: int | None = None
    numeric_value: float | None = None
    elapsed_ms: int = 0
    points_awarded: int = 0
    is_correct: bool = False

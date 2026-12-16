from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from wrapped_quiz.domain.entities import Quiz
from wrapped_quiz.domain.team_wrapped import Archetype, TeamWrappedStats
from wrapped_quiz.presentation.schemas import TrackRefSchema


class _ORMBase(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class TeamTotalsSchema(_ORMBase):
    member_count: int
    minutes_member_count: int
    total_minutes: int
    total_hours: int
    total_days: float
    avg_minutes: int | None
    total_songs_discovered: int | None
    total_artists_discovered: int | None
    total_genres_explored: int | None
    avg_listening_age: float | None


class MinutesRankingEntrySchema(_ORMBase):
    nickname: str
    minutes_listened: int
    pct_of_max: float


class MinutesRankingSchema(_ORMBase):
    entries: list[MinutesRankingEntrySchema]
    team_avg_minutes: int | None


class ExplorerPointSchema(_ORMBase):
    nickname: str
    minutes: int
    count: int
    ratio_min_per_item: float | None
    quadrant: Archetype


class ExplorerVsRepeaterSchema(_ORMBase):
    x_metric: Literal["songs", "artists"]
    median_minutes: float | None
    median_count: float | None
    points: list[ExplorerPointSchema]


class ListeningAgeEntrySchema(_ORMBase):
    nickname: str
    listening_age: int


class ListeningAgesSchema(_ORMBase):
    entries: list[ListeningAgeEntrySchema]
    avg_age: float | None
    youngest: ListeningAgeEntrySchema | None
    oldest: ListeningAgeEntrySchema | None


class SoundStatusSliceSchema(_ORMBase):
    status: str
    count: int
    pct: float
    nicknames: list[str]


class SharedItemSchema(_ORMBase):
    name: str
    count: int
    nicknames: list[str]


class MusicalSoulmatesSchema(_ORMBase):
    pair: tuple[str, str]
    shared_artists: list[str]
    shared_songs: list[str]
    shared_genres: list[str]
    shared_album: str | None
    score: int


class LoneWolfSchema(_ORMBase):
    nickname: str
    total_shared_items: int
    unique_sample: list[str]


class SuperfanEntrySchema(_ORMBase):
    nickname: str
    artist: str | None
    global_fan_rank: int | None
    rank_pct: float | None
    listening_power: int | None


class BiggestSuperfanSchema(_ORMBase):
    by_global_rank: SuperfanEntrySchema | None
    by_listening_power: SuperfanEntrySchema | None


class MostObsessedLoopSchema(_ORMBase):
    nickname: str
    play_count: int
    song: str | None


class SuperlativeLeaderSchema(_ORMBase):
    nickname: str
    value: int


class TeamAwardsSchema(_ORMBase):
    musical_soulmates: MusicalSoulmatesSchema | None
    lone_wolf: LoneWolfSchema | None
    team_top_artists: list[SharedItemSchema]
    team_top_genres: list[SharedItemSchema]
    shared_songs: list[SharedItemSchema]
    shared_albums: list[SharedItemSchema]
    biggest_superfan: BiggestSuperfanSchema | None
    most_obsessed_loop: MostObsessedLoopSchema | None
    most_minutes: SuperlativeLeaderSchema | None
    most_genres: SuperlativeLeaderSchema | None
    most_songs: SuperlativeLeaderSchema | None
    most_artists: SuperlativeLeaderSchema | None


class MixtapeEntrySchema(_ORMBase):
    submission_id: str
    nickname: str
    top_song: str | None
    top_album: str | None
    top_artist: str | None
    top_song_play_count: int | None


class CompatibilityMatchSchema(_ORMBase):
    partner: str
    score: int
    shared_artists: list[str]
    shared_songs: list[str]
    shared_genres: list[str]
    shared_album: str | None


class CompatibilityOppositeSchema(_ORMBase):
    partner: str
    score: int
    partner_sample_artists: list[str]
    partner_sample_genres: list[str]


class MemberCompatibilitySchema(_ORMBase):
    nickname: str
    closest_match: CompatibilityMatchSchema | None
    biggest_opposite: CompatibilityOppositeSchema | None
    top_matches: list[CompatibilityMatchSchema]


class LocationGroupSchema(_ORMBase):
    location: str
    nicknames: list[str]


class AudioTwinEntrySchema(_ORMBase):
    location: str
    nickname: str
    gift_song: str | None


class TeamLocationsSchema(_ORMBase):
    listening_places: list[LocationGroupSchema]
    audio_twins: list[AudioTwinEntrySchema]


class _TeamWrappedBodySchema(_ORMBase):
    quiz_title: str
    totals: TeamTotalsSchema
    minutes_ranking: MinutesRankingSchema
    explorer_vs_repeater: ExplorerVsRepeaterSchema
    listening_ages: ListeningAgesSchema
    sound_statuses: list[SoundStatusSliceSchema]
    awards: TeamAwardsSchema
    locations: TeamLocationsSchema
    mixtape_entries: list[MixtapeEntrySchema]
    member_compatibilities: list[MemberCompatibilitySchema]


class TeamWrappedResponseSchema(_TeamWrappedBodySchema):
    quiz_id: str
    share_token: str | None = None

    @classmethod
    def from_domain(cls, quiz: Quiz, stats: TeamWrappedStats) -> TeamWrappedResponseSchema:
        return cls.model_validate(
            {
                "quiz_id": quiz.id,
                "share_token": quiz.wrapped_share_token,
                "quiz_title": quiz.title,
                "totals": stats.totals,
                "minutes_ranking": stats.minutes_ranking,
                "explorer_vs_repeater": stats.explorer_vs_repeater,
                "listening_ages": stats.listening_ages,
                "sound_statuses": stats.sound_statuses,
                "awards": stats.awards,
                "locations": stats.locations,
                "mixtape_entries": stats.mixtape_entries,
                "member_compatibilities": stats.member_compatibilities,
            }
        )


class ResolveMixtapeRequestSchema(BaseModel):
    submission_ids: list[str] | None = None


class ResolvedMixtapeItemSchema(_ORMBase):
    submission_id: str
    nickname: str
    track: TrackRefSchema | None = None
    album_image_url: str | None = None


class SharedTeamWrappedResponseSchema(_TeamWrappedBodySchema):
    resolved_mixtape: list[ResolvedMixtapeItemSchema] = Field(default_factory=list)

    @classmethod
    def from_domain(
        cls,
        quiz: Quiz,
        stats: TeamWrappedStats,
        resolved_mixtape: list[ResolvedMixtapeItemSchema] | None = None,
    ) -> SharedTeamWrappedResponseSchema:
        return cls.model_validate(
            {
                "quiz_title": quiz.title,
                "totals": stats.totals,
                "minutes_ranking": stats.minutes_ranking,
                "explorer_vs_repeater": stats.explorer_vs_repeater,
                "listening_ages": stats.listening_ages,
                "sound_statuses": stats.sound_statuses,
                "awards": stats.awards,
                "locations": stats.locations,
                "mixtape_entries": stats.mixtape_entries,
                "member_compatibilities": stats.member_compatibilities,
                "resolved_mixtape": resolved_mixtape or [],
            }
        )


class TeamWrappedShareResponseSchema(BaseModel):
    enabled: bool
    share_token: str | None = None


class ResolveMixtapeResponseSchema(BaseModel):
    spotify_connected: bool
    rate_limited: bool
    items: list[ResolvedMixtapeItemSchema]


class CreateTeamPlaylistRequestSchema(BaseModel):
    name: str | None = Field(default=None, max_length=100)
    description: str | None = Field(default=None, max_length=300)
    track_uris: list[str] | None = None


class CreateTeamPlaylistResponseSchema(BaseModel):
    playlist_id: str
    name: str
    external_url: str | None = None
    track_count: int

from __future__ import annotations

import re
import statistics
import unicodedata
from collections import Counter, defaultdict
from dataclasses import dataclass
from typing import Literal

from wrapped_quiz.domain.entities import SOUND_STATUS_CHOICES, WrappedSubmission
from wrapped_quiz.domain.quiz_generator import _strip_album_edition, parse_album_input

Archetype = Literal[
    "Obsessive Repeater",
    "Heavy Explorer",
    "Endless Explorer",
    "Casual Tuner",
]


@dataclass(frozen=True)
class TeamTotals:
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


@dataclass(frozen=True)
class MinutesRankingEntry:
    nickname: str
    minutes_listened: int
    pct_of_max: float


@dataclass(frozen=True)
class MinutesRanking:
    entries: list[MinutesRankingEntry]
    team_avg_minutes: int | None


@dataclass(frozen=True)
class ExplorerPoint:
    nickname: str
    minutes: int
    count: int
    ratio_min_per_item: float | None
    quadrant: Archetype


@dataclass(frozen=True)
class ExplorerVsRepeater:
    x_metric: Literal["songs", "artists"]
    median_minutes: float | None
    median_count: float | None
    points: list[ExplorerPoint]


@dataclass(frozen=True)
class ListeningAgeEntry:
    nickname: str
    listening_age: int


@dataclass(frozen=True)
class ListeningAges:
    entries: list[ListeningAgeEntry]
    avg_age: float | None
    youngest: ListeningAgeEntry | None
    oldest: ListeningAgeEntry | None


@dataclass(frozen=True)
class SoundStatusSlice:
    status: str
    count: int
    pct: float
    nicknames: list[str]


@dataclass(frozen=True)
class SharedItem:
    name: str
    count: int
    nicknames: list[str]


@dataclass(frozen=True)
class MusicalSoulmates:
    pair: tuple[str, str]
    shared_artists: list[str]
    shared_songs: list[str]
    shared_genres: list[str]
    shared_album: str | None
    score: int


@dataclass(frozen=True)
class LoneWolf:
    nickname: str
    total_shared_items: int
    unique_sample: list[str]


@dataclass(frozen=True)
class SuperfanEntry:
    nickname: str
    artist: str | None
    global_fan_rank: int | None
    rank_pct: float | None
    listening_power: int | None


@dataclass(frozen=True)
class BiggestSuperfan:
    by_global_rank: SuperfanEntry | None
    by_listening_power: SuperfanEntry | None


@dataclass(frozen=True)
class MostObsessedLoop:
    nickname: str
    play_count: int
    song: str | None


@dataclass(frozen=True)
class SuperlativeLeader:
    nickname: str
    value: int


@dataclass(frozen=True)
class TeamAwards:
    musical_soulmates: MusicalSoulmates | None
    lone_wolf: LoneWolf | None
    team_top_artists: list[SharedItem]
    team_top_genres: list[SharedItem]
    shared_songs: list[SharedItem]
    shared_albums: list[SharedItem]
    biggest_superfan: BiggestSuperfan | None
    most_obsessed_loop: MostObsessedLoop | None
    most_minutes: SuperlativeLeader | None
    most_genres: SuperlativeLeader | None
    most_songs: SuperlativeLeader | None
    most_artists: SuperlativeLeader | None


@dataclass(frozen=True)
class MixtapeEntry:
    submission_id: str
    nickname: str
    top_song: str | None
    top_album: str | None
    top_artist: str | None
    top_song_play_count: int | None


@dataclass(frozen=True)
class CompatibilityMatch:
    partner: str
    score: int
    shared_artists: list[str]
    shared_songs: list[str]
    shared_genres: list[str]
    shared_album: str | None


@dataclass(frozen=True)
class CompatibilityOpposite:
    partner: str
    score: int
    partner_sample_artists: list[str]
    partner_sample_genres: list[str]


@dataclass(frozen=True)
class MemberCompatibility:
    nickname: str
    closest_match: CompatibilityMatch | None
    biggest_opposite: CompatibilityOpposite | None
    top_matches: list[CompatibilityMatch]


@dataclass(frozen=True)
class LocationGroup:
    location: str
    nicknames: list[str]


@dataclass(frozen=True)
class AudioTwinEntry:
    location: str
    nickname: str
    gift_song: str | None


@dataclass(frozen=True)
class TeamLocations:
    listening_places: list[LocationGroup]
    audio_twins: list[AudioTwinEntry]


@dataclass(frozen=True)
class TeamWrappedStats:
    totals: TeamTotals
    minutes_ranking: MinutesRanking
    explorer_vs_repeater: ExplorerVsRepeater
    listening_ages: ListeningAges
    sound_statuses: list[SoundStatusSlice]
    awards: TeamAwards
    locations: TeamLocations
    mixtape_entries: list[MixtapeEntry]
    member_compatibilities: list[MemberCompatibility]


def _norm(text: str) -> str:
    folded = "".join(
        ch for ch in unicodedata.normalize("NFKD", text) if not unicodedata.combining(ch)
    )
    return re.sub(r"[^a-z0-9]+", " ", folded.lower()).strip()


_CANONICAL_SOUND_STATUS = {_norm(choice): choice for choice in SOUND_STATUS_CHOICES}


def _pick_display_label(labels: list[str]) -> str:
    counts = Counter(labels)
    best_count = max(counts.values())
    for label in labels:
        if counts[label] == best_count:
            return label
    return labels[0]


def _group_shared_items(
    submissions: list[WrappedSubmission],
    getter: Literal["top_artists", "top_genres"],
    limit: int,
) -> list[SharedItem]:
    labels_by_key: dict[str, list[str]] = defaultdict(list)
    nicks_by_key: dict[str, list[str]] = defaultdict(list)

    for sub in submissions:
        seen_for_member: set[str] = set()
        for raw in getattr(sub, getter):
            clean = raw.strip()
            key = _norm(clean)
            if not key or key in seen_for_member:
                continue
            seen_for_member.add(key)
            labels_by_key[key].append(clean)
            nicks_by_key[key].append(sub.nickname)

    if not labels_by_key:
        return []

    items = [
        SharedItem(
            name=_pick_display_label(labels_by_key[key]),
            count=len(nicks_by_key[key]),
            nicknames=nicks_by_key[key],
        )
        for key in labels_by_key
    ]
    items.sort(key=lambda item: (-item.count, item.name.lower()))
    shared = [item for item in items if item.count >= 2]
    return (shared or items)[:limit]


def _compute_totals(submissions: list[WrappedSubmission]) -> TeamTotals:
    minutes_vals = [s.minutes_listened for s in submissions if s.minutes_listened is not None]
    total_minutes = sum(minutes_vals)
    minutes_count = len(minutes_vals)

    songs_vals = [s.songs_count for s in submissions if s.songs_count is not None]
    artists_vals = [s.artists_count for s in submissions if s.artists_count is not None]
    genres_vals = [s.genres_count for s in submissions if s.genres_count is not None]
    age_vals = [s.listening_age for s in submissions if s.listening_age is not None]

    return TeamTotals(
        member_count=len(submissions),
        minutes_member_count=minutes_count,
        total_minutes=total_minutes,
        total_hours=round(total_minutes / 60) if minutes_count else 0,
        total_days=round(total_minutes / 1440, 1) if minutes_count else 0.0,
        avg_minutes=round(total_minutes / minutes_count) if minutes_count else None,
        total_songs_discovered=sum(songs_vals) if songs_vals else None,
        total_artists_discovered=sum(artists_vals) if artists_vals else None,
        total_genres_explored=sum(genres_vals) if genres_vals else None,
        avg_listening_age=round(sum(age_vals) / len(age_vals), 1) if age_vals else None,
    )


def _compute_minutes_ranking(submissions: list[WrappedSubmission]) -> MinutesRanking:
    ranked = sorted(
        (s for s in submissions if s.minutes_listened is not None),
        key=lambda s: (-(s.minutes_listened or 0), s.nickname.lower()),
    )
    if not ranked:
        return MinutesRanking(entries=[], team_avg_minutes=None)

    max_minutes = ranked[0].minutes_listened or 0
    avg_minutes = round(sum(s.minutes_listened or 0 for s in ranked) / len(ranked))
    entries = [
        MinutesRankingEntry(
            nickname=s.nickname,
            minutes_listened=s.minutes_listened or 0,
            pct_of_max=round(((s.minutes_listened or 0) / max_minutes) * 100, 1)
            if max_minutes > 0
            else 0.0,
        )
        for s in ranked
    ]
    return MinutesRanking(entries=entries, team_avg_minutes=avg_minutes)


def _compute_explorer_vs_repeater(submissions: list[WrappedSubmission]) -> ExplorerVsRepeater:
    song_rows = [
        (s.nickname, s.minutes_listened, s.songs_count)
        for s in submissions
        if s.minutes_listened is not None and s.songs_count is not None
    ]
    artist_rows = [
        (s.nickname, s.minutes_listened, s.artists_count)
        for s in submissions
        if s.minutes_listened is not None and s.artists_count is not None
    ]

    if len(song_rows) >= 2:
        x_metric: Literal["songs", "artists"] = "songs"
        rows = song_rows
    elif len(artist_rows) >= 2:
        x_metric = "artists"
        rows = artist_rows
    elif song_rows:
        x_metric = "songs"
        rows = song_rows
    elif artist_rows:
        x_metric = "artists"
        rows = artist_rows
    else:
        return ExplorerVsRepeater(
            x_metric="songs", median_minutes=None, median_count=None, points=[]
        )

    median_minutes = float(statistics.median(m for _, m, _ in rows))
    median_count = float(statistics.median(c for _, _, c in rows))

    points: list[ExplorerPoint] = []
    for nickname, minutes, count in rows:
        high_minutes = minutes >= median_minutes
        high_variety = count >= median_count
        if high_minutes and not high_variety:
            quadrant: Archetype = "Obsessive Repeater"
        elif high_minutes and high_variety:
            quadrant = "Heavy Explorer"
        elif not high_minutes and high_variety:
            quadrant = "Endless Explorer"
        else:
            quadrant = "Casual Tuner"

        ratio = round(minutes / count, 1) if count > 0 else None
        points.append(
            ExplorerPoint(
                nickname=nickname,
                minutes=minutes,
                count=count,
                ratio_min_per_item=ratio,
                quadrant=quadrant,
            )
        )

    points.sort(key=lambda p: (-p.minutes, p.nickname.lower()))
    return ExplorerVsRepeater(
        x_metric=x_metric,
        median_minutes=round(median_minutes, 1),
        median_count=round(median_count, 1),
        points=points,
    )


def _compute_listening_ages(submissions: list[WrappedSubmission]) -> ListeningAges:
    entries = [
        ListeningAgeEntry(nickname=s.nickname, listening_age=s.listening_age)
        for s in sorted(
            (s for s in submissions if s.listening_age is not None),
            key=lambda s: (s.listening_age or 0, s.nickname.lower()),
        )
        if s.listening_age is not None
    ]
    if not entries:
        return ListeningAges(entries=[], avg_age=None, youngest=None, oldest=None)
    avg_age = round(sum(e.listening_age for e in entries) / len(entries), 1)
    return ListeningAges(
        entries=entries,
        avg_age=avg_age,
        youngest=entries[0],
        oldest=entries[-1],
    )


def _compute_sound_statuses(submissions: list[WrappedSubmission]) -> list[SoundStatusSlice]:
    labels_by_key: dict[str, list[str]] = defaultdict(list)
    nicks_by_key: dict[str, list[str]] = defaultdict(list)

    for sub in submissions:
        if not sub.sound_status or not sub.sound_status.strip():
            continue
        clean = sub.sound_status.strip()
        key = _norm(clean)
        if not key:
            continue
        labels_by_key[key].append(clean)
        nicks_by_key[key].append(sub.nickname)

    total = sum(len(nicks) for nicks in nicks_by_key.values())
    if total == 0:
        return []

    slices = [
        SoundStatusSlice(
            status=_CANONICAL_SOUND_STATUS.get(key) or _pick_display_label(labels_by_key[key]),
            count=len(nicks_by_key[key]),
            pct=round((len(nicks_by_key[key]) / total) * 100, 1),
            nicknames=nicks_by_key[key],
        )
        for key in nicks_by_key
    ]
    slices.sort(key=lambda s: (-s.count, s.status.lower()))
    return slices


def _song_key(raw_song: str) -> str:
    title, artist = parse_album_input(raw_song)
    if artist:
        return f"{_norm(title)} {_norm(artist)}".strip()
    return _norm(raw_song)


def _album_key(raw_album: str) -> str:
    title, _ = parse_album_input(raw_album)
    base = _strip_album_edition(title) or title
    return _norm(base) or _norm(raw_album)


def _member_taste_map(values: list[str], key_fn=_norm) -> dict[str, str]:
    result: dict[str, str] = {}
    for raw in values:
        clean = raw.strip()
        key = key_fn(clean)
        if key and key not in result:
            result[key] = clean
    return result


@dataclass(frozen=True)
class _TasteProfile:
    nickname: str
    artists: dict[str, str]
    songs: dict[str, str]
    genres: dict[str, str]
    album: tuple[str, str] | None


def _build_taste_profiles(submissions: list[WrappedSubmission]) -> list[_TasteProfile]:
    profiles: list[_TasteProfile] = []
    for sub in submissions:
        artists = _member_taste_map(sub.top_artists)
        songs = _member_taste_map(sub.top_songs, _song_key)
        genres = _member_taste_map(sub.top_genres)
        album: tuple[str, str] | None = None
        if sub.top_album and sub.top_album.strip():
            clean_album = sub.top_album.strip()
            key = _album_key(clean_album)
            if key:
                album = (key, clean_album)
        profiles.append(
            _TasteProfile(
                nickname=sub.nickname,
                artists=artists,
                songs=songs,
                genres=genres,
                album=album,
            )
        )
    return profiles


def _compute_pair_overlap(a: _TasteProfile, b: _TasteProfile) -> CompatibilityMatch:
    shared_artist_keys = sorted(set(a.artists) & set(b.artists))
    shared_song_keys = sorted(set(a.songs) & set(b.songs))
    shared_genre_keys = sorted(set(a.genres) & set(b.genres))
    shared_album = (
        a.album[1] if a.album and b.album and a.album[0] == b.album[0] else None
    )
    score = (
        2 * len(shared_artist_keys)
        + 3 * len(shared_song_keys)
        + len(shared_genre_keys)
        + (2 if shared_album else 0)
    )
    return CompatibilityMatch(
        partner=b.nickname,
        score=score,
        shared_artists=[a.artists[k] for k in shared_artist_keys],
        shared_songs=[a.songs[k] for k in shared_song_keys],
        shared_genres=[a.genres[k] for k in shared_genre_keys],
        shared_album=shared_album,
    )


def _compute_soulmates_and_lone_wolf(
    profiles: list[_TasteProfile],
) -> tuple[MusicalSoulmates | None, LoneWolf | None]:
    best_soulmates: MusicalSoulmates | None = None
    best_key: tuple[int, int, int, str, str] | None = None

    for i in range(len(profiles)):
        a = profiles[i]
        for j in range(i + 1, len(profiles)):
            b = profiles[j]
            match = _compute_pair_overlap(a, b)
            if match.score <= 0:
                continue

            rank_key = (
                match.score,
                len(match.shared_songs),
                len(match.shared_artists),
                a.nickname.lower(),
                b.nickname.lower(),
            )
            if best_key is None or (
                rank_key[:3] > best_key[:3]
                or (rank_key[:3] == best_key[:3] and rank_key[3:] < best_key[3:])
            ):
                best_key = rank_key
                best_soulmates = MusicalSoulmates(
                    pair=(a.nickname, b.nickname),
                    shared_artists=match.shared_artists,
                    shared_songs=match.shared_songs,
                    shared_genres=match.shared_genres,
                    shared_album=match.shared_album,
                    score=match.score,
                )

    # Lone Wolf: among players with >=2 items across artists/songs/genres (when >=3 qualify)
    eligible_indices = [
        idx
        for idx, p in enumerate(profiles)
        if len(p.artists) + len(p.songs) + len(p.genres) >= 2
    ]
    lone_wolf: LoneWolf | None = None
    if len(eligible_indices) >= 3:
        artist_counts: Counter[str] = Counter()
        song_counts: Counter[str] = Counter()
        genre_counts: Counter[str] = Counter()
        for p in profiles:
            artist_counts.update(p.artists.keys())
            song_counts.update(p.songs.keys())
            genre_counts.update(p.genres.keys())

        best_wolf_key: tuple[int, int, int, str] | None = None
        for idx in eligible_indices:
            p = profiles[idx]
            shared_distinct = (
                sum(1 for k in p.artists if artist_counts[k] > 1)
                + sum(1 for k in p.songs if song_counts[k] > 1)
                + sum(1 for k in p.genres if genre_counts[k] > 1)
            )
            pairwise_overlap = (
                sum(artist_counts[k] - 1 for k in p.artists)
                + sum(song_counts[k] - 1 for k in p.songs)
                + sum(genre_counts[k] - 1 for k in p.genres)
            )
            total_items = len(p.artists) + len(p.songs) + len(p.genres)
            # Lowest distinct shared items, then lowest pairwise overlap, then most submitted items
            candidate_key = (shared_distinct, pairwise_overlap, -total_items, p.nickname.lower())
            if best_wolf_key is None or candidate_key < best_wolf_key:
                best_wolf_key = candidate_key
                unique_items = (
                    [v for k, v in p.artists.items() if artist_counts[k] == 1]
                    + [v for k, v in p.songs.items() if song_counts[k] == 1]
                    + [v for k, v in p.genres.items() if genre_counts[k] == 1]
                )
                sample = (
                    unique_items[:3]
                    if unique_items
                    else (
                        list(p.artists.values())
                        + list(p.songs.values())
                        + list(p.genres.values())
                    )[:3]
                )
                lone_wolf = LoneWolf(
                    nickname=p.nickname,
                    total_shared_items=shared_distinct,
                    unique_sample=sample,
                )

    return best_soulmates, lone_wolf


def _compute_member_compatibilities(
    profiles: list[_TasteProfile],
) -> list[MemberCompatibility]:
    if len(profiles) < 2:
        return []

    results: list[MemberCompatibility] = []
    for i, a in enumerate(profiles):
        pairs = [
            (b, _compute_pair_overlap(a, b))
            for j, b in enumerate(profiles)
            if j != i
        ]
        positive = [m for _, m in pairs if m.score > 0]
        positive.sort(
            key=lambda m: (
                -m.score,
                -len(m.shared_songs),
                -len(m.shared_artists),
                m.partner.lower(),
            )
        )
        top_matches = positive[:3]
        closest_match = top_matches[0] if top_matches else None

        opposite_candidates = [
            (b, m)
            for b, m in pairs
            if closest_match is None or b.nickname != closest_match.partner
        ]
        biggest_opposite: CompatibilityOpposite | None = None
        if opposite_candidates:
            best_opp_key: tuple[int, int, str] | None = None
            for b, m in opposite_candidates:
                distinct_artists = [v for k, v in b.artists.items() if k not in a.artists]
                distinct_genres = [v for k, v in b.genres.items() if k not in a.genres]
                distinct_songs = [v for k, v in b.songs.items() if k not in a.songs]
                richness = len(distinct_artists) + len(distinct_genres) + len(distinct_songs)
                key = (m.score, -richness, b.nickname.lower())
                if best_opp_key is None or key < best_opp_key:
                    best_opp_key = key
                    biggest_opposite = CompatibilityOpposite(
                        partner=b.nickname,
                        score=m.score,
                        partner_sample_artists=distinct_artists[:3],
                        partner_sample_genres=distinct_genres[:3],
                    )

        results.append(
            MemberCompatibility(
                nickname=a.nickname,
                closest_match=closest_match,
                biggest_opposite=biggest_opposite,
                top_matches=top_matches,
            )
        )

    results.sort(key=lambda c: c.nickname.lower())
    return results


def _compute_shared_songs(
    submissions: list[WrappedSubmission], limit: int = 10
) -> list[SharedItem]:
    labels_by_key: dict[str, list[str]] = defaultdict(list)
    nicks_by_key: dict[str, list[str]] = defaultdict(list)

    for sub in submissions:
        seen_for_member: set[str] = set()
        for raw in sub.top_songs:
            clean = raw.strip()
            key = _song_key(clean)
            if not key or key in seen_for_member:
                continue
            seen_for_member.add(key)
            labels_by_key[key].append(clean)
            nicks_by_key[key].append(sub.nickname)

    items = [
        SharedItem(
            name=_pick_display_label(labels_by_key[key]),
            count=len(nicks_by_key[key]),
            nicknames=nicks_by_key[key],
        )
        for key in labels_by_key
        if len(nicks_by_key[key]) >= 2
    ]
    items.sort(key=lambda item: (-item.count, item.name.lower()))
    return items[:limit]


def _compute_shared_albums(
    submissions: list[WrappedSubmission], limit: int = 10
) -> list[SharedItem]:
    labels_by_key: dict[str, list[str]] = defaultdict(list)
    nicks_by_key: dict[str, list[str]] = defaultdict(list)

    for sub in submissions:
        if not sub.top_album or not sub.top_album.strip():
            continue
        clean = sub.top_album.strip()
        key = _album_key(clean)
        if not key:
            continue
        labels_by_key[key].append(clean)
        nicks_by_key[key].append(sub.nickname)

    items = [
        SharedItem(
            name=_pick_display_label(labels_by_key[key]),
            count=len(nicks_by_key[key]),
            nicknames=nicks_by_key[key],
        )
        for key in labels_by_key
        if len(nicks_by_key[key]) >= 2
    ]
    items.sort(key=lambda item: (-item.count, item.name.lower()))
    return items[:limit]


def _compute_mixtape_entries(submissions: list[WrappedSubmission]) -> list[MixtapeEntry]:
    entries: list[MixtapeEntry] = []
    for sub in submissions:
        top_song = (
            sub.top_songs[0].strip() if sub.top_songs and sub.top_songs[0].strip() else None
        )
        top_album = sub.top_album.strip() if sub.top_album and sub.top_album.strip() else None
        top_artist = (
            sub.top_artists[0].strip()
            if sub.top_artists and sub.top_artists[0].strip()
            else None
        )
        if not top_song and not top_album:
            continue
        entries.append(
            MixtapeEntry(
                submission_id=sub.id,
                nickname=sub.nickname,
                top_song=top_song,
                top_album=top_album,
                top_artist=top_artist,
                top_song_play_count=sub.top_song_play_count,
            )
        )
    entries.sort(key=lambda e: (0 if e.top_song else 1, e.nickname.lower()))
    return entries


def _compute_superlative(
    submissions: list[WrappedSubmission],
    attr: Literal["minutes_listened", "genres_count", "songs_count", "artists_count"],
) -> SuperlativeLeader | None:
    candidates = [
        (s.nickname, getattr(s, attr))
        for s in submissions
        if getattr(s, attr) is not None and getattr(s, attr) > 0
    ]
    if not candidates:
        return None
    candidates.sort(key=lambda item: (-item[1], item[0].lower()))
    return SuperlativeLeader(nickname=candidates[0][0], value=candidates[0][1])


def _compute_awards(
    submissions: list[WrappedSubmission], profiles: list[_TasteProfile]
) -> TeamAwards:
    soulmates, lone_wolf = _compute_soulmates_and_lone_wolf(profiles)
    team_top_artists = _group_shared_items(submissions, "top_artists", limit=5)
    team_top_genres = _group_shared_items(submissions, "top_genres", limit=6)
    shared_songs = _compute_shared_songs(submissions, limit=10)
    shared_albums = _compute_shared_albums(submissions, limit=10)

    rank_candidates = [s for s in submissions if s.top_artist_global_fan_rank is not None]
    by_global_rank: SuperfanEntry | None = None
    if rank_candidates:
        rank_candidates.sort(
            key=lambda s: (
                s.top_artist_global_fan_rank or 0,
                s.top_artist_rank_pct if s.top_artist_rank_pct is not None else 101.0,
                -(s.listening_power or 0),
                s.nickname.lower(),
            )
        )
        top = rank_candidates[0]
        by_global_rank = SuperfanEntry(
            nickname=top.nickname,
            artist=top.top_artists[0] if top.top_artists else None,
            global_fan_rank=top.top_artist_global_fan_rank,
            rank_pct=top.top_artist_rank_pct,
            listening_power=top.listening_power,
        )

    power_candidates = [s for s in submissions if s.listening_power is not None]
    by_listening_power: SuperfanEntry | None = None
    if power_candidates:
        power_candidates.sort(
            key=lambda s: (
                -(s.listening_power or 0),
                s.top_artist_global_fan_rank or 999_999_999,
                s.nickname.lower(),
            )
        )
        top = power_candidates[0]
        by_listening_power = SuperfanEntry(
            nickname=top.nickname,
            artist=top.top_artists[0] if top.top_artists else None,
            global_fan_rank=top.top_artist_global_fan_rank,
            rank_pct=top.top_artist_rank_pct,
            listening_power=top.listening_power,
        )

    biggest_superfan = (
        BiggestSuperfan(by_global_rank=by_global_rank, by_listening_power=by_listening_power)
        if by_global_rank or by_listening_power
        else None
    )

    loop_candidates = [
        s
        for s in submissions
        if s.top_song_play_count is not None and s.top_song_play_count > 0
    ]
    most_obsessed_loop: MostObsessedLoop | None = None
    if loop_candidates:
        loop_candidates.sort(
            key=lambda s: (-(s.top_song_play_count or 0), s.nickname.lower())
        )
        top = loop_candidates[0]
        most_obsessed_loop = MostObsessedLoop(
            nickname=top.nickname,
            play_count=top.top_song_play_count or 0,
            song=top.top_songs[0] if top.top_songs else None,
        )

    return TeamAwards(
        musical_soulmates=soulmates,
        lone_wolf=lone_wolf,
        team_top_artists=team_top_artists,
        team_top_genres=team_top_genres,
        shared_songs=shared_songs,
        shared_albums=shared_albums,
        biggest_superfan=biggest_superfan,
        most_obsessed_loop=most_obsessed_loop,
        most_minutes=_compute_superlative(submissions, "minutes_listened"),
        most_genres=_compute_superlative(submissions, "genres_count"),
        most_songs=_compute_superlative(submissions, "songs_count"),
        most_artists=_compute_superlative(submissions, "artists_count"),
    )


def _compute_locations(submissions: list[WrappedSubmission]) -> TeamLocations:
    place_labels: dict[str, list[str]] = defaultdict(list)
    place_nicks: dict[str, list[str]] = defaultdict(list)

    for sub in submissions:
        if not sub.listening_place or not sub.listening_place.strip():
            continue
        clean = sub.listening_place.strip()
        key = _norm(clean)
        if not key:
            continue
        place_labels[key].append(clean)
        place_nicks[key].append(sub.nickname)

    listening_places = [
        LocationGroup(
            location=_pick_display_label(place_labels[key]),
            nicknames=place_nicks[key],
        )
        for key in place_nicks
    ]
    listening_places.sort(key=lambda g: (-len(g.nicknames), g.location.lower()))

    audio_twins = [
        AudioTwinEntry(
            location=sub.audio_twin_location.strip(),
            nickname=sub.nickname,
            gift_song=(sub.audio_twin_gift_song.strip() or None)
            if sub.audio_twin_gift_song
            else None,
        )
        for sub in submissions
        if sub.audio_twin_location and sub.audio_twin_location.strip()
    ]
    audio_twins.sort(key=lambda t: (t.location.lower(), t.nickname.lower()))

    return TeamLocations(listening_places=listening_places, audio_twins=audio_twins)


def compute_team_wrapped(submissions: list[WrappedSubmission]) -> TeamWrappedStats:
    profiles = _build_taste_profiles(submissions)
    return TeamWrappedStats(
        totals=_compute_totals(submissions),
        minutes_ranking=_compute_minutes_ranking(submissions),
        explorer_vs_repeater=_compute_explorer_vs_repeater(submissions),
        listening_ages=_compute_listening_ages(submissions),
        sound_statuses=_compute_sound_statuses(submissions),
        awards=_compute_awards(submissions, profiles),
        locations=_compute_locations(submissions),
        mixtape_entries=_compute_mixtape_entries(submissions),
        member_compatibilities=_compute_member_compatibilities(profiles),
    )

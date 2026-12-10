from __future__ import annotations

import random
import re
import unicodedata
import uuid
from dataclasses import dataclass

from wrapped_quiz.domain.entities import (
    ProfileClue,
    ProfileDossier,
    Question,
    QuestionKind,
    RoundCategory,
    TrackRef,
    WrappedSubmission,
)


def _norm(text: str) -> str:
    folded = "".join(
        ch for ch in unicodedata.normalize("NFKD", text) if not unicodedata.combining(ch)
    )
    return re.sub(r"[^a-z0-9]+", " ", folded.lower()).strip()


def target_boss_round_count(max_questions: int) -> int:
    """Scale finale Mystery Profile Boss Rounds cleanly by quiz length."""
    if max_questions < 5:
        return 0
    if max_questions <= 6:
        return 1
    if max_questions <= 9:
        return 2
    if max_questions <= 14:
        return 3
    if max_questions <= 18:
        return 4
    return 5


@dataclass(frozen=True)
class _CandidateClue:
    stat_key: str
    label: str
    value: str
    stage: int


def _extract_candidate_clues(sub: WrappedSubmission) -> list[_CandidateClue]:
    """Return all available profile clues ordered from broad (stage 1) to distinctive (stage 3)."""
    clues: list[_CandidateClue] = []

    # Stage 1 (Hard / start): broad numerical or status clues
    if sub.listening_age is not None:
        clues.append(
            _CandidateClue("listening_age", "Listening Age", f"{sub.listening_age} yrs", 1)
        )
    if sub.sound_status:
        clues.append(_CandidateClue("sound_status", "Sound Status", sub.sound_status, 1))
    if sub.minutes_listened is not None:
        clues.append(
            _CandidateClue(
                "minutes_listened", "Minutes Listened", f"{sub.minutes_listened:,} min", 1
            )
        )
    if sub.songs_count is not None:
        clues.append(_CandidateClue("songs_count", "Songs Explored", f"{sub.songs_count:,}", 1))
    if sub.artists_count is not None:
        clues.append(
            _CandidateClue("artists_count", "Artists Explored", f"{sub.artists_count:,}", 1)
        )
    if sub.genres_count is not None:
        clues.append(_CandidateClue("genres_count", "Genres Explored", f"{sub.genres_count:,}", 1))

    # Stage 2 (Medium / ~33%): taste & vibe clues
    if sub.top_genres:
        clues.append(_CandidateClue("top_genre", "Top Genre", sub.top_genres[0], 2))
    if sub.listening_place:
        clues.append(_CandidateClue("listening_place", "Listening Place", sub.listening_place, 2))
    if sub.audio_twin_location:
        clues.append(
            _CandidateClue("audio_twin_location", "Audio Twin", sub.audio_twin_location, 2)
        )

    # Stage 3 (Easy / ~66%): most distinctive clues
    if sub.year_as_book:
        clues.append(_CandidateClue("year_as_book", "Year as a Book", sub.year_as_book, 3))
    if sub.top_podcast:
        clues.append(_CandidateClue("top_podcast", "Top Podcast", sub.top_podcast, 3))
    if sub.top_artist_global_fan_rank is not None:
        clues.append(
            _CandidateClue(
                "top_artist_global_fan_rank",
                "Global Fan Rank",
                f"#{sub.top_artist_global_fan_rank:,}",
                3,
            )
        )
    if sub.listening_power is not None:
        clues.append(
            _CandidateClue("listening_power", "Listening Power", f"{sub.listening_power}/1,000", 3)
        )
    if sub.top_artist_rank_pct is not None:
        clues.append(
            _CandidateClue(
                "top_artist_rank_pct",
                "Top Artist Tier",
                f"Top {sub.top_artist_rank_pct:g}%",
                3,
            )
        )

    return clues


def eligible_profile_nicknames(submissions: list[WrappedSubmission]) -> set[str]:
    """Nicknames whose submissions have at least 3 profile clues before anti-spoiler filtering."""
    return {s.nickname for s in submissions if len(_extract_candidate_clues(s)) >= 3}


def extract_revealed_stats(questions: list[Question]) -> dict[str, set[str]]:
    """Map each subject_nickname to stat keys already asked/revealed earlier in the quiz."""
    revealed: dict[str, set[str]] = {}
    for q in questions:
        nick = q.subject_nickname
        if not nick:
            continue
        keys = revealed.setdefault(nick, set())
        prompt = q.prompt or ""
        subtitle = q.subtitle or ""
        detail = q.reveal_detail or ""
        unit = (q.numeric_unit or "").lower()

        if "Listening Age" in prompt or "Listening Age" in subtitle:
            keys.add("listening_age")
        if unit == "minutes" or "minutes" in prompt.lower():
            keys.add("minutes_listened")
        if "Sound Status" in prompt or "Sound Status" in subtitle:
            keys.add("sound_status")
        if "Listening Place" in prompt or "Listening Place" in subtitle:
            keys.add("listening_place")
        if "Year as a Book" in prompt or "Book Club" in subtitle:
            keys.add("year_as_book")
        if "Audio Twin" in prompt or "Audio Twin" in subtitle:
            keys.add("audio_twin_location")
        if "Podcast" in prompt or "Podcast" in subtitle:
            keys.add("top_podcast")
        if (
            unit == "genres"
            or "MOST genres" in prompt
            or "FEWEST genres" in prompt
            or "different genres" in prompt
        ):
            keys.add("genres_count")
        elif "Top 5 Genres" in prompt or "Top 5 Genres" in subtitle or "Rarest Genre" in subtitle:
            keys.add("top_genre")
        if unit == "songs" or "different songs" in prompt:
            keys.add("songs_count")
        if unit == "artists" or "different artists" in prompt:
            keys.add("artists_count")
        if unit == "power" or "Listening Power" in prompt or "Listening Power" in detail:
            keys.add("listening_power")
        if unit == "rank" or "Global Fan" in prompt or "Global Fan" in detail:
            keys.add("top_artist_global_fan_rank")
        if "% globally" in detail:
            keys.add("top_artist_rank_pct")
    return revealed


def _select_progressive_clues(
    candidates: list[_CandidateClue],
    rng: random.Random,
    max_clues: int = 5,
) -> list[ProfileClue]:
    """Select 3-5 clues balanced across stages 1 (hard), 2 (medium), and 3 (easy)."""
    if len(candidates) < 3:
        return []

    by_stage: dict[int, list[_CandidateClue]] = {1: [], 2: [], 3: []}
    for c in candidates:
        by_stage[c.stage].append(c)
    for stage_list in by_stage.values():
        rng.shuffle(stage_list)

    picked: list[_CandidateClue] = []
    # Pick up to 2 per stage in round-robin so every represented tier contributes
    for slot in range(2):
        for stage in (1, 2, 3):
            if len(picked) >= max_clues:
                break
            if slot < len(by_stage[stage]):
                picked.append(by_stage[stage][slot])

    # Top up from any remaining candidates if we still have < max_clues
    if len(picked) < max_clues:
        picked_keys = {c.stat_key for c in picked}
        leftover = [c for c in candidates if c.stat_key not in picked_keys]
        rng.shuffle(leftover)
        for c in leftover:
            if len(picked) >= max_clues:
                break
            picked.append(c)

    picked.sort(key=lambda c: c.stage)
    represented = {c.stage for c in picked}
    if represented == {1, 2, 3}:
        return [ProfileClue(label=c.label, value=c.value, stage=c.stage) for c in picked]

    # Rebalance stage numbers when a teammate lacks fields in one tier so all 3 stages still drop
    stage_maps: dict[int, tuple[int, ...]] = {
        3: (1, 2, 3),
        4: (1, 2, 2, 3),
        5: (1, 1, 2, 2, 3),
    }
    assigned_stages = stage_maps[len(picked)]
    return [
        ProfileClue(label=c.label, value=c.value, stage=assigned_stages[i])
        for i, c in enumerate(picked)
    ]


def _pick_mystery_audio_target(
    sub: WrappedSubmission,
    *,
    used_song_norms: set[str],
    used_artist_norms: set[str],
) -> tuple[str, str] | None:
    """Pick a non-spoiling (query, kind) audio target, preferring #2-#5 songs/artists."""
    # 1. Prefer #2-#5 songs not used in any other round
    for song in sub.top_songs[1:]:
        key = _norm(song)
        if key and key not in used_song_norms:
            return song, "song"

    # 2. Prefer #2-#5 artists not used in any other round
    for artist in sub.top_artists[1:]:
        key = _norm(artist)
        if key and key not in used_artist_norms:
            return artist, "artist"

    # 3. Fallback to unused gift song, intro track, #1 song, or #1 artist
    for song in (
        sub.audio_twin_gift_song,
        sub.intro_track,
        sub.top_songs[0] if sub.top_songs else None,
    ):
        if song:
            key = _norm(song)
            if key and key not in used_song_norms:
                return song, "song"

    if sub.top_artists:
        key = _norm(sub.top_artists[0])
        if key and key not in used_artist_norms:
            return sub.top_artists[0], "artist"

    return None


def _pick_options(
    correct: str,
    pool: list[str],
    rng: random.Random,
    max_options: int = 4,
) -> tuple[list[str], int]:
    distractors = [p for p in dict.fromkeys(pool) if p != correct]
    rng.shuffle(distractors)
    options = [correct, *distractors[: max_options - 1]]
    rng.shuffle(options)
    return options, options.index(correct)


def build_mystery_profile_rounds(
    *,
    quiz_id: str,
    submissions: list[WrappedSubmission],
    nicknames: list[str],
    regular_questions: list[Question],
    regular_song_targets: dict[str, object],
    max_rounds: int,
    tracks: list[TrackRef],
    rng: random.Random,
    match_track_fn,
    match_artist_fn,
    song_target_cls,
) -> tuple[list[Question], dict[str, object]]:
    """Build 2x Mystery Profile boss rounds with anti-spoiler filtering & shielded audio."""
    if max_rounds <= 0 or len(submissions) < 2:
        return [], {}

    revealed_stats = extract_revealed_stats(regular_questions)
    covered_regular = {q.subject_nickname for q in regular_questions if q.subject_nickname}

    used_song_norms: set[str] = set()
    used_artist_norms: set[str] = set()
    used_uris: set[str] = set()
    mystery_uris: set[str] = set()

    for q in regular_questions:
        if q.track is not None:
            used_uris.add(q.track.uri)
            if q.spoiler_shield or q.category == RoundCategory.TOP_SONG_MYSTERY:
                mystery_uris.add(q.track.uri)
            if _norm(q.track.name):
                used_song_norms.add(_norm(q.track.name))
            if _norm(q.track.artist):
                used_artist_norms.add(_norm(q.track.artist))

    for target in regular_song_targets.values():
        query = getattr(target, "query", "")
        kind = getattr(target, "kind", "song")
        key = _norm(query)
        if not key:
            continue
        if kind == "song":
            used_song_norms.add(key)
        elif kind == "artist":
            used_artist_norms.add(key)
        elif kind == "album":
            # Avoid reusing an artist hinted on an album round
            parts = re.split(
                r"\s+[-–—]\s+|\s+by\s+", query.strip(), maxsplit=1, flags=re.IGNORECASE
            )
            if len(parts) == 2 and _norm(parts[1]):
                used_artist_norms.add(_norm(parts[1]))

    # Score each teammate by unrevealed clue count and prioritize anyone not yet covered
    scored_subs: list[tuple[int, int, float, WrappedSubmission, list[_CandidateClue]]] = []
    for sub in submissions:
        already_revealed = revealed_stats.get(sub.nickname, set())
        unrevealed = [
            c for c in _extract_candidate_clues(sub) if c.stat_key not in already_revealed
        ]
        if len(unrevealed) < 3:
            continue
        is_uncovered = 0 if sub.nickname not in covered_regular else 1
        # Prefer uncovered teammates first, then richer profiles (4-5 unrevealed clues)
        richness_rank = -min(5, len(unrevealed))
        scored_subs.append((is_uncovered, richness_rank, rng.random(), sub, unrevealed))

    scored_subs.sort(key=lambda item: (item[0], item[1], item[2]))

    boss_questions: list[Question] = []
    boss_targets: dict[str, object] = {}

    for _, _, _, sub, unrevealed in scored_subs:
        if len(boss_questions) >= max_rounds:
            break
        clues = _select_progressive_clues(unrevealed, rng, max_clues=5)
        if len(clues) < 3:
            continue

        opts, correct_idx = _pick_options(sub.nickname, nicknames, rng)
        qid = str(uuid.uuid4())

        # Choose a non-spoiling spoiler-shielded audio track for live playback
        matched_track: TrackRef | None = None
        audio_choice = _pick_mystery_audio_target(
            sub,
            used_song_norms=used_song_norms,
            used_artist_norms=used_artist_norms,
        )
        if audio_choice is not None:
            audio_query, audio_kind = audio_choice
            if audio_kind == "song":
                used_song_norms.add(_norm(audio_query))
                if tracks:
                    available = [t for t in tracks if t.uri not in used_uris]
                    matched_track = match_track_fn(audio_query, available)
                boss_targets[qid] = song_target_cls(query=audio_query, kind="song")
            else:
                used_artist_norms.add(_norm(audio_query))
                if tracks:
                    matched_track = match_artist_fn(
                        audio_query,
                        tracks,
                        exclude_uris=used_uris,
                        mystery_uris=mystery_uris,
                    )
                boss_targets[qid] = song_target_cls(query=audio_query, kind="artist")
            if matched_track is not None:
                used_uris.add(matched_track.uri)
                mystery_uris.add(matched_track.uri)

        already_revealed = revealed_stats.get(sub.nickname, set())
        minutes_badge = (
            sub.minutes_listened
            if sub.minutes_listened is not None and "minutes_listened" not in already_revealed
            else None
        )
        top_artist = sub.top_artists[0] if sub.top_artists else None
        top_song = sub.top_songs[0] if sub.top_songs else None
        avatar_initial = sub.nickname.strip()[:1].upper() if sub.nickname.strip() else "?"

        dossier = ProfileDossier(
            clues=clues,
            top_artist=top_artist,
            top_song=top_song,
            minutes_listened=minutes_badge,
            avatar_initial=avatar_initial,
        )

        reveal_parts = [f"It's {sub.nickname}!"]
        if top_artist:
            reveal_parts.append(f"#1 Artist: {top_artist}")
        if top_song:
            reveal_parts.append(f"#1 Song: {top_song}")

        boss_questions.append(
            Question(
                id=qid,
                quiz_id=quiz_id,
                position=0,
                category=RoundCategory.MYSTERY_PROFILE,
                kind=QuestionKind.MULTIPLE_CHOICE,
                prompt="Whose 2026 Wrapped Mystery Profile is this?",
                subtitle="2× Boss Round · Clues unlock in 3 stages — lock in early for max points!",
                options=opts,
                correct_option_index=correct_idx,
                reveal_detail=" · ".join(reveal_parts),
                spoiler_shield=True,
                track=matched_track,
                subject_nickname=sub.nickname,
                points_multiplier=2,
                profile_dossier=dossier,
            )
        )

    return boss_questions, boss_targets

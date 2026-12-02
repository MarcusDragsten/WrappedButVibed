from __future__ import annotations

import random
import re
import uuid
from collections import Counter

from wrapped_quiz.domain.entities import (
    Question,
    QuestionKind,
    RoundCategory,
    TrackRef,
    WrappedSubmission,
)


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def _match_track(song_text: str | None, tracks: list[TrackRef]) -> TrackRef | None:
    if not song_text or not tracks:
        return None
    needle = _norm(song_text)
    if not needle:
        return None
    for t in tracks:
        t_name = _norm(t.name)
        t_full = _norm(f"{t.name} {t.artist}")
        if needle == t_name or needle in t_full or t_name in needle:
            return t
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


class QuizGenerator:
    """Generates balanced Wrapped 2026 quiz questions across all 5 round categories."""

    def generate(
        self,
        quiz_id: str,
        submissions: list[WrappedSubmission],
        max_questions: int = 15,
        seed: int | None = None,
        playlist_tracks: list[TrackRef] | None = None,
    ) -> list[Question]:
        if len(submissions) < 2:
            raise ValueError("Need at least 2 contestant submissions to generate a quiz.")

        rng = random.Random(seed)
        tracks = playlist_tracks or []
        nicknames = [s.nickname for s in submissions]

        buckets: dict[RoundCategory, list[Question]] = {
            RoundCategory.TOP_SONG_MYSTERY: self._build_song_rounds(
                quiz_id, submissions, nicknames, tracks, rng
            ),
            RoundCategory.TOP_ARTIST: self._build_artist_rounds(
                quiz_id, submissions, nicknames, rng
            ),
            RoundCategory.MINUTES_AND_AGE: self._build_minutes_and_age_rounds(
                quiz_id, submissions, nicknames, rng
            ),
            RoundCategory.VIBE_CARDS: self._build_vibe_rounds(
                quiz_id, submissions, nicknames, tracks, rng
            ),
            RoundCategory.SUPERLATIVES_GENRES: self._build_superlative_rounds(
                quiz_id, submissions, nicknames, rng
            ),
        }

        for bucket in buckets.values():
            rng.shuffle(bucket)

        # Round-robin across the 5 categories so every quiz has variety
        order = [
            RoundCategory.TOP_SONG_MYSTERY,
            RoundCategory.TOP_ARTIST,
            RoundCategory.MINUTES_AND_AGE,
            RoundCategory.VIBE_CARDS,
            RoundCategory.SUPERLATIVES_GENRES,
        ]
        selected: list[Question] = []
        while len(selected) < max_questions and any(buckets.values()):
            for cat in order:
                if buckets[cat] and len(selected) < max_questions:
                    selected.append(buckets[cat].pop(0))

        for pos, q in enumerate(selected):
            q.position = pos
        return selected

    def _build_song_rounds(
        self,
        quiz_id: str,
        submissions: list[WrappedSubmission],
        nicknames: list[str],
        tracks: list[TrackRef],
        rng: random.Random,
    ) -> list[Question]:
        questions: list[Question] = []
        song_counts = Counter(_norm(s.top_songs[0]) for s in submissions if s.top_songs)
        for sub in submissions:
            if sub.top_songs and song_counts[_norm(sub.top_songs[0])] == 1:
                song = sub.top_songs[0]
                matched = _match_track(song, tracks)
                opts, correct_idx = _pick_options(sub.nickname, nicknames, rng)
                detail = f"#1 Song: {song}"
                if sub.top_song_play_count:
                    detail += f" ({sub.top_song_play_count:,} streams in 2026)"
                questions.append(
                    Question(
                        id=str(uuid.uuid4()),
                        quiz_id=quiz_id,
                        position=0,
                        category=RoundCategory.TOP_SONG_MYSTERY,
                        kind=QuestionKind.MULTIPLE_CHOICE,
                        prompt="Whose #1 Song of 2026 is playing?",
                        subtitle="Listen closely — track details are masked until reveal."
                        if matched
                        else f'Mystery #1 Track: "{song}"',
                        options=opts,
                        correct_option_index=correct_idx,
                        reveal_detail=detail,
                        spoiler_shield=True,
                        track=matched,
                        subject_nickname=sub.nickname,
                    )
                )

            if sub.intro_track:
                intro_counts = Counter(
                    _norm(s.intro_track) for s in submissions if s.intro_track
                )
                if intro_counts[_norm(sub.intro_track)] == 1:
                    matched = _match_track(sub.intro_track, tracks)
                    opts, correct_idx = _pick_options(sub.nickname, nicknames, rng)
                    questions.append(
                        Question(
                            id=str(uuid.uuid4()),
                            quiz_id=quiz_id,
                            position=0,
                            category=RoundCategory.TOP_SONG_MYSTERY,
                            kind=QuestionKind.MULTIPLE_CHOICE,
                            prompt="Whose 2026 Intro Track (first song of the year) was this?",
                            subtitle="Track masked until reveal."
                            if matched
                            else f'First song of 2026: "{sub.intro_track}"',
                            options=opts,
                            correct_option_index=correct_idx,
                            reveal_detail=f"Intro Track: {sub.intro_track}",
                            spoiler_shield=True,
                            track=matched,
                            subject_nickname=sub.nickname,
                        )
                    )
        return questions

    def _build_artist_rounds(
        self,
        quiz_id: str,
        submissions: list[WrappedSubmission],
        nicknames: list[str],
        rng: random.Random,
    ) -> list[Question]:
        questions: list[Question] = []
        artist_counts = Counter(_norm(s.top_artists[0]) for s in submissions if s.top_artists)
        for sub in submissions:
            if not sub.top_artists:
                continue
            artist = sub.top_artists[0]
            if artist_counts[_norm(artist)] != 1:
                continue
            opts, correct_idx = _pick_options(sub.nickname, nicknames, rng)
            card_bits = [f"#1 Artist: {artist}"]
            if sub.listening_power is not None:
                card_bits.append(f"Listening Power {sub.listening_power}/1000")
            if sub.top_artist_rank_pct is not None:
                card_bits.append(f"Top {sub.top_artist_rank_pct:g}% globally")
            questions.append(
                Question(
                    id=str(uuid.uuid4()),
                    quiz_id=quiz_id,
                    position=0,
                    category=RoundCategory.TOP_ARTIST,
                    kind=QuestionKind.MULTIPLE_CHOICE,
                    prompt=f'Who had "{artist}" as their #1 Artist of 2026?',
                    subtitle="Top Artist Trading Card",
                    options=opts,
                    correct_option_index=correct_idx,
                    reveal_detail=" · ".join(card_bits),
                    subject_nickname=sub.nickname,
                )
            )
        return questions

    def _build_minutes_and_age_rounds(
        self,
        quiz_id: str,
        submissions: list[WrappedSubmission],
        nicknames: list[str],
        rng: random.Random,
    ) -> list[Question]:
        questions: list[Question] = []
        minutes_subs = [s for s in submissions if s.minutes_listened is not None]
        if minutes_subs:
            all_mins = [s.minutes_listened or 0 for s in minutes_subs]
            lo = max(0, int(min(all_mins) * 0.5))
            hi = max(10000, int(max(all_mins) * 1.4))
            for idx, sub in enumerate(minutes_subs):
                mins = sub.minutes_listened or 0
                if idx % 2 == 0:
                    questions.append(
                        Question(
                            id=str(uuid.uuid4()),
                            quiz_id=quiz_id,
                            position=0,
                            category=RoundCategory.MINUTES_AND_AGE,
                            kind=QuestionKind.NUMERIC_GUESS,
                            prompt=f"How many minutes did {sub.nickname} listen in 2026?",
                            subtitle="Closest guess wins big points",
                            correct_numeric_value=float(mins),
                            numeric_unit="minutes",
                            numeric_min=float(lo),
                            numeric_max=float(hi),
                            reveal_detail=(
                                f"{sub.nickname} logged {mins:,} minutes (~{mins // 60:,} hours)."
                            ),
                            subject_nickname=sub.nickname,
                        )
                    )
                else:
                    opts, correct_idx = _pick_options(sub.nickname, nicknames, rng)
                    questions.append(
                        Question(
                            id=str(uuid.uuid4()),
                            quiz_id=quiz_id,
                            position=0,
                            category=RoundCategory.MINUTES_AND_AGE,
                            kind=QuestionKind.MULTIPLE_CHOICE,
                            prompt=f"Who racked up {mins:,} minutes listened in 2026?",
                            subtitle=f"That's roughly {mins // 60:,} hours of audio",
                            options=opts,
                            correct_option_index=correct_idx,
                            reveal_detail=f"{sub.nickname}: {mins:,} minutes",
                            subject_nickname=sub.nickname,
                        )
                    )

        age_subs = [s for s in submissions if s.listening_age is not None]
        age_counts = Counter(s.listening_age for s in age_subs)
        for idx, sub in enumerate(age_subs):
            age = sub.listening_age or 25
            if idx % 2 == 0:
                questions.append(
                    Question(
                        id=str(uuid.uuid4()),
                        quiz_id=quiz_id,
                        position=0,
                        category=RoundCategory.MINUTES_AND_AGE,
                        kind=QuestionKind.NUMERIC_GUESS,
                        prompt=f"What is {sub.nickname}'s Listening Age 2.0?",
                        subtitle="Dial in your closest age guess",
                        correct_numeric_value=float(age),
                        numeric_unit="years old",
                        numeric_min=10.0,
                        numeric_max=90.0,
                        reveal_detail=f"{sub.nickname}'s Listening Age 2.0 is {age}.",
                        subject_nickname=sub.nickname,
                    )
                )
            elif age_counts[age] == 1:
                opts, correct_idx = _pick_options(sub.nickname, nicknames, rng)
                questions.append(
                    Question(
                        id=str(uuid.uuid4()),
                        quiz_id=quiz_id,
                        position=0,
                        category=RoundCategory.MINUTES_AND_AGE,
                        kind=QuestionKind.MULTIPLE_CHOICE,
                        prompt=f"Whose Listening Age 2.0 came out as {age}?",
                        subtitle="Wrapped 2026 Listening Age 2.0",
                        options=opts,
                        correct_option_index=correct_idx,
                        reveal_detail=f"{sub.nickname} has a Listening Age of {age}.",
                        subject_nickname=sub.nickname,
                    )
                )
        return questions

    def _build_vibe_rounds(
        self,
        quiz_id: str,
        submissions: list[WrappedSubmission],
        nicknames: list[str],
        tracks: list[TrackRef],
        rng: random.Random,
    ) -> list[Question]:
        questions: list[Question] = []

        status_counts = Counter(_norm(s.sound_status) for s in submissions if s.sound_status)
        place_counts = Counter(_norm(s.listening_place) for s in submissions if s.listening_place)
        book_counts = Counter(_norm(s.year_as_book) for s in submissions if s.year_as_book)
        twin_counts = Counter(
            _norm(s.audio_twin_location) for s in submissions if s.audio_twin_location
        )

        for sub in submissions:
            if sub.sound_status and status_counts[_norm(sub.sound_status)] == 1:
                opts, correct_idx = _pick_options(sub.nickname, nicknames, rng)
                questions.append(
                    Question(
                        id=str(uuid.uuid4()),
                        quiz_id=quiz_id,
                        position=0,
                        category=RoundCategory.VIBE_CARDS,
                        kind=QuestionKind.MULTIPLE_CHOICE,
                        prompt=f'Whose 2026 Sound Status is "{sub.sound_status}"?',
                        subtitle="Wrapped 2026 Sound Status",
                        options=opts,
                        correct_option_index=correct_idx,
                        reveal_detail=f"{sub.nickname}'s Sound Status: {sub.sound_status}",
                        subject_nickname=sub.nickname,
                    )
                )

            if sub.listening_place and place_counts[_norm(sub.listening_place)] == 1:
                opts, correct_idx = _pick_options(sub.nickname, nicknames, rng)
                questions.append(
                    Question(
                        id=str(uuid.uuid4()),
                        quiz_id=quiz_id,
                        position=0,
                        category=RoundCategory.VIBE_CARDS,
                        kind=QuestionKind.MULTIPLE_CHOICE,
                        prompt=f'Whose 2026 Listening Place was "{sub.listening_place}"?',
                        subtitle="Wrapped 2026 Vibe Card",
                        options=opts,
                        correct_option_index=correct_idx,
                        reveal_detail=f"{sub.nickname}'s Listening Place: {sub.listening_place}",
                        subject_nickname=sub.nickname,
                    )
                )

            if sub.year_as_book and book_counts[_norm(sub.year_as_book)] == 1:
                opts, correct_idx = _pick_options(sub.nickname, nicknames, rng)
                questions.append(
                    Question(
                        id=str(uuid.uuid4()),
                        quiz_id=quiz_id,
                        position=0,
                        category=RoundCategory.VIBE_CARDS,
                        kind=QuestionKind.MULTIPLE_CHOICE,
                        prompt=f'Whose "Your Year as a Book" was titled "{sub.year_as_book}"?',
                        subtitle="Wrapped 2026 Book Club",
                        options=opts,
                        correct_option_index=correct_idx,
                        reveal_detail=f"{sub.nickname}'s 2026 Book: {sub.year_as_book}",
                        subject_nickname=sub.nickname,
                    )
                )

            if sub.audio_twin_location and twin_counts[_norm(sub.audio_twin_location)] == 1:
                opts, correct_idx = _pick_options(sub.nickname, nicknames, rng)
                gift = (
                    f' · Gift song: "{sub.audio_twin_gift_song}"'
                    if sub.audio_twin_gift_song
                    else ""
                )
                matched = _match_track(sub.audio_twin_gift_song, tracks)
                questions.append(
                    Question(
                        id=str(uuid.uuid4()),
                        quiz_id=quiz_id,
                        position=0,
                        category=RoundCategory.VIBE_CARDS,
                        kind=QuestionKind.MULTIPLE_CHOICE,
                        prompt=f"Whose 2026 Audio Twin lives in {sub.audio_twin_location}?",
                        subtitle="Wrapped 2026 Audio Twin",
                        options=opts,
                        correct_option_index=correct_idx,
                        reveal_detail=(
                            f"{sub.nickname}'s Audio Twin: {sub.audio_twin_location}{gift}"
                        ),
                        track=matched,
                        subject_nickname=sub.nickname,
                    )
                )
        return questions

    def _build_superlative_rounds(
        self,
        quiz_id: str,
        submissions: list[WrappedSubmission],
        nicknames: list[str],
        rng: random.Random,
    ) -> list[Question]:
        questions: list[Question] = []

        # 1. Most minutes listened
        minutes_subs = [s for s in submissions if s.minutes_listened is not None]
        if len(minutes_subs) >= 2:
            top_min = max(s.minutes_listened or 0 for s in minutes_subs)
            winners = [s for s in minutes_subs if s.minutes_listened == top_min]
            if len(winners) == 1:
                opts, correct_idx = _pick_options(winners[0].nickname, nicknames, rng)
                questions.append(
                    Question(
                        id=str(uuid.uuid4()),
                        quiz_id=quiz_id,
                        position=0,
                        category=RoundCategory.SUPERLATIVES_GENRES,
                        kind=QuestionKind.MULTIPLE_CHOICE,
                        prompt="Who listened to the MOST total minutes in 2026?",
                        subtitle="Group Superlative",
                        options=opts,
                        correct_option_index=correct_idx,
                        reveal_detail=(
                            f"{winners[0].nickname} topped the group with {top_min:,} minutes!"
                        ),
                        subject_nickname=winners[0].nickname,
                    )
                )

        # 2. Oldest & youngest Listening Age 2.0
        age_subs = [s for s in submissions if s.listening_age is not None]
        if len(age_subs) >= 2:
            max_age = max(s.listening_age or 0 for s in age_subs)
            oldest = [s for s in age_subs if s.listening_age == max_age]
            if len(oldest) == 1:
                opts, correct_idx = _pick_options(oldest[0].nickname, nicknames, rng)
                questions.append(
                    Question(
                        id=str(uuid.uuid4()),
                        quiz_id=quiz_id,
                        position=0,
                        category=RoundCategory.SUPERLATIVES_GENRES,
                        kind=QuestionKind.MULTIPLE_CHOICE,
                        prompt="Who has the OLDEST Listening Age 2.0 in the room?",
                        subtitle="Group Superlative",
                        options=opts,
                        correct_option_index=correct_idx,
                        reveal_detail=f"{oldest[0].nickname} came in at Listening Age {max_age}!",
                        subject_nickname=oldest[0].nickname,
                    )
                )

            min_age = min(s.listening_age or 999 for s in age_subs)
            youngest = [s for s in age_subs if s.listening_age == min_age]
            if len(youngest) == 1 and min_age != max_age:
                opts, correct_idx = _pick_options(youngest[0].nickname, nicknames, rng)
                questions.append(
                    Question(
                        id=str(uuid.uuid4()),
                        quiz_id=quiz_id,
                        position=0,
                        category=RoundCategory.SUPERLATIVES_GENRES,
                        kind=QuestionKind.MULTIPLE_CHOICE,
                        prompt="Who has the YOUNGEST Listening Age 2.0 in the room?",
                        subtitle="Group Superlative",
                        options=opts,
                        correct_option_index=correct_idx,
                        reveal_detail=(
                            f"{youngest[0].nickname} clocked in at Listening Age {min_age}!"
                        ),
                        subject_nickname=youngest[0].nickname,
                    )
                )

        # 3. Highest Top Artist Trading Card Listening Power
        power_subs = [s for s in submissions if s.listening_power is not None]
        if len(power_subs) >= 2:
            max_power = max(s.listening_power or 0 for s in power_subs)
            champs = [s for s in power_subs if s.listening_power == max_power]
            if len(champs) == 1:
                artist = champs[0].top_artists[0] if champs[0].top_artists else "their #1 artist"
                opts, correct_idx = _pick_options(champs[0].nickname, nicknames, rng)
                questions.append(
                    Question(
                        id=str(uuid.uuid4()),
                        quiz_id=quiz_id,
                        position=0,
                        category=RoundCategory.SUPERLATIVES_GENRES,
                        kind=QuestionKind.MULTIPLE_CHOICE,
                        prompt=(
                            "Who scored the HIGHEST Listening Power on their "
                            "Top Artist Trading Card?"
                        ),
                        subtitle="Trading Card Superlative (out of 1,000)",
                        options=opts,
                        correct_option_index=correct_idx,
                        reveal_detail=(
                            f"{champs[0].nickname} hit {max_power}/1,000 Listening Power "
                            f"for {artist}!"
                        ),
                        subject_nickname=champs[0].nickname,
                    )
                )

        # 4. Rarest unique genre
        genre_owners: dict[str, list[tuple[str, str]]] = {}
        for sub in submissions:
            for g in sub.top_genres:
                genre_owners.setdefault(_norm(g), []).append((sub.nickname, g))
        unique_genres = [owners[0] for owners in genre_owners.values() if len(owners) == 1]
        if unique_genres:
            owner_name, genre_label = rng.choice(unique_genres)
            opts, correct_idx = _pick_options(owner_name, nicknames, rng)
            questions.append(
                Question(
                    id=str(uuid.uuid4()),
                    quiz_id=quiz_id,
                    position=0,
                    category=RoundCategory.SUPERLATIVES_GENRES,
                    kind=QuestionKind.MULTIPLE_CHOICE,
                    prompt=f'Who was the ONLY person with "{genre_label}" in their Top 5 Genres?',
                    subtitle="Rarest Genre",
                    options=opts,
                    correct_option_index=correct_idx,
                    reveal_detail=f"{owner_name} kept {genre_label} alive solo.",
                    subject_nickname=owner_name,
                )
            )

        # 5. Most shared artist across the group
        artist_appearances: dict[str, list[tuple[str, str]]] = {}
        for sub in submissions:
            seen_for_sub: set[str] = set()
            for artist in sub.top_artists:
                key = _norm(artist)
                if key and key not in seen_for_sub:
                    seen_for_sub.add(key)
                    artist_appearances.setdefault(key, []).append((sub.nickname, artist))
        shared = sorted(
            artist_appearances.values(), key=lambda items: len(items), reverse=True
        )
        if len(shared) >= 2 and len(shared[0]) >= 2 and len(shared[0]) > len(shared[1]):
            top_shared_name = shared[0][0][1]
            fans = ", ".join(nick for nick, _ in shared[0])
            other_artists = [items[0][1] for items in shared[1:]]
            opts, correct_idx = _pick_options(top_shared_name, other_artists, rng)
            questions.append(
                Question(
                    id=str(uuid.uuid4()),
                    quiz_id=quiz_id,
                    position=0,
                    category=RoundCategory.SUPERLATIVES_GENRES,
                    kind=QuestionKind.MULTIPLE_CHOICE,
                    prompt="Which artist appeared in the MOST Wrapped Top 5 lists?",
                    subtitle="Group Overlap",
                    options=opts,
                    correct_option_index=correct_idx,
                    reveal_detail=(
                        f"{top_shared_name} showed up in {len(shared[0])} lists ({fans})."
                    ),
                )
            )

        return questions

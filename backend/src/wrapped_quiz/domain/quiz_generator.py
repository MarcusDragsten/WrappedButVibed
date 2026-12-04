from __future__ import annotations

import random
import re
import uuid
from collections import Counter
from dataclasses import dataclass

from wrapped_quiz.domain.entities import (
    Question,
    QuestionKind,
    RoundCategory,
    TrackRef,
    WrappedSubmission,
)


@dataclass(frozen=True)
class SongTarget:
    query: str
    masked_subtitle: str | None = None


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def _has_phrase(part: str, text: str) -> bool:
    return bool(part and text) and f" {part} " in f" {text} "


def _token_overlap_ratio(needle_tokens: set[str], candidate_tokens: set[str]) -> float:
    if not needle_tokens or not candidate_tokens:
        return 0.0
    hits = sum(
        1
        for nt in needle_tokens
        if nt in candidate_tokens
        or (
            len(nt) >= 4
            and any(
                len(ct) >= 4 and (ct.startswith(nt) or nt.startswith(ct))
                for ct in candidate_tokens
            )
        )
    )
    return hits / len(needle_tokens)


def _match_track(
    song_text: str | None,
    tracks: list[TrackRef],
    *,
    fallback_top_result: bool = False,
) -> TrackRef | None:
    if not song_text or not tracks:
        return None
    needle = _norm(song_text)
    if not needle:
        return None

    parts = [
        _norm(p)
        for p in re.split(
            r"\s+[-–—]\s+|\s+by\s+", song_text.strip(), maxsplit=1, flags=re.IGNORECASE
        )
    ]
    pair = (parts[0], parts[1]) if len(parts) == 2 and parts[0] and parts[1] else None

    # Prefer matches that agree on both title and artist before falling back to title-only.
    for t in tracks:
        t_name, t_artist = _norm(t.name), _norm(t.artist)
        if t_name and t_artist and needle in (
            _norm(f"{t.name} {t.artist}"),
            _norm(f"{t.artist} {t.name}"),
        ):
            return t

    for t in tracks:
        t_name, t_artist = _norm(t.name), _norm(t.artist)
        if not (t_name and t_artist):
            continue
        if _has_phrase(t_name, needle) and _has_phrase(t_artist, needle):
            return t
        if pair:
            a, b = pair
            if (
                (_has_phrase(a, t_name) or _has_phrase(t_name, a))
                and (_has_phrase(b, t_artist) or _has_phrase(t_artist, b))
            ) or (
                (_has_phrase(b, t_name) or _has_phrase(t_name, b))
                and (_has_phrase(a, t_artist) or _has_phrase(t_artist, a))
            ):
                return t

    for t in tracks:
        t_name = _norm(t.name)
        if t_name and (needle == t_name or (pair and t_name in pair)):
            return t

    for t in tracks:
        t_name = _norm(t.name)
        t_full = _norm(f"{t.name} {t.artist}")
        if (t_name and t_name in needle) or needle in t_full:
            return t

    if fallback_top_result:
        needle_tokens = set(needle.split())
        best_track: TrackRef | None = None
        best_score = 0.0
        for t in tracks:
            cand_tokens = set(_norm(f"{t.name} {t.artist}").split())
            score = _token_overlap_ratio(needle_tokens, cand_tokens)
            if score > best_score:
                best_score = score
                best_track = t
        if best_track is not None and best_score >= 0.5:
            return best_track
    return None


match_track = _match_track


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
        ordered, _ = self.generate_with_song_targets(
            quiz_id=quiz_id,
            submissions=submissions,
            max_questions=max_questions,
            seed=seed,
            playlist_tracks=playlist_tracks,
        )
        return ordered

    def generate_with_song_targets(
        self,
        quiz_id: str,
        submissions: list[WrappedSubmission],
        max_questions: int = 15,
        seed: int | None = None,
        playlist_tracks: list[TrackRef] | None = None,
    ) -> tuple[list[Question], dict[str, SongTarget]]:
        if len(submissions) < 2:
            raise ValueError("Need at least 2 contestant submissions to generate a quiz.")

        rng = random.Random(seed)
        tracks = playlist_tracks or []
        nicknames = [s.nickname for s in submissions]
        song_targets: dict[str, SongTarget] = {}

        buckets: dict[RoundCategory, list[Question]] = {
            RoundCategory.TOP_SONG_MYSTERY: self._build_song_rounds(
                quiz_id, submissions, nicknames, tracks, rng, song_targets
            ),
            RoundCategory.TOP_ARTIST: self._build_artist_rounds(
                quiz_id, submissions, nicknames, rng
            ),
            RoundCategory.MINUTES_AND_AGE: self._build_minutes_and_age_rounds(
                quiz_id, submissions, nicknames, rng
            ),
            RoundCategory.VIBE_CARDS: self._build_vibe_rounds(
                quiz_id, submissions, nicknames, tracks, rng, song_targets
            ),
            RoundCategory.SUPERLATIVES_GENRES: self._build_superlative_rounds(
                quiz_id, submissions, nicknames, rng
            ),
        }

        for bucket in buckets.values():
            rng.shuffle(bucket)

        self._add_fallback_candidates(
            quiz_id, submissions, nicknames, tracks, buckets, rng, song_targets
        )

        order = [
            RoundCategory.TOP_SONG_MYSTERY,
            RoundCategory.TOP_ARTIST,
            RoundCategory.MINUTES_AND_AGE,
            RoundCategory.VIBE_CARDS,
            RoundCategory.SUPERLATIVES_GENRES,
        ]
        selected: list[Question] = []
        cat_counts: Counter[RoundCategory] = Counter()
        member_counts: Counter[str] = Counter()

        # Pass 1: feature every submitted member at least once, balancing categories
        uncovered = list(dict.fromkeys(nicknames))
        rng.shuffle(uncovered)
        for nick in uncovered:
            if len(selected) >= max_questions:
                break
            eligible_cats = [
                cat for cat in order if any(q.subject_nickname == nick for q in buckets[cat])
            ]
            if not eligible_cats:
                continue
            best_cat = min(eligible_cats, key=lambda c: (cat_counts[c], rng.random()))
            bucket = buckets[best_cat]
            pick_idx = next(i for i, q in enumerate(bucket) if q.subject_nickname == nick)
            chosen = bucket.pop(pick_idx)
            selected.append(chosen)
            cat_counts[best_cat] += 1
            member_counts[nick] += 1

        # Pass 2: fill remaining slots by rotating categories, favoring group superlatives
        # and least-featured members
        while len(selected) < max_questions and any(buckets.values()):
            non_empty = [cat for cat in order if buckets[cat]]
            best_cat = min(non_empty, key=lambda c: (cat_counts[c], order.index(c)))
            bucket = buckets[best_cat]
            pick_idx = min(
                range(len(bucket)),
                key=lambda i: (
                    -1
                    if bucket[i].subject_nickname is None
                    else member_counts[bucket[i].subject_nickname]
                ),
            )
            chosen = bucket.pop(pick_idx)
            selected.append(chosen)
            cat_counts[best_cat] += 1
            if chosen.subject_nickname:
                member_counts[chosen.subject_nickname] += 1

        ordered = self._interleave(selected, rng)
        selected_ids: set[str] = set()
        for pos, q in enumerate(ordered):
            q.position = pos
            selected_ids.add(q.id)
        selected_targets = {
            qid: target for qid, target in song_targets.items() if qid in selected_ids
        }
        return ordered, selected_targets

    def _interleave(self, questions: list[Question], rng: random.Random) -> list[Question]:
        pool = list(questions)
        rng.shuffle(pool)
        ordered: list[Question] = []
        while pool:
            if not ordered:
                ordered.append(pool.pop(0))
                continue
            prev = ordered[-1]
            pick_idx = next(
                (
                    i
                    for i, q in enumerate(pool)
                    if q.category != prev.category
                    and (
                        q.subject_nickname is None
                        or q.subject_nickname != prev.subject_nickname
                    )
                ),
                None,
            )
            if pick_idx is None:
                pick_idx = next(
                    (
                        i
                        for i, q in enumerate(pool)
                        if q.subject_nickname is None
                        or q.subject_nickname != prev.subject_nickname
                    ),
                    None,
                )
            if pick_idx is None:
                pick_idx = next(
                    (i for i, q in enumerate(pool) if q.category != prev.category),
                    0,
                )
            ordered.append(pool.pop(pick_idx))
        return ordered

    def _add_fallback_candidates(
        self,
        quiz_id: str,
        submissions: list[WrappedSubmission],
        nicknames: list[str],
        tracks: list[TrackRef],
        buckets: dict[RoundCategory, list[Question]],
        rng: random.Random,
        song_targets: dict[str, SongTarget],
    ) -> None:
        covered = {
            q.subject_nickname
            for bucket in buckets.values()
            for q in bucket
            if q.subject_nickname
        }
        missing = [s for s in submissions if s.nickname not in covered]
        if not missing:
            return

        all_song_counts = Counter(
            _norm(song) for s in submissions for song in s.top_songs if _norm(song)
        )
        all_artist_counts = Counter(
            _norm(art) for s in submissions for art in s.top_artists if _norm(art)
        )
        album_counts = Counter(
            _norm(s.top_album) for s in submissions if s.top_album and _norm(s.top_album)
        )
        podcast_counts = Counter(
            _norm(s.top_podcast) for s in submissions if s.top_podcast and _norm(s.top_podcast)
        )
        genre_counts = Counter(
            _norm(g) for s in submissions for g in s.top_genres if _norm(g)
        )
        gift_counts = Counter(
            _norm(s.audio_twin_gift_song)
            for s in submissions
            if s.audio_twin_gift_song and _norm(s.audio_twin_gift_song)
        )

        # Deduplicated pools for reverse multiple-choice fallbacks when all stats collide
        song_pool = list(
            {_norm(song): song for s in submissions for song in s.top_songs if _norm(song)}.values()
        )
        artist_pool = list(
            {_norm(art): art for s in submissions for art in s.top_artists if _norm(art)}.values()
        )
        genre_pool = list(
            {_norm(g): g for s in submissions for g in s.top_genres if _norm(g)}.values()
        )

        for sub in missing:
            q = self._build_fallback_for_member(
                quiz_id=quiz_id,
                sub=sub,
                nicknames=nicknames,
                tracks=tracks,
                all_song_counts=all_song_counts,
                all_artist_counts=all_artist_counts,
                album_counts=album_counts,
                podcast_counts=podcast_counts,
                genre_counts=genre_counts,
                gift_counts=gift_counts,
                song_pool=song_pool,
                artist_pool=artist_pool,
                genre_pool=genre_pool,
                rng=rng,
                song_targets=song_targets,
            )
            if q is not None:
                buckets[q.category].append(q)

    def _build_fallback_for_member(
        self,
        *,
        quiz_id: str,
        sub: WrappedSubmission,
        nicknames: list[str],
        tracks: list[TrackRef],
        all_song_counts: Counter[str],
        all_artist_counts: Counter[str],
        album_counts: Counter[str],
        podcast_counts: Counter[str],
        genre_counts: Counter[str],
        gift_counts: Counter[str],
        song_pool: list[str],
        artist_pool: list[str],
        genre_pool: list[str],
        rng: random.Random,
        song_targets: dict[str, SongTarget],
    ) -> Question | None:
        for song in sub.top_songs[1:]:
            if _norm(song) and all_song_counts[_norm(song)] == 1:
                matched = _match_track(song, tracks)
                opts, correct_idx = _pick_options(sub.nickname, nicknames, rng)
                qid = str(uuid.uuid4())
                song_targets[qid] = SongTarget(
                    query=song,
                    masked_subtitle="Track masked until reveal.",
                )
                return Question(
                    id=qid,
                    quiz_id=quiz_id,
                    position=0,
                    category=RoundCategory.TOP_SONG_MYSTERY,
                    kind=QuestionKind.MULTIPLE_CHOICE,
                    prompt="Whose 2026 Top 5 Songs included this track?",
                    subtitle="Track masked until reveal."
                    if matched
                    else f'Top 5 Track: "{song}"',
                    options=opts,
                    correct_option_index=correct_idx,
                    reveal_detail=f"{sub.nickname}'s Top 5 Song: {song}",
                    spoiler_shield=True,
                    track=matched,
                    subject_nickname=sub.nickname,
                )

        for artist in sub.top_artists[1:]:
            if _norm(artist) and all_artist_counts[_norm(artist)] == 1:
                opts, correct_idx = _pick_options(sub.nickname, nicknames, rng)
                return Question(
                    id=str(uuid.uuid4()),
                    quiz_id=quiz_id,
                    position=0,
                    category=RoundCategory.TOP_ARTIST,
                    kind=QuestionKind.MULTIPLE_CHOICE,
                    prompt=f'Who had "{artist}" in their Top 5 Artists of 2026?',
                    subtitle="Top 5 Artists",
                    options=opts,
                    correct_option_index=correct_idx,
                    reveal_detail=f"{sub.nickname}'s Top 5 Artist: {artist}",
                    subject_nickname=sub.nickname,
                )

        if sub.top_album and album_counts[_norm(sub.top_album)] == 1:
            opts, correct_idx = _pick_options(sub.nickname, nicknames, rng)
            return Question(
                id=str(uuid.uuid4()),
                quiz_id=quiz_id,
                position=0,
                category=RoundCategory.VIBE_CARDS,
                kind=QuestionKind.MULTIPLE_CHOICE,
                prompt=f'Whose #1 Album of 2026 was "{sub.top_album}"?',
                subtitle="Top Album",
                options=opts,
                correct_option_index=correct_idx,
                reveal_detail=f"{sub.nickname}'s Top Album: {sub.top_album}",
                subject_nickname=sub.nickname,
            )

        if sub.top_podcast and podcast_counts[_norm(sub.top_podcast)] == 1:
            opts, correct_idx = _pick_options(sub.nickname, nicknames, rng)
            return Question(
                id=str(uuid.uuid4()),
                quiz_id=quiz_id,
                position=0,
                category=RoundCategory.VIBE_CARDS,
                kind=QuestionKind.MULTIPLE_CHOICE,
                prompt=f'Whose #1 Podcast of 2026 was "{sub.top_podcast}"?',
                subtitle="Top Podcast",
                options=opts,
                correct_option_index=correct_idx,
                reveal_detail=f"{sub.nickname}'s Top Podcast: {sub.top_podcast}",
                subject_nickname=sub.nickname,
            )

        for genre in sub.top_genres:
            if _norm(genre) and genre_counts[_norm(genre)] == 1:
                opts, correct_idx = _pick_options(sub.nickname, nicknames, rng)
                return Question(
                    id=str(uuid.uuid4()),
                    quiz_id=quiz_id,
                    position=0,
                    category=RoundCategory.SUPERLATIVES_GENRES,
                    kind=QuestionKind.MULTIPLE_CHOICE,
                    prompt=f'Who was the ONLY person with "{genre}" in their Top 5 Genres?',
                    subtitle="Rarest Genre",
                    options=opts,
                    correct_option_index=correct_idx,
                    reveal_detail=f"{sub.nickname} kept {genre} alive solo.",
                    subject_nickname=sub.nickname,
                )

        if sub.audio_twin_gift_song and gift_counts[_norm(sub.audio_twin_gift_song)] == 1:
            matched = _match_track(sub.audio_twin_gift_song, tracks)
            opts, correct_idx = _pick_options(sub.nickname, nicknames, rng)
            qid = str(uuid.uuid4())
            song_targets[qid] = SongTarget(query=sub.audio_twin_gift_song)
            return Question(
                id=qid,
                quiz_id=quiz_id,
                position=0,
                category=RoundCategory.VIBE_CARDS,
                kind=QuestionKind.MULTIPLE_CHOICE,
                prompt=f'Whose 2026 Audio Twin gifted them "{sub.audio_twin_gift_song}"?',
                subtitle="Wrapped 2026 Audio Twin",
                options=opts,
                correct_option_index=correct_idx,
                reveal_detail=f"{sub.nickname}'s Audio Twin gift: {sub.audio_twin_gift_song}",
                track=matched,
                subject_nickname=sub.nickname,
            )

        if sub.top_song_play_count is not None:
            plays = sub.top_song_play_count
            return Question(
                id=str(uuid.uuid4()),
                quiz_id=quiz_id,
                position=0,
                category=RoundCategory.MINUTES_AND_AGE,
                kind=QuestionKind.NUMERIC_GUESS,
                prompt=f"How many times did {sub.nickname} stream their #1 song in 2026?",
                subtitle="Closest guess wins big points",
                correct_numeric_value=float(plays),
                numeric_unit="streams",
                numeric_min=0.0,
                numeric_max=float(max(100, int(plays * 1.6))),
                reveal_detail=f"{sub.nickname} streamed their #1 song {plays:,} times.",
                subject_nickname=sub.nickname,
            )

        if sub.listening_power is not None:
            power = sub.listening_power
            return Question(
                id=str(uuid.uuid4()),
                quiz_id=quiz_id,
                position=0,
                category=RoundCategory.MINUTES_AND_AGE,
                kind=QuestionKind.NUMERIC_GUESS,
                prompt=f"What was {sub.nickname}'s Top Artist Listening Power (out of 1,000)?",
                subtitle="Top Artist Trading Card",
                correct_numeric_value=float(power),
                numeric_unit="power",
                numeric_min=1.0,
                numeric_max=1000.0,
                reveal_detail=f"{sub.nickname} hit {power}/1,000 Listening Power.",
                subject_nickname=sub.nickname,
            )

        # Last-resort reverse multiple-choice when a member's stats all collided with others
        if sub.top_songs:
            song = sub.top_songs[0]
            other_songs = [s for s in song_pool if _norm(s) != _norm(song)]
            if other_songs:
                opts, correct_idx = _pick_options(song, other_songs, rng)
                return Question(
                    id=str(uuid.uuid4()),
                    quiz_id=quiz_id,
                    position=0,
                    category=RoundCategory.TOP_SONG_MYSTERY,
                    kind=QuestionKind.MULTIPLE_CHOICE,
                    prompt=f"What was {sub.nickname}'s #1 Song of 2026?",
                    subtitle="Pick the right #1 track",
                    options=opts,
                    correct_option_index=correct_idx,
                    reveal_detail=f"{sub.nickname}'s #1 Song: {song}",
                    subject_nickname=sub.nickname,
                )

        if sub.top_artists:
            artist = sub.top_artists[0]
            other_artists = [a for a in artist_pool if _norm(a) != _norm(artist)]
            if other_artists:
                opts, correct_idx = _pick_options(artist, other_artists, rng)
                return Question(
                    id=str(uuid.uuid4()),
                    quiz_id=quiz_id,
                    position=0,
                    category=RoundCategory.TOP_ARTIST,
                    kind=QuestionKind.MULTIPLE_CHOICE,
                    prompt=f"Who was {sub.nickname}'s #1 Artist of 2026?",
                    subtitle="Top Artist Trading Card",
                    options=opts,
                    correct_option_index=correct_idx,
                    reveal_detail=f"{sub.nickname}'s #1 Artist: {artist}",
                    subject_nickname=sub.nickname,
                )

        if sub.top_genres:
            genre = sub.top_genres[0]
            sub_genre_norms = {_norm(g) for g in sub.top_genres}
            other_genres = [g for g in genre_pool if _norm(g) not in sub_genre_norms]
            if other_genres:
                opts, correct_idx = _pick_options(genre, other_genres, rng)
                return Question(
                    id=str(uuid.uuid4()),
                    quiz_id=quiz_id,
                    position=0,
                    category=RoundCategory.SUPERLATIVES_GENRES,
                    kind=QuestionKind.MULTIPLE_CHOICE,
                    prompt=f"Which genre made {sub.nickname}'s 2026 Top 5?",
                    subtitle="Top 5 Genres",
                    options=opts,
                    correct_option_index=correct_idx,
                    reveal_detail=f"{sub.nickname} had {genre} in their Top 5 Genres.",
                    subject_nickname=sub.nickname,
                )

        return None

    def _build_song_rounds(
        self,
        quiz_id: str,
        submissions: list[WrappedSubmission],
        nicknames: list[str],
        tracks: list[TrackRef],
        rng: random.Random,
        song_targets: dict[str, SongTarget],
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
                qid = str(uuid.uuid4())
                song_targets[qid] = SongTarget(
                    query=song,
                    masked_subtitle="Listen closely — track details are masked until reveal.",
                )
                questions.append(
                    Question(
                        id=qid,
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
                    qid = str(uuid.uuid4())
                    song_targets[qid] = SongTarget(
                        query=sub.intro_track,
                        masked_subtitle="Track masked until reveal.",
                    )
                    questions.append(
                        Question(
                            id=qid,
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
            mins_counts = Counter(all_mins)
            lo = max(0, int(min(all_mins) * 0.5))
            hi = max(10000, int(max(all_mins) * 1.4))
            for idx, sub in enumerate(minutes_subs):
                mins = sub.minutes_listened or 0
                if idx % 2 == 0 or mins_counts[mins] != 1:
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
            if idx % 2 == 0 or age_counts[age] != 1:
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
            else:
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
        song_targets: dict[str, SongTarget],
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
                qid = str(uuid.uuid4())
                if sub.audio_twin_gift_song:
                    song_targets[qid] = SongTarget(query=sub.audio_twin_gift_song)
                questions.append(
                    Question(
                        id=qid,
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

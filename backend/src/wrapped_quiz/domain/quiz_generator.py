from __future__ import annotations

import random
import re
import unicodedata
import uuid
from collections import Counter
from dataclasses import dataclass
from typing import Literal

from wrapped_quiz.domain.entities import (
    Question,
    QuestionKind,
    QuestionMix,
    RoundCategory,
    TrackRef,
    WrappedSubmission,
)
from wrapped_quiz.domain.profile_dossier import (
    build_mystery_profile_rounds,
    eligible_profile_nicknames,
    target_boss_round_count,
)

QUESTION_MIX_WEIGHTS: dict[QuestionMix, dict[RoundCategory, float]] = {
    QuestionMix.MUSIC_HEAVY: {
        RoundCategory.TOP_SONG_MYSTERY: 4.5,
        RoundCategory.TOP_ARTIST: 4.0,
        RoundCategory.SUPERLATIVES_GENRES: 1.0,
        RoundCategory.VIBE_CARDS: 1.0,
        RoundCategory.MINUTES_AND_AGE: 0.6,
    },
    QuestionMix.ALL_MUSIC: {
        RoundCategory.TOP_SONG_MYSTERY: 5.5,
        RoundCategory.TOP_ARTIST: 4.5,
        RoundCategory.SUPERLATIVES_GENRES: 0.35,
        RoundCategory.VIBE_CARDS: 0.35,
        RoundCategory.MINUTES_AND_AGE: 0.2,
    },
    QuestionMix.BALANCED: {
        RoundCategory.TOP_SONG_MYSTERY: 1.0,
        RoundCategory.TOP_ARTIST: 1.0,
        RoundCategory.MINUTES_AND_AGE: 1.0,
        RoundCategory.VIBE_CARDS: 1.0,
        RoundCategory.SUPERLATIVES_GENRES: 1.0,
    },
}

MUSIC_CATEGORIES: tuple[RoundCategory, ...] = (
    RoundCategory.TOP_SONG_MYSTERY,
    RoundCategory.TOP_ARTIST,
)


@dataclass(frozen=True)
class SongTarget:
    query: str
    masked_subtitle: str | None = None
    kind: Literal["song", "artist", "album"] = "song"
    masked_prompt: str | None = None
    is_background: bool = False


_PAIR_SEP_RE = re.compile(r"\s+[-–—]\s+|\s+by\s+", re.IGNORECASE)
_ALBUM_EDITION_KEYWORDS = (
    r"deluxe|remaster(?:ed)?|anniversary|edition|expanded|bonus|complete|special|"
    r"version|explicit|clean|super|platinum|tour|standard|collector'?s?|reissue"
)
_ALBUM_PAREN_EDITION_RE = re.compile(
    rf"\s*[\(\[]\s*[^)\]]*\b(?:{_ALBUM_EDITION_KEYWORDS})\b[^)\]]*[\)\]]",
    re.IGNORECASE,
)
_ALBUM_DASH_EDITION_RE = re.compile(
    rf"\s*[-–—:]\s*[^-–—:]*\b(?:{_ALBUM_EDITION_KEYWORDS})\b.*$",
    re.IGNORECASE,
)


def parse_album_input(raw_album: str) -> tuple[str, str | None]:
    text = raw_album.strip()
    if not text:
        return "", None
    parts = _PAIR_SEP_RE.split(text, maxsplit=1)
    if len(parts) == 2 and parts[0].strip() and parts[1].strip():
        return parts[0].strip(), parts[1].strip()
    return text, None


def _strip_album_edition(text: str) -> str:
    stripped = _ALBUM_PAREN_EDITION_RE.sub("", text)
    stripped = _ALBUM_DASH_EDITION_RE.sub("", stripped)
    return stripped.strip()


def album_match_rank(needle_raw: str, candidate_album: str | None) -> int | None:
    if not needle_raw or not candidate_album:
        return None
    needle_norm = _norm(needle_raw)
    cand_norm = _norm(candidate_album)
    if not needle_norm or not cand_norm:
        return None
    if cand_norm == needle_norm:
        return 0
    needle_exact_no_the = _strip_leading_the(needle_norm)
    cand_exact_no_the = _strip_leading_the(cand_norm)
    if needle_exact_no_the and cand_exact_no_the == needle_exact_no_the:
        return 0
    needle_base = _norm(_strip_album_edition(needle_raw)) or needle_norm
    cand_base = _norm(_strip_album_edition(candidate_album)) or cand_norm
    needle_no_the = _strip_leading_the(needle_base)
    cand_no_the = _strip_leading_the(cand_base)
    if cand_base == needle_base or (needle_no_the and cand_no_the == needle_no_the):
        return 1 if cand_norm == cand_base else 2
    if len(needle_no_the) >= 4 and _has_phrase(needle_no_the, cand_norm):
        return 3
    if len(cand_no_the) >= 4 and _has_phrase(cand_no_the, needle_norm):
        return 3
    return None


def _album_matches(needle_raw: str, candidate_album: str | None) -> bool:
    return album_match_rank(needle_raw, candidate_album) is not None


def _norm(text: str) -> str:
    folded = "".join(
        ch for ch in unicodedata.normalize("NFKD", text) if not unicodedata.combining(ch)
    )
    return re.sub(r"[^a-z0-9]+", " ", folded.lower()).strip()


def _strip_leading_the(text: str) -> str:
    return text[4:] if text.startswith("the ") else text


def song_key(raw_song: str) -> str:
    title, artist = parse_album_input(raw_song)
    if artist:
        return f"{_norm(title)} {_norm(artist)}".strip()
    return _norm(raw_song)


def album_key(raw_album: str) -> str:
    title, _ = parse_album_input(raw_album)
    base = _strip_album_edition(title) or title
    return _norm(base) or _norm(raw_album)


_FEAT_TITLE_RE = re.compile(
    r"(?:[\(\[\-]\s*(?:feat\.?|ft\.?|featuring|with)\b|\b(?:feat\.|ft\.)\s)",
    re.IGNORECASE,
)


def _artist_segment_matches(seg: str, needle: str, needle_no_the: str, needle_compact: str) -> bool:
    if seg == needle or _strip_leading_the(seg) == needle_no_the:
        return True
    return len(needle_compact) >= 2 and seg.replace(" ", "") == needle_compact


def _artist_matches(needle_raw: str, candidate_artist: str) -> bool:
    needle = _norm(needle_raw)
    if not needle or not candidate_artist:
        return False
    cand_full = _norm(candidate_artist)
    if not cand_full:
        return False
    if cand_full == needle:
        return True

    needle_parts = [_norm(p) for p in needle_raw.split(",") if _norm(p)]
    cand_parts = [_norm(p) for p in candidate_artist.split(",") if _norm(p)]
    span = max(1, len(needle_parts))

    needle_no_the = _strip_leading_the(needle)
    needle_compact = needle.replace(" ", "")

    for i in range(len(cand_parts) - span + 1):
        seg = " ".join(cand_parts[i : i + span])
        if _artist_segment_matches(seg, needle, needle_no_the, needle_compact):
            return True
    return False


def _artist_lead_rank(needle_raw: str, track: TrackRef) -> int | None:
    """Return 0 for solo lead, 1 for lead with collaborator/feature, None if not lead artist."""
    needle = _norm(needle_raw)
    if not needle or not track.artist:
        return None
    needle_parts = [_norm(p) for p in needle_raw.split(",") if _norm(p)]
    cand_parts = [_norm(p) for p in track.artist.split(",") if _norm(p)]
    span = max(1, len(needle_parts))
    if len(cand_parts) < span:
        return None

    lead = " ".join(cand_parts[:span])
    needle_no_the = _strip_leading_the(needle)
    needle_compact = needle.replace(" ", "")
    if not _artist_segment_matches(lead, needle, needle_no_the, needle_compact):
        return None

    is_solo = len(cand_parts) == span and not _FEAT_TITLE_RE.search(track.name or "")
    return 0 if is_solo else 1


def _match_artist_track(
    artist_name: str | None,
    tracks: list[TrackRef],
    *,
    exclude_uris: set[str] | None = None,
    mystery_uris: set[str] | None = None,
    allow_excluded_fallback: bool = False,
) -> TrackRef | None:
    if not artist_name or not tracks:
        return None
    ranked = [
        (rank, idx, t)
        for idx, t in enumerate(tracks)
        if (rank := _artist_lead_rank(artist_name, t)) is not None
    ]
    if not ranked:
        return None
    ranked.sort(key=lambda item: (item[0], item[1]))
    matching = [t for _, _, t in ranked]
    excluded = exclude_uris or set()
    for t in matching:
        if t.uri not in excluded:
            return t
    if not allow_excluded_fallback:
        return None
    mystery = mystery_uris or set()
    for t in matching:
        if t.uri not in mystery:
            return t
    return matching[0]


match_artist_track = _match_artist_track


def _match_album_track(
    raw_album: str | None,
    tracks: list[TrackRef],
    *,
    exclude_uris: set[str] | None = None,
    mystery_uris: set[str] | None = None,
    allow_excluded_fallback: bool = False,
) -> TrackRef | None:
    if not raw_album or not tracks:
        return None
    album_title, artist_hint = parse_album_input(raw_album)
    if not album_title:
        return None
    ranked: list[tuple[int, TrackRef]] = []
    for t in tracks:
        rank = album_match_rank(album_title, t.album_name)
        if rank is not None and (not artist_hint or _artist_matches(artist_hint, t.artist)):
            ranked.append((rank, t))
    if not ranked:
        return None
    ranked.sort(key=lambda item: item[0])
    matching = [t for _, t in ranked]
    mystery = mystery_uris or set()
    blocked = (exclude_uris or set()) | mystery
    for t in matching:
        if t.uri not in blocked:
            return t
    if not allow_excluded_fallback:
        return None
    for t in matching:
        if t.uri not in mystery:
            return t
    return matching[0]


match_album_track = _match_album_track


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


def apply_matched_track(question: Question, target: SongTarget, track: TrackRef) -> None:
    """Attach a matched Spotify track and apply spoiler-shield masking."""
    question.track = track
    question.spoiler_shield = True
    if target.masked_prompt is not None:
        question.prompt = target.masked_prompt
    if target.masked_subtitle is not None:
        question.subtitle = target.masked_subtitle


def _is_background_eligible(question: Question) -> bool:
    if question.category in (
        RoundCategory.TOP_SONG_MYSTERY,
        RoundCategory.TOP_ARTIST,
        RoundCategory.MYSTERY_PROFILE,
    ):
        return False
    return "MOST Wrapped Top 5" not in question.prompt


def _names_subject(question: Question) -> bool:
    return bool(
        question.subject_nickname
        and question.subject_nickname.lower() in question.prompt.lower()
    )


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
    """Generates Wrapped 2026 quiz questions across the 5 round categories."""

    def generate(
        self,
        quiz_id: str,
        submissions: list[WrappedSubmission],
        max_questions: int = 15,
        seed: int | None = None,
        playlist_tracks: list[TrackRef] | None = None,
        question_mix: QuestionMix = QuestionMix.ALL_MUSIC,
    ) -> list[Question]:
        ordered, _ = self.generate_with_song_targets(
            quiz_id=quiz_id,
            submissions=submissions,
            max_questions=max_questions,
            seed=seed,
            playlist_tracks=playlist_tracks,
            question_mix=question_mix,
        )
        return ordered

    def generate_with_song_targets(
        self,
        quiz_id: str,
        submissions: list[WrappedSubmission],
        max_questions: int = 15,
        seed: int | None = None,
        playlist_tracks: list[TrackRef] | None = None,
        question_mix: QuestionMix = QuestionMix.ALL_MUSIC,
    ) -> tuple[list[Question], dict[str, SongTarget]]:
        if len(submissions) < 2:
            raise ValueError("Need at least 2 contestant submissions to generate a quiz.")

        mix = QuestionMix(question_mix)
        weights = QUESTION_MIX_WEIGHTS[mix]
        rng = random.Random(seed)
        tracks = playlist_tracks or []
        nicknames = [s.nickname for s in submissions]
        song_targets: dict[str, SongTarget] = {}
        priority_tiers: dict[str, int] = {}

        buckets: dict[RoundCategory, list[Question]] = {
            RoundCategory.TOP_SONG_MYSTERY: self._build_song_rounds(
                quiz_id,
                submissions,
                nicknames,
                tracks,
                rng,
                song_targets,
                priority_tiers,
            ),
            RoundCategory.TOP_ARTIST: self._build_artist_rounds(
                quiz_id, submissions, nicknames, rng, song_targets, priority_tiers
            ),
            RoundCategory.MINUTES_AND_AGE: self._build_minutes_and_age_rounds(
                quiz_id, submissions, nicknames, rng
            ),
            RoundCategory.VIBE_CARDS: self._build_vibe_rounds(
                quiz_id, submissions, nicknames, rng
            ),
            RoundCategory.SUPERLATIVES_GENRES: []
            if mix == QuestionMix.ALL_MUSIC
            else self._build_superlative_rounds(quiz_id, submissions, nicknames, rng),
        }

        for cat in (
            RoundCategory.MINUTES_AND_AGE,
            RoundCategory.VIBE_CARDS,
            RoundCategory.SUPERLATIVES_GENRES,
        ):
            rng.shuffle(buckets[cat])

        self._add_fallback_candidates(
            quiz_id,
            submissions,
            nicknames,
            tracks,
            buckets,
            rng,
            song_targets,
            allow_superlatives=mix != QuestionMix.ALL_MUSIC,
        )

        order = (
            [
                RoundCategory.TOP_SONG_MYSTERY,
                RoundCategory.TOP_ARTIST,
                RoundCategory.VIBE_CARDS,
                RoundCategory.MINUTES_AND_AGE,
            ]
            if mix == QuestionMix.ALL_MUSIC
            else [
                RoundCategory.TOP_SONG_MYSTERY,
                RoundCategory.TOP_ARTIST,
                RoundCategory.SUPERLATIVES_GENRES,
                RoundCategory.VIBE_CARDS,
                RoundCategory.MINUTES_AND_AGE,
            ]
        )
        selected: list[Question] = []
        cat_counts: Counter[RoundCategory] = Counter()
        member_counts: Counter[str] = Counter()
        member_music_cats: dict[str, set[RoundCategory]] = {}

        def _content_key(target: SongTarget | None) -> tuple[str, str] | None:
            if target is None or not target.query:
                return None
            if target.kind == "song":
                key = song_key(target.query)
            elif target.kind == "album":
                key = album_key(target.query)
            else:
                key = _norm(target.query)
            return (target.kind, key) if key else None

        def _record_chosen(q: Question) -> None:
            # Never duplicate the same track, album, or artist across two regular rounds.
            ckey = _content_key(song_targets.get(q.id))
            if ckey is None:
                return
            for cat in MUSIC_CATEGORIES:
                buckets[cat] = [
                    cand
                    for cand in buckets[cat]
                    if _content_key(song_targets.get(cand.id)) != ckey
                ]

        def _best_index_for_nick(
            bucket: list[Question], nick: str, *, max_tier: int | None = None
        ) -> int | None:
            idxs = [
                i
                for i, q in enumerate(bucket)
                if q.subject_nickname == nick
                and (max_tier is None or priority_tiers.get(q.id, 4) <= max_tier)
            ]
            if not idxs:
                return None
            return min(idxs, key=lambda i: priority_tiers.get(bucket[i].id, 4))

        def _pick_from_bucket(cat: RoundCategory, pick_idx: int) -> None:
            chosen = buckets[cat].pop(pick_idx)
            selected.append(chosen)
            _record_chosen(chosen)
            cat_counts[cat] += 1
            if chosen.subject_nickname:
                member_counts[chosen.subject_nickname] += 1
                if cat in MUSIC_CATEGORIES:
                    member_music_cats.setdefault(chosen.subject_nickname, set()).add(cat)

        eligible_boss_nicks = eligible_profile_nicknames(submissions)
        boss_budget = min(target_boss_round_count(max_questions), len(eligible_boss_nicks))
        regular_limit = max(1, max_questions - boss_budget)

        # Pass 1: feature every member once (cover non-boss-eligible members first)
        uncovered = list(dict.fromkeys(nicknames))
        rng.shuffle(uncovered)
        uncovered.sort(key=lambda nick: 1 if nick in eligible_boss_nicks else 0)
        for nick in uncovered:
            if len(selected) >= regular_limit:
                break
            eligible_cats = [
                cat for cat in order if any(q.subject_nickname == nick for q in buckets[cat])
            ]
            if not eligible_cats:
                continue
            if mix == QuestionMix.ALL_MUSIC:
                eligible_music = [c for c in MUSIC_CATEGORIES if c in eligible_cats]
                if eligible_music:
                    best_cat = min(
                        eligible_music,
                        key=lambda c: (
                            min(
                                priority_tiers.get(q.id, 4)
                                for q in buckets[c]
                                if q.subject_nickname == nick
                            ),
                            (cat_counts[c] + 0.5) / weights[c],
                            -weights[c],
                            rng.random(),
                        ),
                    )
                else:
                    best_cat = min(
                        eligible_cats,
                        key=lambda c: (
                            (cat_counts[c] + 0.5) / weights[c],
                            -weights[c],
                            rng.random(),
                        ),
                    )
            else:
                best_cat = min(
                    eligible_cats,
                    key=lambda c: ((cat_counts[c] + 0.5) / weights[c], -weights[c], rng.random()),
                )
            pick_idx = _best_index_for_nick(buckets[best_cat], nick)
            if pick_idx is not None:
                _pick_from_bucket(best_cat, pick_idx)

        # Pass 2: give every member a complementary #1 Song / #1 Artist (or music fallback)
        # before filling extra tiers or giving anyone a 3rd question.
        if (
            mix in (QuestionMix.ALL_MUSIC, QuestionMix.MUSIC_HEAVY)
            and len(selected) < regular_limit
        ):
            non_music_cats = [c for c in order if c not in MUSIC_CATEGORIES]
            reserved_non_music = (
                sum(1 for c in non_music_cats if buckets[c] and cat_counts[c] == 0)
                if mix == QuestionMix.MUSIC_HEAVY
                else 0
            )
            pass2_limit = max(len(selected), regular_limit - reserved_non_music)

            second_pass_order = list(uncovered)
            rng.shuffle(second_pass_order)
            second_pass_order.sort(key=lambda nick: 1 if nick in eligible_boss_nicks else 0)

            # Pass 2a: tier-0 (#1 Song / #1 Artist) complementary question first
            for nick in second_pass_order:
                if len(selected) >= pass2_limit:
                    break
                if member_counts[nick] != 1:
                    continue
                have_music = member_music_cats.get(nick, set())
                cat_pref = [c for c in MUSIC_CATEGORIES if c not in have_music] + [
                    c for c in MUSIC_CATEGORIES if c in have_music
                ]
                for cat in cat_pref:
                    pick_idx = _best_index_for_nick(buckets[cat], nick, max_tier=0)
                    if pick_idx is not None:
                        _pick_from_bucket(cat, pick_idx)
                        break

            # Pass 2b: fallback 2nd music question (#1 Album / #2-#5 / Intro) for remaining x1
            for nick in second_pass_order:
                if len(selected) >= pass2_limit:
                    break
                if member_counts[nick] != 1:
                    continue
                have_music = member_music_cats.get(nick, set())
                candidates: list[tuple[int, int, float, RoundCategory, int]] = []
                for cat in MUSIC_CATEGORIES:
                    pick_idx = _best_index_for_nick(buckets[cat], nick)
                    if pick_idx is None:
                        continue
                    is_same_cat = 1 if cat in have_music else 0
                    tier = priority_tiers.get(buckets[cat][pick_idx].id, 4)
                    candidates.append(
                        (is_same_cat, tier, (cat_counts[cat] + 0.5) / weights[cat], cat, pick_idx)
                    )
                if candidates:
                    _, _, _, best_cat, pick_idx = min(candidates, key=lambda item: item[:3])
                    _pick_from_bucket(best_cat, pick_idx)

        def _fill_regular_slots(limit: int) -> None:
            while len(selected) < limit and any(buckets[cat] for cat in order):
                non_empty = [cat for cat in order if buckets[cat]]
                if mix == QuestionMix.ALL_MUSIC:
                    music_non_empty = [c for c in MUSIC_CATEGORIES if buckets[c]]
                    if music_non_empty:
                        best_tier = min(
                            min(priority_tiers.get(q.id, 4) for q in buckets[c])
                            for c in music_non_empty
                        )
                        tier_cats = [
                            c
                            for c in music_non_empty
                            if min(priority_tiers.get(q.id, 4) for q in buckets[c]) == best_tier
                        ]
                        best_cat = min(
                            tier_cats,
                            key=lambda c: (
                                (cat_counts[c] + 0.5) / weights[c],
                                -weights[c],
                                order.index(c),
                            ),
                        )
                    else:
                        non_min = [c for c in non_empty if c != RoundCategory.MINUTES_AND_AGE]
                        pool = non_min or non_empty
                        best_cat = min(
                            pool,
                            key=lambda c: (
                                (cat_counts[c] + 0.5) / weights[c],
                                -weights[c],
                                order.index(c),
                            ),
                        )
                else:
                    candidate_cats = non_empty
                    if mix == QuestionMix.MUSIC_HEAVY:
                        has_priority_music = any(
                            priority_tiers.get(q.id, 4) <= 1
                            for c in MUSIC_CATEGORIES
                            for q in buckets[c]
                        )
                        if (
                            has_priority_music
                            and RoundCategory.MINUTES_AND_AGE in candidate_cats
                            and len(candidate_cats) > 1
                            and (
                                cat_counts[RoundCategory.MINUTES_AND_AGE] >= 1
                                or limit >= 2 * len(uncovered)
                            )
                        ):
                            candidate_cats = [
                                c for c in candidate_cats if c != RoundCategory.MINUTES_AND_AGE
                            ]
                    best_cat = min(
                        candidate_cats,
                        key=lambda c: (
                            (cat_counts[c] + 0.5) / weights[c],
                            -weights[c],
                            order.index(c),
                        ),
                    )
                    if best_cat in MUSIC_CATEGORIES:
                        other = (
                            RoundCategory.TOP_ARTIST
                            if best_cat == RoundCategory.TOP_SONG_MYSTERY
                            else RoundCategory.TOP_SONG_MYSTERY
                        )
                        if buckets[other]:
                            best_t = min(priority_tiers.get(q.id, 4) for q in buckets[best_cat])
                            other_t = min(priority_tiers.get(q.id, 4) for q in buckets[other])
                            if other_t < best_t:
                                best_cat = other
                bucket = buckets[best_cat]
                pick_idx = min(
                    range(len(bucket)),
                    key=lambda i: (
                        priority_tiers.get(bucket[i].id, 4),
                        -1
                        if bucket[i].subject_nickname is None
                        else member_counts[bucket[i].subject_nickname],
                    ),
                )
                _pick_from_bucket(best_cat, pick_idx)

        # Pass 3: fill remaining regular slots by priority tier & weighted deficit
        _fill_regular_slots(regular_limit)

        regular_targets = {
            qid: target for qid, target in song_targets.items() if qid in {q.id for q in selected}
        }
        boss_questions, boss_targets = build_mystery_profile_rounds(
            quiz_id=quiz_id,
            submissions=submissions,
            nicknames=nicknames,
            regular_questions=selected,
            regular_song_targets=regular_targets,
            max_rounds=boss_budget,
            tracks=tracks,
            rng=rng,
            match_track_fn=_match_track,
            match_artist_fn=_match_artist_track,
            song_target_cls=SongTarget,
        )

        # If anti-spoiler filtering produced fewer boss rounds than reserved, top up regular rounds
        if len(selected) + len(boss_questions) < max_questions:
            _fill_regular_slots(max_questions - len(boss_questions))

        ordered = self._interleave(selected, rng) + boss_questions
        song_targets.update(boss_targets)
        selected_ids: set[str] = set()
        for pos, q in enumerate(ordered):
            q.position = pos
            selected_ids.add(q.id)
        selected_targets = {
            qid: target for qid, target in song_targets.items() if qid in selected_ids
        }

        self._attach_background_targets(ordered, submissions, selected_targets, rng)

        if tracks:
            used_uris = {q.track.uri for q in ordered if q.track is not None}
            mystery_uris = {
                q.track.uri
                for q in ordered
                if q.track is not None
                and q.category in (RoundCategory.TOP_SONG_MYSTERY, RoundCategory.MYSTERY_PROFILE)
            }
            for q in ordered:
                if q.track is not None:
                    continue
                target = selected_targets.get(q.id)
                if target is not None and not target.is_background and target.kind == "album":
                    matched = _match_album_track(
                        target.query,
                        tracks,
                        exclude_uris=used_uris,
                        mystery_uris=mystery_uris,
                    )
                    if matched is not None:
                        apply_matched_track(q, target, matched)
                        used_uris.add(matched.uri)
            for q in ordered:
                if q.track is not None:
                    continue
                target = selected_targets.get(q.id)
                if target is not None and not target.is_background and target.kind == "artist":
                    matched = _match_artist_track(
                        target.query,
                        tracks,
                        exclude_uris=used_uris,
                        mystery_uris=mystery_uris,
                    )
                    if matched is not None:
                        apply_matched_track(q, target, matched)
                        used_uris.add(matched.uri)
                        if q.category == RoundCategory.MYSTERY_PROFILE:
                            mystery_uris.add(matched.uri)
            for q in ordered:
                if q.track is not None:
                    continue
                target = selected_targets.get(q.id)
                if target is None or not target.is_background:
                    continue
                blocked_uris = used_uris | mystery_uris
                matched: TrackRef | None = None
                if target.kind == "song":
                    avail = [t for t in tracks if t.uri not in blocked_uris]
                    matched = _match_track(target.query, avail)
                elif target.kind == "artist":
                    matched = _match_artist_track(
                        target.query,
                        tracks,
                        exclude_uris=blocked_uris,
                        mystery_uris=mystery_uris,
                        allow_excluded_fallback=False,
                    )
                if matched is not None:
                    apply_matched_track(q, target, matched)
                    used_uris.add(matched.uri)

        return ordered, selected_targets

    def _attach_background_targets(
        self,
        ordered: list[Question],
        submissions: list[WrappedSubmission],
        selected_targets: dict[str, SongTarget],
        rng: random.Random,
    ) -> None:
        blocked_songs: set[str] = set()
        blocked_artists: set[str] = set()
        for target in selected_targets.values():
            norm_q = _norm(target.query)
            if not norm_q:
                continue
            if target.kind == "song":
                blocked_songs.add(norm_q)
                title, artist_hint = parse_album_input(target.query)
                if _norm(title):
                    blocked_songs.add(_norm(title))
                if artist_hint and _norm(artist_hint):
                    blocked_artists.add(_norm(artist_hint))
            elif target.kind == "artist":
                blocked_artists.add(norm_q)
            elif target.kind == "album":
                _, artist_hint = parse_album_input(target.query)
                if artist_hint and _norm(artist_hint):
                    blocked_artists.add(_norm(artist_hint))

        sub_by_nick = {s.nickname: s for s in submissions}
        used_bg_songs: set[str] = set()
        used_bg_artists: set[str] = set()

        def _song_allowed(song: str) -> bool:
            key = _norm(song)
            if not key or key in blocked_songs or key in used_bg_songs:
                return False
            title, artist_hint = parse_album_input(song)
            if _norm(title) in blocked_songs:
                return False
            return not (artist_hint and _norm(artist_hint) in blocked_artists)

        def _artist_allowed(artist: str) -> bool:
            key = _norm(artist)
            return bool(key and key not in blocked_artists and key not in used_bg_artists)

        def _pick_from_pool(
            pool_subs: list[WrappedSubmission], *, include_top1_artist: bool = False
        ) -> SongTarget | None:
            song_cands = [
                song
                for s in pool_subs
                for song in s.top_songs[1:]
                if _song_allowed(song)
            ]
            if song_cands:
                chosen = rng.choice(song_cands)
                used_bg_songs.add(_norm(chosen))
                _, artist_hint = parse_album_input(chosen)
                if artist_hint and _norm(artist_hint):
                    used_bg_artists.add(_norm(artist_hint))
                return SongTarget(query=chosen, kind="song", is_background=True)

            artist_cands = [
                artist
                for s in pool_subs
                for artist in (s.top_artists[1:] if not include_top1_artist else s.top_artists)
                if _artist_allowed(artist)
            ]
            if artist_cands:
                chosen = rng.choice(artist_cands)
                used_bg_artists.add(_norm(chosen))
                return SongTarget(query=chosen, kind="artist", is_background=True)
            return None

        for q in ordered:
            if q.id in selected_targets or q.track is not None or not _is_background_eligible(q):
                continue

            bg_target: SongTarget | None = None
            if _names_subject(q) and q.subject_nickname in sub_by_nick:
                sub = sub_by_nick[q.subject_nickname]
                # Personal soundtrack: subject's unused #2-#5 songs/artists, then #1 artist.
                bg_target = _pick_from_pool([sub], include_top1_artist=False)
                if bg_target is None:
                    bg_target = _pick_from_pool([sub], include_top1_artist=True)
                if bg_target is None:
                    bg_target = _pick_from_pool(submissions, include_top1_artist=False)
            elif q.subject_nickname is not None:
                # Hidden-subject round: never use the hidden subject's own tracks.
                others = [s for s in submissions if s.nickname != q.subject_nickname]
                bg_target = _pick_from_pool(others, include_top1_artist=False)
            else:
                bg_target = _pick_from_pool(submissions, include_top1_artist=False)

            if bg_target is not None:
                selected_targets[q.id] = bg_target

    def _interleave(self, questions: list[Question], rng: random.Random) -> list[Question]:
        pool = list(questions)
        rng.shuffle(pool)
        ordered: list[Question] = []
        while pool:
            remaining = Counter(q.category for q in pool)
            if not ordered:
                pick_idx = max(range(len(pool)), key=lambda i: remaining[pool[i].category])
                ordered.append(pool.pop(pick_idx))
                continue
            prev = ordered[-1]
            candidates = [
                i
                for i, q in enumerate(pool)
                if q.category != prev.category
                and (
                    q.subject_nickname is None
                    or q.subject_nickname != prev.subject_nickname
                )
            ]
            if not candidates:
                candidates = [
                    i
                    for i, q in enumerate(pool)
                    if q.subject_nickname is None
                    or q.subject_nickname != prev.subject_nickname
                ]
            if not candidates:
                candidates = [i for i, q in enumerate(pool) if q.category != prev.category]
            if not candidates:
                candidates = [0]
            pick_idx = max(candidates, key=lambda i: remaining[pool[i].category])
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
        *,
        allow_superlatives: bool = True,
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
            _norm(parse_album_input(s.top_album)[0])
            for s in submissions
            if s.top_album and _norm(parse_album_input(s.top_album)[0])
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
                allow_superlatives=allow_superlatives,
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
        allow_superlatives: bool = True,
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
                qid = str(uuid.uuid4())
                song_targets[qid] = SongTarget(
                    query=artist,
                    kind="artist",
                    masked_prompt=(
                        "Whose Top 5 Artists of 2026 included the artist playing now?"
                    ),
                    masked_subtitle="Artist & track masked until reveal.",
                )
                return Question(
                    id=qid,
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

        if sub.top_album:
            album_key = _norm(parse_album_input(sub.top_album)[0])
            if album_key and album_counts[album_key] == 1:
                return self._build_top_album_question(
                    quiz_id, sub, nicknames, rng, song_targets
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

        if allow_superlatives:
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
            return self._build_gift_song_question(
                quiz_id, sub, nicknames, tracks, rng, song_targets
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

        if sub.genres_count is not None:
            val = sub.genres_count
            return Question(
                id=str(uuid.uuid4()),
                quiz_id=quiz_id,
                position=0,
                category=RoundCategory.MINUTES_AND_AGE,
                kind=QuestionKind.NUMERIC_GUESS,
                prompt=f"How many different genres did {sub.nickname} listen to in 2026?",
                subtitle="Closest guess wins big points",
                correct_numeric_value=float(val),
                numeric_unit="genres",
                numeric_min=0.0,
                numeric_max=float(max(50, int(val * 1.6))),
                reveal_detail=f"{sub.nickname} explored {val:,} different genres in 2026.",
                subject_nickname=sub.nickname,
            )

        if sub.songs_count is not None:
            val = sub.songs_count
            return Question(
                id=str(uuid.uuid4()),
                quiz_id=quiz_id,
                position=0,
                category=RoundCategory.MINUTES_AND_AGE,
                kind=QuestionKind.NUMERIC_GUESS,
                prompt=f"How many different songs did {sub.nickname} listen to in 2026?",
                subtitle="Closest guess wins big points",
                correct_numeric_value=float(val),
                numeric_unit="songs",
                numeric_min=0.0,
                numeric_max=float(max(500, int(val * 1.6))),
                reveal_detail=f"{sub.nickname} played {val:,} different songs in 2026.",
                subject_nickname=sub.nickname,
            )

        if sub.artists_count is not None:
            val = sub.artists_count
            return Question(
                id=str(uuid.uuid4()),
                quiz_id=quiz_id,
                position=0,
                category=RoundCategory.MINUTES_AND_AGE,
                kind=QuestionKind.NUMERIC_GUESS,
                prompt=f"How many different artists did {sub.nickname} listen to in 2026?",
                subtitle="Closest guess wins big points",
                correct_numeric_value=float(val),
                numeric_unit="artists",
                numeric_min=0.0,
                numeric_max=float(max(200, int(val * 1.6))),
                reveal_detail=f"{sub.nickname} listened to {val:,} different artists in 2026.",
                subject_nickname=sub.nickname,
            )

        if sub.top_artist_global_fan_rank is not None:
            rank = sub.top_artist_global_fan_rank
            artist = sub.top_artists[0] if sub.top_artists else "their #1 artist"
            return Question(
                id=str(uuid.uuid4()),
                quiz_id=quiz_id,
                position=0,
                category=RoundCategory.MINUTES_AND_AGE,
                kind=QuestionKind.NUMERIC_GUESS,
                prompt=f"What was {sub.nickname}'s Global Fan # for their #1 artist?",
                subtitle="Top Artist Trading Card",
                correct_numeric_value=float(rank),
                numeric_unit="rank",
                numeric_min=1.0,
                numeric_max=float(max(1000, int(rank * 1.6))),
                reveal_detail=f"{sub.nickname} was Global Fan #{rank:,} for {artist}.",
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

        if allow_superlatives and sub.top_genres:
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

    def _build_gift_song_question(
        self,
        quiz_id: str,
        sub: WrappedSubmission,
        nicknames: list[str],
        tracks: list[TrackRef],
        rng: random.Random,
        song_targets: dict[str, SongTarget],
    ) -> Question:
        gift_song = (sub.audio_twin_gift_song or "").strip()
        opts, correct_idx = _pick_options(sub.nickname, nicknames, rng)
        qid = str(uuid.uuid4())
        target = SongTarget(
            query=gift_song,
            kind="song",
            masked_prompt="Whose 2026 Audio Twin gifted them this mystery track?",
            masked_subtitle="Track masked until reveal.",
        )
        song_targets[qid] = target
        q = Question(
            id=qid,
            quiz_id=quiz_id,
            position=0,
            category=RoundCategory.TOP_SONG_MYSTERY,
            kind=QuestionKind.MULTIPLE_CHOICE,
            prompt=f'Whose 2026 Audio Twin gifted them "{gift_song}"?',
            subtitle="Wrapped 2026 Audio Twin",
            options=opts,
            correct_option_index=correct_idx,
            reveal_detail=f"{sub.nickname}'s Audio Twin gift: {gift_song}",
            subject_nickname=sub.nickname,
        )
        matched = _match_track(gift_song, tracks)
        if matched is not None:
            apply_matched_track(q, target, matched)
        return q

    def _build_shared_rounds(
        self,
        quiz_id: str,
        submissions: list[WrappedSubmission],
        nicknames: list[str],
        tracks: list[TrackRef],
        rng: random.Random,
        song_targets: dict[str, SongTarget],
        priority_tiers: dict[str, int],
        *,
        kind: Literal["song", "artist", "album"],
        tier: int = 1,
    ) -> list[Question]:
        items_by_key: dict[str, list[tuple[str, int, str]]] = {}
        seen_nick_by_key: dict[str, set[str]] = {}
        for sub in submissions:
            if kind == "song":
                raw_list = sub.top_songs
            elif kind == "artist":
                raw_list = sub.top_artists
            else:
                raw_list = [sub.top_album] if sub.top_album and sub.top_album.strip() else []
            seen_for_sub: set[str] = set()
            for rank, raw in enumerate(raw_list, start=1):
                if kind == "song":
                    key = song_key(raw)
                elif kind == "album":
                    key = album_key(raw)
                else:
                    key = _norm(raw)
                if not key or key in seen_for_sub:
                    continue
                seen_for_sub.add(key)
                nicks_for_key = seen_nick_by_key.setdefault(key, set())
                if sub.nickname in nicks_for_key:
                    continue
                nicks_for_key.add(sub.nickname)
                items_by_key.setdefault(key, []).append((sub.nickname, rank, raw.strip()))

        unique_nicks = list(dict.fromkeys(nicknames))
        if kind == "song":
            category = RoundCategory.TOP_SONG_MYSTERY
            pair_masked_prompt = (
                "Which TWO teammates both had this track in their 2026 Top 5?"
            )
            masked_subtitle = "Track masked until reveal."
            pair_unmatched_subtitle = "Shared Top 5 Song"
            reveal_kind = "track"
        elif kind == "album":
            category = RoundCategory.TOP_ARTIST
            pair_masked_prompt = (
                "Listen closely — which TWO teammates shared this #1 Album of 2026?"
            )
            masked_subtitle = "Album & track masked until reveal."
            pair_unmatched_subtitle = "Shared #1 Album"
            reveal_kind = "#1 Album"
        else:
            category = RoundCategory.TOP_ARTIST
            pair_masked_prompt = (
                "Which TWO teammates both had this artist in their 2026 Top 5?"
            )
            masked_subtitle = "Artist & track masked until reveal."
            pair_unmatched_subtitle = "Shared Top 5 Artist"
            reveal_kind = "artist"

        questions: list[Question] = []
        for entries in items_by_key.values():
            if len(entries) < 2:
                continue
            label = max((e[2] for e in entries), key=lambda s: (" - " in s, len(s)))
            owner_set = {nick for nick, _, _ in entries}

            if len(unique_nicks) < 4 or len(owner_set) >= len(unique_nicks):
                continue

            one_owner = [
                f"{x} & {y}"
                for i, x in enumerate(unique_nicks)
                for y in unique_nicks[i + 1 :]
                if (x in owner_set) != (y in owner_set)
            ]
            no_owner = [
                f"{x} & {y}"
                for i, x in enumerate(unique_nicks)
                for y in unique_nicks[i + 1 :]
                if x not in owner_set and y not in owner_set
            ]
            rng.shuffle(one_owner)
            rng.shuffle(no_owner)
            decoys = (one_owner + no_owner)[:3]
            if not decoys:
                continue

            pair = rng.sample([nick for nick, _, _ in entries], 2)
            correct_pair = f"{pair[0]} & {pair[1]}"
            options = [correct_pair, *decoys]
            rng.shuffle(options)
            correct_idx = options.index(correct_pair)

            if kind == "album":
                album_title, artist_hint = parse_album_input(label)
                display_label = (
                    f"{album_title} — {artist_hint}" if artist_hint else album_title
                )
                prompt = (
                    f'Which TWO teammates shared "{album_title}" by {artist_hint} '
                    "as their #1 Album of 2026?"
                    if artist_hint
                    else f'Which TWO teammates shared "{album_title}" as their #1 Album of 2026?'
                )
                owners_str = ", ".join(sorted(owner_set))
                reveal_detail = f'Shared {reveal_kind} "{display_label}": {owners_str}.'
            else:
                ranks_str = ", ".join(
                    f"{nick} (#{rank})"
                    for nick, rank, _ in sorted(entries, key=lambda e: (e[1], e[0]))
                )
                prompt = f'Which TWO teammates both had "{label}" in their 2026 Top 5?'
                reveal_detail = f'Shared {reveal_kind} "{label}": {ranks_str}.'

            qid = str(uuid.uuid4())
            target = SongTarget(
                query=label,
                kind=kind,
                masked_prompt=pair_masked_prompt,
                masked_subtitle=masked_subtitle,
            )
            song_targets[qid] = target
            priority_tiers[qid] = tier
            q = Question(
                id=qid,
                quiz_id=quiz_id,
                position=0,
                category=category,
                kind=QuestionKind.MULTIPLE_CHOICE,
                prompt=prompt,
                subtitle=pair_unmatched_subtitle,
                options=options,
                correct_option_index=correct_idx,
                reveal_detail=reveal_detail,
            )
            if kind == "song":
                matched = _match_track(label, tracks)
                if matched is not None:
                    apply_matched_track(q, target, matched)
            questions.append(q)

        return questions

    def _build_song_rounds(
        self,
        quiz_id: str,
        submissions: list[WrappedSubmission],
        nicknames: list[str],
        tracks: list[TrackRef],
        rng: random.Random,
        song_targets: dict[str, SongTarget],
        priority_tiers: dict[str, int],
    ) -> list[Question]:
        tier0: list[Question] = []  # #1 Song
        tier1: list[Question] = []  # Shared Top 5 Song pairs
        tier3: list[Question] = []  # Intro Track
        tier4: list[Question] = []  # #2-#5 Songs & Audio Twin Gift Song
        song_counts = Counter(
            song_key(s.top_songs[0])
            for s in submissions
            if s.top_songs and song_key(s.top_songs[0])
        )
        intro_counts = Counter(
            song_key(s.intro_track)
            for s in submissions
            if s.intro_track and song_key(s.intro_track)
        )
        all_song_counts = Counter(
            song_key(song) for s in submissions for song in s.top_songs if song_key(song)
        )
        gift_counts = Counter(
            song_key(s.audio_twin_gift_song)
            for s in submissions
            if s.audio_twin_gift_song and song_key(s.audio_twin_gift_song)
        )

        for sub in submissions:
            has_unique_top1 = bool(
                sub.top_songs
                and song_key(sub.top_songs[0])
                and song_counts[song_key(sub.top_songs[0])] == 1
            )
            if has_unique_top1:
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
                priority_tiers[qid] = 0
                q = Question(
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
                tier0.append(q)

            if (
                sub.intro_track
                and song_key(sub.intro_track)
                and intro_counts[song_key(sub.intro_track)] == 1
            ):
                matched = _match_track(sub.intro_track, tracks)
                opts, correct_idx = _pick_options(sub.nickname, nicknames, rng)
                qid = str(uuid.uuid4())
                song_targets[qid] = SongTarget(
                    query=sub.intro_track,
                    masked_subtitle="Track masked until reveal.",
                )
                priority_tiers[qid] = 3
                tier3.append(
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

            seen_for_sub: set[str] = set()
            if sub.top_songs and song_key(sub.top_songs[0]):
                seen_for_sub.add(song_key(sub.top_songs[0]))
            if sub.intro_track and song_key(sub.intro_track):
                seen_for_sub.add(song_key(sub.intro_track))
            for song in sub.top_songs[1:]:
                key = song_key(song)
                if not key or key in seen_for_sub or all_song_counts[key] != 1:
                    continue
                seen_for_sub.add(key)
                matched = _match_track(song, tracks)
                opts, correct_idx = _pick_options(sub.nickname, nicknames, rng)
                qid = str(uuid.uuid4())
                song_targets[qid] = SongTarget(
                    query=song,
                    masked_subtitle="Track masked until reveal.",
                )
                priority_tiers[qid] = 4
                tier4.append(
                    Question(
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
                )

            if (
                sub.audio_twin_gift_song
                and song_key(sub.audio_twin_gift_song)
                and gift_counts[song_key(sub.audio_twin_gift_song)] == 1
            ):
                gift_q = self._build_gift_song_question(
                    quiz_id, sub, nicknames, tracks, rng, song_targets
                )
                priority_tiers[gift_q.id] = 4
                tier4.append(gift_q)

        tier1.extend(
            self._build_shared_rounds(
                quiz_id,
                submissions,
                nicknames,
                tracks,
                rng,
                song_targets,
                priority_tiers,
                kind="song",
                tier=1,
            )
        )

        rng.shuffle(tier0)
        rng.shuffle(tier1)
        rng.shuffle(tier3)
        rng.shuffle(tier4)
        return tier0 + tier1 + tier3 + tier4

    def _build_top_album_question(
        self,
        quiz_id: str,
        sub: WrappedSubmission,
        nicknames: list[str],
        rng: random.Random,
        song_targets: dict[str, SongTarget],
    ) -> Question:
        raw_album = (sub.top_album or "").strip()
        album_title, artist_hint = parse_album_input(raw_album)
        opts, correct_idx = _pick_options(sub.nickname, nicknames, rng)
        qid = str(uuid.uuid4())
        song_targets[qid] = SongTarget(
            query=raw_album,
            kind="album",
            masked_prompt="Listen closely — this track is from whose #1 Album of 2026?",
            masked_subtitle="Album & track masked until reveal.",
        )
        prompt = (
            f'Whose #1 Album of 2026 was "{album_title}" by {artist_hint}?'
            if artist_hint
            else f'Whose #1 Album of 2026 was "{album_title}"?'
        )
        subtitle = f"Top Album · {artist_hint}" if artist_hint else "Top Album"
        reveal_album = f"{album_title} — {artist_hint}" if artist_hint else album_title
        return Question(
            id=qid,
            quiz_id=quiz_id,
            position=0,
            category=RoundCategory.TOP_ARTIST,
            kind=QuestionKind.MULTIPLE_CHOICE,
            prompt=prompt,
            subtitle=subtitle,
            options=opts,
            correct_option_index=correct_idx,
            reveal_detail=f"{sub.nickname}'s Top Album: {reveal_album}",
            subject_nickname=sub.nickname,
        )

    def _build_artist_rounds(
        self,
        quiz_id: str,
        submissions: list[WrappedSubmission],
        nicknames: list[str],
        rng: random.Random,
        song_targets: dict[str, SongTarget],
        priority_tiers: dict[str, int],
    ) -> list[Question]:
        tier0: list[Question] = []  # #1 Artist
        tier1: list[Question] = []  # Shared #1 Album pairs
        tier2: list[Question] = []  # Shared Top 5 Artist pairs
        tier3: list[Question] = []  # Solo #1 Album
        tier4: list[Question] = []  # #2-#5 Artists
        artist_counts = Counter(
            _norm(s.top_artists[0])
            for s in submissions
            if s.top_artists and _norm(s.top_artists[0])
        )
        all_artist_counts = Counter(
            _norm(art) for s in submissions for art in s.top_artists if _norm(art)
        )
        album_counts = Counter(
            album_key(s.top_album)
            for s in submissions
            if s.top_album and album_key(s.top_album)
        )
        for sub in submissions:
            if sub.top_album:
                akey = album_key(sub.top_album)
                if akey and album_counts[akey] == 1:
                    album_q = self._build_top_album_question(
                        quiz_id, sub, nicknames, rng, song_targets
                    )
                    priority_tiers[album_q.id] = 3
                    tier3.append(album_q)
            if not sub.top_artists:
                continue
            artist = sub.top_artists[0]
            if _norm(artist) and artist_counts[_norm(artist)] == 1:
                opts, correct_idx = _pick_options(sub.nickname, nicknames, rng)
                card_bits = [f"#1 Artist: {artist}"]
                if sub.listening_power is not None:
                    card_bits.append(f"Listening Power {sub.listening_power}/1000")
                if sub.top_artist_rank_pct is not None:
                    card_bits.append(f"Top {sub.top_artist_rank_pct:g}% globally")
                if sub.top_artist_global_fan_rank is not None:
                    card_bits.append(f"Global Fan #{sub.top_artist_global_fan_rank:,}")
                qid = str(uuid.uuid4())
                song_targets[qid] = SongTarget(
                    query=artist,
                    kind="artist",
                    masked_prompt="Listen closely — whose #1 Artist of 2026 is playing?",
                    masked_subtitle="Artist & track masked until reveal.",
                )
                priority_tiers[qid] = 0
                tier0.append(
                    Question(
                        id=qid,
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

            seen_for_sub = {_norm(artist)} if _norm(artist) else set()
            for alt_artist in sub.top_artists[1:]:
                key = _norm(alt_artist)
                if not key or key in seen_for_sub or all_artist_counts[key] != 1:
                    continue
                seen_for_sub.add(key)
                opts, correct_idx = _pick_options(sub.nickname, nicknames, rng)
                qid = str(uuid.uuid4())
                song_targets[qid] = SongTarget(
                    query=alt_artist,
                    kind="artist",
                    masked_prompt=(
                        "Whose Top 5 Artists of 2026 included the artist playing now?"
                    ),
                    masked_subtitle="Artist & track masked until reveal.",
                )
                priority_tiers[qid] = 4
                tier4.append(
                    Question(
                        id=qid,
                        quiz_id=quiz_id,
                        position=0,
                        category=RoundCategory.TOP_ARTIST,
                        kind=QuestionKind.MULTIPLE_CHOICE,
                        prompt=f'Who had "{alt_artist}" in their Top 5 Artists of 2026?',
                        subtitle="Top 5 Artists",
                        options=opts,
                        correct_option_index=correct_idx,
                        reveal_detail=f"{sub.nickname}'s Top 5 Artist: {alt_artist}",
                        subject_nickname=sub.nickname,
                    )
                )

        tier1.extend(
            self._build_shared_rounds(
                quiz_id,
                submissions,
                nicknames,
                [],
                rng,
                song_targets,
                priority_tiers,
                kind="album",
                tier=1,
            )
        )
        tier2.extend(
            self._build_shared_rounds(
                quiz_id,
                submissions,
                nicknames,
                [],
                rng,
                song_targets,
                priority_tiers,
                kind="artist",
                tier=2,
            )
        )

        rng.shuffle(tier0)
        rng.shuffle(tier1)
        rng.shuffle(tier2)
        rng.shuffle(tier3)
        rng.shuffle(tier4)
        return tier0 + tier1 + tier2 + tier3 + tier4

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
                        prompt=f"What is {sub.nickname}'s Listening Age?",
                        subtitle="Dial in your closest age guess",
                        correct_numeric_value=float(age),
                        numeric_unit="years old",
                        numeric_min=10.0,
                        numeric_max=90.0,
                        reveal_detail=f"{sub.nickname}'s Listening Age is {age}.",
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
                        prompt=f"Whose Listening Age came out as {age}?",
                        subtitle="Wrapped 2026 Listening Age",
                        options=opts,
                        correct_option_index=correct_idx,
                        reveal_detail=f"{sub.nickname} has a Listening Age of {age}.",
                        subject_nickname=sub.nickname,
                    )
                )

        count_specs = (
            ("genres_count", "genres", 50, "explored"),
            ("songs_count", "songs", 500, "played"),
            ("artists_count", "artists", 200, "listened to"),
        )
        for attr, unit, min_hi, verb in count_specs:
            subs_with_val = [s for s in submissions if getattr(s, attr) is not None]
            if not subs_with_val:
                continue
            all_vals = [int(getattr(s, attr)) for s in subs_with_val]
            lo = max(0, int(min(all_vals) * 0.5))
            hi = max(min_hi, int(max(all_vals) * 1.4))
            for sub in subs_with_val:
                val = int(getattr(sub, attr))
                questions.append(
                    Question(
                        id=str(uuid.uuid4()),
                        quiz_id=quiz_id,
                        position=0,
                        category=RoundCategory.MINUTES_AND_AGE,
                        kind=QuestionKind.NUMERIC_GUESS,
                        prompt=f"How many different {unit} did {sub.nickname} listen to in 2026?",
                        subtitle="Closest guess wins big points",
                        correct_numeric_value=float(val),
                        numeric_unit=unit,
                        numeric_min=float(lo),
                        numeric_max=float(hi),
                        reveal_detail=f"{sub.nickname} {verb} {val:,} different {unit} in 2026.",
                        subject_nickname=sub.nickname,
                    )
                )
        return questions

    def _build_vibe_rounds(
        self,
        quiz_id: str,
        submissions: list[WrappedSubmission],
        nicknames: list[str],
        rng: random.Random,
    ) -> list[Question]:
        questions: list[Question] = []

        status_counts = Counter(_norm(s.sound_status) for s in submissions if s.sound_status)
        place_counts = Counter(_norm(s.listening_place) for s in submissions if s.listening_place)
        book_counts = Counter(_norm(s.year_as_book) for s in submissions if s.year_as_book)
        fan_rank_counts = Counter(
            s.top_artist_global_fan_rank
            for s in submissions
            if s.top_artist_global_fan_rank is not None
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

            if (
                sub.top_artist_global_fan_rank is not None
                and fan_rank_counts[sub.top_artist_global_fan_rank] == 1
            ):
                rank = sub.top_artist_global_fan_rank
                artist = sub.top_artists[0] if sub.top_artists else "their #1 artist"
                opts, correct_idx = _pick_options(sub.nickname, nicknames, rng)
                questions.append(
                    Question(
                        id=str(uuid.uuid4()),
                        quiz_id=quiz_id,
                        position=0,
                        category=RoundCategory.VIBE_CARDS,
                        kind=QuestionKind.MULTIPLE_CHOICE,
                        prompt=(
                            f"Who ranked Global Fan #{rank:,} in the world for their #1 artist?"
                        ),
                        subtitle="Top Artist Trading Card",
                        options=opts,
                        correct_option_index=correct_idx,
                        reveal_detail=f"{sub.nickname} was Global Fan #{rank:,} for {artist}.",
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

        # 2. Oldest & youngest Listening Age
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
                        prompt="Who has the OLDEST Listening Age in the room?",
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
                        prompt="Who has the YOUNGEST Listening Age in the room?",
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

        # 6. Most & fewest different genres explored
        genre_count_subs = [s for s in submissions if s.genres_count is not None]
        if len(genre_count_subs) >= 2:
            max_genres = max(s.genres_count or 0 for s in genre_count_subs)
            most_genres = [s for s in genre_count_subs if s.genres_count == max_genres]
            if len(most_genres) == 1:
                opts, correct_idx = _pick_options(most_genres[0].nickname, nicknames, rng)
                questions.append(
                    Question(
                        id=str(uuid.uuid4()),
                        quiz_id=quiz_id,
                        position=0,
                        category=RoundCategory.SUPERLATIVES_GENRES,
                        kind=QuestionKind.MULTIPLE_CHOICE,
                        prompt="Who explored the MOST genres in 2026?",
                        subtitle="Group Superlative",
                        options=opts,
                        correct_option_index=correct_idx,
                        reveal_detail=(
                            f"{most_genres[0].nickname} explored {max_genres:,} different genres!"
                        ),
                        subject_nickname=most_genres[0].nickname,
                    )
                )

            if len(genre_count_subs) >= 3:
                min_genres = min(s.genres_count or 0 for s in genre_count_subs)
                fewest_genres = [s for s in genre_count_subs if s.genres_count == min_genres]
                if len(fewest_genres) == 1 and min_genres != max_genres:
                    opts, correct_idx = _pick_options(fewest_genres[0].nickname, nicknames, rng)
                    questions.append(
                        Question(
                            id=str(uuid.uuid4()),
                            quiz_id=quiz_id,
                            position=0,
                            category=RoundCategory.SUPERLATIVES_GENRES,
                            kind=QuestionKind.MULTIPLE_CHOICE,
                            prompt="Who stayed the most loyal with the FEWEST genres in 2026?",
                            subtitle="Group Superlative",
                            options=opts,
                            correct_option_index=correct_idx,
                            reveal_detail=(
                                f"{fewest_genres[0].nickname} kept it loyal with just "
                                f"{min_genres:,} genres!"
                            ),
                            subject_nickname=fewest_genres[0].nickname,
                        )
                    )

        # 7. Most different songs listened to
        song_count_subs = [s for s in submissions if s.songs_count is not None]
        if len(song_count_subs) >= 2:
            max_songs = max(s.songs_count or 0 for s in song_count_subs)
            most_songs = [s for s in song_count_subs if s.songs_count == max_songs]
            if len(most_songs) == 1:
                opts, correct_idx = _pick_options(most_songs[0].nickname, nicknames, rng)
                questions.append(
                    Question(
                        id=str(uuid.uuid4()),
                        quiz_id=quiz_id,
                        position=0,
                        category=RoundCategory.SUPERLATIVES_GENRES,
                        kind=QuestionKind.MULTIPLE_CHOICE,
                        prompt="Who listened to the MOST different songs in 2026?",
                        subtitle="Group Superlative",
                        options=opts,
                        correct_option_index=correct_idx,
                        reveal_detail=(
                            f"{most_songs[0].nickname} played {max_songs:,} different songs!"
                        ),
                        subject_nickname=most_songs[0].nickname,
                    )
                )

        # 8. Most different artists listened to
        artist_count_subs = [s for s in submissions if s.artists_count is not None]
        if len(artist_count_subs) >= 2:
            max_artists = max(s.artists_count or 0 for s in artist_count_subs)
            most_artists = [s for s in artist_count_subs if s.artists_count == max_artists]
            if len(most_artists) == 1:
                opts, correct_idx = _pick_options(most_artists[0].nickname, nicknames, rng)
                questions.append(
                    Question(
                        id=str(uuid.uuid4()),
                        quiz_id=quiz_id,
                        position=0,
                        category=RoundCategory.SUPERLATIVES_GENRES,
                        kind=QuestionKind.MULTIPLE_CHOICE,
                        prompt="Who listened to the MOST different artists in 2026?",
                        subtitle="Group Superlative",
                        options=opts,
                        correct_option_index=correct_idx,
                        reveal_detail=(
                            f"{most_artists[0].nickname} listened to "
                            f"{max_artists:,} different artists!"
                        ),
                        subject_nickname=most_artists[0].nickname,
                    )
                )

        # 9. Highest Global Fan Rank (lowest rank number wins — closest to #1 in the world)
        fan_rank_subs = [s for s in submissions if s.top_artist_global_fan_rank is not None]
        if len(fan_rank_subs) >= 2:
            best_rank = min(s.top_artist_global_fan_rank or 0 for s in fan_rank_subs)
            champs = [s for s in fan_rank_subs if s.top_artist_global_fan_rank == best_rank]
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
                            "Who landed the highest Global Fan Rank "
                            "(closest to #1 in the world) for their #1 artist?"
                        ),
                        subtitle="Trading Card Superlative",
                        options=opts,
                        correct_option_index=correct_idx,
                        reveal_detail=(
                            f"{champs[0].nickname} ranked Global Fan #{best_rank:,} for {artist}!"
                        ),
                        subject_nickname=champs[0].nickname,
                    )
                )

        return questions

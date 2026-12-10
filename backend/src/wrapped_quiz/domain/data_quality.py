from __future__ import annotations

import re
from collections import defaultdict
from dataclasses import dataclass
from difflib import SequenceMatcher
from typing import Literal

from wrapped_quiz.domain.cross_language import BilingualFieldMatcher
from wrapped_quiz.domain.entities import TrackRef, WrappedSubmission
from wrapped_quiz.domain.quiz_generator import (
    _album_matches,
    _artist_matches,
    _norm,
    _strip_album_edition,
    match_album_track,
    match_artist_track,
    match_track,
    parse_album_input,
)

FUZZY_LIST_FIELDS: tuple[str, ...] = ("top_artists", "top_songs", "top_genres")
FUZZY_SCALAR_FIELDS: tuple[str, ...] = (
    "top_album",
    "listening_place",
    "audio_twin_location",
    "sound_status",
    "top_podcast",
    "year_as_book",
    "intro_track",
    "audio_twin_gift_song",
)
FUZZY_FIELDS: tuple[str, ...] = FUZZY_LIST_FIELDS + FUZZY_SCALAR_FIELDS

UNIFIABLE_LIST_FIELDS: frozenset[str] = frozenset({"top_artists", "top_songs", "top_genres"})
UNIFIABLE_SCALAR_FIELDS: frozenset[str] = frozenset(
    {
        "top_album",
        "intro_track",
        "audio_twin_gift_song",
        "listening_place",
        "audio_twin_location",
        "sound_status",
        "top_podcast",
        "year_as_book",
    }
)

_PAIR_FIELDS: frozenset[str] = frozenset(
    {"top_songs", "top_album", "intro_track", "audio_twin_gift_song"}
)
_SONG_FIELDS: frozenset[str] = frozenset({"top_songs", "intro_track", "audio_twin_gift_song"})
_DIGITS_RE = re.compile(r"\d+")


@dataclass(frozen=True)
class FuzzyVariant:
    value: str
    count: int
    submission_ids: list[str]
    nicknames: list[str]


@dataclass(frozen=True)
class FuzzyCluster:
    field: str
    suggested_canonical: str
    variants: list[FuzzyVariant]
    reason: str


@dataclass(frozen=True)
class FormatHint:
    submission_id: str
    nickname: str
    field: str
    item_index: int | None
    raw_value: str
    hint: str


@dataclass(frozen=True)
class SpotifyCheckItem:
    submission_id: str
    nickname: str
    field: str
    item_index: int | None
    raw_value: str
    status: Literal["matched", "spelling_diff", "unmatched"]
    matched_track: TrackRef | None = None
    suggested_value: str | None = None


@dataclass(frozen=True)
class SubmissionAuditReport:
    spotify_connected: bool
    rate_limited: bool
    fuzzy_clusters: list[FuzzyCluster]
    format_hints: list[FormatHint]
    spotify_checks: list[SpotifyCheckItem]
    matched_count: int
    spelling_diff_count: int
    unmatched_count: int


def _levenshtein(a: str, b: str) -> int:
    if a == b:
        return 0
    if len(a) < len(b):
        a, b = b, a
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, start=1):
        curr = [i]
        for j, cb in enumerate(b, start=1):
            cost = 0 if ca == cb else 1
            curr.append(min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost))
        prev = curr
    return prev[-1]


def _differs_only_in_digits(a: str, b: str) -> bool:
    return _DIGITS_RE.sub("", a) == _DIGITS_RE.sub("", b)


def is_near_duplicate(norm_a: str, norm_b: str) -> bool:
    if not norm_a or not norm_b or norm_a == norm_b:
        return False
    min_len = min(len(norm_a), len(norm_b))
    if min_len < 4:
        return False

    compact_a = norm_a.replace(" ", "")
    compact_b = norm_b.replace(" ", "")
    if compact_a == compact_b and len(compact_a) >= 4:
        return not _differs_only_in_digits(norm_a, norm_b)

    max_len = max(len(norm_a), len(norm_b))
    if max_len - min_len > max(3, int(max_len * 0.25)):
        return False

    # Same upper bound as SequenceMatcher.quick_ratio(), skipping __chain_b() for non-matches.
    matches = 0
    for ch in set(norm_a):
        cb = norm_b.count(ch)
        if cb:
            ca = norm_a.count(ch)
            matches += ca if ca < cb else cb
    if (2.0 * matches) / (len(norm_a) + len(norm_b)) < 0.75:
        return False

    ratio = SequenceMatcher(None, norm_a, norm_b).ratio()
    if min_len == 4:
        if ratio < 0.82 or _levenshtein(norm_a, norm_b) > 1:
            return False
    elif ratio < 0.82:
        if ratio < 0.75:
            return False
        dist = _levenshtein(norm_a, norm_b)
        if not ((min_len >= 6 and dist <= 2) or (min_len >= 5 and dist <= 1 and ratio >= 0.80)):
            return False

    return not _differs_only_in_digits(norm_a, norm_b)


def _parsed_pair_similar(
    nk_a: str,
    parsed_a: tuple[str, str] | None,
    nk_b: str,
    parsed_b: tuple[str, str] | None,
) -> bool:
    if parsed_a is not None and parsed_b is not None:
        nt_a, na_a = parsed_a
        nt_b, na_b = parsed_b
        title_ok = nt_a == nt_b or is_near_duplicate(nt_a, nt_b)
        artist_ok = na_a == na_b or is_near_duplicate(na_a, na_b)
        return title_ok and artist_ok and (nt_a != nt_b or na_a != na_b)
    return is_near_duplicate(nk_a, nk_b)


def _canonical_sort_key(variant: FuzzyVariant) -> tuple[int, int, int, str]:
    val = variant.value
    has_mixed_case = any(c.isupper() for c in val) and any(c.islower() for c in val)
    return (-variant.count, -int(has_mixed_case), -len(val), val.lower())


def _extract_field_entries(
    submissions: list[WrappedSubmission], field_name: str
) -> list[tuple[str, str, str]]:
    entries: list[tuple[str, str, str]] = []
    is_list = field_name in FUZZY_LIST_FIELDS
    for sub in submissions:
        raw_val = getattr(sub, field_name, None)
        if is_list:
            for item in raw_val or []:
                cleaned = item.strip()
                if cleaned:
                    entries.append((cleaned, sub.id, sub.nickname))
        elif isinstance(raw_val, str) and raw_val.strip():
            entries.append((raw_val.strip(), sub.id, sub.nickname))
    return entries


def find_fuzzy_clusters(submissions: list[WrappedSubmission]) -> list[FuzzyCluster]:
    clusters: list[FuzzyCluster] = []

    for field_name in FUZZY_FIELDS:
        entries = _extract_field_entries(submissions, field_name)
        if not entries:
            continue

        by_raw: dict[str, list[tuple[str, str]]] = defaultdict(list)
        for val, sub_id, nickname in entries:
            by_raw[val].append((sub_id, nickname))

        by_norm: dict[str, list[str]] = defaultdict(list)
        for raw_val in by_raw:
            norm_key = _norm(raw_val)
            if norm_key:
                by_norm[norm_key].append(raw_val)

        norm_keys = list(by_norm.keys())
        if len(norm_keys) < 2:
            continue

        # Pick a representative raw string per normalized key for pair-aware comparisons.
        rep_by_norm = {
            nk: sorted(raws, key=lambda r: (-len(by_raw[r]), -len(r), r.lower()))[0]
            for nk, raws in by_norm.items()
        }

        adj: dict[str, set[str]] = defaultdict(set)
        edge_kinds: dict[tuple[str, str], Literal["cross_language", "near_duplicate"]] = {}
        is_pair_field = field_name in _PAIR_FIELDS
        bilingual = BilingualFieldMatcher(field_name, is_near_duplicate)
        parsed_by_norm: dict[str, tuple[str, str] | None] = {}
        if is_pair_field:
            for nk, rep in rep_by_norm.items():
                title, artist = parse_album_input(rep)
                parsed_by_norm[nk] = (_norm(title), _norm(artist)) if artist else None

        for i, nk_a in enumerate(norm_keys):
            rep_a = rep_by_norm[nk_a]
            for nk_b in norm_keys[i + 1 :]:
                rep_b = rep_by_norm[nk_b]
                bilingual_kind = bilingual.match(rep_a, rep_b)
                if bilingual_kind == "cross_language":
                    adj[nk_a].add(nk_b)
                    adj[nk_b].add(nk_a)
                    edge_kinds[(nk_a, nk_b)] = "cross_language"
                    edge_kinds[(nk_b, nk_a)] = "cross_language"
                    continue
                if bilingual_kind == "alias":
                    adj[nk_a].add(nk_b)
                    adj[nk_b].add(nk_a)
                    edge_kinds[(nk_a, nk_b)] = "near_duplicate"
                    edge_kinds[(nk_b, nk_a)] = "near_duplicate"
                    continue
                if bilingual.are_distinct(rep_a, rep_b):
                    continue
                similar = (
                    _parsed_pair_similar(nk_a, parsed_by_norm[nk_a], nk_b, parsed_by_norm[nk_b])
                    if is_pair_field
                    else is_near_duplicate(nk_a, nk_b)
                )
                if similar:
                    adj[nk_a].add(nk_b)
                    adj[nk_b].add(nk_a)
                    edge_kinds[(nk_a, nk_b)] = "near_duplicate"
                    edge_kinds[(nk_b, nk_a)] = "near_duplicate"

        visited: set[str] = set()
        for nk in norm_keys:
            if nk in visited or nk not in adj:
                continue
            stack = [nk]
            component: list[str] = []
            while stack:
                curr = stack.pop()
                if curr in visited:
                    continue
                visited.add(curr)
                component.append(curr)
                stack.extend(adj[curr] - visited)

            if len(component) < 2:
                continue

            variants: list[FuzzyVariant] = []
            for comp_norm in component:
                for raw_val in by_norm[comp_norm]:
                    occurrences = by_raw[raw_val]
                    seen_ids: list[str] = []
                    seen_nicks: list[str] = []
                    id_set: set[str] = set()
                    for sub_id, nickname in occurrences:
                        if sub_id not in id_set:
                            id_set.add(sub_id)
                            seen_ids.append(sub_id)
                            seen_nicks.append(nickname)
                    variants.append(
                        FuzzyVariant(
                            value=raw_val,
                            count=len(occurrences),
                            submission_ids=seen_ids,
                            nicknames=seen_nicks,
                        )
                    )

            variants.sort(key=_canonical_sort_key)
            suggested = variants[0].value
            comp_set = set(component)
            kinds = {
                edge_kinds[(u, v)]
                for u in component
                for v in adj[u]
                if v in comp_set and (u, v) in edge_kinds
            }
            if kinds == {"cross_language"}:
                reason = "Cross-language match (Norwegian / English)"
            elif "cross_language" in kinds:
                reason = "Cross-language match / near-duplicate"
            else:
                reason = "Possible typo / near-duplicate"
            clusters.append(
                FuzzyCluster(
                    field=field_name,
                    suggested_canonical=suggested,
                    variants=variants,
                    reason=reason,
                )
            )

    field_order = {f: idx for idx, f in enumerate(FUZZY_FIELDS)}
    clusters.sort(
        key=lambda c: (
            field_order.get(c.field, 99),
            -sum(v.count for v in c.variants),
            c.suggested_canonical.lower(),
        )
    )
    return clusters


def find_format_hints(submissions: list[WrappedSubmission]) -> list[FormatHint]:
    hints: list[FormatHint] = []
    for sub in submissions:
        targets: list[tuple[str, int | None, str | None, str]] = [
            (
                "top_songs",
                0,
                sub.top_songs[0] if sub.top_songs else None,
                'Add " - Artist" to improve Spotify matching for #1 Song.',
            ),
            (
                "intro_track",
                None,
                sub.intro_track,
                'Add " - Artist" to improve Spotify matching for Intro Song.',
            ),
            (
                "top_album",
                None,
                sub.top_album,
                'Add " - Artist" to improve Spotify matching for Top Album.',
            ),
            (
                "audio_twin_gift_song",
                None,
                sub.audio_twin_gift_song,
                'Add " - Artist" to improve Spotify matching for Audio Twin Gift Song.',
            ),
        ]
        for field_name, idx, raw_val, hint_text in targets:
            if not raw_val or not raw_val.strip():
                continue
            _, artist_hint = parse_album_input(raw_val)
            if artist_hint is None:
                hints.append(
                    FormatHint(
                        submission_id=sub.id,
                        nickname=sub.nickname,
                        field=field_name,
                        item_index=idx,
                        raw_value=raw_val.strip(),
                        hint=hint_text,
                    )
                )
    return hints


def _best_artist_part(raw_artist: str, track_artist: str) -> str:
    parts = [p.strip() for p in track_artist.split(",") if p.strip()]
    if not parts:
        return track_artist.strip()
    for part in parts:
        if _artist_matches(raw_artist, part):
            return part
    needle = _norm(raw_artist)
    return max(parts, key=lambda p: SequenceMatcher(None, needle, _norm(p)).ratio())


def match_spotify_candidate(
    field_name: str, raw_value: str, candidates: list[TrackRef]
) -> TrackRef | None:
    if not raw_value.strip() or not candidates:
        return None
    if field_name in _SONG_FIELDS:
        matched = match_track(raw_value, candidates, fallback_top_result=True)
        if matched is not None:
            return matched
        # Fuzzy fallback for single-word or typo-heavy song titles.
        raw_title, raw_artist = parse_album_input(raw_value)
        nt = _norm(raw_title)
        for cand in candidates:
            artist_ok = (
                not raw_artist
                or _artist_matches(raw_artist, cand.artist)
                or is_near_duplicate(
                    _norm(raw_artist), _norm(_best_artist_part(raw_artist, cand.artist))
                )
            )
            if is_near_duplicate(nt, _norm(cand.name)) and artist_ok:
                return cand
        return None

    if field_name == "top_artists":
        matched = match_artist_track(raw_value, candidates)
        if matched is not None:
            return matched
        needle = _norm(raw_value)
        for cand in candidates:
            for part in (p.strip() for p in cand.artist.split(",") if p.strip()):
                if is_near_duplicate(needle, _norm(part)):
                    return cand
        return None

    if field_name == "top_album":
        matched = match_album_track(raw_value, candidates)
        if matched is not None:
            return matched
        album_title, artist_hint = parse_album_input(raw_value)
        raw_nt = _norm(album_title)
        nt = _norm(_strip_album_edition(album_title)) or raw_nt
        fallback_matches: list[tuple[int, float, TrackRef]] = []
        for cand in candidates:
            if not cand.album_name:
                continue
            cand_raw = _norm(cand.album_name)
            cand_album = _norm(_strip_album_edition(cand.album_name)) or cand_raw
            if not (cand_album == nt or is_near_duplicate(nt, cand_album)):
                continue
            if artist_hint:
                best_part = _best_artist_part(artist_hint, cand.artist)
                if not (
                    _artist_matches(artist_hint, cand.artist)
                    or is_near_duplicate(_norm(artist_hint), _norm(best_part))
                ):
                    continue
            has_edition = int(cand_raw != cand_album)
            score = SequenceMatcher(None, raw_nt, cand_raw).ratio()
            fallback_matches.append((has_edition, -score, cand))
        if fallback_matches:
            fallback_matches.sort(key=lambda item: (item[0], item[1]))
            return fallback_matches[0][2]
        return None

    return None


def evaluate_spotify_match(
    *,
    submission_id: str,
    nickname: str,
    field: str,
    item_index: int | None,
    raw_value: str,
    matched_track: TrackRef | None,
) -> SpotifyCheckItem:
    cleaned = raw_value.strip()
    if matched_track is None:
        return SpotifyCheckItem(
            submission_id=submission_id,
            nickname=nickname,
            field=field,
            item_index=item_index,
            raw_value=cleaned,
            status="unmatched",
            matched_track=None,
            suggested_value=None,
        )

    if field in _SONG_FIELDS:
        canonical = f"{matched_track.name} - {matched_track.artist}"
        raw_norm = _norm(cleaned)
        canon_norms = (
            _norm(f"{matched_track.name} {matched_track.artist}"),
            _norm(f"{matched_track.artist} {matched_track.name}"),
        )
        raw_title, raw_artist = parse_album_input(cleaned)
        same_title_and_artist = (
            raw_artist is not None
            and _norm(raw_title) == _norm(matched_track.name)
            and _artist_matches(raw_artist, matched_track.artist)
        )
        if raw_norm in canon_norms or same_title_and_artist:
            return SpotifyCheckItem(
                submission_id=submission_id,
                nickname=nickname,
                field=field,
                item_index=item_index,
                raw_value=cleaned,
                status="matched",
                matched_track=matched_track,
                suggested_value=None,
            )
        return SpotifyCheckItem(
            submission_id=submission_id,
            nickname=nickname,
            field=field,
            item_index=item_index,
            raw_value=cleaned,
            status="spelling_diff",
            matched_track=matched_track,
            suggested_value=canonical,
        )

    if field == "top_artists":
        canonical_artist = _best_artist_part(cleaned, matched_track.artist)
        if _norm(cleaned) == _norm(canonical_artist):
            return SpotifyCheckItem(
                submission_id=submission_id,
                nickname=nickname,
                field=field,
                item_index=item_index,
                raw_value=cleaned,
                status="matched",
                matched_track=matched_track,
                suggested_value=None,
            )
        return SpotifyCheckItem(
            submission_id=submission_id,
            nickname=nickname,
            field=field,
            item_index=item_index,
            raw_value=cleaned,
            status="spelling_diff",
            matched_track=matched_track,
            suggested_value=canonical_artist,
        )

    if field == "top_album":
        if not matched_track.album_name:
            return SpotifyCheckItem(
                submission_id=submission_id,
                nickname=nickname,
                field=field,
                item_index=item_index,
                raw_value=cleaned,
                status="matched",
                matched_track=matched_track,
                suggested_value=None,
            )
        canonical_album = f"{matched_track.album_name} - {matched_track.artist}"
        raw_album, raw_artist = parse_album_input(cleaned)
        raw_norm = _norm(cleaned)
        same_album_and_artist = (
            raw_artist is not None
            and _album_matches(raw_album, matched_track.album_name)
            and _norm(_strip_album_edition(raw_album))
            == _norm(_strip_album_edition(matched_track.album_name))
            and _artist_matches(raw_artist, matched_track.artist)
        )
        if raw_norm == _norm(canonical_album) or same_album_and_artist:
            return SpotifyCheckItem(
                submission_id=submission_id,
                nickname=nickname,
                field=field,
                item_index=item_index,
                raw_value=cleaned,
                status="matched",
                matched_track=matched_track,
                suggested_value=None,
            )
        return SpotifyCheckItem(
            submission_id=submission_id,
            nickname=nickname,
            field=field,
            item_index=item_index,
            raw_value=cleaned,
            status="spelling_diff",
            matched_track=matched_track,
            suggested_value=canonical_album,
        )

    return SpotifyCheckItem(
        submission_id=submission_id,
        nickname=nickname,
        field=field,
        item_index=item_index,
        raw_value=cleaned,
        status="matched",
        matched_track=matched_track,
        suggested_value=None,
    )

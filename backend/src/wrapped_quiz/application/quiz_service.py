from __future__ import annotations

import asyncio
import logging
import secrets
import time
import uuid
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from typing import Literal, Protocol

from wrapped_quiz.domain.data_quality import (
    UNIFIABLE_LIST_FIELDS,
    UNIFIABLE_SCALAR_FIELDS,
    FormatHint,
    FuzzyCluster,
    SpotifyCheckItem,
    SubmissionAuditReport,
    evaluate_spotify_match,
    find_format_hints,
    find_fuzzy_clusters,
    match_spotify_candidate,
)
from wrapped_quiz.domain.entities import (
    Question,
    QuestionMix,
    Quiz,
    RoundCategory,
    ScoringConfig,
    TrackRef,
    WrappedSubmission,
)
from wrapped_quiz.domain.ports import QuestionRepository, QuizRepository, SubmissionRepository
from wrapped_quiz.domain.quiz_generator import (
    QuizGenerator,
    SongTarget,
    album_match_rank,
    apply_matched_track,
    match_album_track,
    match_artist_track,
    match_track,
    parse_album_input,
)
from wrapped_quiz.domain.team_wrapped import TeamWrappedStats, compute_team_wrapped

logger = logging.getLogger(__name__)


class TrackSearcher(Protocol):
    async def __call__(self, query: str) -> list[TrackRef]: ...


@dataclass(frozen=True)
class ResolvedMixtapeItem:
    submission_id: str
    nickname: str
    track: TrackRef | None
    album_image_url: str | None


@dataclass(frozen=True)
class CopySubmissionsResult:
    copied_count: int
    updated_count: int
    skipped_count: int
    skipped_nicknames: list[str]
    submissions: list[WrappedSubmission]

_SUBMISSION_LIST_FIELDS = ("top_songs", "top_artists", "top_genres")
_SUBMISSION_STR_FIELDS = (
    "top_album",
    "top_podcast",
    "intro_track",
    "sound_status",
    "listening_place",
    "year_as_book",
    "audio_twin_location",
    "audio_twin_gift_song",
)
_SUBMISSION_NUM_FIELDS = (
    "top_song_play_count",
    "genres_count",
    "songs_count",
    "artists_count",
    "minutes_listened",
    "listening_age",
    "listening_power",
    "top_artist_rank_pct",
    "top_artist_global_fan_rank",
)


class NotFoundError(Exception):
    pass


class ForbiddenError(Exception):
    pass


def _run_local_audit(
    submissions: list[WrappedSubmission],
) -> tuple[list[FuzzyCluster], list[FormatHint]]:
    return find_fuzzy_clusters(submissions), find_format_hints(submissions)


class QuizService:
    def __init__(
        self,
        quizzes: QuizRepository,
        submissions: SubmissionRepository,
        questions: QuestionRepository,
        generator: QuizGenerator | None = None,
    ) -> None:
        self._quizzes = quizzes
        self._submissions = submissions
        self._questions = questions
        self._generator = generator or QuizGenerator()

    async def create_quiz(
        self, host_id: str, title: str, scoring: ScoringConfig | None = None
    ) -> Quiz:
        clean_title = title.strip()
        if not clean_title or len(clean_title) > 120:
            raise ValueError("Quiz title must be 1 to 120 characters.")
        now = datetime.now(UTC)
        quiz = Quiz(
            id=str(uuid.uuid4()),
            host_id=host_id,
            title=clean_title,
            intake_token=secrets.token_urlsafe(18),
            submissions_open=True,
            scoring=scoring or ScoringConfig(),
            created_at=now,
            updated_at=now,
        )
        return await self._quizzes.create(quiz)

    async def list_quizzes(self, host_id: str) -> list[Quiz]:
        return await self._quizzes.list_by_host(host_id)

    async def get_quiz_for_host(self, quiz_id: str, host_id: str) -> Quiz:
        quiz = await self._quizzes.get(quiz_id)
        if quiz is None:
            raise NotFoundError("Quiz not found.")
        if quiz.host_id != host_id:
            raise ForbiddenError("You do not own this quiz.")
        return quiz

    async def update_quiz(
        self,
        quiz_id: str,
        host_id: str,
        *,
        title: str | None = None,
        submissions_open: bool | None = None,
        scoring: ScoringConfig | None = None,
    ) -> Quiz:
        quiz = await self.get_quiz_for_host(quiz_id, host_id)
        if title is not None:
            clean = title.strip()
            if not clean or len(clean) > 120:
                raise ValueError("Quiz title must be 1 to 120 characters.")
            quiz.title = clean
        if submissions_open is not None:
            quiz.submissions_open = submissions_open
        if scoring is not None:
            quiz.scoring = scoring
        quiz.updated_at = datetime.now(UTC)
        return await self._quizzes.update(quiz)

    async def delete_quiz(self, quiz_id: str, host_id: str) -> None:
        await self.get_quiz_for_host(quiz_id, host_id)
        await self._quizzes.delete(quiz_id)

    async def get_intake_info(self, token: str) -> Quiz:
        quiz = await self._quizzes.get_by_intake_token(token)
        if quiz is None:
            raise NotFoundError("Submission link not found.")
        return quiz

    async def submit_wrapped(self, token: str, submission: WrappedSubmission) -> WrappedSubmission:
        quiz = await self.get_intake_info(token)
        if not quiz.submissions_open:
            raise ForbiddenError("Submissions are currently closed for this quiz.")
        submission.id = str(uuid.uuid4())
        submission.quiz_id = quiz.id
        submission.submitted_at = datetime.now(UTC)
        submission.validate()
        return await self._submissions.create(submission)

    async def list_submissions(self, quiz_id: str, host_id: str) -> list[WrappedSubmission]:
        await self.get_quiz_for_host(quiz_id, host_id)
        return await self._submissions.list_by_quiz(quiz_id)

    async def get_team_wrapped(
        self, quiz_id: str, host_id: str
    ) -> tuple[Quiz, TeamWrappedStats]:
        quiz = await self.get_quiz_for_host(quiz_id, host_id)
        subs = await self._submissions.list_by_quiz(quiz_id)
        return quiz, compute_team_wrapped(subs)

    async def enable_wrapped_share(self, quiz_id: str, host_id: str) -> Quiz:
        quiz = await self.get_quiz_for_host(quiz_id, host_id)
        if quiz.wrapped_share_token:
            return quiz
        quiz.wrapped_share_token = secrets.token_urlsafe(18)
        quiz.updated_at = datetime.now(UTC)
        return await self._quizzes.update(quiz)

    async def disable_wrapped_share(self, quiz_id: str, host_id: str) -> Quiz:
        quiz = await self.get_quiz_for_host(quiz_id, host_id)
        if quiz.wrapped_share_token is None:
            return quiz
        quiz.wrapped_share_token = None
        quiz.updated_at = datetime.now(UTC)
        return await self._quizzes.update(quiz)

    async def get_shared_team_wrapped(
        self, token: str
    ) -> tuple[Quiz, TeamWrappedStats, list[ResolvedMixtapeItem]]:
        clean = token.strip()
        if not clean:
            raise NotFoundError("Shared Team Wrapped link not found.")
        quiz = await self._quizzes.get_by_wrapped_share_token(clean)
        if quiz is None:
            raise NotFoundError("Shared Team Wrapped link not found.")
        subs = await self._submissions.list_by_quiz(quiz.id)
        stats = compute_team_wrapped(subs)
        # Reuse already-saved question track artwork/links without live host Spotify calls.
        questions = await self._questions.list_by_quiz(quiz.id)
        saved_tracks = [q.track for q in questions if q.track is not None]
        resolved_mixtape: list[ResolvedMixtapeItem] = []
        if saved_tracks:
            for entry in stats.mixtape_entries:
                matched_track = (
                    match_track(entry.top_song, saved_tracks, fallback_top_result=False)
                    if entry.top_song
                    else None
                )
                album_image_url: str | None = None
                if entry.top_album:
                    matched_album = match_album_track(entry.top_album, saved_tracks)
                    if matched_album and matched_album.album_image_url:
                        album_image_url = matched_album.album_image_url
                if matched_track is not None or album_image_url is not None:
                    resolved_mixtape.append(
                        ResolvedMixtapeItem(
                            submission_id=entry.submission_id,
                            nickname=entry.nickname,
                            track=matched_track,
                            album_image_url=album_image_url,
                        )
                    )
        return quiz, stats, resolved_mixtape

    async def resolve_team_mixtape(
        self,
        quiz_id: str,
        host_id: str,
        *,
        track_searcher: TrackSearcher | None = None,
        submission_ids: list[str] | None = None,
        resolve_albums: bool = True,
        deadline_seconds: float = 18.0,
    ) -> tuple[list[ResolvedMixtapeItem], bool]:
        await self.get_quiz_for_host(quiz_id, host_id)
        submissions = await self._submissions.list_by_quiz(quiz_id)
        if submission_ids is not None:
            allowed = set(submission_ids)
            submissions = [s for s in submissions if s.id in allowed]

        if not submissions or track_searcher is None:
            return [], False

        unique_lookups: dict[tuple[str, str], str] = {}
        targets: list[tuple[WrappedSubmission, str | None, str | None]] = []
        for sub in submissions:
            top_song = (
                sub.top_songs[0].strip()
                if sub.top_songs and sub.top_songs[0].strip()
                else None
            )
            top_album = (
                sub.top_album.strip() if sub.top_album and sub.top_album.strip() else None
            )
            if not top_song and not top_album:
                continue
            targets.append((sub, top_song, top_album))
            if top_song:
                unique_lookups.setdefault(("song", top_song.lower()), top_song)
            if resolve_albums and top_album:
                unique_lookups.setdefault(("album", top_album.lower()), top_album)

        if not unique_lookups:
            return [], False

        cache, rate_limited = await self._run_track_lookups(
            unique_lookups,
            track_searcher,
            deadline_seconds=deadline_seconds,
        )

        items: list[ResolvedMixtapeItem] = []
        for sub, top_song, top_album in targets:
            matched_track: TrackRef | None = None
            if top_song:
                candidates = cache.get(("song", top_song.lower())) or []
                matched_track = match_track(top_song, candidates, fallback_top_result=True)

            album_image_url: str | None = None
            if resolve_albums and top_album:
                album_candidates = cache.get(("album", top_album.lower())) or []
                matched_album = match_album_track(top_album, album_candidates)
                if matched_album and matched_album.album_image_url:
                    album_image_url = matched_album.album_image_url

            items.append(
                ResolvedMixtapeItem(
                    submission_id=sub.id,
                    nickname=sub.nickname,
                    track=matched_track,
                    album_image_url=album_image_url,
                )
            )
        return items, rate_limited

    async def import_submissions(
        self, quiz_id: str, host_id: str, items: list[WrappedSubmission]
    ) -> list[WrappedSubmission]:
        await self.get_quiz_for_host(quiz_id, host_id)
        if not items:
            raise ValueError("No valid rows found to import.")
        now = datetime.now(UTC)
        for item in items:
            item.id = str(uuid.uuid4())
            item.quiz_id = quiz_id
            item.submitted_at = now
            item.validate()
        return await self._submissions.create_many(items)

    async def copy_submissions(
        self,
        target_quiz_id: str,
        host_id: str,
        *,
        source_quiz_id: str,
        submission_ids: list[str],
        on_duplicate: Literal["skip", "replace"] = "skip",
    ) -> CopySubmissionsResult:
        if source_quiz_id == target_quiz_id:
            raise ValueError("Cannot copy submissions into the same quiz.")
        if on_duplicate not in ("skip", "replace"):
            raise ValueError("on_duplicate must be 'skip' or 'replace'.")

        requested_ids = list(dict.fromkeys(sid for sid in submission_ids if sid))
        if not requested_ids:
            raise ValueError("Select at least one submission to copy.")

        await self.get_quiz_for_host(target_quiz_id, host_id)
        await self.get_quiz_for_host(source_quiz_id, host_id)

        source_subs = await self._submissions.list_by_quiz(source_quiz_id)
        source_by_id = {s.id: s for s in source_subs}
        if any(sid not in source_by_id for sid in requested_ids):
            raise ValueError("One or more selected submissions do not belong to the source quiz.")

        target_subs = await self._submissions.list_by_quiz(target_quiz_id)
        target_by_nick: dict[str, WrappedSubmission] = {}
        for sub in target_subs:
            target_by_nick.setdefault(sub.nickname.strip().lower(), sub)

        now = datetime.now(UTC)
        to_create: list[WrappedSubmission] = []
        created_idx_by_nick: dict[str, int] = {}
        updated_count = 0
        skipped_count = 0
        skipped_nicknames: list[str] = []

        for sid in requested_ids:
            src = source_by_id[sid]
            nick_key = src.nickname.strip().lower()
            cloned = replace(
                src,
                id=str(uuid.uuid4()),
                quiz_id=target_quiz_id,
                submitted_at=now,
                top_songs=list(src.top_songs),
                top_artists=list(src.top_artists),
                top_genres=list(src.top_genres),
            )
            cloned.validate()

            existing = target_by_nick.get(nick_key)
            if existing is not None:
                if on_duplicate == "skip":
                    skipped_count += 1
                    skipped_nicknames.append(src.nickname)
                    continue
                replaced = replace(cloned, id=existing.id, submitted_at=existing.submitted_at)
                await self._submissions.update(replaced)
                target_by_nick[nick_key] = replaced
                updated_count += 1
                continue

            pending_idx = created_idx_by_nick.get(nick_key)
            if pending_idx is not None:
                if on_duplicate == "skip":
                    skipped_count += 1
                    skipped_nicknames.append(src.nickname)
                    continue
                to_create[pending_idx] = cloned
                continue

            created_idx_by_nick[nick_key] = len(to_create)
            to_create.append(cloned)

        if to_create:
            await self._submissions.create_many(to_create)

        refreshed = await self._submissions.list_by_quiz(target_quiz_id)
        return CopySubmissionsResult(
            copied_count=len(to_create),
            updated_count=updated_count,
            skipped_count=skipped_count,
            skipped_nicknames=skipped_nicknames,
            submissions=refreshed,
        )

    async def update_submission(
        self,
        quiz_id: str,
        host_id: str,
        submission_id: str,
        updates: dict[str, object],
    ) -> WrappedSubmission:
        await self.get_quiz_for_host(quiz_id, host_id)
        existing = await self._submissions.get(submission_id)
        if existing is None or existing.quiz_id != quiz_id:
            raise NotFoundError("Submission not found.")

        patch: dict[str, object] = {}
        if "nickname" in updates:
            nick = updates["nickname"]
            if not isinstance(nick, str):
                raise ValueError("Nickname must be 1 to 40 characters.")
            patch["nickname"] = nick
        for field_name in _SUBMISSION_LIST_FIELDS:
            if field_name in updates:
                raw = updates[field_name]
                patch[field_name] = list(raw) if isinstance(raw, list) else []
        for field_name in _SUBMISSION_STR_FIELDS:
            if field_name in updates:
                raw = updates[field_name]
                patch[field_name] = raw.strip() or None if isinstance(raw, str) else None
        for field_name in _SUBMISSION_NUM_FIELDS:
            if field_name in updates:
                patch[field_name] = updates[field_name]

        updated = replace(existing, **patch)
        updated.validate()
        return await self._submissions.update(updated)

    async def delete_submission(self, quiz_id: str, host_id: str, submission_id: str) -> None:
        await self.get_quiz_for_host(quiz_id, host_id)
        await self._submissions.delete(submission_id)

    async def purge_submissions(self, quiz_id: str, host_id: str) -> int:
        await self.get_quiz_for_host(quiz_id, host_id)
        return await self._submissions.delete_by_quiz(quiz_id)

    async def audit_submissions(
        self,
        quiz_id: str,
        host_id: str,
        *,
        track_searcher: TrackSearcher | None = None,
        verify_spotify: bool = False,
        spotify_connected: bool | None = None,
        submission_ids: list[str] | None = None,
        deadline_seconds: float = 20.0,
    ) -> SubmissionAuditReport:
        await self.get_quiz_for_host(quiz_id, host_id)
        submissions = await self._submissions.list_by_quiz(quiz_id)
        fuzzy_clusters, format_hints = await asyncio.to_thread(_run_local_audit, submissions)

        is_connected = (
            spotify_connected if spotify_connected is not None else track_searcher is not None
        )
        rate_limited = False
        spotify_checks: list[SpotifyCheckItem] = []

        if verify_spotify and track_searcher is not None and submissions:
            if submission_ids is not None:
                allowed_ids = set(submission_ids)
                spotify_submissions = [s for s in submissions if s.id in allowed_ids]
            else:
                spotify_submissions = submissions

            check_targets: list[tuple[WrappedSubmission, str, str, int | None, str]] = []
            unique_lookups: dict[tuple[str, str], str] = {}

            for sub in spotify_submissions:
                raw_targets: list[tuple[str, str, int | None, str | None]] = [
                    ("song", "top_songs", 0, sub.top_songs[0] if sub.top_songs else None),
                    ("song", "intro_track", None, sub.intro_track),
                    ("album", "top_album", None, sub.top_album),
                    ("artist", "top_artists", 0, sub.top_artists[0] if sub.top_artists else None),
                    ("song", "audio_twin_gift_song", None, sub.audio_twin_gift_song),
                ]
                for kind, field_name, idx, raw_val in raw_targets:
                    if raw_val and raw_val.strip():
                        cleaned = raw_val.strip()
                        check_targets.append((sub, kind, field_name, idx, cleaned))
                        unique_lookups.setdefault((kind, cleaned.lower()), cleaned)

            if unique_lookups:
                cache, rate_limited = await self._run_track_lookups(
                    unique_lookups,
                    track_searcher,
                    deadline_seconds=deadline_seconds,
                )
                for sub, kind, field_name, idx, cleaned in check_targets:
                    candidates = cache.get((kind, cleaned.lower())) or []
                    matched = match_spotify_candidate(field_name, cleaned, candidates)
                    spotify_checks.append(
                        evaluate_spotify_match(
                            submission_id=sub.id,
                            nickname=sub.nickname,
                            field=field_name,
                            item_index=idx,
                            raw_value=cleaned,
                            matched_track=matched,
                        )
                    )

        matched_count = sum(1 for c in spotify_checks if c.status == "matched")
        spelling_diff_count = sum(1 for c in spotify_checks if c.status == "spelling_diff")
        unmatched_count = sum(1 for c in spotify_checks if c.status == "unmatched")

        return SubmissionAuditReport(
            spotify_connected=is_connected,
            rate_limited=rate_limited,
            fuzzy_clusters=fuzzy_clusters,
            format_hints=format_hints,
            spotify_checks=spotify_checks,
            matched_count=matched_count,
            spelling_diff_count=spelling_diff_count,
            unmatched_count=unmatched_count,
        )

    async def unify_submission_values(
        self,
        quiz_id: str,
        host_id: str,
        *,
        field: str,
        from_values: list[str],
        to_value: str,
        submission_ids: list[str] | None = None,
    ) -> tuple[int, list[WrappedSubmission]]:
        await self.get_quiz_for_host(quiz_id, host_id)
        is_list = field in UNIFIABLE_LIST_FIELDS
        is_scalar = field in UNIFIABLE_SCALAR_FIELDS
        if not is_list and not is_scalar:
            raise ValueError(f"Unsupported field for unify: {field}")

        replacement = to_value.strip()
        if not replacement:
            raise ValueError("Replacement value cannot be empty.")

        from_set = {v.strip() for v in from_values if isinstance(v, str) and v.strip()}
        if not from_set:
            raise ValueError("Provide at least one value to replace.")

        allowed_ids = set(submission_ids) if submission_ids is not None else None
        submissions = await self._submissions.list_by_quiz(quiz_id)
        updated_count = 0

        for sub in submissions:
            if allowed_ids is not None and sub.id not in allowed_ids:
                continue

            if is_list:
                current_list: list[str] = list(getattr(sub, field, []) or [])
                new_list: list[str] = []
                seen_lower: set[str] = set()
                changed = False
                for item in current_list:
                    mapped = replacement if item.strip() in from_set else item
                    if mapped != item:
                        changed = True
                    dedupe_key = mapped.strip().lower()
                    if dedupe_key not in seen_lower:
                        seen_lower.add(dedupe_key)
                        new_list.append(mapped)
                    else:
                        changed = True
                if not changed:
                    continue
                updated = replace(sub, **{field: new_list})
            else:
                current_val = getattr(sub, field, None)
                if not isinstance(current_val, str) or current_val.strip() not in from_set:
                    continue
                if current_val.strip() == replacement and current_val == replacement:
                    continue
                updated = replace(sub, **{field: replacement})

            updated.validate()
            await self._submissions.update(updated)
            updated_count += 1

        refreshed = await self._submissions.list_by_quiz(quiz_id)
        return updated_count, refreshed

    async def list_questions(self, quiz_id: str, host_id: str) -> list[Question]:
        await self.get_quiz_for_host(quiz_id, host_id)
        return await self._questions.list_by_quiz(quiz_id)

    async def generate_questions(
        self,
        quiz_id: str,
        host_id: str,
        *,
        max_questions: int = 15,
        replace_existing: bool = True,
        playlist_tracks: list[TrackRef] | None = None,
        seed: int | None = None,
        track_searcher: TrackSearcher | None = None,
        question_mix: QuestionMix = QuestionMix.ALL_MUSIC,
    ) -> list[Question]:
        await self.get_quiz_for_host(quiz_id, host_id)
        submissions = await self._submissions.list_by_quiz(quiz_id)
        generated, song_targets = self._generator.generate_with_song_targets(
            quiz_id=quiz_id,
            submissions=submissions,
            max_questions=max_questions,
            seed=seed,
            playlist_tracks=playlist_tracks,
            question_mix=question_mix,
        )
        if track_searcher is not None:
            await self._auto_match_tracks(generated, song_targets, track_searcher)

        if replace_existing:
            return await self._questions.replace_all(quiz_id, generated)

        existing = await self._questions.list_by_quiz(quiz_id)
        offset = len(existing)
        for i, q in enumerate(generated):
            q.position = offset + i
            await self._questions.create(q)
        return await self._questions.list_by_quiz(quiz_id)

    async def _run_track_lookups(
        self,
        unique_lookups: dict[tuple[str, str], str],
        track_searcher: TrackSearcher,
        *,
        deadline_seconds: float = 20.0,
    ) -> tuple[dict[tuple[str, str], list[TrackRef]], bool]:
        sem = asyncio.Semaphore(6)
        cache: dict[tuple[str, str], list[TrackRef]] = {}
        rate_limited = False
        stop_lookups = False
        deadline = time.monotonic() + deadline_seconds

        async def _safe_search(query: str) -> list[TrackRef]:
            nonlocal rate_limited, stop_lookups
            if stop_lookups:
                return []
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                stop_lookups = True
                return []
            try:
                return await asyncio.wait_for(track_searcher(query), timeout=remaining)
            except TimeoutError:
                stop_lookups = True
                logger.warning(
                    "Track search time budget (%.1fs) exceeded; returning partial results.",
                    deadline_seconds,
                )
                return []
            except Exception as exc:
                status_code = getattr(exc, "status_code", None)
                if status_code == 429:
                    rate_limited = True
                    stop_lookups = True
                elif status_code in (401, 403):
                    stop_lookups = True
                logger.warning("Best-effort track search failed for %r: %s", query, exc)
                return []

        async def _lookup(key: tuple[str, str], raw_query: str) -> None:
            kind, _ = key
            async with sem:
                if stop_lookups or time.monotonic() >= deadline:
                    cache[key] = []
                    return
                if kind == "artist":
                    safe_artist = raw_query.replace('"', "").strip()
                    if not safe_artist:
                        cache[key] = []
                        return
                    results = await _safe_search(f'artist:"{safe_artist}"')
                    if not stop_lookups and match_artist_track(raw_query, results) is None:
                        fallback = await _safe_search(safe_artist)
                        if fallback:
                            results = results + fallback
                    cache[key] = results
                elif kind == "album":
                    album_title, artist_hint = parse_album_input(raw_query)
                    safe_album = album_title.replace('"', "").strip()
                    safe_artist = artist_hint.replace('"', "").strip() if artist_hint else ""
                    if not safe_album:
                        cache[key] = []
                        return
                    strict_query = (
                        f'album:"{safe_album}" artist:"{safe_artist}"'
                        if safe_artist
                        else f'album:"{safe_album}"'
                    )
                    results = await _safe_search(strict_query)
                    best_strict = match_album_track(raw_query, results)
                    has_exact = (
                        best_strict is not None
                        and album_match_rank(album_title, best_strict.album_name) == 0
                    )
                    if not stop_lookups and not has_exact:
                        fallback_query = (
                            f"{safe_album} {safe_artist}" if safe_artist else safe_album
                        )
                        fallback = await _safe_search(fallback_query)
                        if fallback:
                            results = results + fallback
                    cache[key] = results
                else:
                    cache[key] = await _safe_search(raw_query)

        kind_rank = {"song": 0, "album": 1, "artist": 2}
        ordered_lookups = sorted(
            unique_lookups.items(), key=lambda item: kind_rank.get(item[0][0], 3)
        )
        await asyncio.gather(*(_lookup(k, raw) for k, raw in ordered_lookups))
        return cache, rate_limited

    async def _auto_match_tracks(
        self,
        questions: list[Question],
        song_targets: dict[str, SongTarget],
        track_searcher: TrackSearcher,
        *,
        deadline_seconds: float = 20.0,
    ) -> None:
        unmatched = [
            (q, song_targets[q.id])
            for q in questions
            if q.track is None and q.id in song_targets and song_targets[q.id].query.strip()
        ]
        if not unmatched:
            return

        main_unmatched = [(q, t) for q, t in unmatched if not t.is_background]
        bg_unmatched = [(q, t) for q, t in unmatched if t.is_background]
        deadline = time.monotonic() + deadline_seconds

        cache: dict[tuple[str, str], list[TrackRef]] = {}
        rate_limited = False

        if main_unmatched:
            main_lookups: dict[tuple[str, str], str] = {}
            for _, target in main_unmatched:
                raw = target.query.strip()
                main_lookups.setdefault((target.kind, raw.lower()), raw)
            cache, rate_limited = await self._run_track_lookups(
                main_lookups,
                track_searcher,
                deadline_seconds=max(0.1, deadline - time.monotonic()),
            )

        used_uris = {q.track.uri for q in questions if q.track is not None}
        mystery_uris = {
            q.track.uri
            for q in questions
            if q.track is not None
            and not (q.id in song_targets and song_targets[q.id].is_background)
            and q.category in (RoundCategory.TOP_SONG_MYSTERY, RoundCategory.MYSTERY_PROFILE)
        }

        # Pass 1: match main music questions (song -> album -> artist) first.
        for q, target in main_unmatched:
            if target.kind != "song":
                continue
            candidates = cache.get(("song", target.query.strip().lower())) or []
            available = [c for c in candidates if c.uri not in used_uris]
            pool = (
                available
                if (q.category == RoundCategory.MYSTERY_PROFILE and available)
                else candidates
            )
            best = match_track(target.query, pool, fallback_top_result=True)
            if best is not None:
                apply_matched_track(q, target, best)
                used_uris.add(best.uri)
                mystery_uris.add(best.uri)

        for q, target in main_unmatched:
            if target.kind != "album":
                continue
            candidates = cache.get(("album", target.query.strip().lower())) or []
            best = match_album_track(
                target.query,
                candidates,
                exclude_uris=used_uris,
                mystery_uris=mystery_uris,
                allow_excluded_fallback=True,
            )
            if best is not None:
                apply_matched_track(q, target, best)
                used_uris.add(best.uri)

        for q, target in main_unmatched:
            if target.kind != "artist":
                continue
            candidates = cache.get(("artist", target.query.strip().lower())) or []
            best = match_artist_track(
                target.query,
                candidates,
                exclude_uris=used_uris,
                mystery_uris=mystery_uris,
                allow_excluded_fallback=True,
            )
            if best is not None:
                apply_matched_track(q, target, best)
                used_uris.add(best.uri)
                if q.category == RoundCategory.MYSTERY_PROFILE:
                    mystery_uris.add(best.uri)

        # Pass 2: match non-spoiler background soundtracks with remaining time budget.
        remaining = deadline - time.monotonic()
        if not bg_unmatched or rate_limited or remaining <= 0.25:
            return

        bg_lookups: dict[tuple[str, str], str] = {}
        for _, target in bg_unmatched:
            raw = target.query.strip()
            key = (target.kind, raw.lower())
            if key not in cache:
                bg_lookups.setdefault(key, raw)

        if bg_lookups:
            bg_cache, _ = await self._run_track_lookups(
                bg_lookups,
                track_searcher,
                deadline_seconds=remaining,
            )
            cache.update(bg_cache)

        for q, target in bg_unmatched:
            forbidden = used_uris | mystery_uris
            candidates = cache.get((target.kind, target.query.strip().lower())) or []
            best: TrackRef | None = None
            if target.kind == "song":
                avail = [c for c in candidates if c.uri not in forbidden]
                best = match_track(target.query, avail, fallback_top_result=True)
            elif target.kind == "artist":
                best = match_artist_track(
                    target.query,
                    candidates,
                    exclude_uris=forbidden,
                    mystery_uris=mystery_uris,
                    allow_excluded_fallback=False,
                )
            if best is not None and best.uri not in forbidden:
                apply_matched_track(q, target, best)
                used_uris.add(best.uri)

    async def add_question(self, quiz_id: str, host_id: str, question: Question) -> Question:
        await self.get_quiz_for_host(quiz_id, host_id)
        existing = await self._questions.list_by_quiz(quiz_id)
        question.id = str(uuid.uuid4())
        question.quiz_id = quiz_id
        question.position = len(existing)
        question.validate()
        return await self._questions.create(question)

    async def update_question(self, quiz_id: str, host_id: str, question: Question) -> Question:
        await self.get_quiz_for_host(quiz_id, host_id)
        existing = await self._questions.get(question.id)
        if existing is None or existing.quiz_id != quiz_id:
            raise NotFoundError("Question not found.")
        question.quiz_id = quiz_id
        question.validate()
        return await self._questions.update(question)

    async def delete_question(self, quiz_id: str, host_id: str, question_id: str) -> None:
        await self.get_quiz_for_host(quiz_id, host_id)
        existing = await self._questions.get(question_id)
        if existing is None or existing.quiz_id != quiz_id:
            raise NotFoundError("Question not found.")
        await self._questions.delete(question_id)

    async def reorder_questions(
        self, quiz_id: str, host_id: str, ordered_ids: list[str]
    ) -> list[Question]:
        await self.get_quiz_for_host(quiz_id, host_id)
        return await self._questions.reorder(quiz_id, ordered_ids)

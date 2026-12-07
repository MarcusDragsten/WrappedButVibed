from __future__ import annotations

import csv
import io
import re
from dataclasses import dataclass
from typing import Any

from openpyxl import load_workbook

from wrapped_quiz.domain.entities import WrappedSubmission

FIELD_ALIASES: dict[str, tuple[str, ...]] = {
    "nickname": ("nickname", "name", "player", "navn", "contestant", "alias", "who are you"),
    "genres_count": (
        "genres count",
        "genre count",
        "number of genres",
        "genres listened",
        "different genres",
        "total genres",
    ),
    "songs_count": (
        "songs count",
        "song count",
        "number of songs",
        "songs listened",
        "different songs",
        "total songs",
    ),
    "artists_count": (
        "artists count",
        "artist count",
        "number of artists",
        "artists listened",
        "different artists",
        "total artists",
    ),
    "top_songs": ("top songs", "top 5 songs", "top song", "#1 song", "favorite song", "songs"),
    "top_song_play_count": ("play count", "streams", "times played", "song plays"),
    "top_artists": ("top artists", "top 5 artists", "top artist", "#1 artist", "artists"),
    "top_genres": ("top genres", "top 5 genres", "top genre", "genres", "genre"),
    "minutes_listened": ("minutes listened", "total minutes", "minutes", "listening time"),
    "top_album": ("top album", "album"),
    "top_podcast": ("top podcast", "podcast"),
    "intro_track": ("intro track", "first song", "first track", "2026 intro"),
    "listening_age": ("listening age", "age 2.0", "music age"),
    "sound_status": ("sound status", "relationship status", "archetype"),
    "listening_place": ("listening place", "atmospheric", "vibe place"),
    "year_as_book": ("year as a book", "book title", "book"),
    "listening_power": ("listening power", "trading card power", "power"),
    "top_artist_global_fan_rank": (
        "global fan",
        "fan nr",
        "fan #",
        "fan number",
        "fan rank",
    ),
    "top_artist_rank_pct": ("rank", "percentile", "top %", "listener %", "global rank"),
    "audio_twin_location": ("audio twin location", "audio twin", "twin city", "twin country"),
    "audio_twin_gift_song": ("gift song", "twin song", "audio twin song"),
}


@dataclass(frozen=True)
class TabularPreview:
    headers: list[str]
    sample_rows: list[dict[str, str]]
    total_rows: int
    suggested_mapping: dict[str, str]


@dataclass(frozen=True)
class ImportResult:
    submissions: list[WrappedSubmission]
    row_errors: list[dict[str, Any]]


def _norm_header(header: str) -> str:
    return re.sub(r"\s+", " ", header.strip().lower())


def _parse_raw_table(filename: str, data: bytes) -> tuple[list[str], list[dict[str, str]]]:
    lower = filename.lower()
    if lower.endswith(".xlsx"):
        wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        ws = wb.active
        if ws is None:
            raise ValueError("Excel workbook has no active sheet.")
        rows_iter = ws.iter_rows(values_only=True)
        raw_headers = next(rows_iter, None)
        if not raw_headers:
            raise ValueError("Excel sheet is empty.")
        headers = [str(h).strip() if h is not None else "" for h in raw_headers]
        rows: list[dict[str, str]] = []
        for raw in rows_iter:
            if not any(cell is not None and str(cell).strip() for cell in raw):
                continue
            row = {
                headers[i]: (str(raw[i]).strip() if i < len(raw) and raw[i] is not None else "")
                for i in range(len(headers))
                if headers[i]
            }
            rows.append(row)
        wb.close()
        return [h for h in headers if h], rows

    if lower.endswith(".csv"):
        text = data.decode("utf-8-sig")
        sample = text[:4096]
        try:
            dialect = csv.Sniffer().sniff(sample, delimiters=",;\t")
        except csv.Error:
            dialect = csv.excel
        reader = csv.DictReader(io.StringIO(text), dialect=dialect)
        if not reader.fieldnames:
            raise ValueError("CSV file has no header row.")
        headers = [h.strip() for h in reader.fieldnames if h and h.strip()]
        rows = []
        for raw_row in reader:
            cleaned = {
                k.strip(): (v.strip() if isinstance(v, str) else "")
                for k, v in raw_row.items()
                if k and k.strip()
            }
            if any(cleaned.values()):
                rows.append(cleaned)
        return headers, rows

    raise ValueError("Only .csv and .xlsx files are supported.")


def suggest_column_mapping(headers: list[str]) -> dict[str, str]:
    mapping: dict[str, str] = {}
    used_headers: set[str] = set()
    for field, aliases in FIELD_ALIASES.items():
        for header in headers:
            if header in used_headers:
                continue
            nh = _norm_header(header)
            if any(alias in nh for alias in aliases):
                mapping[field] = header
                used_headers.add(header)
                break
    return mapping


def preview_tabular_file(filename: str, data: bytes) -> TabularPreview:
    headers, rows = _parse_raw_table(filename, data)
    return TabularPreview(
        headers=headers,
        sample_rows=rows[:5],
        total_rows=len(rows),
        suggested_mapping=suggest_column_mapping(headers),
    )


def _split_list(val: str) -> list[str]:
    if not val:
        return []
    parts = re.split(r"[;\n]|,(?!\s*\d{3}\b)", val)
    return [p.strip() for p in parts if p.strip()][:5]


def _parse_int(val: str) -> int | None:
    if not val:
        return None
    cleaned = re.sub(r"[^\d]", "", val)
    return int(cleaned) if cleaned else None


def _parse_float(val: str) -> float | None:
    if not val:
        return None
    cleaned = val.replace("%", "").replace(",", ".").strip()
    m = re.search(r"\d+(?:\.\d+)?", cleaned)
    return float(m.group(0)) if m else None


def parse_tabular_submissions(
    filename: str,
    data: bytes,
    column_mapping: dict[str, str],
    quiz_id: str,
) -> ImportResult:
    _, rows = _parse_raw_table(filename, data)
    submissions: list[WrappedSubmission] = []
    row_errors: list[dict[str, Any]] = []

    def get_val(row: dict[str, str], field: str) -> str:
        col = column_mapping.get(field)
        return row.get(col, "").strip() if col else ""

    for idx, row in enumerate(rows, start=2):  # 1-based with header row at 1
        try:
            sub = WrappedSubmission(
                id="",
                quiz_id=quiz_id,
                nickname=get_val(row, "nickname"),
                top_songs=_split_list(get_val(row, "top_songs")),
                top_song_play_count=_parse_int(get_val(row, "top_song_play_count")),
                top_artists=_split_list(get_val(row, "top_artists")),
                top_genres=_split_list(get_val(row, "top_genres")),
                genres_count=_parse_int(get_val(row, "genres_count")),
                songs_count=_parse_int(get_val(row, "songs_count")),
                artists_count=_parse_int(get_val(row, "artists_count")),
                minutes_listened=_parse_int(get_val(row, "minutes_listened")),
                top_album=get_val(row, "top_album") or None,
                top_podcast=get_val(row, "top_podcast") or None,
                intro_track=get_val(row, "intro_track") or None,
                listening_age=_parse_int(get_val(row, "listening_age")),
                sound_status=get_val(row, "sound_status") or None,
                listening_place=get_val(row, "listening_place") or None,
                year_as_book=get_val(row, "year_as_book") or None,
                listening_power=_parse_int(get_val(row, "listening_power")),
                top_artist_rank_pct=_parse_float(get_val(row, "top_artist_rank_pct")),
                top_artist_global_fan_rank=_parse_int(get_val(row, "top_artist_global_fan_rank")),
                audio_twin_location=get_val(row, "audio_twin_location") or None,
                audio_twin_gift_song=get_val(row, "audio_twin_gift_song") or None,
            )
            sub.validate()
            submissions.append(sub)
        except ValueError as exc:
            row_errors.append({"row": idx, "nickname": get_val(row, "nickname"), "error": str(exc)})

    return ImportResult(submissions=submissions, row_errors=row_errors)

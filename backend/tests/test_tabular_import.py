from __future__ import annotations

import io

from openpyxl import Workbook

from wrapped_quiz.infrastructure.tabular_import import (
    parse_tabular_submissions,
    preview_tabular_file,
)


def test_csv_preview_and_import_reports_bad_rows() -> None:
    csv_bytes = (
        b"Name,Top 5 Songs,Top Artist,Total Minutes,Listening Age 2.0,"
        b"Sound Status,Listening Power\n"
        b"Astrid,Midnight City; Blinding Lights,M83,42500,29,Long-Distance Relationship,880\n"
        b"BadRow,,,,,,\n"
        b"Henrik,Bohemian Rhapsody,Queen,68200,54,Single,940\n"
    )

    preview = preview_tabular_file("forms_export.csv", csv_bytes)
    assert preview.total_rows == 3
    assert preview.suggested_mapping["nickname"] == "Name"
    assert preview.suggested_mapping["top_songs"] == "Top 5 Songs"
    assert preview.suggested_mapping["minutes_listened"] == "Total Minutes"
    assert preview.suggested_mapping["listening_age"] == "Listening Age 2.0"

    result = parse_tabular_submissions(
        "forms_export.csv", csv_bytes, preview.suggested_mapping, quiz_id="q1"
    )
    assert len(result.submissions) == 2
    assert len(result.row_errors) == 1
    assert result.row_errors[0]["row"] == 3
    assert result.submissions[0].top_songs == ["Midnight City", "Blinding Lights"]
    assert result.submissions[0].listening_power == 880


def test_xlsx_preview_and_import() -> None:
    wb = Workbook()
    ws = wb.active
    ws.append(["Nickname", "Top Song", "Minutes Listened", "Year as a Book", "Audio Twin Location"])
    ws.append(["Nora", "Espresso", 31400, "Iced Latte Summer", "Melbourne, Australia"])
    ws.append(["Lars", "Take On Me", 22000, "Nordic Synth Odyssey", "Oslo, Norway"])
    buf = io.BytesIO()
    wb.save(buf)
    xlsx_bytes = buf.getvalue()

    preview = preview_tabular_file("wrapped2026.xlsx", xlsx_bytes)
    assert preview.total_rows == 2
    assert preview.suggested_mapping["nickname"] == "Nickname"
    assert preview.suggested_mapping["year_as_book"] == "Year as a Book"

    res = parse_tabular_submissions(
        "wrapped2026.xlsx", xlsx_bytes, preview.suggested_mapping, quiz_id="q1"
    )
    assert len(res.submissions) == 2
    assert not res.row_errors
    assert res.submissions[0].year_as_book == "Iced Latte Summer"
    assert res.submissions[1].audio_twin_location == "Oslo, Norway"


def test_csv_import_maps_counts_and_global_fan_rank_without_colliding_with_lists() -> None:
    csv_bytes = (
        b"Nickname,Number of Genres,Top 5 Genres,Number of Songs,Top 5 Songs,"
        b"Number of Artists,Top 5 Artists,Top Listener %,Global Fan #\n"
        b"Astrid,142,Synthpop; Indie Pop,2400,Midnight City - M83,810,M83; Daft Punk,0.5%,412\n"
        b"Henrik,18,Classic Rock,900,Bohemian Rhapsody,210,Queen,2%,2 628 758\n"
    )
    preview = preview_tabular_file("wrapped2026_full.csv", csv_bytes)
    assert preview.suggested_mapping["genres_count"] == "Number of Genres"
    assert preview.suggested_mapping["top_genres"] == "Top 5 Genres"
    assert preview.suggested_mapping["songs_count"] == "Number of Songs"
    assert preview.suggested_mapping["top_songs"] == "Top 5 Songs"
    assert preview.suggested_mapping["artists_count"] == "Number of Artists"
    assert preview.suggested_mapping["top_artists"] == "Top 5 Artists"
    assert preview.suggested_mapping["top_artist_rank_pct"] == "Top Listener %"
    assert preview.suggested_mapping["top_artist_global_fan_rank"] == "Global Fan #"

    res = parse_tabular_submissions(
        "wrapped2026_full.csv", csv_bytes, preview.suggested_mapping, quiz_id="q1"
    )
    assert not res.row_errors
    assert res.submissions[0].genres_count == 142
    assert res.submissions[0].songs_count == 2400
    assert res.submissions[0].artists_count == 810
    assert res.submissions[0].top_artist_global_fan_rank == 412
    assert res.submissions[1].top_artist_global_fan_rank == 2628758


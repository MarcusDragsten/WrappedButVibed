from __future__ import annotations

import asyncio
from pathlib import Path

from fastapi.testclient import TestClient

from wrapped_quiz.domain.entities import WrappedSubmission
from wrapped_quiz.domain.team_wrapped import compute_team_wrapped
from wrapped_quiz.infrastructure.config import Settings
from wrapped_quiz.infrastructure.db import HostSessionORM
from wrapped_quiz.presentation.app import create_app
from wrapped_quiz.presentation.deps import SESSION_COOKIE


def _sub(nickname: str, **kwargs) -> WrappedSubmission:
    return WrappedSubmission(id=f"sub-{nickname}", quiz_id="quiz-1", nickname=nickname, **kwargs)


def test_compute_team_wrapped_full_analytics() -> None:
    submissions = [
        _sub(
            "Astrid",
            minutes_listened=60000,
            songs_count=400,  # high minutes, low songs -> Obsessive Repeater
            artists_count=120,
            genres_count=18,
            listening_age=24,
            sound_status="long-distance relationship",
            top_artists=["The Weeknd", "Daft Punk", "M83"],
            top_songs=["Midnight City - M83", "Blinding Lights - The Weeknd"],
            top_genres=["Synthpop", "Electronic"],
            top_album="After Hours - The Weeknd",
            top_song_play_count=310,
            top_artist_global_fan_rank=420,
            top_artist_rank_pct=0.05,
            listening_power=890,
            listening_place="Oslo, Norway",
            audio_twin_location="Reykjavik, Iceland",
            audio_twin_gift_song="Starboy - The Weeknd",
        ),
        _sub(
            "Henrik",
            minutes_listened=55000,
            songs_count=2200,  # high minutes, high songs -> Heavy Explorer
            artists_count=640,
            genres_count=65,
            listening_age=52,
            sound_status="Long-Distance Relationship",
            top_artists=["the weeknd", "M83", "Queen"],
            top_songs=["Midnight City - M83", "Bohemian Rhapsody - Queen"],
            top_genres=["Synthpop", "Classic Rock"],
            top_album="After Hours - The Weeknd",
            top_song_play_count=95,
            top_artist_global_fan_rank=1500,
            top_artist_rank_pct=0.5,
            listening_power=970,
            listening_place="oslo, norway",
            audio_twin_location="Tokyo, Japan",
            audio_twin_gift_song="Don't Stop Me Now - Queen",
        ),
        _sub(
            "Nora",
            minutes_listened=22000,
            songs_count=1800,  # lower minutes, high songs -> Endless Explorer
            artists_count=510,
            genres_count=40,
            listening_age=31,
            sound_status="Open Relationship",
            top_artists=["Phoebe Bridgers", "The Weeknd"],
            top_songs=["Motion Sickness - Phoebe Bridgers"],
            top_genres=["Indie Folk", "Synthpop"],
            top_song_play_count=45,
            listening_place="Bergen, Norway",
        ),
        _sub(
            "Soren",
            minutes_listened=15000,
            songs_count=350,  # lower minutes, low songs -> Casual Tuner
            artists_count=90,
            genres_count=12,
            listening_age=31,
            sound_status="Single",
            top_artists=["Kvelertak", "Gojira"],
            top_songs=["Mjod - Kvelertak"],
            top_genres=["Black n Roll", "Metal"],
            listening_place="Trondheim, Norway",
            audio_twin_location="Helsinki, Finland",
            audio_twin_gift_song=None,
        ),
    ]

    stats = compute_team_wrapped(submissions)

    # Totals
    assert stats.totals.member_count == 4
    assert stats.totals.minutes_member_count == 4
    assert stats.totals.total_minutes == 152000
    assert stats.totals.total_hours == round(152000 / 60)
    assert stats.totals.total_days == round(152000 / 1440, 1)
    assert stats.totals.avg_minutes == 38000
    assert stats.totals.total_songs_discovered == 4750
    assert stats.totals.total_artists_discovered == 1360
    assert stats.totals.total_genres_explored == 135
    assert stats.totals.avg_listening_age == 34.5

    # Minutes ranking
    assert [e.nickname for e in stats.minutes_ranking.entries] == [
        "Astrid",
        "Henrik",
        "Nora",
        "Soren",
    ]
    assert stats.minutes_ranking.entries[0].pct_of_max == 100.0
    assert stats.minutes_ranking.entries[-1].pct_of_max == 25.0
    assert stats.minutes_ranking.team_avg_minutes == 38000

    # Explorer vs Repeater quadrants
    assert stats.explorer_vs_repeater.x_metric == "songs"
    quads = {p.nickname: p.quadrant for p in stats.explorer_vs_repeater.points}
    assert quads == {
        "Astrid": "Obsessive Repeater",
        "Henrik": "Heavy Explorer",
        "Nora": "Endless Explorer",
        "Soren": "Casual Tuner",
    }
    astrid_pt = next(p for p in stats.explorer_vs_repeater.points if p.nickname == "Astrid")
    assert astrid_pt.ratio_min_per_item == 150.0

    # Listening ages
    assert [e.nickname for e in stats.listening_ages.entries] == [
        "Astrid",
        "Nora",
        "Soren",
        "Henrik",
    ]
    assert stats.listening_ages.youngest is not None
    assert stats.listening_ages.youngest.nickname == "Astrid"
    assert stats.listening_ages.oldest is not None
    assert stats.listening_ages.oldest.nickname == "Henrik"
    assert stats.listening_ages.avg_age == 34.5

    # Sound statuses normalized to canonical labels
    assert stats.sound_statuses[0].status == "Long-Distance Relationship"
    assert stats.sound_statuses[0].count == 2
    assert stats.sound_statuses[0].pct == 50.0
    assert stats.sound_statuses[0].nicknames == ["Astrid", "Henrik"]

    # Awards: Musical Soulmates (2 artists*2 + 1 song*3 + 1 genre*1 + 1 album*2 = 10)
    assert stats.awards.musical_soulmates is not None
    assert stats.awards.musical_soulmates.pair == ("Astrid", "Henrik")
    assert stats.awards.musical_soulmates.score == 10
    assert stats.awards.musical_soulmates.shared_songs == ["Midnight City - M83"]
    assert len(stats.awards.musical_soulmates.shared_artists) == 2
    assert stats.awards.musical_soulmates.shared_album == "After Hours - The Weeknd"

    # Awards: Lone Wolf (Soren shares nothing with anyone)
    assert stats.awards.lone_wolf is not None
    assert stats.awards.lone_wolf.nickname == "Soren"
    assert stats.awards.lone_wolf.total_shared_items == 0
    assert "Kvelertak" in stats.awards.lone_wolf.unique_sample

    # Team Top Artists & Genres
    assert stats.awards.team_top_artists[0].name == "The Weeknd"
    assert stats.awards.team_top_artists[0].count == 3
    assert stats.awards.team_top_genres[0].name == "Synthpop"
    assert stats.awards.team_top_genres[0].count == 3

    # Biggest Superfan & Most Obsessed Loop
    assert stats.awards.biggest_superfan is not None
    assert stats.awards.biggest_superfan.by_global_rank is not None
    assert stats.awards.biggest_superfan.by_global_rank.nickname == "Astrid"
    assert stats.awards.biggest_superfan.by_global_rank.global_fan_rank == 420
    assert stats.awards.biggest_superfan.by_listening_power is not None
    assert stats.awards.biggest_superfan.by_listening_power.nickname == "Henrik"
    assert stats.awards.biggest_superfan.by_listening_power.listening_power == 970

    assert stats.awards.most_obsessed_loop is not None
    assert stats.awards.most_obsessed_loop.nickname == "Astrid"
    assert stats.awards.most_obsessed_loop.play_count == 310
    assert stats.awards.most_obsessed_loop.song == "Midnight City - M83"

    # Superlative callouts
    assert stats.awards.most_minutes is not None and stats.awards.most_minutes.nickname == "Astrid"
    assert stats.awards.most_songs is not None and stats.awards.most_songs.nickname == "Henrik"
    assert stats.awards.most_artists is not None and stats.awards.most_artists.nickname == "Henrik"
    assert stats.awards.most_genres is not None and stats.awards.most_genres.nickname == "Henrik"

    # World Tour locations
    assert stats.locations.listening_places[0].location == "Oslo, Norway"
    assert stats.locations.listening_places[0].nicknames == ["Astrid", "Henrik"]
    assert len(stats.locations.audio_twins) == 3
    assert stats.locations.audio_twins[0].location == "Helsinki, Finland"


def test_explorer_falls_back_to_artists_when_songs_count_missing() -> None:
    submissions = [
        _sub("Alex", minutes_listened=40000, artists_count=500, songs_count=1200),
        _sub("Bea", minutes_listened=20000, artists_count=100),
    ]
    stats = compute_team_wrapped(submissions)
    assert stats.explorer_vs_repeater.x_metric == "artists"
    assert len(stats.explorer_vs_repeater.points) == 2


def test_empty_and_sparse_submissions_handled_cleanly() -> None:
    empty = compute_team_wrapped([])
    assert empty.totals.member_count == 0
    assert empty.totals.total_minutes == 0
    assert empty.totals.avg_minutes is None
    assert empty.totals.avg_listening_age is None
    assert empty.minutes_ranking.entries == []
    assert empty.explorer_vs_repeater.points == []
    assert empty.listening_ages.entries == []
    assert empty.sound_statuses == []
    assert empty.awards.musical_soulmates is None
    assert empty.awards.lone_wolf is None
    assert empty.awards.biggest_superfan is None
    assert empty.awards.most_obsessed_loop is None
    assert empty.locations.listening_places == []
    assert empty.locations.audio_twins == []

    # Single sparse submission with 0 minutes and 0 songs (no division by zero)
    sparse = compute_team_wrapped(
        [
            _sub(
                "Solo",
                minutes_listened=0,
                songs_count=0,
                top_artists=["Only Artist", "only artist"],  # dedup per member
            )
        ]
    )
    assert sparse.totals.member_count == 1
    assert sparse.minutes_ranking.entries[0].pct_of_max == 0.0
    assert sparse.explorer_vs_repeater.points[0].ratio_min_per_item is None
    assert sparse.awards.lone_wolf is None
    assert len(sparse.awards.team_top_artists) == 1
    assert sparse.awards.team_top_artists[0].count == 1


def test_team_wrapped_api_and_ws_quiz_id(tmp_path: Path) -> None:
    db_file = tmp_path / "team_wrapped.db"
    cfg = Settings(
        database_url=f"sqlite+aiosqlite:///{db_file}",
        app_secret="test-secret-key-for-unit-tests-only",
        dev_host_passphrase="secret-pass",
        spotify_client_id="",
    )
    app = create_app(settings=cfg)

    with TestClient(app) as client:
        # Unauthenticated request rejected
        assert client.get("/api/quizzes/missing/team-wrapped").status_code == 401

        # Host login & quiz setup
        assert (
            client.post(
                "/api/auth/dev-login",
                json={"passphrase": "secret-pass", "display_name": "Host A"},
            ).status_code
            == 200
        )
        quiz = client.post("/api/quizzes", json={"title": "Team Sync 2026"}).json()
        quiz_id = quiz["id"]
        token = quiz["intake_token"]

        assert client.get("/api/quizzes/does-not-exist/team-wrapped").status_code == 404

        for payload in [
            {
                "nickname": "Mia",
                "minutes_listened": 48000,
                "songs_count": 900,
                "listening_age": 27,
                "top_artists": ["Daft Punk", "Justice"],
                "sound_status": "Married",
                "listening_place": "Paris",
            },
            {
                "nickname": "Leo",
                "minutes_listened": 32000,
                "songs_count": 1500,
                "listening_age": 35,
                "top_artists": ["Daft Punk", "Phoenix"],
                "sound_status": "Single",
                "audio_twin_location": "Lyon",
                "audio_twin_gift_song": "Lisztomania - Phoenix",
            },
        ]:
            assert client.post(f"/api/intake/{token}", json=payload).status_code == 201

        res = client.get(f"/api/quizzes/{quiz_id}/team-wrapped")
        assert res.status_code == 200
        body = res.json()
        assert body["quiz_id"] == quiz_id
        assert body["quiz_title"] == "Team Sync 2026"
        assert body["totals"]["member_count"] == 2
        assert body["totals"]["total_minutes"] == 80000
        assert body["awards"]["musical_soulmates"]["pair"] == ["Mia", "Leo"]
        assert body["awards"]["team_top_artists"][0]["name"] == "Daft Punk"
        assert body["locations"]["listening_places"][0]["location"] == "Paris"
        assert body["locations"]["audio_twins"][0]["location"] == "Lyon"

        # Generate a question & verify WS host state includes quiz_id for Podium link
        gen = client.post(
            f"/api/quizzes/{quiz_id}/questions/generate",
            json={"max_questions": 2, "replace_existing": True, "seed": 1},
        )
        assert gen.status_code == 200
        game = client.post("/api/games", json={"quiz_id": quiz_id}).json()
        with client.websocket_connect(
            f"/ws/host/{game['pin']}?token={game['host_token']}"
        ) as host_ws:
            state = host_ws.receive_json()
            assert state["quiz_id"] == quiz_id

        # Another host cannot access Host A's Team Wrapped
        async def _seed_other_host() -> None:
            async with app.state.db.session_factory() as session:
                session.add(
                    HostSessionORM(
                        id="other-host-session",
                        host_id="spotify:other-host",
                        display_name="Host B",
                        auth_mode="spotify",
                    )
                )
                await session.commit()

        asyncio.run(_seed_other_host())
        client.cookies.set(SESSION_COOKIE, "other-host-session")
        assert client.get(f"/api/quizzes/{quiz_id}/team-wrapped").status_code == 403

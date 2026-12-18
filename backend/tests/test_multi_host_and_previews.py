from __future__ import annotations

import base64
import time
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from wrapped_quiz.infrastructure.audio_preview import (
    AudioPreviewResolver,
    pick_best_preview_url,
    validate_preview_url,
)
from wrapped_quiz.infrastructure.config import Settings
from wrapped_quiz.infrastructure.db import (
    HostAccountORM,
    HostSessionORM,
    QuestionORM,
    QuizORM,
    SubmissionORM,
)
from wrapped_quiz.infrastructure.spotify import SpotifyClient
from wrapped_quiz.presentation.app import create_app

APPLE_PREVIEW_URL = (
    "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview116/v4/aa/bb/cc/"
    "mzaf_1234567890.plus.aac.p.m4a"
)


def _mock_spotify_client() -> tuple[SpotifyClient, dict[str, int]]:
    counts = {"token": 0, "search": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        if str(request.url) == "https://accounts.spotify.com/api/token":
            counts["token"] += 1
            auth = request.headers.get("authorization", "")
            expected = base64.b64encode(b"cid:csecret").decode("ascii")
            assert auth == f"Basic {expected}"
            assert "grant_type=client_credentials" in request.content.decode("utf-8")
            return httpx.Response(
                200,
                json={"access_token": f"app-tok-{counts['token']}", "expires_in": 3600},
            )
        if request.url.path == "/v1/search":
            counts["search"] += 1
            assert request.headers.get("authorization", "").startswith("Bearer app-tok-")
            q = request.url.params.get("q", "")
            search_type = request.url.params.get("type", "track")
            if search_type == "album":
                return httpx.Response(
                    200,
                    json={
                        "albums": {
                            "items": [
                                {
                                    "name": "Hurry Up, We're Dreaming",
                                    "artists": [{"name": "M83"}],
                                    "images": [{"url": "https://i.scdn.co/image/album1"}],
                                }
                            ]
                        }
                    },
                )
            if "midnight" in q.lower():
                return httpx.Response(
                    200,
                    json={
                        "tracks": {
                            "items": [
                                {
                                    "uri": "spotify:track:midnight123",
                                    "name": "Midnight City",
                                    "artists": [{"name": "M83"}],
                                    "album": {
                                        "name": "Hurry Up, We're Dreaming",
                                        "images": [{"url": "https://i.scdn.co/image/midnight"}],
                                    },
                                    "external_urls": {
                                        "spotify": "https://open.spotify.com/track/midnight123"
                                    },
                                }
                            ]
                        }
                    },
                )
            return httpx.Response(
                200,
                json={
                    "tracks": {
                        "items": [
                            {
                                "uri": "spotify:track:bohemian123",
                                "name": "Bohemian Rhapsody",
                                "artists": [{"name": "Queen"}],
                                "album": {
                                    "name": "A Night at the Opera",
                                    "images": [{"url": "https://i.scdn.co/image/queen"}],
                                },
                                "external_urls": {
                                    "spotify": "https://open.spotify.com/track/bohemian123"
                                },
                            }
                        ]
                    }
                },
            )
        return httpx.Response(404, json={"error": "unexpected"})

    client = SpotifyClient(
        client_id="cid",
        client_secret="csecret",
        redirect_uri="http://127.0.0.1:8000/api/auth/spotify/callback",
        transport=httpx.MockTransport(handler),
    )
    return client, counts


def _mock_preview_resolver() -> tuple[AudioPreviewResolver, dict[str, int]]:
    counts = {"itunes": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        counts["itunes"] += 1
        term = request.url.params.get("term", "").lower()
        if "midnight" in term:
            return httpx.Response(
                200,
                json={
                    "results": [
                        {
                            "trackName": "Midnight City (Karaoke Version)",
                            "artistName": "Karaoke Kings",
                            "previewUrl": "https://is1-ssl.mzstatic.com/karaoke.m4a",
                        },
                        {
                            "trackName": "Midnight City",
                            "artistName": "M83",
                            "previewUrl": APPLE_PREVIEW_URL,
                        },
                    ]
                },
            )
        return httpx.Response(200, json={"results": []})

    return AudioPreviewResolver(transport=httpx.MockTransport(handler)), counts


def _make_app(
    tmp_path: Path,
    *,
    spotify_client: SpotifyClient | None = None,
    audio_preview_resolver: AudioPreviewResolver | None = None,
    client_id: str = "cid",
    client_secret: str = "csecret",
    host_signup_code: str = "",
):
    cfg = Settings(
        database_url=f"sqlite+aiosqlite:///{tmp_path / 'multi_host.db'}",
        app_secret="test-secret-key-for-unit-tests-only",
        dev_host_passphrase="",
        spotify_client_id=client_id,
        spotify_client_secret=client_secret,
        host_signup_code=host_signup_code,
    )
    return create_app(
        settings=cfg,
        spotify_client=spotify_client,
        audio_preview_resolver=audio_preview_resolver,
    )


def test_host_account_register_login_duplicate_and_ownership(tmp_path: Path) -> None:
    app = _make_app(tmp_path, client_id="", client_secret="")
    with TestClient(app) as client:
        # Unauthenticated check
        me = client.get("/api/auth/me")
        assert me.status_code == 200
        assert me.json()["authenticated"] is False
        assert me.json()["spotify_catalog_available"] is False

        # Short password rejected (422)
        bad_pw = client.post(
            "/api/auth/register",
            json={"username": "alice", "password": "short"},
        )
        assert bad_pw.status_code == 422

        # Register succeeds and sets session cookie
        reg = client.post(
            "/api/auth/register",
            json={
                "username": "Alice.Host",
                "password": "super-secret-password",
                "display_name": "DJ Alice",
            },
        )
        assert reg.status_code == 201
        body = reg.json()
        assert body["auth_mode"] == "account"
        assert body["display_name"] == "DJ Alice"
        assert body["spotify_connected"] is False
        assert body["spotify_catalog_available"] is False
        host_id = body["host_id"]
        assert host_id.startswith("account:")

        # Duplicate username (different case + spaces) -> 409
        dup = client.post(
            "/api/auth/register",
            json={"username": "  alice.host ", "password": "another-password"},
        )
        assert dup.status_code == 409

        # Create a quiz under this account
        q_res = client.post("/api/quizzes", json={"title": "Alice's Wrapped"})
        assert q_res.status_code == 201
        quiz_id = q_res.json()["id"]

        # Logout and verify wrong password / unknown user return identical generic 401
        assert client.post("/api/auth/logout").status_code == 200
        wrong_pw = client.post(
            "/api/auth/login",
            json={"username": "alice.host", "password": "wrong-password"},
        )
        unknown_user = client.post(
            "/api/auth/login",
            json={"username": "nobody_here", "password": "wrong-password"},
        )
        assert wrong_pw.status_code == 401
        assert unknown_user.status_code == 401
        assert wrong_pw.json()["detail"] == unknown_user.json()["detail"]

        # Valid login restores exact host_id and quiz ownership
        login = client.post(
            "/api/auth/login",
            json={"username": "ALICE.HOST", "password": "super-secret-password"},
        )
        assert login.status_code == 200
        assert login.json()["host_id"] == host_id
        quizzes = client.get("/api/quizzes").json()
        assert [q["id"] for q in quizzes] == [quiz_id]


@pytest.mark.asyncio
async def test_client_credentials_token_caching_and_expiry_refresh() -> None:
    spotify, counts = _mock_spotify_client()
    assert spotify.has_client_credentials is True

    t1 = await spotify.get_app_access_token()
    t2 = await spotify.get_app_access_token()
    assert t1 == "app-tok-1"
    assert t2 == "app-tok-1"
    assert counts["token"] == 1

    # Simulate token inside 60s safety window -> refreshes cleanly
    spotify._app_token_expires_at = time.monotonic() + 30
    t3 = await spotify.get_app_access_token()
    assert t3 == "app-tok-2"
    assert counts["token"] == 2
    await spotify.aclose()


def test_non_spotify_host_gets_catalog_fallback_but_private_endpoints_stay_locked(
    tmp_path: Path,
) -> None:
    spotify, counts = _mock_spotify_client()
    app = _make_app(tmp_path, spotify_client=spotify)

    with TestClient(app) as client:
        reg = client.post(
            "/api/auth/register",
            json={"username": "bob_host", "password": "password1234"},
        )
        assert reg.status_code == 201
        assert reg.json()["spotify_connected"] is False
        assert reg.json()["spotify_catalog_available"] is True

        # 1. GET /api/spotify/search works via Client Credentials fallback
        search = client.get("/api/spotify/search", params={"q": "Midnight City"})
        assert search.status_code == 200
        assert search.json()[0]["uri"] == "spotify:track:midnight123"
        assert counts["token"] == 1

        # 2. Create quiz + 2 submissions
        quiz = client.post("/api/quizzes", json={"title": "Team 2026"}).json()
        quiz_id = quiz["id"]
        intake = quiz["intake_token"]
        for sub in [
            {
                "nickname": "Astrid",
                "top_songs": ["Midnight City - M83"],
                "top_album": "Hurry Up, We're Dreaming - M83",
                "top_artists": ["M83"],
                "minutes_listened": 42000,
            },
            {
                "nickname": "Henrik",
                "top_songs": ["Bohemian Rhapsody - Queen"],
                "top_album": "A Night at the Opera - Queen",
                "top_artists": ["Queen"],
                "minutes_listened": 60000,
            },
        ]:
            assert client.post(f"/api/intake/{intake}", json=sub).status_code == 201

        # 3. Question generation auto-matches tracks via Client Credentials
        gen = client.post(
            f"/api/quizzes/{quiz_id}/questions/generate",
            json={"max_questions": 8, "auto_search_spotify": True, "seed": 1},
        )
        assert gen.status_code == 200
        qs = gen.json()
        assert any(q.get("track") and q["track"]["uri"].startswith("spotify:track:") for q in qs)

        # 4. Submission audit verifies songs against Spotify catalog
        audit = client.post(
            f"/api/quizzes/{quiz_id}/submissions/audit",
            json={"check_spotify": True},
        )
        assert audit.status_code == 200
        audit_body = audit.json()
        assert audit_body["spotify_connected"] is True
        assert len(audit_body["spotify_checks"]) >= 2
        assert audit_body["matched_count"] >= 2

        # 5. Office Mixtape resolves covers & Spotify links
        mix = client.post(
            f"/api/quizzes/{quiz_id}/team-wrapped/mixtape/resolve",
            json={},
        )
        assert mix.status_code == 200
        mix_body = mix.json()
        assert mix_body["spotify_connected"] is True
        assert any(item["track"] is not None for item in mix_body["items"])

        # 6. User-scoped Spotify endpoints MUST still reject non-Spotify hosts with 400
        assert client.get("/api/spotify/playlists").status_code == 400
        assert client.get("/api/spotify/playlists/pl_1/items").status_code == 400
        assert (
            client.post(f"/api/quizzes/{quiz_id}/team-wrapped/playlist", json={}).status_code == 400
        )
        assert client.get("/api/auth/spotify/token").status_code == 400
        assert (
            client.post(
                f"/api/quizzes/{quiz_id}/questions/generate",
                json={"playlist_id": "pl_1"},
            ).status_code
            == 400
        )


def test_audio_preview_url_allowlist_and_matcher() -> None:
    assert validate_preview_url(APPLE_PREVIEW_URL) == APPLE_PREVIEW_URL
    assert (
        validate_preview_url("https://is1-ssl.mzstatic.com/image/thumb/sample.m4a")
        == "https://is1-ssl.mzstatic.com/image/thumb/sample.m4a"
    )
    for bad in [
        None,
        "",
        "http://audio-ssl.itunes.apple.com/preview.m4a",
        "javascript:alert(1)",
        "data:audio/mpeg;base64,AAAA",
        "https://evil.example.com/preview.m4a",
        "https://audio-ssl.itunes.apple.com.evil.com/preview.m4a",
        "https://apple.com/preview.m4a",
        "https://audio-ssl.itunes.apple.com:8443/preview.m4a",
        "https://user@audio-ssl.itunes.apple.com/preview.m4a",
        "https://audio-ssl.itunes.apple.com/a/../secret.m4a",
    ]:
        assert validate_preview_url(bad) is None, f"Expected rejection for {bad!r}"

    # Prefers original artist recording over karaoke cover
    picked = pick_best_preview_url(
        [
            {
                "trackName": "Midnight City (Karaoke Tribute)",
                "artistName": "Pro Karaoke Band",
                "previewUrl": "https://is1-ssl.mzstatic.com/karaoke.m4a",
            },
            {
                "trackName": "Midnight City",
                "artistName": "M83",
                "previewUrl": APPLE_PREVIEW_URL,
            },
        ],
        title="Midnight City",
        artist="M83",
    )
    assert picked == APPLE_PREVIEW_URL

    # Rejects completely unrelated tracks
    assert (
        pick_best_preview_url(
            [
                {
                    "trackName": "Totally Different Song",
                    "artistName": "Unknown Band",
                    "previewUrl": APPLE_PREVIEW_URL,
                }
            ],
            title="Midnight City",
            artist="M83",
        )
        is None
    )


def test_spoiler_shield_safe_game_preview_and_audio_preview_endpoints(tmp_path: Path) -> None:
    resolver, counts = _mock_preview_resolver()
    app = _make_app(tmp_path, audio_preview_resolver=resolver, client_id="", client_secret="")

    with TestClient(app) as host_client, TestClient(app) as other_client:
        # Unauthenticated calls rejected
        unauth = host_client.get("/api/audio/preview", params={"title": "Midnight City"})
        assert unauth.status_code == 401

        # Register Host A and Host B
        assert (
            host_client.post(
                "/api/auth/register",
                json={"username": "host_a", "password": "password1234"},
            ).status_code
            == 201
        )
        assert (
            other_client.post(
                "/api/auth/register",
                json={"username": "host_b", "password": "password1234"},
            ).status_code
            == 201
        )

        # Direct studio/mixtape preview endpoint works and caches iTunes lookup
        p1 = host_client.get(
            "/api/audio/preview", params={"title": "Midnight City", "artist": "M83"}
        )
        assert p1.status_code == 200
        assert p1.json() == {"preview_url": APPLE_PREVIEW_URL}
        p2 = host_client.get(
            "/api/audio/preview", params={"title": "midnight city", "artist": "m83"}
        )
        assert p2.json() == {"preview_url": APPLE_PREVIEW_URL}
        assert counts["itunes"] == 1

        # Create quiz + spoiler-shielded question with track + launch game
        quiz_id = host_client.post("/api/quizzes", json={"title": "Mystery Night"}).json()["id"]
        q = host_client.post(
            f"/api/quizzes/{quiz_id}/questions",
            json={
                "category": "top_song_mystery",
                "kind": "multiple_choice",
                "prompt": "Whose #1 song is this?",
                "options": ["Astrid", "Henrik"],
                "correct_option_index": 0,
                "spoiler_shield": True,
                "track": {
                    "uri": "spotify:track:midnight123",
                    "name": "Midnight City",
                    "artist": "M83",
                    "start_ms": 0,
                },
            },
        ).json()
        game = host_client.post("/api/games", json={"quiz_id": quiz_id}).json()
        pin = game["pin"]

        # Owner host gets ONLY preview_url (never name/artist/artwork)
        gp = host_client.get(f"/api/games/{pin}/questions/{q['id']}/preview")
        assert gp.status_code == 200
        gp_json = gp.json()
        assert gp_json == {"preview_url": APPLE_PREVIEW_URL}
        assert set(gp_json.keys()) == {"preview_url"}

        # Another host cannot query Host A's room preview
        forbidden = other_client.get(f"/api/games/{pin}/questions/{q['id']}/preview")
        assert forbidden.status_code == 403


def test_host_signup_invite_code_required_and_optional(tmp_path: Path) -> None:
    open_app = _make_app(tmp_path / "open", client_id="", client_secret="")
    (tmp_path / "open").mkdir()
    with TestClient(open_app) as client:
        assert client.get("/api/auth/me").json()["signup_invite_required"] is False
        assert (
            client.post(
                "/api/auth/register",
                json={"username": "open_host", "password": "password1234"},
            ).status_code
            == 201
        )

    gated_dir = tmp_path / "gated"
    gated_dir.mkdir()
    gated_app = _make_app(
        gated_dir,
        client_id="",
        client_secret="",
        host_signup_code="team-secret-2026",
    )
    with TestClient(gated_app) as client:
        assert client.get("/api/auth/me").json()["signup_invite_required"] is True

        missing = client.post(
            "/api/auth/register",
            json={"username": "invited_host", "password": "password1234"},
        )
        assert missing.status_code == 403

        wrong = client.post(
            "/api/auth/register",
            json={
                "username": "invited_host",
                "password": "password1234",
                "invite_code": "wrong-code",
            },
        )
        assert wrong.status_code == 403

        valid = client.post(
            "/api/auth/register",
            json={
                "username": "invited_host",
                "password": "password1234",
                "invite_code": "team-secret-2026",
            },
        )
        assert valid.status_code == 201


def test_host_username_rejects_email_and_bad_handles(tmp_path: Path) -> None:
    app = _make_app(tmp_path, client_id="", client_secret="")
    with TestClient(app) as client:
        email_res = client.post(
            "/api/auth/register",
            json={"username": "astrid@team.com", "password": "password1234"},
        )
        assert email_res.status_code == 400
        assert "email" in email_res.json()["detail"].lower()

        bad_start = client.post(
            "/api/auth/register",
            json={"username": ".leadingdot", "password": "password1234"},
        )
        assert bad_start.status_code == 400

        ok = client.post(
            "/api/auth/register",
            json={"username": "dj.astrid_26", "password": "password1234"},
        )
        assert ok.status_code == 201


@pytest.mark.asyncio
async def test_delete_host_account_cascades_sessions_quizzes_submissions_and_questions(
    tmp_path: Path,
) -> None:
    app = _make_app(tmp_path, client_id="", client_secret="")
    with (
        TestClient(app) as host_a,
        TestClient(app) as host_a_second_session,
        TestClient(app) as host_b,
    ):
        reg_a = host_a.post(
            "/api/auth/register",
            json={"username": "delete_me", "password": "password1234"},
        )
        assert reg_a.status_code == 201
        host_a_id = reg_a.json()["host_id"]
        assert (
            host_a_second_session.post(
                "/api/auth/login",
                json={"username": "delete_me", "password": "password1234"},
            ).status_code
            == 200
        )
        assert (
            host_b.post(
                "/api/auth/register",
                json={"username": "keep_me", "password": "password1234"},
            ).status_code
            == 201
        )

        # Host A creates a quiz with a submission and a question
        quiz_a = host_a.post("/api/quizzes", json={"title": "Doomed Quiz"}).json()
        assert (
            host_a.post(
                f"/api/intake/{quiz_a['intake_token']}",
                json={"nickname": "Astrid", "top_songs": ["Midnight City - M83"]},
            ).status_code
            == 201
        )
        assert (
            host_a.post(
                f"/api/quizzes/{quiz_a['id']}/questions",
                json={
                    "category": "top_song_mystery",
                    "kind": "multiple_choice",
                    "prompt": "Whose #1 song?",
                    "options": ["Astrid", "Henrik"],
                    "correct_option_index": 0,
                },
            ).status_code
            == 201
        )

        # Host B creates a quiz that must survive Host A's deletion
        quiz_b = host_b.post("/api/quizzes", json={"title": "Safe Quiz"}).json()
        assert (
            host_b.post(
                f"/api/intake/{quiz_b['intake_token']}",
                json={"nickname": "Henrik", "top_songs": ["Bohemian Rhapsody - Queen"]},
            ).status_code
            == 201
        )

        # Host A deletes account
        deleted = host_a.delete("/api/auth/account")
        assert deleted.status_code == 200
        assert deleted.json() == {"ok": True}

        # Both sessions for Host A are invalidated and login fails
        assert host_a.get("/api/auth/me").json()["authenticated"] is False
        assert host_a_second_session.get("/api/auth/me").json()["authenticated"] is False
        assert (
            host_a.post(
                "/api/auth/login",
                json={"username": "delete_me", "password": "password1234"},
            ).status_code
            == 401
        )

        # Host B and their data remain intact
        assert [q["id"] for q in host_b.get("/api/quizzes").json()] == [quiz_b["id"]]

        # Verify SQLite rows for Host A were completely removed (even without FK pragma)
        async with app.state.db.session_factory() as session:
            assert (
                await session.scalar(
                    select(func.count())
                    .select_from(HostAccountORM)
                    .where(HostAccountORM.username == "delete_me")
                )
                == 0
            )
            assert (
                await session.scalar(
                    select(func.count())
                    .select_from(QuizORM)
                    .where(QuizORM.id == quiz_a["id"])
                )
                == 0
            )
            assert (
                await session.scalar(
                    select(func.count())
                    .select_from(SubmissionORM)
                    .where(SubmissionORM.quiz_id == quiz_a["id"])
                )
                == 0
            )
            assert (
                await session.scalar(
                    select(func.count())
                    .select_from(QuestionORM)
                    .where(QuestionORM.quiz_id == quiz_a["id"])
                )
                == 0
            )
            assert (
                await session.scalar(
                    select(func.count())
                    .select_from(HostSessionORM)
                    .where(HostSessionORM.host_id == host_a_id)
                )
                == 0
            )


def test_auth_rate_limiter_blocks_excessive_requests_with_429_and_retry_after(
    tmp_path: Path,
) -> None:
    app = _make_app(tmp_path, client_id="", client_secret="")
    with TestClient(app) as client:
        headers = {"X-Forwarded-For": "198.51.100.10"}
        for _ in range(10):
            res = client.post(
                "/api/auth/login",
                json={"username": "nobody", "password": "wrong-password"},
                headers=headers,
            )
            assert res.status_code == 401

        blocked = client.post(
            "/api/auth/login",
            json={"username": "nobody", "password": "wrong-password"},
            headers=headers,
        )
        assert blocked.status_code == 429
        assert int(blocked.headers["Retry-After"]) >= 1

        # Spoofing a different leftmost IP while behind the same rightmost proxy IP stays blocked
        spoofed = client.post(
            "/api/auth/register",
            json={"username": "new_user", "password": "password1234"},
            headers={"X-Forwarded-For": "203.0.113.9, 198.51.100.10"},
        )
        assert spoofed.status_code == 429

        # A distinct client IP is unaffected
        other_ip = client.post(
            "/api/auth/register",
            json={"username": "other_ip_host", "password": "password1234"},
            headers={"X-Forwarded-For": "198.51.100.11"},
        )
        assert other_ip.status_code == 201


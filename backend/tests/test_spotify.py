from __future__ import annotations

import httpx
import pytest

from wrapped_quiz.infrastructure.spotify import SpotifyClient, generate_pkce_pair


@pytest.mark.asyncio
async def test_spotify_2026_endpoints_and_search_limit_clamping() -> None:
    seen_requests: list[tuple[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_requests.append((request.method, str(request.url)))
        if request.url.path == "/v1/me/playlists":
            return httpx.Response(
                200,
                json={
                    "items": [
                        {
                            "id": "pl_2026",
                            "name": "Wrapped Party 2026",
                            "owner": {"display_name": "Marcus"},
                            "collaborative": False,
                            "items": {"total": 2},
                            "images": [{"url": "https://img.example/pl.jpg"}],
                        }
                    ]
                },
            )
        if request.url.path == "/v1/playlists/pl_2026/items":
            return httpx.Response(
                200,
                json={
                    "items": [
                        {
                            "item": {
                                "type": "track",
                                "uri": "spotify:track:abc",
                                "name": "Midnight City",
                                "artists": [{"name": "M83"}],
                                "album": {"images": [{"url": "https://img.example/a.jpg"}]},
                                "external_urls": {"spotify": "https://open.spotify.com/track/abc"},
                            }
                        }
                    ],
                    "next": None,
                },
            )
        if request.url.path == "/v1/search":
            assert int(request.url.params["limit"]) <= 10
            return httpx.Response(
                200,
                json={
                    "tracks": {
                        "items": [
                            {
                                "uri": "spotify:track:xyz",
                                "name": "Espresso",
                                "artists": [{"name": "Sabrina Carpenter"}],
                                "album": {"images": []},
                                "external_urls": {"spotify": "https://open.spotify.com/track/xyz"},
                            }
                        ]
                    }
                },
            )
        return httpx.Response(404, json={"error": "not found"})

    client = SpotifyClient(
        client_id="cid",
        redirect_uri="http://127.0.0.1:8000/api/auth/spotify/callback",
        transport=httpx.MockTransport(handler),
    )

    verifier, challenge = generate_pkce_pair()
    auth_url = client.build_authorize_url("state123", challenge)
    assert "code_challenge_method=S256" in auth_url
    assert "streaming" in auth_url
    assert len(verifier) >= 43

    playlists = await client.list_user_playlists("tok")
    assert len(playlists) == 1
    assert playlists[0]["id"] == "pl_2026"

    items = await client.get_playlist_items("tok", "pl_2026")
    assert len(items) == 1
    assert items[0].name == "Midnight City"
    assert any("/v1/playlists/pl_2026/items" in url for _, url in seen_requests)
    assert not any("/tracks" in url for _, url in seen_requests)

    # Requesting limit=50 must be clamped to <= 10 per 2026 Search API
    found = await client.search_tracks("tok", "Espresso", limit=50)
    assert len(found) == 1
    assert found[0].artist == "Sabrina Carpenter"

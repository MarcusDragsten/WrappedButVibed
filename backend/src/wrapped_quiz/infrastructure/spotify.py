from __future__ import annotations

import asyncio
import base64
import hashlib
import secrets
import time
from collections import OrderedDict
from typing import Any
from urllib.parse import urlencode

import httpx

from wrapped_quiz.domain.entities import TrackRef

SPOTIFY_ACCOUNTS_BASE = "https://accounts.spotify.com"
SPOTIFY_API_BASE = "https://api.spotify.com/v1"

SPOTIFY_HOST_SCOPES = (
    "streaming "
    "user-modify-playback-state "
    "user-read-playback-state "
    "playlist-read-private "
    "playlist-read-collaborative "
    "playlist-modify-private"
)


class SpotifyAPIError(Exception):
    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code


def generate_pkce_pair() -> tuple[str, str]:
    verifier = secrets.token_urlsafe(64)[:96]
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
    return verifier, challenge


def _extract_track(raw: dict[str, Any] | None) -> TrackRef | None:
    if not raw or not raw.get("uri"):
        return None
    artists = raw.get("artists") or []
    artist_name = ", ".join(a.get("name", "") for a in artists if a.get("name")) or "Unknown Artist"
    album = raw.get("album") or {}
    images = album.get("images") or []
    image_url = images[0].get("url") if images else None
    album_name = album.get("name") or None
    external_url = (raw.get("external_urls") or {}).get("spotify")
    return TrackRef(
        uri=raw["uri"],
        name=raw.get("name") or "Unknown Track",
        artist=artist_name,
        album_image_url=image_url,
        start_ms=0,
        external_url=external_url,
        album_name=album_name,
    )


class SpotifyClient:
    def __init__(
        self,
        client_id: str,
        redirect_uri: str,
        client_secret: str = "",
        transport: httpx.AsyncBaseTransport | None = None,
        search_cache_ttl_seconds: float = 300.0,
        search_cache_max_entries: int = 500,
    ) -> None:
        self._client_id = client_id
        self._redirect_uri = redirect_uri
        self._client_secret = client_secret
        self._transport = transport
        self._client: httpx.AsyncClient | None = None
        self._search_cache_ttl = search_cache_ttl_seconds
        self._search_cache_max = search_cache_max_entries
        self._search_cache: OrderedDict[tuple[str, int], tuple[float, list[TrackRef]]] = (
            OrderedDict()
        )
        self._app_token: str | None = None
        self._app_token_expires_at: float = 0.0
        self._app_token_lock = asyncio.Lock()

    @property
    def has_client_credentials(self) -> bool:
        return bool(self._client_id.strip() and self._client_secret.strip())

    async def get_app_access_token(self) -> str:
        if not self.has_client_credentials:
            raise SpotifyAPIError(503, "Spotify client credentials are not configured.")

        # Refresh 60s before expiry to avoid racing near token expiration
        if self._app_token and time.monotonic() < self._app_token_expires_at - 60.0:
            return self._app_token

        async with self._app_token_lock:
            if self._app_token and time.monotonic() < self._app_token_expires_at - 60.0:
                return self._app_token

            basic = base64.b64encode(
                f"{self._client_id}:{self._client_secret}".encode()
            ).decode("ascii")
            client = self._http()
            resp = await client.post(
                f"{SPOTIFY_ACCOUNTS_BASE}/api/token",
                data={"grant_type": "client_credentials"},
                headers={"Authorization": f"Basic {basic}"},
            )
            if resp.status_code >= 400:
                raise SpotifyAPIError(
                    resp.status_code,
                    f"Client credentials token fetch failed: {resp.text}",
                )
            payload = resp.json()
            token = payload.get("access_token")
            if not token:
                raise SpotifyAPIError(502, "Spotify returned no access_token.")
            expires_in = int(payload.get("expires_in", 3600))
            self._app_token = token
            self._app_token_expires_at = time.monotonic() + expires_in
            return token

    def _http(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            timeout = httpx.Timeout(10.0, connect=5.0)
            if self._transport is not None:
                self._client = httpx.AsyncClient(timeout=timeout, transport=self._transport)
            else:
                self._client = httpx.AsyncClient(
                    timeout=timeout,
                    limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
                )
        return self._client

    async def aclose(self) -> None:
        if self._client is not None and not self._client.is_closed:
            await self._client.aclose()
        self._client = None

    def build_authorize_url(self, state: str, code_challenge: str) -> str:
        params = {
            "response_type": "code",
            "client_id": self._client_id,
            "scope": SPOTIFY_HOST_SCOPES,
            "redirect_uri": self._redirect_uri,
            "state": state,
            "code_challenge_method": "S256",
            "code_challenge": code_challenge,
        }
        return f"{SPOTIFY_ACCOUNTS_BASE}/authorize?{urlencode(params)}"

    async def exchange_code(self, code: str, code_verifier: str) -> dict[str, Any]:
        data = {
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": self._redirect_uri,
            "client_id": self._client_id,
            "code_verifier": code_verifier,
        }
        if self._client_secret:
            data["client_secret"] = self._client_secret
        client = self._http()
        resp = await client.post(f"{SPOTIFY_ACCOUNTS_BASE}/api/token", data=data)
        if resp.status_code >= 400:
            raise SpotifyAPIError(resp.status_code, f"Token exchange failed: {resp.text}")
        return resp.json()

    async def refresh_access_token(self, refresh_token: str) -> dict[str, Any]:
        data = {
            "grant_type": "refresh_token",
            "refresh_token": refresh_token,
            "client_id": self._client_id,
        }
        if self._client_secret:
            data["client_secret"] = self._client_secret
        client = self._http()
        resp = await client.post(f"{SPOTIFY_ACCOUNTS_BASE}/api/token", data=data)
        if resp.status_code >= 400:
            raise SpotifyAPIError(resp.status_code, f"Token refresh failed: {resp.text}")
        return resp.json()

    async def get_current_user(self, access_token: str) -> dict[str, Any]:
        client = self._http()
        resp = await client.get(
            f"{SPOTIFY_API_BASE}/me",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if resp.status_code >= 400:
            raise SpotifyAPIError(resp.status_code, f"Profile fetch failed: {resp.text}")
        return resp.json()

    async def list_user_playlists(self, access_token: str) -> list[dict[str, Any]]:
        client = self._http()
        resp = await client.get(
            f"{SPOTIFY_API_BASE}/me/playlists",
            params={"limit": 50},
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if resp.status_code >= 400:
            raise SpotifyAPIError(resp.status_code, f"Playlists fetch failed: {resp.text}")
        data = resp.json()
        items = []
        for pl in data.get("items") or []:
            if not pl:
                continue
            images = pl.get("images") or []
            tracks_meta = pl.get("items") or pl.get("tracks") or {}
            items.append(
                {
                    "id": pl["id"],
                    "name": pl.get("name", "Untitled Playlist"),
                    "owner": (pl.get("owner") or {}).get("display_name") or "",
                    "collaborative": bool(pl.get("collaborative", False)),
                    "track_count": tracks_meta.get("total", 0)
                    if isinstance(tracks_meta, dict)
                    else 0,
                    "image_url": images[0].get("url") if images else None,
                }
            )
        return items

    async def get_playlist_items(self, access_token: str, playlist_id: str) -> list[TrackRef]:
        # Feb 2026 Spotify Web API uses /playlists/{id}/items (not deprecated /tracks)
        tracks: list[TrackRef] = []
        url: str | None = f"{SPOTIFY_API_BASE}/playlists/{playlist_id}/items"
        params: dict[str, Any] | None = {"limit": 50}
        client = self._http()
        while url and len(tracks) < 200:
            resp = await client.get(
                url,
                params=params,
                headers={"Authorization": f"Bearer {access_token}"},
            )
            if resp.status_code >= 400:
                raise SpotifyAPIError(
                    resp.status_code, f"Playlist items fetch failed: {resp.text}"
                )
            payload = resp.json()
            for entry in payload.get("items") or []:
                if not entry:
                    continue
                # Support both Feb 2026 `item` key and legacy `track` key
                raw_track = entry.get("item") or entry.get("track")
                if raw_track and raw_track.get("type", "track") == "track":
                    ref = _extract_track(raw_track)
                    if ref:
                        tracks.append(ref)
            url = payload.get("next")
            params = None
        return tracks

    async def search_tracks(
        self, access_token: str, query: str, limit: int = 10
    ) -> list[TrackRef]:
        # 2026 Spotify Search API requires limit <= 10
        safe_limit = max(1, min(limit, 10))
        cache_key = (query.strip().lower(), safe_limit)
        if self._search_cache_ttl > 0 and self._search_cache_max > 0:
            cached = self._search_cache.get(cache_key)
            if cached is not None:
                cached_at, cached_tracks = cached
                if time.monotonic() - cached_at < self._search_cache_ttl:
                    self._search_cache.move_to_end(cache_key)
                    return list(cached_tracks)
                del self._search_cache[cache_key]

        client = self._http()
        resp = await client.get(
            f"{SPOTIFY_API_BASE}/search",
            params={"q": query, "type": "track", "limit": safe_limit},
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if resp.status_code >= 400:
            raise SpotifyAPIError(resp.status_code, f"Track search failed: {resp.text}")
        data = resp.json()
        results: list[TrackRef] = []
        for raw in (data.get("tracks") or {}).get("items") or []:
            ref = _extract_track(raw)
            if ref:
                results.append(ref)

        if self._search_cache_ttl > 0 and self._search_cache_max > 0:
            self._search_cache[cache_key] = (time.monotonic(), list(results))
            self._search_cache.move_to_end(cache_key)
            while len(self._search_cache) > self._search_cache_max:
                self._search_cache.popitem(last=False)

        return results

    async def create_playlist(
        self,
        access_token: str,
        *,
        name: str,
        description: str = "",
        public: bool = False,
    ) -> dict[str, Any]:
        payload = {
            "name": name,
            "description": description,
            "public": public,
        }
        headers = {"Authorization": f"Bearer {access_token}"}
        client = self._http()
        resp = await client.post(
            f"{SPOTIFY_API_BASE}/me/playlists",
            json=payload,
            headers=headers,
        )
        if resp.status_code in (404, 405):
            me = await self.get_current_user(access_token)
            user_id = me.get("id")
            if not user_id:
                raise SpotifyAPIError(500, "Could not determine Spotify user ID.")
            resp = await client.post(
                f"{SPOTIFY_API_BASE}/users/{user_id}/playlists",
                json=payload,
                headers=headers,
            )
        if resp.status_code >= 400:
            raise SpotifyAPIError(resp.status_code, f"Playlist creation failed: {resp.text}")
        data = resp.json()
        return {
            "id": data["id"],
            "name": data.get("name") or name,
            "external_url": (data.get("external_urls") or {}).get("spotify"),
        }

    async def add_tracks_to_playlist(
        self, access_token: str, playlist_id: str, uris: list[str]
    ) -> None:
        if not uris:
            return
        headers = {"Authorization": f"Bearer {access_token}"}
        client = self._http()
        use_legacy_tracks = False
        for i in range(0, len(uris), 100):
            chunk = uris[i : i + 100]
            suffix = "tracks" if use_legacy_tracks else "items"
            resp = await client.post(
                f"{SPOTIFY_API_BASE}/playlists/{playlist_id}/{suffix}",
                json={"uris": chunk},
                headers=headers,
            )
            if not use_legacy_tracks and resp.status_code in (404, 405):
                use_legacy_tracks = True
                resp = await client.post(
                    f"{SPOTIFY_API_BASE}/playlists/{playlist_id}/tracks",
                    json={"uris": chunk},
                    headers=headers,
                )
            if resp.status_code >= 400:
                raise SpotifyAPIError(
                    resp.status_code, f"Adding playlist tracks failed: {resp.text}"
                )

from __future__ import annotations

import re
import time
import unicodedata
from collections import OrderedDict
from difflib import SequenceMatcher
from typing import Any
from urllib.parse import urlsplit

import httpx

ITUNES_SEARCH_URL = "https://itunes.apple.com/search"
_ALLOWED_PREVIEW_HOST_SUFFIXES = (".mzstatic.com", ".apple.com")
_HOST_RE = re.compile(r"^[a-z0-9.-]+$")
_NON_ALNUM_RE = re.compile(r"[^a-z0-9]+")
_PAREN_RE = re.compile(r"\s*[\(\[][^\)\]]*[\)\]]")
_LEAD_ARTIST_SPLIT_RE = re.compile(
    r"\s*(?:,|&|\bfeat\.?|\bft\.?|\bfeaturing|\bx)\s+", re.IGNORECASE
)
_UNWANTED_MARKERS = ("karaoke", "tribute", "cover", "lullaby", "instrumental", "remix", "live")


def validate_preview_url(raw_url: str | None) -> str | None:
    """Strictly allow HTTPS preview URLs hosted on Apple/mzstatic CDNs."""
    if not raw_url or not isinstance(raw_url, str):
        return None
    url = raw_url.strip()
    if not url or any(ch.isspace() for ch in url):
        return None
    try:
        parts = urlsplit(url)
    except ValueError:
        return None

    if parts.scheme.lower() != "https":
        return None
    if parts.username or parts.password or parts.port is not None:
        return None
    host = (parts.hostname or "").lower()
    if not host or ".." in host or not _HOST_RE.match(host):
        return None
    if not any(
        host.endswith(suffix) and len(host) > len(suffix)
        for suffix in _ALLOWED_PREVIEW_HOST_SUFFIXES
    ):
        return None
    if not parts.path.startswith("/") or ".." in parts.path:
        return None
    return url


def _normalize_text(value: str) -> str:
    decomposed = unicodedata.normalize("NFKD", value)
    ascii_text = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return _NON_ALNUM_RE.sub(" ", ascii_text.lower()).strip()


def _strip_parens(value: str) -> str:
    return _PAREN_RE.sub("", value).strip()


def _lead_artist(artist: str) -> str:
    parts = _LEAD_ARTIST_SPLIT_RE.split(artist.strip(), maxsplit=1)
    return _normalize_text(parts[0] if parts else artist)


def _score_candidate(
    target_title: str,
    target_artist: str,
    cand_title_raw: str,
    cand_artist_raw: str,
) -> float:
    norm_title = _normalize_text(target_title)
    base_title = _normalize_text(_strip_parens(target_title)) or norm_title
    cand_title = _normalize_text(cand_title_raw)
    cand_base_title = _normalize_text(_strip_parens(cand_title_raw)) or cand_title
    if not norm_title or not cand_title:
        return 0.0

    title_sim = max(
        SequenceMatcher(None, norm_title, cand_title).ratio(),
        SequenceMatcher(None, base_title, cand_base_title).ratio(),
    )
    if base_title == cand_base_title:
        title_sim = max(title_sim, 0.98)

    norm_lead = _lead_artist(target_artist) if target_artist.strip() else ""
    if norm_lead:
        cand_artist = _normalize_text(cand_artist_raw)
        cand_lead = _lead_artist(cand_artist_raw)
        artist_sim = max(
            SequenceMatcher(None, norm_lead, cand_artist).ratio(),
            SequenceMatcher(None, norm_lead, cand_lead).ratio(),
        )
        if norm_lead == cand_lead or (len(norm_lead) >= 3 and norm_lead in cand_artist):
            artist_sim = max(artist_sim, 0.95)
        if title_sim < 0.55 or artist_sim < 0.5:
            return 0.0
        score = 0.6 * title_sim + 0.4 * artist_sim
    else:
        if title_sim < 0.7:
            return 0.0
        score = title_sim

    target_words = set(norm_title.split()) | set(_normalize_text(target_artist).split())
    cand_words = set(cand_title.split()) | set(_normalize_text(cand_artist_raw).split())
    for marker in _UNWANTED_MARKERS:
        if marker in cand_words and marker not in target_words:
            score -= 0.25

    return score


def pick_best_preview_url(
    results: list[dict[str, Any]],
    title: str,
    artist: str = "",
) -> str | None:
    best_url: str | None = None
    best_score = 0.5
    for item in results:
        if not isinstance(item, dict):
            continue
        url = validate_preview_url(item.get("previewUrl"))
        if not url:
            continue
        cand_title = str(item.get("trackName") or "")
        cand_artist = str(item.get("artistName") or "")
        score = _score_candidate(title, artist, cand_title, cand_artist)
        if score > best_score:
            best_score = score
            best_url = url
    return best_url


class AudioPreviewResolver:
    def __init__(
        self,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
        cache_ttl_seconds: float = 1800.0,
        cache_max_entries: int = 500,
    ) -> None:
        self._transport = transport
        self._client: httpx.AsyncClient | None = None
        self._cache_ttl = cache_ttl_seconds
        self._cache_max = cache_max_entries
        self._cache: OrderedDict[tuple[str, str], tuple[float, str | None]] = OrderedDict()

    def _http(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            timeout = httpx.Timeout(5.0, connect=3.0)
            if self._transport is not None:
                self._client = httpx.AsyncClient(timeout=timeout, transport=self._transport)
            else:
                self._client = httpx.AsyncClient(
                    timeout=timeout,
                    limits=httpx.Limits(max_connections=10, max_keepalive_connections=5),
                )
        return self._client

    async def aclose(self) -> None:
        if self._client is not None and not self._client.is_closed:
            await self._client.aclose()
        self._client = None

    async def resolve_preview(self, title: str, artist: str = "") -> str | None:
        clean_title = title.strip()
        clean_artist = artist.strip()
        if not clean_title:
            return None

        cache_key = (_normalize_text(clean_title), _lead_artist(clean_artist))
        if self._cache_ttl > 0 and self._cache_max > 0:
            cached = self._cache.get(cache_key)
            if cached is not None:
                cached_at, cached_url = cached
                if time.monotonic() - cached_at < self._cache_ttl:
                    self._cache.move_to_end(cache_key)
                    return cached_url
                del self._cache[cache_key]

        lead = clean_artist.split(",")[0].strip() if clean_artist else ""
        term = f"{clean_title} {lead}".strip()
        preview_url: str | None = None
        try:
            resp = await self._http().get(
                ITUNES_SEARCH_URL,
                params={"term": term, "media": "music", "entity": "song", "limit": 5},
            )
            if resp.status_code == 200:
                payload = resp.json()
                results = payload.get("results") or []
                if isinstance(results, list):
                    preview_url = pick_best_preview_url(results, clean_title, clean_artist)
        except (httpx.HTTPError, ValueError):
            # Do not cache transient network failures
            return None

        if self._cache_ttl > 0 and self._cache_max > 0:
            self._cache[cache_key] = (time.monotonic(), preview_url)
            self._cache.move_to_end(cache_key)
            while len(self._cache) > self._cache_max:
                self._cache.popitem(last=False)

        return preview_url

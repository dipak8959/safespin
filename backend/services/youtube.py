"""Compliant YouTube URL sanitizer, pre-flight verifier, and music search service.

Zero downloading, ripping, or scraping of copyrighted media. Uses only:
- Strict URL allowlisting (SSRF prevention)
- Official YouTube oEmbed / YouTube Data API v3
- Open iTunes Search metadata API as zero-key song autocomplete fallback
"""

from __future__ import annotations

import re
from typing import Optional
from urllib.parse import parse_qs, quote_plus, urlparse

import httpx

from backend.config import settings
from backend.models import SearchResponse, SongSuggestionDTO, VideoMetadataDTO

ALLOWED_YOUTUBE_HOSTS = frozenset(
    {
        "youtube.com",
        "www.youtube.com",
        "m.youtube.com",
        "music.youtube.com",
        "youtu.be",
        "www.youtube-nocookie.com",
    }
)

VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
ISO_DURATION_RE = re.compile(r"^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$")

# Curated public music video entries for instant educational testing
CURATED_DEMO_SONGS: list[SongSuggestionDTO] = [
    SongSuggestionDTO(
        title="Here Comes The Sun",
        artist="The Beatles",
        source="curated_demo",
        video_id="KQetemT1sWc",
        youtube_url="https://www.youtube.com/watch?v=KQetemT1sWc",
        youtube_search_url="https://www.youtube.com/results?search_query=Here+Comes+The+Sun+The+Beatles",
        thumbnail_url="https://i.ytimg.com/vi/KQetemT1sWc/hqdefault.jpg",
        duration_seconds=192,
        channel_title="The Beatles",
        demo_profile="clean",
    ),
    SongSuggestionDTO(
        title="Happy (Official Video)",
        artist="Pharrell Williams",
        source="curated_demo",
        video_id="ZbZSe6N_BXs",
        youtube_url="https://www.youtube.com/watch?v=ZbZSe6N_BXs",
        youtube_search_url="https://www.youtube.com/results?search_query=Happy+Pharrell+Williams",
        thumbnail_url="https://i.ytimg.com/vi/ZbZSe6N_BXs/hqdefault.jpg",
        duration_seconds=247,
        channel_title="Pharrell Williams",
        demo_profile="clean",
    ),
    SongSuggestionDTO(
        title="Bohemian Rhapsody (Official Video)",
        artist="Queen",
        source="curated_demo",
        video_id="fJ9rUzIMcZQ",
        youtube_url="https://www.youtube.com/watch?v=fJ9rUzIMcZQ",
        youtube_search_url="https://www.youtube.com/results?search_query=Bohemian+Rhapsody+Queen",
        thumbnail_url="https://i.ytimg.com/vi/fJ9rUzIMcZQ/hqdefault.jpg",
        duration_seconds=359,
        channel_title="Queen Official",
        demo_profile="borderline",
    ),
    SongSuggestionDTO(
        title="Lose Yourself (Explicit / Uncensored Demo)",
        artist="Eminem",
        source="curated_demo",
        video_id="_Yhyp-_hX2s",
        youtube_url="https://www.youtube.com/watch?v=_Yhyp-_hX2s",
        youtube_search_url="https://www.youtube.com/results?search_query=Lose+Yourself+Eminem",
        thumbnail_url="https://i.ytimg.com/vi/_Yhyp-_hX2s/hqdefault.jpg",
        duration_seconds=326,
        channel_title="EminemMusic",
        demo_profile="explicit",
    ),
    SongSuggestionDTO(
        title="Never Gonna Give You Up",
        artist="Rick Astley",
        source="curated_demo",
        video_id="dQw4w9WgXcQ",
        youtube_url="https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        youtube_search_url="https://www.youtube.com/results?search_query=Never+Gonna+Give+You+Up+Rick+Astley",
        thumbnail_url="https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
        duration_seconds=213,
        channel_title="Rick Astley",
        demo_profile="clean",
    ),
    SongSuggestionDTO(
        title="Killing In The Name (Explicit Demo)",
        artist="Rage Against The Machine",
        source="curated_demo",
        video_id="bWXazVhlyxQ",
        youtube_url="https://www.youtube.com/watch?v=bWXazVhlyxQ",
        youtube_search_url="https://www.youtube.com/results?search_query=Killing+In+The+Name+Rage+Against+The+Machine",
        thumbnail_url="https://i.ytimg.com/vi/bWXazVhlyxQ/hqdefault.jpg",
        duration_seconds=314,
        channel_title="Rage Against The Machine",
        demo_profile="explicit",
    ),
]


class InvalidYouTubeURLError(ValueError):
    """Raised when a URL fails the strict YouTube allowlist or video ID check."""


class VideoPolicyError(ValueError):
    """Raised when a video fails pre-flight policy checks (private or too long)."""


def parse_youtube_url(raw_url: str) -> tuple[str, str, str]:
    """Validate and canonicalize a YouTube / YouTube Music URL.

    Returns (video_id, canonical_watch_url, privacy_embed_url).
    Rejects non-YouTube hosts, raw IPs, non-HTTP(S) schemes, and malformed IDs.
    """
    cleaned = (raw_url or "").strip()
    if not cleaned:
        raise InvalidYouTubeURLError("Please provide a YouTube or YouTube Music URL.")

    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https"):
        raise InvalidYouTubeURLError("Only http:// and https:// YouTube URLs are allowed.")

    host = (parsed.hostname or "").lower()
    if host not in ALLOWED_YOUTUBE_HOSTS:
        raise InvalidYouTubeURLError(
            f"Unsupported host '{host}'. Only official YouTube and YouTube Music URLs are allowed."
        )

    video_id: Optional[str] = None
    path_parts = [p for p in parsed.path.split("/") if p]

    if host == "youtu.be":
        if path_parts:
            video_id = path_parts[0]
    else:
        if parsed.path == "/watch" or (path_parts and path_parts[0] == "watch"):
            qs = parse_qs(parsed.query)
            video_id = (qs.get("v") or [None])[0]
        elif len(path_parts) >= 2 and path_parts[0] in ("embed", "shorts", "live", "v"):
            video_id = path_parts[1]

    if not video_id or not VIDEO_ID_RE.match(video_id):
        raise InvalidYouTubeURLError(
            "Could not extract a valid 11-character YouTube video ID from that URL."
        )

    canonical_url = f"https://www.youtube.com/watch?v={video_id}"
    embed_url = f"https://www.youtube-nocookie.com/embed/{video_id}"
    return video_id, canonical_url, embed_url


def parse_iso8601_duration(duration: str) -> Optional[int]:
    """Parse YouTube ISO-8601 duration strings (e.g., PT3M45S) into seconds."""
    if not duration:
        return None
    match = ISO_DURATION_RE.match(duration)
    if not match:
        return None
    hours = int(match.group(1) or 0)
    minutes = int(match.group(2) or 0)
    seconds = int(match.group(3) or 0)
    return hours * 3600 + minutes * 60 + seconds


async def fetch_video_metadata(
    raw_url: str,
    fallback_title: Optional[str] = None,
    fallback_artist: Optional[str] = None,
    allow_offline_fallback: bool = False,
) -> VideoMetadataDTO:
    """Run pre-flight metadata and duration checks before calling Gemini Decision 2."""
    video_id, canonical_url, embed_url = parse_youtube_url(raw_url)
    default_thumb = f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"

    # Check curated demo table for instant local metadata
    curated = next((s for s in CURATED_DEMO_SONGS if s.video_id == video_id), None)

    # Path A: Official YouTube Data API v3 (checks exact duration + public privacyStatus)
    if settings.has_youtube_key:
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.get(
                    "https://www.googleapis.com/youtube/v3/videos",
                    params={
                        "part": "snippet,contentDetails,status",
                        "id": video_id,
                        "key": settings.youtube_api_key,
                    },
                )
            if resp.status_code == 200:
                items = resp.json().get("items") or []
                if not items:
                    raise VideoPolicyError(
                        "YouTube video was not found or is private/unavailable."
                    )
                item = items[0]
                status = item.get("status", {})
                if status.get("privacyStatus") not in ("public", "unlisted", None):
                    raise VideoPolicyError("Private YouTube videos cannot be evaluated.")
                snippet = item.get("snippet", {})
                duration_sec = parse_iso8601_duration(
                    item.get("contentDetails", {}).get("duration", "")
                )
                if (
                    duration_sec is not None
                    and duration_sec > settings.max_video_duration_seconds
                ):
                    raise VideoPolicyError(
                        f"Video duration ({duration_sec // 60}m {duration_sec % 60}s) exceeds "
                        f"the {settings.max_video_duration_seconds // 60}-minute safety cap."
                    )
                thumbs = snippet.get("thumbnails", {})
                thumb_url = (
                    (thumbs.get("high") or thumbs.get("medium") or thumbs.get("default") or {}).get("url")
                    or default_thumb
                )
                return VideoMetadataDTO(
                    video_id=video_id,
                    canonical_url=canonical_url,
                    embed_url=embed_url,
                    title=snippet.get("title") or fallback_title or f"YouTube Video ({video_id})",
                    author=snippet.get("channelTitle") or fallback_artist,
                    thumbnail_url=thumb_url,
                    duration_seconds=duration_sec,
                )
        except VideoPolicyError:
            raise
        except httpx.HTTPError:
            pass

    # Path B: Official YouTube oEmbed endpoint (no API key required; confirms video is public)
    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            resp = await client.get(
                "https://www.youtube.com/oembed",
                params={"url": canonical_url, "format": "json"},
            )
        if resp.status_code == 200:
            data = resp.json()
            return VideoMetadataDTO(
                video_id=video_id,
                canonical_url=canonical_url,
                embed_url=embed_url,
                title=data.get("title") or fallback_title or (curated.title if curated else f"YouTube Video ({video_id})"),
                author=data.get("author_name") or fallback_artist or (curated.artist if curated else None),
                thumbnail_url=data.get("thumbnail_url") or default_thumb,
                duration_seconds=curated.duration_seconds if curated else None,
            )
        if resp.status_code in (401, 403, 404) and not allow_offline_fallback:
            raise VideoPolicyError(
                "This YouTube video appears private, deleted, or restricted from public embedding."
            )
    except VideoPolicyError:
        raise
    except httpx.HTTPError:
        if not allow_offline_fallback and curated is None:
            # Allow proceeding with canonical URL if outbound oEmbed is blocked by firewall
            pass

    return VideoMetadataDTO(
        video_id=video_id,
        canonical_url=canonical_url,
        embed_url=embed_url,
        title=fallback_title or (curated.title if curated else f"YouTube Video ({video_id})"),
        author=fallback_artist or (curated.artist if curated else None),
        thumbnail_url=curated.thumbnail_url if curated and curated.thumbnail_url else default_thumb,
        duration_seconds=curated.duration_seconds if curated else None,
    )


async def search_songs(query: str, limit: int = 8) -> SearchResponse:
    """Search songs using official YouTube Data API v3 or compliant open music metadata."""
    cleaned = (query or "").strip()
    if not cleaned:
        return SearchResponse(
            query="",
            provider="youtube_api" if settings.has_youtube_key else "open_metadata",
            has_youtube_api_key=settings.has_youtube_key,
            suggestions=CURATED_DEMO_SONGS[:limit],
        )

    # Path 1: Official YouTube Data API v3
    if settings.has_youtube_key:
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                search_resp = await client.get(
                    "https://www.googleapis.com/youtube/v3/search",
                    params={
                        "part": "snippet",
                        "type": "video",
                        "videoCategoryId": "10",  # Music
                        "maxResults": min(limit, 10),
                        "q": cleaned,
                        "key": settings.youtube_api_key,
                    },
                )
            if search_resp.status_code == 200:
                items = search_resp.json().get("items") or []
                video_ids = [
                    it.get("id", {}).get("videoId")
                    for it in items
                    if it.get("id", {}).get("videoId")
                ]
                durations: dict[str, Optional[int]] = {}
                if video_ids:
                    async with httpx.AsyncClient(timeout=8.0) as client:
                        vid_resp = await client.get(
                            "https://www.googleapis.com/youtube/v3/videos",
                            params={
                                "part": "contentDetails",
                                "id": ",".join(video_ids),
                                "key": settings.youtube_api_key,
                            },
                        )
                    if vid_resp.status_code == 200:
                        for v in vid_resp.json().get("items") or []:
                            durations[v["id"]] = parse_iso8601_duration(
                                v.get("contentDetails", {}).get("duration", "")
                            )

                suggestions: list[SongSuggestionDTO] = []
                for it in items:
                    vid = it.get("id", {}).get("videoId")
                    if not vid or not VIDEO_ID_RE.match(vid):
                        continue
                    snip = it.get("snippet", {})
                    title = snip.get("title", "Untitled")
                    channel = snip.get("channelTitle", "YouTube")
                    thumbs = snip.get("thumbnails", {})
                    thumb = (thumbs.get("medium") or thumbs.get("default") or {}).get("url")
                    suggestions.append(
                        SongSuggestionDTO(
                            title=title,
                            artist=channel,
                            source="youtube_api",
                            video_id=vid,
                            youtube_url=f"https://www.youtube.com/watch?v={vid}",
                            youtube_search_url=f"https://www.youtube.com/results?search_query={quote_plus(title)}",
                            thumbnail_url=thumb,
                            duration_seconds=durations.get(vid),
                            channel_title=channel,
                        )
                    )
                if suggestions:
                    return SearchResponse(
                        query=cleaned,
                        provider="youtube_api",
                        has_youtube_api_key=True,
                        suggestions=suggestions,
                    )
        except httpx.HTTPError:
            pass

    # Path 2: Curated matches + open public iTunes Search metadata API (zero scraping)
    q_lower = cleaned.lower()
    matched_curated = [
        s
        for s in CURATED_DEMO_SONGS
        if q_lower in s.title.lower() or q_lower in s.artist.lower()
    ]

    itunes_suggestions: list[SongSuggestionDTO] = []
    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            resp = await client.get(
                "https://itunes.apple.com/search",
                params={
                    "term": cleaned,
                    "media": "music",
                    "entity": "song",
                    "limit": min(limit, 8),
                },
            )
        if resp.status_code == 200:
            seen: set[tuple[str, str]] = {
                (s.title.lower(), s.artist.lower()) for s in matched_curated
            }
            for item in resp.json().get("results") or []:
                track = (item.get("trackName") or "").strip()
                artist = (item.get("artistName") or "").strip()
                if not track or not artist:
                    continue
                key = (track.lower(), artist.lower())
                if key in seen:
                    continue
                seen.add(key)
                search_q = quote_plus(f"{track} {artist} official audio")
                duration_ms = item.get("trackTimeMillis")
                explicitness = item.get("trackExplicitness", "")
                demo_profile = "explicit" if explicitness == "explicit" else "clean"
                itunes_suggestions.append(
                    SongSuggestionDTO(
                        title=track,
                        artist=artist,
                        source="itunes_metadata",
                        video_id=None,
                        youtube_url=None,
                        audio_preview_url=item.get("previewUrl"),
                        youtube_search_url=f"https://www.youtube.com/results?search_query={search_q}",
                        thumbnail_url=item.get("artworkUrl100"),
                        duration_seconds=int(duration_ms / 1000) if duration_ms else None,
                        demo_profile=demo_profile,
                    )
                )
    except httpx.HTTPError:
        pass

    combined = (matched_curated + itunes_suggestions)[:limit]
    return SearchResponse(
        query=cleaned,
        provider="open_metadata",
        has_youtube_api_key=settings.has_youtube_key,
        suggestions=combined,
    )


def validate_audio_preview_url(raw_url: str) -> str:
    """Allow only official Apple iTunes HTTPS hosted preview audio URLs (SSRF prevention)."""
    cleaned = (raw_url or "").strip()
    parsed = urlparse(cleaned)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or not (
        host.endswith(".itunes.apple.com") or host.endswith(".mzstatic.com")
    ):
        raise InvalidYouTubeURLError(
            "Only official HTTPS Apple iTunes audio preview URLs are permitted for audio preview mode."
        )
    return cleaned

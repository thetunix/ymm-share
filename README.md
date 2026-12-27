# YMM share links

Public metadata-only landing pages for YMM track links. No audio, OAuth tokens, local paths, private library data, upload or playback functionality. Vercel Hobby: no database, no credentials required. Canonical route: `https://ymm-share.vercel.app/t/<id>`; optional numeric `album`. Numeric track link may include bounded encoded `title`, `artist`, `cover` (Yandex public music-cover origin only) as fallback when metadata APIs fail. Public custom tracks are resolved only from the user's public metadata catalogue. Query metadata is explicitly labeled when not validated against the catalogue. Exact tag rendering is server-side; Telegram decides its layout and may cache previews. Browser attempts the native scheme and preserves an explicit button/install page if blocked. No auto playback. Run `npm test`.
Numeric track artwork is always the public **original Yandex Music cover**: a validated `coverUri` returned by official track metadata or a validated sender-provided Yandex music cover URL if unavailable. Library replacement artwork is never used for numeric ID previews. No cover is fabricated if neither source provides it.

If the JSON metadata endpoint is unavailable, the service reads only the Open Graph title, artist and original artwork from the public Yandex Music track page head (bounded request, no media downloads); sender hints remain the final fallback.

## Short links

The default URL is `/t/<id>`. Before an official numeric track share only, GET `/api/lookup?id=<numeric>` (CORS public, `{id,complete}`); complete is true only for verified original title, artist and cover. The service uses a bounded 750 ms metadata probe plus a small cached public snapshot. The application should fall back if it cannot complete within 1 second. Custom tracks need no probe. Compact fallback supports `n`, `a`, `c` (cover path after `https://avatars.yandex.net/get-music-content/`; `mds:` prefix for avatars.mds.yandex.net) or legacy `title`, `artist`, `cover`. No arbitrary URL, audio or private data. A snapshot holds only verified public title, artist, original cover URL, official source URL and timestamp and is valid for 30 days.

Refresh at most 30 missing snapshot entries at a time using `python scripts/refresh-originals.py`; it reads public OG metadata only, pauses 1s between requests, stops on 403/429/451, and never fetches a media stream. Review the diff before deployment.

Numeric IDs with neither original public metadata nor sender hints render generic track information instead of unverified library replacement titles, artists or covers.

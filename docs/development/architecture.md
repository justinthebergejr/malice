# How Malice plays music

The desktop app runs React in a Tauri webview. The web build uses the same frontend
with a Rust HTTP server. Start at [the platform bridge](../../src/core/platform/bridge.ts)
to trace a command across that boundary.

## From a track to audio

1. [PlayerController](../../src/core/player/PlayerController.ts) owns the queue and playback state. React renders its snapshots.
2. [Media resolution](../../src/core/platform/media.ts) requests a playable source. A local file uses `register_local_file`. A pasted YouTube URL uses `resolve_track`. Queue playback can use `stream_track` with a video ID. A Jellyfin song uses `jellyfin_stream` with its `jf-` item ID: [jellyfin.rs](../../src-tauri/src/jellyfin.rs) downloads the original file from the signed-in server into the media cache in ranges, the same way a YouTube stream is downloaded.
3. The desktop [media server](../../src-tauri/src/media_server.rs) serves audio through a tokenized loopback URL. Range requests support seeking. The [streaming code](../../src-tauri/src/stream.rs) can serve a growing cache file while more audio arrives.
4. The [audio engine](../../src/core/audio/) routes playback through the shared graph. Crossfade uses separate inputs to that graph. The visualizer reads analyser data on its own animation loop.

For lookup timing, cache hits and fallback behavior, see [Playback](playback.md).

## Where state lives

| State | Entry point |
| --- | --- |
| Appearance, playback and integration preferences | [Settings parser and defaults](../../src/core/settings/settings.ts) |
| Local library, playlists and history | [Library repository](../../src/core/library/repo.ts) |
| Desktop account session and refresh | [Account handling](youtube-sign-in.md) |
| Jellyfin server, user and token | OS credential store, through [jellyfin.rs](../../src-tauri/src/jellyfin.rs) |
| Discord status and Last.fm | [Integration hooks](../../src/features/integrations/) and [native client](../../src-tauri/src/integrations.rs) |
| Browser deployment and server configuration | [Web guide](../web.md) |

See the [threat model](../security/threat-model.md) for trust boundaries and the
[original architecture](../archive/desktop-prototype.md) for the rationale behind loopback playback.

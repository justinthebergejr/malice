<p align="center">
  <img src="docs/assets/logo.svg" width="112" alt="Malice logo">
</p>

<h1 align="center">Malice</h1>

<p align="center">
  A lightweight desktop player for YouTube Music, with synced lyrics, music videos and a look that follows your music.
</p>

<p align="center">
  <a href="../../releases/latest"><b>Download</b></a> ·
  <a href="#features">Features</a> ·
  <a href="#platforms">Platforms</a> ·
  <a href="#building-from-source">Build</a> ·
  <a href="docs/README.md">Docs</a> ·
  <a href="#legal">Legal</a>
</p>

![Malice home](docs/screenshots/home.jpg)

> [!WARNING]
> **Malice is a vibe-coded project.** It was built almost entirely with AI coding tools as
> part of a school project at my university. It works well day to day, but
> expect rough edges. I plan to keep it updated, so please
> [open an issue](../../issues) if something breaks.

## Features

**Your YouTube Music, in its own app**
- Sign in with your Google account to get your library, playlists, liked songs and followed artists
- Home feed with recently played, mixes and moods, plus search across songs, albums, artists, videos and playlists
- Create, edit, pin (up to 5) and give playlists your own cover art, kept on your device
- Artist pages with Mix, popular songs, albums, singles & EPs, videos, live performances and similar artists

**Listening**
- Synced lyrics with word-by-word highlighting, from several sources you can turn on and reorder
- Theater mode with large lyrics beside the cover, plus a Typography mode that animates each line
- Music videos: switch any song between audio and video, in the side panel, theater or fullscreen
- Queue you can drag to reorder, with Play next and Remove on right-click
- Gapless playback, crossfade, volume normalization, playback speed and a 10-band equalizer
- Autoplay of similar songs when the queue runs out
- Local audio files
- Media keys and your system's media controls

**Looks**
- Accent color taken from the playing cover art, or a color you choose
- Dark, light or follow-the-system theme, UI scale and a compact sidebar
- Adapts to narrow windows; Windows 11 Snap Layouts on the maximize button

**Light on resources.** In my own testing, Malice used about 270 MB of RAM while
playing. The same music in a Chrome tab used about 900 MB, and Spotify used about 790 MB.

## Screenshots

| | |
|---|---|
| ![Artist page](docs/screenshots/artist.jpg) | ![Album](docs/screenshots/album.jpg) |
| ![Music video in theater mode](docs/screenshots/video.jpg) | ![Playlist](docs/screenshots/playlist.jpg) |

![Settings](docs/screenshots/settings.jpg)

## Integrations

| Integration | What it does |
|---|---|
| **YouTube Music** | Sign-in, library, playlists, likes, search and streaming |
| **Discord** | Shows what you're listening to as your Discord status |
| **Last.fm** | Scrobbles what you play to your Last.fm account |
| **Lyrics** | Spicy Lyrics, BiniLyrics, Musixmatch, Unison, LRCLIB, BetterLyrics and SimpMusic, tried in the order you choose |
| **Artist logos** | Fanart.tv, with TheAudioDB as a fallback |

Spicy Lyrics needs your own key (Settings → Lyrics) and a Spotify app's client ID and
secret in `.env` (see [`.env.example`](.env.example)). Musixmatch and Last.fm ask for
their own sign-in or keys in Settings. Keys are stored in your system's keychain.

## Platforms

| Platform | Status |
|---|---|
| Windows 10/11 x64 | ✅ Supported |
| Windows 11 on ARM | ✅ Supported |
| macOS, Apple Silicon | ✅ Supported |
| macOS, Intel | ❌ Not built |
| Linux | ⚠️ Not tested or released |
| Web (self-hosted) | 🧪 Experimental, see [docs/web.md](docs/web.md) |
| Android, iOS | 🚧 In progress |

### Installing

Get the installer for your system from [Releases](../../releases/latest):

| File | For |
|---|---|
| `Malice_x.y.z_x64-setup.exe` or `.msi` | Windows on Intel/AMD |
| `Malice_x.y.z_arm64-setup.exe` or `.msi` | Windows on ARM |
| `Malice_x.y.z_aarch64.dmg` | Macs with Apple Silicon |

Builds aren't code-signed yet:
- **Windows:** SmartScreen says "Windows protected your PC". Click **More info → Run anyway**.
- **macOS:** if it says the app is damaged, move it to Applications and run
  `xattr -cr /Applications/Malice.app` once.

## Building from source

You'll need:
- [Node.js](https://nodejs.org) 22 or newer
- [Rust](https://rustup.rs) (stable)
- The [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your system:
  - **Windows:** Visual Studio Build Tools with "Desktop development with C++" and the Windows SDK, plus WebView2 (already part of Windows 11)
  - **macOS:** Xcode Command Line Tools

```sh
git clone https://github.com/justinthebergejr/music-project.git
cd music-project
npm ci
npm run tauri dev       # run with live reload
npm run tauri build     # installers land in src-tauri/target/release/bundle/
```

On Windows, `malice.bat` does the same with checks for missing tools:
`malice.bat dev` for live reload, `malice.bat` for a release build, `malice.bat web` for the web version.

Tests and checks:

```sh
npm run lint
npm test
cargo test --manifest-path src-tauri/Cargo.toml
```

On first launch Malice downloads a checksum-verified copy of yt-dlp into its data folder.

### Releasing

Bump the version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`,
then push a matching tag (for example `v1.0.1`). GitHub Actions builds every installer and
publishes the release ([`.github/workflows/release.yml`](.github/workflows/release.yml)).

## Documentation

Start with the [documentation index](docs/README.md) for desktop setup, self-hosting,
design, security and release checks. The [project archive](docs/archive/README.md)
includes earlier reviews and the [AI-assistance log](docs/archive/llm-log.md).

## Legal

**Malice has no download or export feature.** It is a player for listening, with its own
interface, theming and lyrics. To play smoothly, it keeps a size-limited playback cache in
its own data folder, which you can clear in Settings.

Malice connects to YouTube and YouTube Music. Your use of those services is still governed
by their terms, policies, availability and regional restrictions.

Malice doesn't host, sell or claim ownership of any music, videos, artwork, lyrics or other
content from third parties. That content belongs to its respective owners.

Malice isn't meant to get around access controls, regional restrictions, paid features or
content licensing, or to enable unauthorized copying, redistribution or public performance
of anyone's content.

Malice is an independent project. It isn't affiliated with, endorsed by or sponsored by
Google, YouTube, Discord, Last.fm, Spotify or any lyrics provider. YouTube and YouTube Music
are trademarks of Google LLC. Other trademarks belong to their respective owners. Mentions of
other products describe compatibility only.

- [YouTube Terms of Service](https://www.youtube.com/t/terms)
- [YouTube API Services Terms of Service](https://developers.google.com/youtube/terms/api-services-terms-of-service)
- [YouTube API Services Developer Policies](https://developers.google.com/youtube/terms/developer-policies)

Third-party code and licenses are listed in [`docs/third-party-notices.md`](docs/third-party-notices.md).

## License

[MIT](LICENSE) © 2026 Justin Theberge Jr

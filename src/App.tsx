import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { setFullscreenWindow, setUiScale } from './core/platform/window';
import { getVersion } from '@tauri-apps/api/app';
import { open } from '@tauri-apps/plugin-dialog';
import './App.css';
import { getAudioEngine } from './core/audio/AudioEngine';
import { CanvasVisualizer } from './core/visualizer/CanvasVisualizer';
import { hasTrackSource, importLocalTrack, keepPathsForTrack, prefetchTrackSource, resolveYouTubeTrack } from './core/platform/media';
import { isJellyfinItemId } from './core/platform/jellyfin';
import { cacheEvict } from './core/platform/cache';
import { browseMusic, watchPlaylist } from './core/platform/music';
import { copyText, musicUrl, openExternal } from './core/platform/links';
import type { ToolchainStatus } from './core/platform/toolchain';
import { hasBackend, isTauri, isWeb } from './core/platform/runtime';
import { musicTrack, trackItem, type MusicItem } from './core/music/types';
import type { Track } from './core/library/types';
import { addToPlaylist, createPlaylist } from './core/platform/accountActions';
import { usePlayer } from './features/player/usePlayer';
import { useGlobalShortcuts } from './features/player/useGlobalShortcuts';
import { spend, upcoming } from './core/player/preload';
import { useListeningHistory } from './features/history/useHistory';
import { playableNow, useOfflineDownloads } from './features/offline/useOffline';
import { isOnline } from './features/offline/useOnline';
import { ConnectionStatus } from './views/Downloads';
import { getOffline, isOffline, MAX_OFFLINE_TRACKS, removeOffline, saveOffline } from './core/offline/offline';
import { useLocalIndex } from './features/library/useLocalSearch';
import { StatsPage } from './views/pages/StatsPage';
import { LocalCollectionPage } from './views/pages/LocalPages';
import { ImportDialog } from './views/ImportDialog';
import { useCrashReports } from './features/crash/useCrashReports';
import { CrashDialog } from './views/CrashDialog';
import { useRemote } from './features/remote/useRemote';
import { useUpdates } from './features/updates/useUpdates';
import { useSync } from './features/sync/useSync';
import { useTogether, useTogetherStore } from './features/together/useTogether';
import { TogetherDialog } from './views/TogetherDialog';
import { surfaceColors } from './core/theme/custom';
import { useDeviceSound } from './features/audio/useOutputs';
import { MiniLink } from './features/mini/MiniLink';
import { markStarted } from './features/performance/usePerformance';
import { PerformanceOverlay } from './views/PerformanceOverlay';
import { useRecovery } from './features/player/useRecovery';
import { useSession } from './features/player/useSession';
import { prefetchMusicVideo, useMusicVideo, warmVideoFor } from './features/player/useMusicVideo';
import { useAnalyserProbe } from './features/smoke/useAnalyserProbe';
import { useToolchainStatus } from './features/smoke/useToolchainStatus';
import { INITIAL_CHECKS, type Check, type CheckState } from './features/smoke/checks';
import { useYouTubeAccount } from './features/account/useYouTubeAccount';
import { useJellyfin } from './features/jellyfin/useJellyfin';
import { JellyfinPage } from './views/pages/JellyfinPage';
import { LIKED_SONGS, useAccountLibrary } from './features/library/useAccountLibrary';
import { MAX_PINS, isPinned, pinKey, togglePin, usePins, withPinsFirst } from './features/library/pins';
import { clearCustomCover, coverFromFile, customCover, pickImage, setCustomCover } from './core/library/customCovers';
import { useNavigation, type SearchFilter, type SearchSource } from './features/navigation/useNavigation';
import { prefetchArtist } from './features/music/useArtist';
import { recordPlay } from './features/music/recent';
import { useHome } from './features/music/useHome';
import { AppShell } from './views/AppShell';
import { MiniPlayer } from './views/MiniPlayer';
import { NowPlaying, type PlayerSheet, type VideoView } from './views/NowPlaying';
import { TitleBar } from './views/TitleBar';
import { SideNav } from './views/SideNav';
import { AccountButton } from './views/AccountButton';
import { ContextMenu, type MenuGroup, type MenuRequest, type SongMenu } from './views/ContextMenu';
import { MusicContext, type MusicActions } from './views/MusicContext';
import { albumItem, artistItem } from './views/media';
import { forDarkTheme, forLightTheme } from './core/theme/tokens';
import { Diagnostics } from './views/Diagnostics';
import { ChecklistPanel, EqPanel, LogPanel, SourcePanel, VisualizerPanel } from './views/SmokePanels';
import { HomePage } from './views/pages/HomePage';
import { LibraryPage } from './views/pages/LibraryPage';
import { SearchPage } from './views/pages/SearchPage';
import { ArtistPage, DiscographyPage } from './views/pages/ArtistPage';
import { CollectionPage } from './views/pages/CollectionPage';
import { SettingsPage } from './views/pages/SettingsPage';
import { Setup } from './views/Setup';
import { AddToPlaylist, PlaylistForm } from './views/PlaylistDialogs';
import { DeviceSignIn } from './views/DeviceSignIn';
import type { MenuEntry } from './views/ContextMenu';
import { useSettings } from './features/settings/useSettings';
import { useMediaSession } from './features/player/useMediaSession';
import { getSettings, updateSettings } from './core/settings/settings';
import { useIntegrations } from './features/integrations/useIntegrations';
import { musicRadio } from './core/platform/music';
import { useAppPalette } from './features/theme/useAppPalette';
import { clearRatings, knownRating, seedLiked, useRating, useToggleLike } from './features/account/likes';
import { useCompactLayout } from './features/navigation/useCompactLayout';
import { useTightLayout } from './features/navigation/useTightLayout';
import musicNotices from '../docs/third-party-notices.md?raw';

/** How often failed songs may trigger a yt-dlp update check. */
const REPAIR_EVERY_MS = 6 * 60 * 60 * 1000;
const YOUTUBE_URL = /^https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\//iu;

function stored(key: string, fallback: boolean): boolean {
  try { const value = localStorage.getItem(key); return value === null ? fallback : value === '1'; } catch { return fallback; }
}
function store(key: string, value: boolean) {
  try { localStorage.setItem(key, value ? '1' : '0'); } catch { /* preference only */ }
}

export default function App() {
  const { controller: player, snapshot } = usePlayer();
  const engineRef = useRef(getAudioEngine());
  const engine = engineRef.current;
  const visualizerRef = useRef<CanvasVisualizer | null>(null);
  const evictedTrackRef = useRef<string | null>(null);

  const [checks, setChecks] = useState<Check[]>(INITIAL_CHECKS);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [env, setEnv] = useState('');
  const [volume, setVolume] = useState(1);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [navExpanded, setNavExpanded] = useState(() => stored('malice.nav.expanded', false));
  const [playerCollapsed, setPlayerCollapsed] = useState(() => stored('malice.player.collapsed', false));
  const [sheet, setSheet] = useState<PlayerSheet>('none');
  const [videoMode, setVideoMode] = useState(false);
  const [videoView, setVideoView] = useState<VideoView>('inline');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SearchFilter>('all');
  const [searchSource, setSearchSource] = useState<SearchSource>('music');
  const [menu, setMenu] = useState<MenuRequest | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [settings, changeSettings] = useSettings();
  const compact = useCompactLayout();
  // A narrow window: both sides sit on their rails, and opening one lays it over the page.
  const tight = useTightLayout(navExpanded, playerCollapsed, compact);
  const [navOver, setNavOver] = useState(false);
  const [playerOver, setPlayerOver] = useState(false);
  useEffect(() => { if (!tight) { setNavOver(false); setPlayerOver(false); } }, [tight]);
  useEffect(() => {
    if (!navOver && !playerOver) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') { setNavOver(false); setPlayerOver(false); } };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [navOver, playerOver]);
  const [playerOpen, setPlayerOpen] = useState(false);
  const [dialog, setDialog] = useState<
    | { kind: 'import' }
    | { kind: 'create'; songs: string[] }
    | { kind: 'add'; item: MusicItem; songs: string[] }
    | null>(null);
  const nav = useNavigation();
  const { route, go } = nav;
  // `native`: a backend to browse, stream and sign in with (desktop app or web server).
  // `desktop`: things only the desktop app can do (local files, Discord, its version).
  const native = hasBackend();
  const desktop = isTauri();
  const account = useYouTubeAccount(native);
  const jellyfin = useJellyfin();
  const connected = account.phase === 'connected';
  const library = useAccountLibrary(connected, account.settled);
  const pins = usePins();
  const home = useHome(native, connected, account.settled);
  // In video mode the song plays from its music video's own audio, so picture and sound
  // come from the same recording (videos often have different edits than album tracks).
  const [swap, setSwap] = useState<{ original: Track; videoTrackId: string } | null>(null);
  const song = swap && snapshot.track?.id === swap.videoTrackId ? swap.original : snapshot.track;
  useSession(player, snapshot, song, settings.resume);
  const recovering = useRecovery(player, snapshot);
  useOfflineDownloads(desktop, (title, { done, total }) => setNotice(done === total ? `Downloaded ${title}` : `Downloaded ${done} of ${total} songs from ${title}`));
  const localIndex = useLocalIndex(library.sections);
  // Each start of a song is its own play, including Repeat one.
  const starts = useRef({ ended: false, count: 0 });
  if (snapshot.state === 'ended') starts.current.ended = true;
  else if (snapshot.state === 'playing' && starts.current.ended) starts.current = { ended: false, count: starts.current.count + 1 };
  useListeningHistory(song, snapshot.state === 'playing', snapshot.positionSec, starts.current.count);
  const musicVideo = useMusicVideo(song, videoMode && native);
  // Only the explicit Cover Art Inspired scheme follows the cover; the others stay fixed.
  // Light / dark / system: one attribute on the root; the CSS swaps its tokens.
  const [systemLight, setSystemLight] = useState(() => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: light)').matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const query = matchMedia('(prefers-color-scheme: light)');
    const change = () => setSystemLight(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  const sampledPalette = useAppPalette(settings.colorScheme, settings.customAccent, song?.artUrl ?? null);
  const lightTheme = settings.theme === 'light' || (settings.theme === 'system' && systemLight);
  const palette = useMemo(() => {
    const themed = lightTheme ? forLightTheme(sampledPalette) : forDarkTheme(sampledPalette);
    // Cover Art Inspired colors the surfaces itself.
    return settings.background && settings.colorScheme !== 'artwork' ? { ...themed, surfaces: surfaceColors(settings.background, lightTheme) } : themed;
  }, [lightTheme, sampledPalette, settings.background, settings.colorScheme]);
  const rating = useRating(song?.source === 'youtube' ? song.id : null, connected);
  // The Info tab shows the lead artist; read it while the song plays so opening it is instant.
  const leadArtist = song?.artists?.[0]?.id ?? null;
  useEffect(() => {
    if (!native || !leadArtist || !/^UC[\w-]{1,62}$/u.test(leadArtist)) return;
    const timer = window.setTimeout(() => prefetchArtist(leadArtist), 1500);
    return () => window.clearTimeout(timer);
  }, [native, leadArtist]);
  const { reload: reloadLibrary } = library;
  const reloadLiked = useCallback(() => reloadLibrary('songs'), [reloadLibrary]);
  const toggleLike = useToggleLike(setNotice, reloadLiked);

  // Liked Songs seeds which songs show as liked; a sign-out forgets them all.
  const likedItems = library.sections.songs.items;
  useEffect(() => {
    if (!connected) { clearRatings(); return; }
    seedLiked(likedItems.filter((item) => item.kind === 'song').map((item) => item.id));
  }, [connected, likedItems]);

  useEffect(() => { player.setPlaybackRate(settings.playbackRate); }, [player, settings.playbackRate]);
  useEffect(() => {
    document.documentElement.dataset.motion = settings.motion;
    return () => { delete document.documentElement.dataset.motion; };
  }, [settings.motion]);
  useEffect(() => { visualizerRef.current?.setAccent(palette.accent); }, [palette.accent]);
  useEffect(() => { engine.setNormalize(settings.normalize); }, [engine, settings.normalize]);
  useEffect(() => {
    settings.eqGains.forEach((db, index) => engine.setBandGain(index, db));
    engine.setEqEnabled(settings.eqOn);
  }, [engine, settings.eqGains, settings.eqOn]);
  useEffect(() => { engine.setLimiter(settings.limiter); }, [engine, settings.limiter]);
  useEffect(() => { engine.setCrossfeed(settings.crossfeed); }, [engine, settings.crossfeed]);
  useEffect(() => {
    engine.setCurves(settings.headphone ? [settings.headphone, settings.parametric] : [settings.parametric]);
  }, [engine, settings.headphone, settings.parametric]);
  useDeviceSound(settings, changeSettings);
  const { crashes, dismiss: dismissCrashes } = useCrashReports(settings.crashReports);
  useEffect(markStarted, []);
  useEffect(() => {
    player.setTransitions(settings.crossfadeSec, settings.gapless, settings.smartCrossfade);
  }, [player, settings.crossfadeSec, settings.gapless, settings.smartCrossfade]);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = lightTheme ? 'light' : 'dark';
  }, [lightTheme]);
  useEffect(() => { void setUiScale(settings.uiScale).catch(() => undefined); }, [settings.uiScale]);
  useEffect(() => {
    const root = document.documentElement.dataset;
    root.lyricsSize = settings.lyricsSize;
    root.wordFill = settings.wordHighlight ? 'on' : 'off';
  }, [settings.lyricsSize, settings.wordHighlight]);
  const [appVersion, setAppVersion] = useState<string | null>(null);
  useEffect(() => { if (desktop) getVersion().then(setAppVersion, () => undefined); }, [desktop]);
  // The stream URL alone is no promise of a picture. Only switch to the video's own audio
  // once a frame has decoded, so a stalled video never leaves its sound over black.
  const [videoShown, setVideoShown] = useState<string | null>(null);
  const pictureUp = musicVideo.status === 'ready' && musicVideo.url !== null && videoShown === musicVideo.url;
  useEffect(() => {
    const track = snapshot.track;
    if (!track) return;
    if (swap && track.id !== swap.videoTrackId && track.id !== swap.original.id) { setSwap(null); return; }
    if (swap && track.id === swap.videoTrackId && (musicVideo.status === 'error' || musicVideo.status === 'none')) {
      // The video failed after the swap: go back to the track's own audio.
      const { original } = swap;
      setSwap(null);
      void player.replaceCurrent(original, player.currentTime()).catch(() => setNotice('Track audio failed'));
      return;
    }
    if (videoMode && !swap && pictureUp && musicVideo.videoId && track.id === song?.id) {
      const target = `yt:${musicVideo.videoId}`;
      if (target === track.id) return; // already playing the video's own audio
      setSwap({ original: track, videoTrackId: target });
      void player.replaceCurrent({ ...track, id: target, durationSec: 0 }, player.currentTime())
        .catch(() => setNotice('Music video audio failed'));
    } else if (!videoMode && swap && track.id === swap.videoTrackId) {
      const { original } = swap;
      setSwap(null);
      void player.replaceCurrent(original, player.currentTime()).catch(() => setNotice('Track audio failed'));
    }
  }, [musicVideo.status, musicVideo.videoId, pictureUp, player, snapshot.track, song?.id, swap, videoMode]);

  // Theater and full screen are desktop views; the phone layout's player sheet covers them.
  useEffect(() => {
    if (!compact) return;
    setVideoView((view) => {
      if (view !== 'inline') void setFullscreenWindow(false).catch(() => undefined);
      return 'inline';
    });
  }, [compact, videoView]);

  // Searching or opening a page leaves theater and full screen (and the compact player sheet).
  const routeRef = useRef(route);
  useEffect(() => {
    if (routeRef.current === route) return;
    routeRef.current = route;
    setPlayerOpen(false);
    setVideoView((view) => {
      if (view !== 'inline') void setFullscreenWindow(false).catch(() => undefined);
      return 'inline';
    });
  }, [route]);

  const note = useCallback((line: string) => {
    setLog((previous) => [`${new Date().toLocaleTimeString()}  ${line}`, ...previous].slice(0, 60));
  }, []);

  const setCheck = useCallback((id: string, state: CheckState, detail?: string) => {
    setChecks((previous) => previous.map((check) => (check.id === id ? { ...check, state, detail } : check)));
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 2600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    setCheck('graph', 'pass', `${engine.ctx.state} · ${engine.ctx.sampleRate} Hz`);
    setEnv(
      `${desktop ? (navigator.userAgent.includes('Mac') ? 'WKWebView' : 'WebView2') : isWeb() ? 'Web' : 'Browser preview'} · ${engine.ctx.sampleRate / 1000} kHz`,
    );
  }, [engine, desktop, setCheck]);

  // The visualizer lives in Settings. Its canvas mounts and unmounts with that page, so
  // the visualizer (and its own animation loop) is created and disposed with it.
  // What is actually audible: the element's position minus the audio graph's output
  // latency. The music video follows this, not the decoder position.
  const heardTime = useCallback(() => {
    const latency = (engine.ctx.outputLatency || 0) + (engine.ctx.baseLatency || 0);
    return Math.max(0, player.currentTime() - latency);
  }, [engine, player]);

  const playingRef = useRef(false);
  playingRef.current = snapshot.state === 'playing';
  const attachCanvas = useCallback((canvas: HTMLCanvasElement | null) => {
    visualizerRef.current?.dispose();
    visualizerRef.current = null;
    if (!canvas) return;
    const visualizer = new CanvasVisualizer(canvas, engine.analyser, engine.ctx);
    visualizer.setAccent(palette.accent);
    visualizer.setPlaying(playingRef.current);
    visualizer.start();
    visualizerRef.current = visualizer;
  }, [engine, palette.accent]);
  useEffect(() => () => { visualizerRef.current?.dispose(); visualizerRef.current = null; }, []);

  useEffect(() => {
    visualizerRef.current?.setPlaying(snapshot.state === 'playing');
  }, [snapshot.state]);

  const applyToolchain = useCallback(
    (status: ToolchainStatus) => {
      if (status.phase === 'ready' && status.version) {
        setCheck('toolchain', 'pass', `yt-dlp ${status.version}`);
      } else if (status.phase === 'error') {
        setCheck('toolchain', 'fail', status.detail ?? 'toolchain unavailable');
      } else {
        setCheck('toolchain', 'todo', status.detail ?? undefined);
      }
    },
    [setCheck],
  );

  const { status: toolchain, recheck } = useToolchainStatus(applyToolchain, note);
  const canPlay = native && toolchain?.phase === 'ready';
  const repairedAt = useRef(0);
  const repairSource = useCallback(() => {
    if (Date.now() - repairedAt.current < REPAIR_EVERY_MS) return;
    repairedAt.current = Date.now();
    note('several songs failed: checking for a newer yt-dlp');
    recheck();
  }, [note, recheck]);

  const onAnalyserResult = useCallback(
    (peak: number) => {
      setCheck('analyser', peak > 0.005 ? 'pass' : 'fail', `peak ${peak.toFixed(3)}`);
      note(`analyser peak ${peak.toFixed(3)} (${peak > 0.005 ? 'live' : 'SILENT — check CORS'})`);
    },
    [note, setCheck],
  );

  const probeKey = snapshot.state === 'playing' ? (snapshot.track?.id ?? null) : null;
  const { peak } = useAnalyserProbe(engine, probeKey, onAnalyserResult);

  // A song YouTube will not play (removed, region-locked, Premium-only) skips to the next
  // one instead of stopping the queue. Five failures in a row stop it: likely no network.
  const skips = useRef(0);
  const failedId = snapshot.state === 'error' ? snapshot.track?.id ?? null : null;
  const hasNext = snapshot.index < snapshot.queue.length - 1 || snapshot.repeat === 'all';
  useEffect(() => {
    if (snapshot.state === 'playing') skips.current = 0;
  }, [snapshot.state]);
  useEffect(() => {
    if (!failedId || recovering || !hasNext || skips.current >= 5) return;
    skips.current += 1;
    // Two in a row usually means YouTube changed something: get the newest yt-dlp.
    if (skips.current === 2 && snapshot.track?.source === 'youtube') repairSource();
    setNotice('Song unavailable, skipping');
    const timer = window.setTimeout(() => void player.next(), 1500);
    return () => window.clearTimeout(timer);
  }, [failedId, hasNext, player, recovering, repairSource, snapshot.track?.source]);
  useEffect(() => { if (recovering) setNotice('Reconnecting…'); }, [recovering]);

  // Once a song is playing, start fetching the next one so skipping (or the song ending)
  // does not wait on a lookup. Shuffle fixes its order up front, so this works there too.
  const ahead = upcoming(snapshot.queue, snapshot.index, snapshot.repeat, settings.preloadCount);
  const nextTrack = ahead[0] ?? null;
  useEffect(() => {
    if (!native || snapshot.state !== 'playing' || !nextTrack) return;
    const timer = window.setTimeout(() => {
      if (!videoMode && hasTrackSource(nextTrack)) return;
      if (!spend(nextTrack, settings.preloadLimitMb)) return;
      if (!videoMode) { prefetchTrackSource(nextTrack); return; }
      // Video mode plays a song from its music video (picture and that recording's sound),
      // so warm those: the video stream and its audio. A song without one gets its own audio.
      void prefetchMusicVideo(nextTrack).then((videoId) => prefetchTrackSource(videoId
        ? { ...nextTrack, id: `yt:${videoId}`, durationSec: 0 } : nextTrack));
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [native, nextTrack, settings.preloadLimitMb, snapshot.state, videoMode]);
  // The songs after that, one at a time, so they never compete with the current download.
  const laterKey = videoMode ? '' : ahead.slice(1).map((track) => track.id).join(',');
  const later = useRef(ahead);
  later.current = ahead.slice(1);
  useEffect(() => {
    if (!native || snapshot.state !== 'playing' || !laterKey) return;
    let at = 0;
    const timer = window.setInterval(() => {
      const track = later.current[at];
      at += 1;
      if (!track) { window.clearInterval(timer); return; }
      if (!hasTrackSource(track) && spend(track, settings.preloadLimitMb)) prefetchTrackSource(track);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [laterKey, native, settings.preloadLimitMb, snapshot.state]);

  // Autoplay: on the last song of the queue (repeat off), add YouTube Music's radio for
  // it, once per song, so playback carries on with similar songs.
  const { guest } = useTogether(player, {
    item: song ? trackItem(song) : null, playing: snapshot.state === 'playing', loading: snapshot.state === 'loading',
    rate: settings.playbackRate, aligned: !swap, positionSec: snapshot.positionSec,
  });
  const { open: togetherOpen } = useTogetherStore();
  useSync(desktop);
  useUpdates(desktop && settings.checkUpdates, setNotice);

  const radioFor = useRef<string | null>(null);
  const lastInQueue = snapshot.index >= 0 && snapshot.index === snapshot.queue.length - 1;
  const radioSeed = song?.source === 'youtube' && song.id.startsWith('yt:') ? song.id.slice(3) : null;
  useEffect(() => {
    if (!native || guest || !settings.autoplay || !lastInQueue || snapshot.repeat !== 'off' || !radioSeed) return;
    if (snapshot.state !== 'playing' || radioFor.current === radioSeed) return;
    radioFor.current = radioSeed;
    const known = new Set(player.getSnapshot().queue.map((track) => track.id));
    musicRadio(radioSeed).then((items) => {
      const fresh = items.filter((item) => !known.has(`yt:${item.id}`)).slice(0, 25).map(musicTrack);
      if (fresh.length) void player.enqueue(fresh, 'append');
    }, () => { radioFor.current = null; });
  }, [native, guest, settings.autoplay, lastInQueue, snapshot.repeat, snapshot.state, radioSeed, player]);

  useIntegrations({
    native: desktop, song, playing: snapshot.state === 'playing', positionSec: snapshot.positionSec, durationSec: snapshot.durationSec,
    discord: settings.discordRpc, lastfm: settings.lastfm,
  });

  // When a song whose video was warmed starts in video mode, go straight to the video's
  // audio instead of starting the album track and swapping once the picture shows. If the
  // video then fails, the swap effect above falls back to the track's own audio.
  const startedId = snapshot.track?.id ?? null;
  useEffect(() => {
    const track = snapshot.track;
    if (!native || !videoMode || !track || swap?.videoTrackId === track.id || track.id !== song?.id) return;
    let active = true;
    void warmVideoFor(track).then((videoId) => {
      if (!active || !videoId || `yt:${videoId}` === track.id || player.getSnapshot().track?.id !== track.id) return;
      setSwap({ original: track, videoTrackId: `yt:${videoId}` });
      void player.replaceCurrent({ ...track, id: `yt:${videoId}`, durationSec: 0 }, player.currentTime())
        .catch(() => setNotice('Music video audio failed'));
    });
    return () => { active = false; };
    // Once per song start (the snapshot changes every tick, the track ID once per song).
    // Turning video mode on mid-song keeps the usual swap, which waits for a picture.
  }, [startedId]);

  // Bound the cache once per played track. The playing file is protected, as are local
  // library paths; `.part` downloads are skipped inside the Rust walk.
  useEffect(() => {
    if (snapshot.state !== 'playing' || !snapshot.track) return;
    if (evictedTrackRef.current === snapshot.track.id) return;
    evictedTrackRef.current = snapshot.track.id;

    const keep = keepPathsForTrack(snapshot.track);
    void cacheEvict(settings.cacheMb * 1024 * 1024, keep).catch((error) => {
      note(`cache evict failed: ${String(error)}`);
    });
  }, [note, settings.cacheMb, snapshot.state, snapshot.track]);

  const resolveYouTube = useCallback(async (target: string) => {
    target = target.trim();
    if (!target) return;
    setBusy('Resolving…');
    setSourceError(null);
    setCheck('resolve', 'todo');
    setCheck('yt', 'todo');

    try {
      // Resume before metadata resolution consumes the click's user activation.
      const resumed = engine.resume();
      resumed.catch(() => undefined);
      const started = performance.now();
      const track = await resolveYouTubeTrack(target);
      const elapsed = Math.round(performance.now() - started);
      setCheck('resolve', 'pass', `cached in ${elapsed}ms · ${track.id.replace(/^yt:/, '')}`);
      note(`resolved "${track.title}" in ${elapsed}ms`);

      await resumed;
      await player.playTrack(track);
      const { error, state } = player.getSnapshot();
      if (error && error.code !== 'aborted') {
        setCheck('yt', 'fail', error.message);
        note(`playback failed: ${error.message}`);
      } else {
        setCheck('yt', state === 'playing' ? 'pass' : 'todo', state === 'playing' ? undefined : `playback ${state}`);
      }
    } catch (error) {
      setSourceError('Resolution failed');
      setNotice('Link could not be played');
      setCheck('resolve', 'fail', String(error));
      note(`resolve failed: ${String(error)}`);
    } finally {
      setBusy(null);
    }
  }, [engine, note, player, setCheck]);

  const openLocal = useCallback(async () => {
    setBusy('Opening…');
    setSourceError(null);
    try {
      const resumed = engine.resume();
      resumed.catch(() => undefined);
      const picked = await open({
        multiple: false,
        directory: false,
        filters: [{ name: 'Audio', extensions: ['m4a', 'mp3', 'flac', 'wav', 'ogg', 'opus', 'aac'] }],
      });
      if (typeof picked !== 'string') return;

      const track = await importLocalTrack(picked);
      await resumed;
      await player.playTrack(track);
      const { error, state } = player.getSnapshot();
      if (error && error.code !== 'aborted') {
        setCheck('local', 'fail', error.message);
        note(`local playback failed: ${error.message}`);
      } else {
        setCheck('local', state === 'playing' ? 'pass' : 'todo', state === 'playing' ? track.title : `playback ${state}`);
        note(`serving local file: ${track.title}`);
      }
    } catch (error) {
      setSourceError('File unavailable');
      setCheck('local', 'fail', String(error));
      note(`local file failed: ${String(error)}`);
    } finally {
      setBusy(null);
    }
  }, [engine, note, player, setCheck]);

  const togglePlay = useCallback(() => {
    if (snapshot.state === 'playing' || snapshot.state === 'loading') player.pause();
    else void player.play();
  }, [player, snapshot.state]);

  useMediaSession(snapshot, song, {
    play: () => void player.play(), pause: () => player.pause(),
    previous: () => void player.previous(), next: () => void player.next(),
    seek: (seconds) => player.seek(seconds),
  }, settings.playbackRate);

  const changeVolume = useCallback((by: number) => {
    setVolume((current) => {
      const next = Math.min(1, Math.max(0, Math.round((current + by) * 100) / 100));
      player.setVolume(next);
      return next;
    });
  }, [player]);
  useGlobalShortcuts(desktop, settings.shortcuts, (action) => {
    if (action === 'play-pause') togglePlay();
    else if (action === 'next') void player.next();
    else if (action === 'previous') void player.previous();
    else changeVolume(action === 'volume-up' ? 0.05 : -0.05);
  });

  useRemote(desktop, settings.controlApi, {
    playing: snapshot.state === 'playing', title: song?.title ?? null, artist: song?.artist ?? null, album: song?.album ?? null,
    positionSec: snapshot.positionSec, durationSec: snapshot.durationSec, volume,
  }, ({ action, value }) => {
    if (action === 'play-pause') togglePlay();
    else if (action === 'play') void player.play();
    else if (action === 'pause') player.pause();
    else if (action === 'next') void player.next();
    else if (action === 'previous') void player.previous();
    else if (action === 'seek' && value !== null) player.seek(value);
    else if (action === 'volume' && value !== null) changeVolume(value - volume);
  }, setNotice);

  const seekTest = useCallback(async () => {
    if (!snapshot.track || snapshot.durationSec <= 0) {
      setCheck('seek', 'fail', 'load a track first');
      return;
    }

    await engine.resume();
    const target = snapshot.durationSec * 0.8;
    const started = performance.now();
    player.seek(target);

    const reached = await new Promise<boolean>((resolve) => {
      const finish = (value: boolean) => {
        window.clearTimeout(timer);
        unsubscribe();
        resolve(value);
      };
      const unsubscribe = player.subscribe(() => {
        if (Math.abs(player.getSnapshot().positionSec - target) < 0.75) finish(true);
      });
      const timer = window.setTimeout(() => finish(false), 2000);
    });

    const elapsed = Math.round(performance.now() - started);
    setCheck('seek', reached && elapsed < 500 ? 'pass' : 'fail', `${elapsed}ms to 80%`);
    note(`seek to 80% took ${elapsed}ms${elapsed >= 500 ? ' — release-build protocol problem?' : ''}`);
  }, [engine, note, player, setCheck, snapshot.durationSec, snapshot.track]);

  const eq = settings.eqGains;
  const updateBand = useCallback(
    (index: number, db: number) => {
      updateSettings({ eqGains: getSettings().eqGains.map((value, i) => (i === index ? db : value)), eqPreset: null });
    },
    [],
  );

  // ---- Music actions shared by every view -------------------------------------------

  const startItems = useCallback((items: MusicItem[], index: number, shuffle = false, from?: MusicItem) => {
    const playable = items.map((item, original) => ({ item, original }))
      .filter(({ item }) => item.kind === 'song' && item.available);
    if (!playable.length) return;
    // Recently played: where it was played from, else the song that was picked.
    recordPlay(from ?? (items[index]?.kind === 'song' ? items[index] : playable[0].item));
    const queue = playable.map(({ item }) => musicTrack(item));
    let start = Math.max(0, playable.findIndex(({ original }) => original === index));
    // Shuffle buttons turn shuffle on; plain Play keeps the user's current setting.
    if (shuffle) { start = Math.floor(Math.random() * queue.length); player.setShuffle(true); }
    void player.playQueue(queue, start).catch(() => note('Music playback failed'));
  }, [note, player]);
  // Offline, only songs on this device go in the queue.
  const playItems = useCallback((items: MusicItem[], index: number, shuffle = false, from?: MusicItem) => {
    if (isOnline()) { startItems(items, index, shuffle, from); return; }
    void playableNow(items).then((here) => {
      if (here.some((item) => item.kind === 'song' && item.available)) startItems(here, index, shuffle, from);
      else setNotice('Not downloaded');
    });
  }, [startItems]);

  const tracksOf = useCallback(async (item: MusicItem) => {
    if (item.kind === 'song') return [item];
    if (item.kind === 'artist') return [];
    const saved = isOnline() ? undefined : getOffline().find((entry) => entry.item.id.replace(/^VL/u, '') === item.id.replace(/^VL/u, ''));
    if (saved) return saved.tracks.map(trackItem).filter((entry): entry is MusicItem => entry !== null);
    // Mixes YouTube serves only as a queue (artist mixes, radios) can't be browsed as a page.
    const mix = item.kind === 'playlist' && /^(VL)?RD/u.test(item.id) && !/^(VL)?RDCLAK/u.test(item.id);
    if (mix) {
      try {
        const page = await browseMusic(item.id, item.kind);
        if (page.items.some((entry) => entry.kind === 'song')) return page.items;
      } catch { /* not a page: play it as a queue */ }
      return watchPlaylist(item.id.replace(/^VL/u, ''));
    }
    return (await browseMusic(item.id, item.kind)).items;
  }, []);

  const playCollection = useCallback((item: MusicItem, shuffle = false, from?: MusicItem) => {
    setNotice(null);
    tracksOf(item).then((items) => {
      if (!items.some((entry) => entry.kind === 'song' && entry.available)) { setNotice('Nothing playable'); return; }
      playItems(items, 0, shuffle, from ?? item);
    }, (error: unknown) => setNotice(error instanceof Error ? error.message : 'Music unavailable'));
  }, [playItems, tracksOf]);

  const enqueue = useCallback((item: MusicItem, position: 'next' | 'end') => {
    tracksOf(item).then((items) => {
      const tracks = items.filter((entry) => entry.kind === 'song' && entry.available).map(musicTrack);
      if (!tracks.length) { setNotice('Nothing playable'); return; }
      void player.enqueue(tracks, position);
      setNotice(position === 'next' ? 'Playing next' : 'Added to queue');
    }, (error: unknown) => setNotice(error instanceof Error ? error.message : 'Music unavailable'));
  }, [player, tracksOf]);

  const openItem = useCallback((item: MusicItem) => {
    if (item.kind === 'artist') go({ name: 'artist', id: item.id, title: item.title });
    else if (item.kind === 'album' || item.kind === 'playlist') go({ name: 'collection', item });
    else if (canPlay && item.available) playItems([item], 0);
  }, [canPlay, go, playItems]);

  const libraryChanged = useCallback(() => {
    reloadLibrary('playlists');
    reloadLibrary('songs');
    reloadLibrary('artists');
  }, [reloadLibrary]);
  const followedArtists = library.sections.artists;
  const follows = useCallback((channelId: string) => (connected && followedArtists.loaded && !followedArtists.continuation
    ? followedArtists.items.some((item) => item.id === channelId) : null), [connected, followedArtists]);

  /** Songs a menu action applies to: the song itself, or every playable song in a collection. */
  const songIdsOf = useCallback(async (item: MusicItem) => (await tracksOf(item))
    .filter((entry) => entry.kind === 'song' && entry.available && /^[\w-]{11}$/u.test(entry.id)).map((entry) => entry.id)
    .slice(0, 200), [tracksOf]);

  /** Every song of an album or playlist, page by page, saved to play without internet. */
  const makeOffline = useCallback(async (item: MusicItem) => {
    setNotice('Adding to downloads');
    try {
      const page = await browseMusic(item.id, item.kind === 'album' ? 'album' : 'playlist');
      const items = [...page.items];
      let cursor = page.continuation;
      while (cursor && items.length < MAX_OFFLINE_TRACKS) {
        const next = await browseMusic(item.id, item.kind === 'album' ? 'album' : 'playlist', cursor);
        items.push(...next.items);
        cursor = next.items.length && next.continuation !== cursor ? next.continuation : null;
      }
      const tracks = items.filter((entry) => entry.kind === 'song' && entry.available).map(musicTrack);
      setNotice(!tracks.length ? 'Nothing to download' : saveOffline(item, tracks) ? 'Downloading' : 'Not enough room to save that');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Music unavailable');
    }
  }, []);

  const openAddToPlaylist = useCallback((item: MusicItem) => {
    songIdsOf(item).then((songs) => {
      if (!songs.length) { setNotice('Nothing to add'); return; }
      setDialog({ kind: 'add', item, songs });
    }, () => setNotice('Music unavailable'));
  }, [songIdsOf]);

  /** Copy link and Open in YouTube Music, for anything with a Music address. */
  const shareEntries = useCallback((item: MusicItem): MenuEntry[] => {
    const link = musicUrl(item);
    return link ? [
      { label: 'Copy link', icon: 'link', onSelect: () => void copyText(link).then(() => setNotice('Link copied'), () => setNotice('Copy failed')) },
      { label: 'Open in YouTube Music', icon: 'external', onSelect: () => void openExternal(link).catch(() => setNotice('Could not open link')) },
    ] : [];
  }, []);

  const songMenu = useCallback((item: MusicItem, context?: MusicItem[], extra?: MenuEntry[]): SongMenu => {
    const playable = canPlay && item.available;
    const liked = knownRating(item.id) === 'like';
    const artists = (item.artists ?? []).slice(0, 4);
    return {
      play: [
        { label: 'Play', icon: 'play', disabled: !playable, onSelect: () => context ? playItems(context, context.indexOf(item)) : playItems([item], 0) },
        { label: 'Play next', icon: 'queue-next', disabled: !playable, onSelect: () => enqueue(item, 'next') },
        { label: 'Add to queue', icon: 'queue', disabled: !playable, onSelect: () => enqueue(item, 'end') },
      ],
      // Likes and playlists belong to the YouTube Music account, not to Jellyfin songs.
      library: connected && item.available && !isJellyfinItemId(item.id) ? [
        { label: 'Add to playlist', icon: 'playlist-add', onSelect: () => openAddToPlaylist(item) },
        { label: liked ? 'Remove from Liked Songs' : 'Add to Liked Songs', icon: liked ? 'heart-filled' : 'heart',
          onSelect: () => toggleLike(item.id, !liked) },
        ...(extra ?? []),
      ] : [],
      navigate: [
        ...artists.map((artist) => ({
          label: artists.length > 1 ? `Go to ${artist.name}` : 'Go to artist', icon: 'artist' as const,
          onSelect: () => openItem(artistItem(artist)),
        })),
        ...(item.albumId && item.album ? [{
          label: 'Go to album', icon: 'album' as const,
          onSelect: () => openItem(albumItem(item.albumId!, item.album!, item.artist, item.artUrl)),
        }] : []),
      ],
      share: shareEntries(item),
    };
  }, [canPlay, connected, enqueue, openAddToPlaylist, openItem, playItems, shareEntries, toggleLike]);

  const chooseCover = useCallback(async (id: string) => {
    const file = await pickImage();
    if (!file) return;
    try {
      if (!setCustomCover(id, await coverFromFile(file))) setNotice('Not enough room to save that cover');
    } catch (error) {
      setNotice(error instanceof Error && error.message.length < 80 ? error.message : 'Could not read that image');
    }
  }, []);

  const openMenu = useCallback((event: MouseEvent, item: MusicItem, context?: MusicItem[], extra?: MenuEntry[]) => {
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget as HTMLElement;
    const rect = target.getBoundingClientRect();
    const fromButton = event.type === 'click';
    const playable = canPlay && item.available && item.kind !== 'artist';
    const groups: MenuGroup[] = [];
    if (item.kind === 'song') {
      const entries = songMenu(item, context, extra);
      groups.push(entries.play, entries.library, entries.navigate);
    } else if (item.kind === 'artist') {
      groups.push([{ label: 'Go to artist', icon: 'artist', onSelect: () => openItem(item) }]);
    } else {
      groups.push([
        { label: 'Play', icon: 'play', disabled: !playable, onSelect: () => playCollection(item) },
        item.kind === 'playlist'
          ? { label: 'Shuffle play', icon: 'shuffle', disabled: !playable, onSelect: () => playCollection(item, true) }
          : { label: 'Play next', icon: 'queue-next', disabled: !playable, onSelect: () => enqueue(item, 'next') },
        { label: 'Add to queue', icon: 'queue', disabled: !playable, onSelect: () => enqueue(item, 'end') },
      ]);
      // Pin to the top of the playlist list: playlists in the account's library, Liked Songs aside.
      const pinnable = connected && item.kind === 'playlist' && pinKey(item.id) !== 'LM'
        && library.sections.playlists.items.some((entry) => pinKey(entry.id) === pinKey(item.id));
      const pinned = pinnable && isPinned(item.id);
      groups.push([
        { label: item.kind === 'album' ? 'Go to album' : 'Open playlist', icon: item.kind === 'album' ? 'album' : 'list', onSelect: () => openItem(item) },
        ...(connected && !isJellyfinItemId(item.id) ? [{ label: 'Add to playlist', icon: 'playlist-add' as const, onSelect: () => openAddToPlaylist(item) }] : []),
        ...(desktop ? [isOffline(item.id)
          ? { label: 'Remove download', icon: 'trash' as const, onSelect: () => removeOffline(item.id) }
          : { label: 'Download', icon: 'download' as const, onSelect: () => void makeOffline(item) }] : []),
        ...(pinnable ? [{
          label: pinned ? 'Unpin' : 'Pin to top', icon: 'pin' as const,
          onSelect: () => { if (togglePin(item.id) === 'full') setNotice(`Up to ${MAX_PINS} pinned playlists`); },
        }, {
          // Kept in Malice on this device; YouTube Music keeps its own cover.
          label: customCover(item.id) ? 'Change cover' : 'Custom cover', icon: 'palette' as const,
          onSelect: () => { void chooseCover(item.id); },
        }, ...(customCover(item.id) ? [{
          label: 'Remove custom cover', icon: 'close' as const, onSelect: () => clearCustomCover(item.id),
        }] : [])] : []),
      ]);
    }
    groups.push(shareEntries(item));
    setMenu({
      x: fromButton ? rect.right - 4 : event.clientX, y: fromButton ? rect.bottom + 4 : event.clientY,
      label: item.title, groups,
    });
  }, [canPlay, chooseCover, connected, desktop, enqueue, makeOffline, library.sections.playlists.items, openAddToPlaylist, openItem, playCollection, shareEntries, songMenu]);

  // Right-click on a song in the Queue panel: queue actions first, then the song's own menu.
  const openQueueMenu = useCallback((event: MouseEvent, position: number) => {
    event.preventDefault();
    event.stopPropagation();
    const queue = player.getSnapshot().queue;
    const current = player.getSnapshot().index;
    const track = queue[position];
    const item = track ? trackItem(track) : null;
    if (!track) return;
    const upcoming = position > current;
    const queueGroup: MenuGroup = [
      ...(position !== current ? [{ label: 'Play now', icon: 'play' as const, onSelect: () => void player.playQueue(queue, position) }] : []),
      ...(upcoming && position !== current + 1 ? [{ label: 'Play next', icon: 'queue-next' as const, onSelect: () => player.playNextFrom(position) }] : []),
      ...(upcoming ? [{ label: 'Remove from queue', icon: 'close' as const, onSelect: () => player.removeUpcoming(position) }] : []),
    ];
    const entries = item ? songMenu(item) : null;
    const groups = [queueGroup, entries?.library ?? [], entries?.navigate ?? [], item ? shareEntries(item) : []]
      .filter((group) => group.length > 0);
    if (!groups.length) return;
    setMenu({ x: event.clientX, y: event.clientY, label: track.title, groups });
  }, [player, shareEntries, songMenu]);

  const currentId = song?.id.startsWith('yt:') ? song.id.slice(3) : null;
  const actions: MusicActions = {
    canPlay, currentId, playing: snapshot.state === 'playing',
    playItems, playCollection, enqueue, open: openItem, menu: openMenu, songMenu,
    playVideos: (items, index) => { if (!canPlay) return; setVideoMode(true); playItems(items, index); },
    download: desktop ? (item) => void makeOffline(item) : undefined,
    connected, notify: setNotice, libraryChanged, newPlaylist: (songs = []) => setDialog({ kind: 'create', songs }), follows,
  };

  const submitSearch = () => {
    const text = query.trim();
    if (!text) return;
    if (YOUTUBE_URL.test(text)) {
      if (!canPlay) { setNotice(native ? 'Playback is not ready' : 'Desktop app required'); return; }
      void resolveYouTube(text);
      return;
    }
    go({ name: 'search', query: text, filter, source: searchSource });
  };


  const page = (() => {
    switch (route.name) {
      case 'home':
        return <HomePage home={home} name={settings.displayName || (account.profile?.name?.split(/\s+/u)[0] ?? null)} />;
      case 'library':
        return <LibraryPage tab={route.tab} onTab={(tab) => go({ name: 'library', tab }, true)}
          sections={library.sections} onMore={library.more} onRetry={library.reload} connected={connected}
          onImport={() => setDialog({ kind: 'import' })}
          onOpenLocal={(kind, id, title) => go({ name: 'local', kind, id, title })} />;
      case 'local':
        return <LocalCollectionPage key={`${route.kind}:${route.id}`} kind={route.kind} id={route.id} liked={library.sections.songs.items}
          onGone={() => go({ name: 'library', tab: route.kind }, true)} />;
      case 'stats':
        return <StatsPage />;
      case 'search':
        return <SearchPage index={localIndex} query={route.query} filter={route.filter} nativeAvailable={native}
          source={route.source === 'jellyfin' && !jellyfin.status ? 'music' : route.source ?? 'music'}
          jellyfin={jellyfin.status !== null}
          onSource={(value) => { setSearchSource(value); go({ ...route, source: value }, true); }}
          onFilter={(value) => { setFilter(value); go({ ...route, filter: value }, true); }} />;
      case 'artist':
        return <ArtistPage key={route.id} id={route.id} title={route.title}
          onDiscography={(releases) => go({ name: 'discography', id: route.id, title: route.title, releases })} />;
      case 'discography':
        return <DiscographyPage key={route.id} id={route.id} title={route.title} initial={route.releases}
          onBack={() => go({ name: 'artist', id: route.id, title: route.title })} />;
      case 'collection':
        return <CollectionPage key={route.item.id} item={route.item}
          inLibrary={library.sections.playlists.loaded && !isJellyfinItemId(route.item.id)
            ? library.sections.playlists.items.some((entry) => entry.id.replace(/^VL/u, '') === route.item.id.replace(/^VL/u, ''))
            : null}
          onDeleted={() => go({ name: 'library', tab: 'playlists' })} />;
      case 'jellyfin':
        return jellyfin.status
          ? <JellyfinPage tab={route.tab} onTab={(tab) => go({ name: 'jellyfin', tab }, true)}
              serverName={jellyfin.status.serverName} onExpired={jellyfin.expired} />
          : <div className="page"><header className="page-header"><h1>Jellyfin</h1></header>
              <p className="view-status">Sign in to your server in Settings → Integrations.</p></div>;
      case 'settings':
        return <SettingsPage phase={account.phase} profile={account.profile} busy={account.busy} nativeAvailable={native}
          onConnect={() => void account.connect()} onDisconnect={() => void account.disconnect()}
          settings={settings} onChange={changeSettings} onRunSetup={() => changeSettings({ setupDone: false })}
          toolchainVersion={toolchain?.version ?? null} onUpdateToolchain={recheck} appVersion={appVersion}
          onClearCache={async () => {
            await cacheEvict(0, keepPathsForTrack(snapshot.track));
            setNotice('Cache cleared');
          }}
          licenses={musicNotices}
          visualizer={<VisualizerPanel canvasRef={attachCanvas} peak={snapshot.state === 'playing' ? peak : 0} />}
          equalizer={<EqPanel gains={eq} onChange={updateBand} />}
          source={<SourcePanel url={url} onUrlChange={setUrl} onResolve={() => void resolveYouTube(url)}
            onOpenLocal={() => void openLocal()} busy={busy} toolchainReady={toolchain?.phase === 'ready'} nativeAvailable={native} localFiles={desktop} />}
          diagnostics={
            <Diagnostics environment={env} toolchain={toolchain} activity={busy ?? sourceError}
              onRecheck={recheck} nativeAvailable={native}>
              <div className="test-actions">
                <button onClick={() => void seekTest().catch((error) => {
                  setCheck('seek', 'fail', String(error));
                  note(`seek failed: ${String(error)}`);
                })} disabled={!snapshot.track || snapshot.state === 'loading'}>Seek 80%</button>
                <button onClick={() => player.seek(0)} disabled={!snapshot.track || snapshot.state === 'loading'}>Restart</button>
              </div>
              <div className="diagnostic-panels">
                <ChecklistPanel checks={checks} />
                <LogPanel log={log} />
              </div>
              <details className="license-notices"><summary>Licenses</summary><pre>{musicNotices}</pre></details>
            </Diagnostics>
          } />;
    }
  })();

  // Liked Songs leads the sidebar playlists; the account list may also include it.
  const playlists = connected ? [LIKED_SONGS, ...withPinsFirst(library.sections.playlists.items.filter((item) => item.id !== 'LM'), pins)] : [];

  if (!settings.setupDone) {
    return (
      <>
        <Setup settings={settings} onChange={changeSettings} palette={palette} account={account} nativeAvailable={native}
          onConnect={() => void account.connect()} onDone={() => changeSettings({ setupDone: true })} />
        {account.device && <DeviceSignIn device={account.device} onCancel={account.cancel} />}
      </>
    );
  }

  const createAndAdd = async (fields: { title: string; description: string; privacy: 'PUBLIC' | 'UNLISTED' | 'PRIVATE' }, songs: string[]) => {
    const id = await createPlaylist(fields.title, fields.description, fields.privacy, songs);
    setDialog(null);
    setNotice(songs.length ? `Added to ${fields.title}` : 'Playlist created');
    libraryChanged();
    go({ name: 'collection', item: {
      id, kind: 'playlist', title: fields.title, artist: account.profile?.name ?? '', album: null,
      durationSec: 0, artUrl: null, available: true,
    } });
  };

  const dialogs = dialog?.kind === 'create' ? (
    <PlaylistForm mode="create" onCancel={() => setDialog(null)} onSave={(fields) => createAndAdd(fields, dialog.songs)} />
  ) : dialog?.kind === 'import' ? (
    <ImportDialog onClose={() => setDialog(null)} onDone={(id, title, count) => {
      setDialog(null);
      setNotice(`Imported ${count} songs`);
      libraryChanged();
      go({ name: 'collection', item: { id, kind: 'playlist', title, artist: account.profile?.name ?? '', album: null, durationSec: 0, artUrl: null, available: true } });
    }} />
  ) : dialog?.kind === 'add' ? (
    <AddToPlaylist songTitle={dialog.item.title} playlists={library.sections.playlists.items}
      loading={library.sections.playlists.busy} onClose={() => setDialog(null)}
      onNew={() => setDialog({ kind: 'create', songs: dialog.songs })}
      onPick={async (playlist) => {
        const added = await addToPlaylist(playlist.id, dialog.songs);
        setDialog(null);
        setNotice(added === 0 ? `Already in ${playlist.title}` : `Added to ${playlist.title}`);
        libraryChanged();
      }} />
  ) : null;

  const nowPlaying = (
    <NowPlaying snapshot={snapshot} volume={volume} onTogglePlay={togglePlay}
      onSeek={(seconds) => player.seek(seconds)}
      onVolume={(value) => { player.setVolume(value); setVolume(value); }}
      onPrevious={() => void player.previous()} onNext={() => void player.next()}
      onShuffle={(on) => player.setShuffle(on)} onRepeat={(mode) => player.setRepeat(mode)}
      collapsed={compact ? false : tight ? !playerOver : playerCollapsed}
      onCollapse={compact ? () => setPlayerOpen(false)
        : tight ? (value) => { setPlayerOver(!value); if (!value) setNavOver(false); }
        : (value) => { store('malice.player.collapsed', value); setPlayerCollapsed(value); }}
      sheet={sheet} onSheet={setSheet}
      video={musicVideo} song={song} videoMode={videoMode} onVideoMode={setVideoMode} currentTime={heardTime}
      videoView={videoView} onVideoView={setVideoView}
      onVideoReady={setVideoShown}
      onVideoFailed={(url) => { setVideoShown(null); musicVideo.fail(url); setNotice('Music video unavailable'); }}
      onJump={(index) => void player.playQueue(snapshot.queue, index)}
      onMoveQueue={(from, to, section) => player.moveUpcoming(from, to, section)}
      onQueueMenu={openQueueMenu}
      onClearQueue={() => player.clearUpcoming()}
      liked={connected ? rating === 'like' : null}
      onLike={connected && song ? (liked) => toggleLike(song.id, liked) : undefined}
      onAddToPlaylist={connected && song?.source === 'youtube' ? () => {
        const videoId = song.id.replace(/^yt:/u, '');
        setDialog({ kind: 'add', songs: [videoId], item: {
          id: videoId, kind: 'song', title: song.title, artist: song.artist ?? '', album: song.album ?? null,
          durationSec: song.durationSec, artUrl: song.artUrl, available: true,
        } });
      } : undefined}
      playbackRate={settings.playbackRate} onPlaybackRate={(playbackRate) => changeSettings({ playbackRate })} />
  );

  return (
    <MusicContext.Provider value={actions}>
      <AppShell palette={palette} navExpanded={tight ? false : navExpanded} playerCollapsed={tight ? true : playerCollapsed}
        tight={tight} navOver={tight && navOver} playerOver={tight && playerOver}
        onCloseOver={() => { setNavOver(false); setPlayerOver(false); }}
        artworkInspired={settings.colorScheme === 'artwork'}
        compact={compact} playerOpen={playerOpen}
        miniPlayer={compact ? (
          <MiniPlayer track={snapshot.track} playing={snapshot.state === 'playing' || snapshot.state === 'loading'}
            progress={snapshot.durationSec > 0 ? snapshot.positionSec / snapshot.durationSec : 0}
            onTogglePlay={togglePlay} onNext={() => void player.next()} onOpen={() => setPlayerOpen(true)}
            liked={connected ? rating === 'like' : null}
            onLike={connected && song ? (liked) => toggleLike(song.id, liked) : undefined} />
        ) : null}
        nav={
          <SideNav expanded={compact ? false : tight ? navOver : navExpanded} compact={compact} connected={connected} route={route} playlists={playlists}
            onNewPlaylist={connected ? () => setDialog({ kind: 'create', songs: [] }) : undefined}
            onToggle={tight ? () => { setNavOver((value) => !value); setPlayerOver(false); }
              : () => setNavExpanded((value) => { store('malice.nav.expanded', !value); return !value; })}
            onOpenPlaylist={(item) => { setNavOver(false); go({ name: 'collection', item }); }}
            onPlaylistMenu={openMenu}
            jellyfin={jellyfin.status !== null}
            onNavigate={(target) => {
              setNavOver(false);
              go(target === 'library' ? { name: 'library', tab: 'playlists' } : target === 'jellyfin' ? { name: 'jellyfin', tab: 'albums' } : { name: target });
            }} />
        }
        titleBar={
          <TitleBar canBack={nav.canBack || videoView === 'theater'} canForward={nav.canForward}
            onBack={videoView === 'theater' ? () => setVideoView('inline') : nav.back}
            onForward={() => { setVideoView('inline'); nav.forward(); }}
            query={query} onQuery={setQuery} filter={filter} onFilter={(value) => {
              setFilter(value);
              if (route.name === 'search') go({ ...route, filter: value }, true);
            }} onSubmit={submitSearch} busy={busy === 'Resolving…'}
            status={desktop && <ConnectionStatus onOpen={() => go({ name: 'library', tab: 'offline' })} />}
            account={
              <AccountButton phase={account.phase} busy={account.busy} error={account.error} profile={account.profile}
                nativeAvailable={native} onConnect={() => void account.connect()} onCancel={account.cancel}
                onDisconnect={() => void account.disconnect()} />
            } />
        }
        player={nowPlaying}
        overlay={<>
          <ContextMenu request={menu} onClose={() => setMenu(null)} />
          {dialogs}
          {account.device && <DeviceSignIn device={account.device} onCancel={account.cancel} />}
          {desktop && <MiniLink song={song} playing={snapshot.state === 'playing' || snapshot.state === 'loading'} positionSec={snapshot.positionSec}
            durationSec={snapshot.durationSec} palette={palette} artwork={settings.colorScheme === 'artwork'} light={lightTheme} onAction={(action) => {
              if (action === 'play-pause') togglePlay();
              else void (action === 'next' ? player.next() : player.previous());
            }} />}
          {crashes.length > 0 && !dialogs && <CrashDialog crashes={crashes} version={appVersion} onClose={dismissCrashes} notify={setNotice} />}
          {togetherOpen && !dialogs && <TogetherDialog notify={setNotice} />}
          <PerformanceOverlay player={player} snapshot={snapshot} enabled={settings.performanceOverlay} />
          <div className="notice" role="status" aria-live="polite" data-visible={notice ? true : undefined}>{notice}</div>
        </>}>
        {page}
      </AppShell>
    </MusicContext.Provider>
  );
}

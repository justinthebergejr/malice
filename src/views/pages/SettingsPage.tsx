import { MAX_THEMES, themeCode, themeFromCode, type CustomTheme } from '../../core/theme/custom';
import { copyText } from '../../core/platform/links';
import { LYRIC_LANGUAGES } from '../../core/platform/translate';
import { canChooseOutput, outputsAreSystemWide, revealOutputs } from '../../core/platform/outputs';
import { useOutputs } from '../../features/audio/useOutputs';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { AccountPhase, AccountProfile } from '../../core/platform/account';
import {
  musixmatchTokenSaved, saveMusixmatchToken, saveSpicyLyricsKey, spicyLyricsStatus, type SpicyStatus,
} from '../../core/platform/accountActions';
import { cacheStats } from '../../core/platform/cache';
import {
  CACHE_SIZES_MB, CROSSFADES, SPEEDS, UI_SCALES, type LyricsProvider, type ProviderSetting, type Settings,
} from '../../core/settings/settings';
import { EqualizerDialog } from '../EqualizerDialog';
import { NameInput } from '../NameInput';
import { PRELOAD_COUNTS, PRELOAD_LIMITS_MB } from '../../core/player/preload';
import { ShortcutRows } from './ShortcutSettings';
import { IntegrationsSection } from './IntegrationsSettings';
import { checkForUpdate, installUpdate, useUpdateState } from '../../features/updates/useUpdates';
import { openSoundSettings } from '../../features/integrations/integrations';
import { customPalette } from '../../core/theme/tokens';
import { isTauri } from '../../core/platform/runtime';
import { Icon, type IconName } from '../Icon';
import { Artwork, Segmented, SelectMenu } from '../media';

type Section = 'playback' | 'audio' | 'lyrics' | 'appearance' | 'integrations' | 'account';

const SECTIONS: { id: Section; label: string; icon: IconName }[] = [
  { id: 'playback', label: 'Playback', icon: 'play' },
  { id: 'audio', label: 'Sound', icon: 'sliders' },
  { id: 'lyrics', label: 'Lyrics', icon: 'lyrics' },
  { id: 'appearance', label: 'Appearance', icon: 'palette' },
  { id: 'integrations', label: 'Integrations', icon: 'plug' },
  { id: 'account', label: 'Account & about', icon: 'user' },
];

const ACCENTS = ['#ff664d', '#8b5cf6', '#2a9d8f', '#e0a030', '#e0336b'];

const PROVIDER_INFO: Record<LyricsProvider, { sync: 'Word' | 'Line'; hint: string }> = {
  'Spicy Lyrics': { sync: 'Word', hint: 'Needs your own key (below)' },
  BiniLyrics: { sync: 'Word', hint: 'Word-by-word, best quality' },
  Musixmatch: { sync: 'Word', hint: 'Needs your own token (below)' },
  Unison: { sync: 'Line', hint: 'Line or word timing, when it has the song' },
  LRCLIB: { sync: 'Line', hint: 'Open database, line-by-line' },
  BetterLyrics: { sync: 'Word', hint: 'Word timing, TTML' },
  SimpMusic: { sync: 'Line', hint: 'Matched to the exact YouTube video' },
};

export function speedLabel(rate: number): string {
  return `${rate.toString()}×`;
}

function sizeLabel(bytesOrMb: number, unit: 'mb' | 'bytes' = 'mb'): string {
  const mb = unit === 'mb' ? bytesOrMb : bytesOrMb / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(mb % 1024 === 0 ? 0 : 1)} GB` : `${Math.round(mb)} MB`;
}

/** One settings row: a title, an optional one-line hint, and its control on the right. */
function Row({ title, hint, children, htmlFor }: { title: string; hint?: string; children?: ReactNode; htmlFor?: string }) {
  return (
    <div className="settings-row">
      <div className="settings-row-text">
        {htmlFor ? <label htmlFor={htmlFor}>{title}</label> : <span>{title}</span>}
        {hint && <small>{hint}</small>}
      </div>
      {children}
    </div>
  );
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" aria-label={label} checked={checked} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="settings-group" aria-label={label}>
      <h3>{label}</h3>
      <div className="settings-card">{children}</div>
    </section>
  );
}

export interface SettingsPageProps {
  phase: AccountPhase; profile: AccountProfile | null; busy: boolean; nativeAvailable: boolean;
  onConnect: () => void; onDisconnect: () => void;
  settings: Settings; onChange: (patch: Partial<Settings>) => void; onRunSetup: () => void;
  toolchainVersion: string | null; onUpdateToolchain: () => void;
  onClearCache: () => Promise<void>;
  appVersion: string | null;
  /** Developer test panels; no longer shown. */
  visualizer?: ReactNode; equalizer?: ReactNode; source?: ReactNode; diagnostics?: ReactNode;
  /** Third-party license notices, shown under About. */
  licenses?: string;
}

/** Settings, in four sections with their own sub-navigation. */
export function SettingsPage(props: SettingsPageProps) {
  const [section, setSection] = useState<Section>('playback');
  const current = SECTIONS.find((entry) => entry.id === section)!;
  // Discord and Last.fm talk to this computer's apps and keychain: desktop only.
  const sections = isTauri() ? SECTIONS : SECTIONS.filter((entry) => entry.id !== 'integrations');
  return (
    <div className="page settings-page">
      <nav className="settings-nav" aria-label="Settings sections">
        <h1>Settings</h1>
        {sections.map((entry) => (
          <button key={entry.id} type="button" aria-current={entry.id === section ? 'page' : undefined}
            onClick={() => setSection(entry.id)}><Icon name={entry.icon} />{entry.label}</button>
        ))}
      </nav>
      <div className="settings-content" key={section}>
        <header className="settings-header"><h2>{current.label}</h2></header>
        {section === 'playback' && <PlaybackSection {...props} />}
        {section === 'audio' && <AudioSection {...props} />}
        {section === 'lyrics' && <LyricsSection {...props} />}
        {section === 'appearance' && <AppearanceSection {...props} />}
        {section === 'integrations' && <IntegrationsSection settings={props.settings} onChange={props.onChange} nativeAvailable={props.nativeAvailable} />}
        {section === 'account' && <AccountSection {...props} />}
      </div>
    </div>
  );
}

function PlaybackSection({ settings, onChange }: SettingsPageProps) {
  const setShortcutKeys = useCallback((shortcuts: Settings['shortcuts']) => onChange({ shortcuts }), [onChange]);
  return (
    <>
      <Group label="Transitions">
        <Row title="Crossfade" hint="Blend the end of each song into the next.">
          <SelectMenu label="Crossfade" value={String(settings.crossfadeSec)}
            options={CROSSFADES.map((sec) => ({ value: String(sec), label: sec === 0 ? 'Off' : `${sec} s` }))}
            onChange={(value) => onChange({ crossfadeSec: Number(value) })} />
        </Row>
        {settings.crossfadeSec > 0 && <Row title="Smart crossfade" hint="Skips silence and lasts whole bars of the beat.">
          <Switch label="Smart crossfade" checked={settings.smartCrossfade} onChange={(smartCrossfade) => onChange({ smartCrossfade })} />
        </Row>}
        <Row title="Gapless playback" hint={settings.crossfadeSec > 0 ? 'Crossfade already joins songs.' : 'Start the next song the instant this one ends, for live albums and mixes.'}>
          <Switch label="Gapless playback" checked={settings.gapless} onChange={(gapless) => onChange({ gapless })} />
        </Row>
      </Group>
      <Group label="Queue">
        <Row title="Autoplay similar songs" hint="When the queue ends, keep going with songs like the last one.">
          <Switch label="Autoplay similar songs" checked={settings.autoplay} onChange={(autoplay) => onChange({ autoplay })} />
        </Row>
        <Row title="Resume on launch" hint="Open with the last song and queue, paused.">
          <Switch label="Resume on launch" checked={settings.resume} onChange={(resume) => onChange({ resume })} />
        </Row>
        <Row title="Speed" hint="Pitch is kept. Music videos follow.">
          <SelectMenu label="Playback speed" value={String(settings.playbackRate)}
            options={SPEEDS.map((rate) => ({ value: String(rate), label: speedLabel(rate) }))}
            onChange={(value) => onChange({ playbackRate: Number(value) })} />
        </Row>
      </Group>
      <Group label="Preloading">
        <Row title="Songs ahead" hint="Fetched early so they start at once.">
          <SelectMenu label="Songs ahead" value={String(settings.preloadCount)}
            options={PRELOAD_COUNTS.map((count) => ({ value: String(count), label: count === 0 ? 'Off' : String(count) }))}
            onChange={(value) => onChange({ preloadCount: Number(value) })} />
        </Row>
        <Row title="Daily limit" hint="Estimated from song length.">
          <SelectMenu label="Daily preload limit" value={String(settings.preloadLimitMb)}
            options={PRELOAD_LIMITS_MB.map((mb) => ({ value: String(mb), label: mb === 0 ? 'No limit' : sizeLabel(mb) }))}
            onChange={(value) => onChange({ preloadLimitMb: Number(value) })} />
        </Row>
      </Group>
      {isTauri() && <Group label="Global shortcuts">
        <ShortcutRows keys={settings.shortcuts} onChange={setShortcutKeys} />
      </Group>}
    </>
  );
}

function AudioSection({ settings, onChange, nativeAvailable }: SettingsPageProps) {
  const [eqOpen, setEqOpen] = useState(false);
  return (
    <>
      <Group label="Output">
        {isTauri() && <OutputRow nativeAvailable={nativeAvailable} />}
        <Row title="Normalize volume" hint="Keep every song at a similar loudness.">
          <Switch label="Normalize volume" checked={settings.normalize} onChange={(normalize) => onChange({ normalize })} />
        </Row>
        <Row title="Limiter" hint="Stops boosted sound from distorting.">
          <Switch label="Limiter" checked={settings.limiter} onChange={(limiter) => onChange({ limiter })} />
        </Row>
        <Row title="Crossfeed" hint="Blends the channels slightly, for headphones.">
          <SelectMenu label="Crossfeed" value={settings.crossfeed} onChange={(crossfeed) => onChange({ crossfeed })} options={[
            { value: 'off', label: 'Off' }, { value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' },
          ]} />
        </Row>
      </Group>
      <Group label="Equalizer">
        <Row title="Equalizer" hint={settings.eqOn ? `${settings.eqPreset ?? 'Custom'} · ten bands` : 'Off'}>
          <Switch label="Equalizer on" checked={settings.eqOn} onChange={(eqOn) => onChange({ eqOn })} />
          <button type="button" className="button-tonal" onClick={() => setEqOpen(true)}>Open equalizer</button>
        </Row>
        {isTauri() && canChooseOutput() && <Row title="Remember per device" hint="Each output keeps its own equalizer.">
          <Switch label="Remember per device" checked={settings.soundPerDevice} onChange={(soundPerDevice) => onChange({ soundPerDevice })} />
        </Row>}
      </Group>
      {eqOpen && <EqualizerDialog settings={settings} onChange={onChange} onClose={() => setEqOpen(false)} />}
    </>
  );
}

function OutputRow({ nativeAvailable }: { nativeAvailable: boolean }) {
  const { outputs, select, refresh } = useOutputs(canChooseOutput());
  const [error, setError] = useState<string | null>(null);
  const failed = (failure: unknown) => setError(typeof failure === 'string' ? failure : 'Could not switch to that device');
  return (
    <Row title="Output device" hint={error ?? (outputsAreSystemWide() ? 'Changes the output for every app.' : undefined)}>
      {outputs.devices.length > 0 && <SelectMenu label="Output device" value={outputs.current ?? ''}
        options={outputs.devices.map((device) => ({ value: device.id, label: device.name }))}
        onChange={(id) => { setError(null); void select(id).catch(failed); }} />}
      {canChooseOutput() && !outputsAreSystemWide() && outputs.devices.length === 0 && <button type="button" className="button-tonal"
        onClick={() => void revealOutputs().then(refresh).catch(() => setError('Device names need microphone permission. Nothing is recorded.'))}>Choose device</button>}
      <button type="button" className="button-tonal" disabled={!nativeAvailable}
        onClick={() => void openSoundSettings().catch(() => undefined)}>Sound settings</button>
    </Row>
  );
}

function LyricsSection({ settings, onChange, nativeAvailable }: SettingsPageProps) {
  return (
    <>
      <Group label="Sources">
        <p className="settings-note">Tried from top to bottom.</p>
        <ProviderList providers={settings.lyricsProviders} onChange={(lyricsProviders) => onChange({ lyricsProviders })} />
        {isTauri() && <SpicyLyricsKey nativeAvailable={nativeAvailable} />}
        {isTauri() && <MusixmatchToken nativeAvailable={nativeAvailable} />}
      </Group>
      <Group label="Display">
        <Row title="Word-by-word highlight" hint="Light up each word as it is sung, when available.">
          <Switch label="Word-by-word highlight" checked={settings.wordHighlight} onChange={(wordHighlight) => onChange({ wordHighlight })} />
        </Row>
        <Row title="Text size">
          <Segmented label="Lyrics text size" value={settings.lyricsSize} onChange={(lyricsSize) => onChange({ lyricsSize })}
            options={[{ value: 'small', label: 'Small' }, { value: 'medium', label: 'Medium' }, { value: 'large', label: 'Large' }]} />
        </Row>
      </Group>
      <Group label="Translation">
        <Row title="Translate lines" hint="Sends the lyrics to Google Translate.">
          <SelectMenu label="Translate lines" value={settings.lyricsTranslate} onChange={(lyricsTranslate) => onChange({ lyricsTranslate })}
            options={[{ value: 'off', label: 'Off' }, ...LYRIC_LANGUAGES.map(([value, label]) => ({ value: value as string, label: label as string }))]} />
        </Row>
        <Row title="Romanize" hint="Latin letters under other scripts. Also uses Google Translate.">
          <Switch label="Romanize" checked={settings.lyricsRomanize} onChange={(lyricsRomanize) => onChange({ lyricsRomanize })} />
        </Row>
      </Group>
    </>
  );
}

/** A background color, and themes to keep and share. */
function ThemeGroup({ settings, onChange, accent }: { settings: Settings; onChange: (patch: Partial<Settings>) => void; accent: string }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const light = document.documentElement.dataset.theme === 'light';
  const plain = light ? '#f7f6f9' : '#1b1b1f';
  const current = { name: name.trim(), accent, background: settings.background ?? plain, mode: light ? 'light' as const : 'dark' as const };
  const apply = (theme: CustomTheme) => onChange({ colorScheme: 'custom', customAccent: theme.accent, background: theme.background, theme: theme.mode });
  const save = (theme: CustomTheme) => onChange({ themes: [...settings.themes.filter((entry) => entry.name !== theme.name), theme].slice(-MAX_THEMES) });
  return (
    <Group label="Your themes">
      <Row title="Background" hint={settings.colorScheme === 'artwork' ? 'Used when Accent is set to Color.' : undefined}>
        {settings.background && <button type="button" className="button-tonal" onClick={() => onChange({ background: null })}>Default</button>}
        <label className="swatch-custom" title="Background color" data-on={settings.background !== null || undefined}>
          <input type="color" aria-label="Background color" value={settings.background ?? plain} disabled={settings.colorScheme === 'artwork'}
            onChange={(event) => onChange({ background: event.target.value.toLowerCase() })} />
          <Icon name="plus" />
        </label>
      </Row>
      <Row title="Save these colors" htmlFor="theme-name">
        <input id="theme-name" className="settings-input" value={name} maxLength={40} placeholder="Theme name" onChange={(event) => setName(event.target.value)} />
        <button type="button" className="button-tonal" disabled={!current.name} onClick={() => { save(current); setName(''); }}>Save</button>
      </Row>
      {settings.themes.map((theme) => (
        <Row key={theme.name} title={theme.name}>
          <span className="theme-dots" aria-hidden="true"><i style={{ background: theme.background }} /><i style={{ background: theme.accent }} /></span>
          <button type="button" className="button-tonal" onClick={() => apply(theme)}>Use</button>
          <button type="button" className="button-tonal" onClick={() => void copyText(themeCode(theme)).then(() => setMessage(`Code for ${theme.name} copied`), () => setMessage('Copy failed'))}>Share</button>
          <button type="button" className="ghost-icon" aria-label={`Delete ${theme.name}`}
            onClick={() => onChange({ themes: settings.themes.filter((entry) => entry.name !== theme.name) })}><Icon name="trash" /></button>
        </Row>
      ))}
      <Row title="Add from a code" hint={message ?? undefined} htmlFor="theme-code">
        <input id="theme-code" className="settings-input" value={code} placeholder="malice-theme:…" onChange={(event) => setCode(event.target.value)} />
        <button type="button" className="button-tonal" disabled={!code.trim()} onClick={() => {
          const theme = themeFromCode(code);
          if (!theme) { setMessage('Not a theme code'); return; }
          save(theme); apply(theme); setCode(''); setMessage(`${theme.name} added`);
        }}>Add</button>
      </Row>
    </Group>
  );
}

function AppearanceSection({ settings, onChange, onRunSetup }: SettingsPageProps) {
  const custom = customPalette(settings.customAccent);
  const accent = settings.colorScheme === 'default' ? ACCENTS[0] : custom.accent;
  const pick = (hex: string) => onChange(hex === ACCENTS[0]
    ? { colorScheme: 'default' } : { colorScheme: 'custom', customAccent: hex });
  return (
    <>
      <Group label="Theme">
        <Row title="Mode" hint="System follows your computer's light or dark setting.">
          <Segmented label="Theme mode" value={settings.theme} onChange={(theme) => onChange({ theme })}
            options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'System' }]} />
        </Row>
        <Row title="Accent" hint={settings.colorScheme === 'artwork' ? 'Follows the playing cover and tints the whole app.' : 'One color for buttons, progress and highlights.'}>
          <Segmented label="Accent source" value={settings.colorScheme === 'artwork' ? 'artwork' : 'color'}
            onChange={(value) => onChange({ colorScheme: value === 'artwork' ? 'artwork' : accent !== ACCENTS[0] ? 'custom' : 'default' })}
            options={[{ value: 'artwork', label: 'Cover art' }, { value: 'color', label: 'Color' }]} />
        </Row>
        <Row title="Accent color" hint={settings.colorScheme === 'artwork' ? 'Used when Accent is set to Color.' : undefined}>
          <div className="swatch-row" role="radiogroup" aria-label="Accent color">
            {ACCENTS.map((hex) => (
              <button key={hex} type="button" role="radio" className="swatch-button" style={{ background: hex }}
                aria-label={hex === ACCENTS[0] ? 'Malice coral' : hex} aria-checked={settings.colorScheme !== 'artwork' && accent === hex}
                disabled={settings.colorScheme === 'artwork'} onClick={() => pick(hex)} />
            ))}
            <label className="swatch-custom" title="Custom color" data-on={settings.colorScheme === 'custom' && !ACCENTS.includes(accent) || undefined}>
              <input type="color" aria-label="Custom accent color" value={custom.accent} disabled={settings.colorScheme === 'artwork'}
                onChange={(event) => pick(event.target.value.toLowerCase())} />
              <Icon name="plus" />
            </label>
          </div>
        </Row>
        <Row title="Motion" hint="Reduced turns off slides, morphs and the lyric cascade.">
          <Segmented label="Motion" value={settings.motion} onChange={(motion) => onChange({ motion })}
            options={[{ value: 'system', label: 'System' }, { value: 'reduce', label: 'Reduced' }]} />
        </Row>
      </Group>
      <ThemeGroup settings={settings} onChange={onChange} accent={accent} />
      <Group label="Layout">
        <Row title="UI scale">
          <Segmented label="UI scale" value={String(settings.uiScale)} onChange={(value) => onChange({ uiScale: Number(value) })}
            options={UI_SCALES.map((scale) => ({ value: String(scale), label: `${Math.round(scale * 100)}%` }))} />
        </Row>
        <Row title="First-run setup" hint="Color scheme and sign-in, step by step.">
          <button type="button" className="button-tonal" onClick={onRunSetup}>Run again</button>
        </Row>
      </Group>
    </>
  );
}

function AccountSection(props: SettingsPageProps) {
  const { phase, profile, busy, nativeAvailable, onConnect, onDisconnect, settings, onChange,
    toolchainVersion, onUpdateToolchain, onClearCache, appVersion, licenses } = props;
  const [used, setUsed] = useState<number | null>(null);
  const [clearing, setClearing] = useState(false);
  const update = useUpdateState();
  useEffect(() => {
    if (!nativeAvailable) return;
    let active = true;
    cacheStats(settings.cacheMb * 1024 * 1024).then((stats) => { if (active) setUsed(stats.bytes); }, () => undefined);
    return () => { active = false; };
  }, [nativeAvailable, settings.cacheMb, clearing]);
  const connected = phase === 'connected';
  const initial = (profile?.name ?? '?').trim().charAt(0).toUpperCase();

  return (
    <>
      <Group label="You">
        <Row title="Display name" hint="What the greeting calls you. Leave empty to use your account's name." htmlFor="display-name">
          <NameInput id="display-name" className="settings-input" value={settings.displayName}
            placeholder={profile?.name?.split(/\s+/u)[0] ?? 'Your name'} onSave={(displayName) => onChange({ displayName })} />
        </Row>
      </Group>
      <Group label="Account">
        <div className="settings-row account-row">
          {profile?.photoUrl ? <Artwork url={profile.photoUrl} round icon="user" /> : <span className="account-initial">{connected ? initial : <Icon name="user" />}</span>}
          <div className="settings-row-text">
            <span>{!nativeAvailable ? 'Desktop app required' : connected ? (profile?.name ?? 'Signed in')
              : phase === 'connecting' ? 'Signing in…' : 'Not signed in'}</span>
            <small>{connected ? 'Signed in with YouTube Music' : 'Sign in for your library, likes and playlists'}</small>
          </div>
          {nativeAvailable && connected && <button type="button" className="button-tonal" onClick={onDisconnect} disabled={busy}>Sign out</button>}
          {nativeAvailable && phase === 'disconnected' && <button type="button" className="button-accent" onClick={onConnect} disabled={busy}>Sign in</button>}
        </div>
      </Group>
      {isTauri() && <Group label="Storage">
        <Row title="Cache" hint={used === null ? 'Songs and music videos played recently.' : `${sizeLabel(used, 'bytes')} used by songs and videos.`}>
          <button type="button" className="button-tonal" disabled={!nativeAvailable || clearing || used === 0}
            onClick={() => { setClearing(true); void onClearCache().finally(() => setClearing(false)); }}>
            {clearing ? 'Clearing…' : 'Clear cache'}</button>
        </Row>
        <Row title="Cache limit">
          <SelectMenu label="Cache limit" value={String(settings.cacheMb)}
            options={CACHE_SIZES_MB.map((mb) => ({ value: String(mb), label: sizeLabel(mb) }))}
            onChange={(value) => onChange({ cacheMb: Number(value) })} />
        </Row>
      </Group>}
      <Group label="About">
        <Row title="Malice" hint={[appVersion && `Version ${appVersion}`, update.error ?? (update.step === 'latest' ? 'Up to date' : null)].filter(Boolean).join(' · ') || undefined}>
          {isTauri() && (update.step === 'available' || update.step === 'installing'
            ? <button type="button" className="button-accent" disabled={update.step === 'installing'} onClick={() => void installUpdate()}>
              {update.step === 'installing' ? `Updating… ${update.percent}%` : `Update to ${update.version} and restart`}</button>
            : <button type="button" className="button-tonal" disabled={update.step === 'checking'} onClick={() => void checkForUpdate()}>
              {update.step === 'checking' ? 'Checking…' : 'Check for updates'}</button>)}
        </Row>
        {isTauri() && <Row title="Check for updates automatically">
          <Switch label="Check for updates automatically" checked={settings.checkUpdates} onChange={(checkUpdates) => onChange({ checkUpdates })} />
        </Row>}
        <Row title="yt-dlp" hint={toolchainVersion ? `Version ${toolchainVersion}` : 'Not installed yet'}>
          <button type="button" className="button-tonal" onClick={onUpdateToolchain} disabled={!nativeAvailable}>Update</button>
        </Row>
        <Row title="Performance overlay" hint="Startup, song load, buffer and memory.">
          <Switch label="Performance overlay" checked={settings.performanceOverlay} onChange={(performanceOverlay) => onChange({ performanceOverlay })} />
        </Row>
        <Row title="Crash reports" hint="Kept on this device. You read each one before it's sent.">
          <Switch label="Crash reports" checked={settings.crashReports} onChange={(crashReports) => onChange({ crashReports })} />
        </Row>
        {licenses && (
          <details className="settings-licenses">
            <summary>Open-source licenses</summary>
            <pre>{licenses}</pre>
          </details>
        )}
      </Group>
    </>
  );
}

/** Lyric sources in the order they are preferred; each can be switched off. */
export function ProviderList({ providers, onChange }: { providers: ProviderSetting[]; onChange: (next: ProviderSetting[]) => void }) {
  const move = (index: number, step: -1 | 1) => {
    const next = providers.slice();
    const [entry] = next.splice(index, 1);
    next.splice(index + step, 0, entry);
    onChange(next);
  };
  const toggle = (index: number) => onChange(providers.map((p, i) => (i === index ? { ...p, on: !p.on } : p)));
  return (
    <ol className="provider-list" aria-label="Lyrics sources, first to last">
      {providers.map((provider, index) => (
        <li key={provider.name} data-off={!provider.on || undefined}>
          <span className="provider-move">
            <button type="button" className="ghost-icon" aria-label={`Move ${provider.name} up`} disabled={index === 0}
              onClick={() => move(index, -1)}><Icon name="arrow-up" /></button>
            <button type="button" className="ghost-icon" aria-label={`Move ${provider.name} down`} disabled={index === providers.length - 1}
              onClick={() => move(index, 1)}><Icon name="arrow-down" /></button>
          </span>
          <span className="provider-rank tabular">{index + 1}</span>
          <div className="settings-row-text">
            <span>{provider.name}<em className="sync-badge">{PROVIDER_INFO[provider.name].sync}</em></span>
            <small>{PROVIDER_INFO[provider.name].hint}</small>
          </div>
          <Switch label={provider.name} checked={provider.on} onChange={() => toggle(index)} />
        </li>
      ))}
    </ol>
  );
}

/**
 * Spicy Lyrics needs the listener's own publishable key (its terms don't allow sharing one).
 * Kept in the OS credential store. Songs are matched through Spotify, which needs the Spotify
 * app's id and secret in the environment (.env).
 */
function SpicyLyricsKey({ nativeAvailable }: { nativeAvailable: boolean }) {
  const [status, setStatus] = useState<SpicyStatus | null>(null);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!nativeAvailable) return;
    let active = true;
    void spicyLyricsStatus().then((found) => { if (active) setStatus(found); });
    return () => { active = false; };
  }, [nativeAvailable]);

  const store = (key: string | null) => {
    setBusy(true);
    setError(null);
    saveSpicyLyricsKey(key).then((found) => { setStatus(found); setValue(''); }, (failure: unknown) => {
      setError(failure instanceof Error ? failure.message : 'Could not save the key');
    }).finally(() => setBusy(false));
  };

  const note = !status ? 'Kept in your system keychain, never shown again.'
    : !status.spotify ? 'Also needs SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in .env.'
      : status.fromEnv ? 'Using SPICY_LYRICS_KEY from .env.'
        : status.saved ? 'Saved in your system keychain.' : 'Kept in your system keychain, never shown again.';
  return (
    <form className="settings-row token-row" onSubmit={(event) => { event.preventDefault(); if (value.trim()) store(value.trim()); }}>
      <div className="settings-row-text">
        <label htmlFor="spicy-lyrics-key">Spicy Lyrics key</label>
        <small>{note}</small>
        {error && <small className="field-error" role="alert">{error}</small>}
      </div>
      {status?.fromEnv ? null : status?.saved ? (
        <button type="button" className="button-tonal" onClick={() => store(null)} disabled={busy}>Remove</button>
      ) : (
        <div className="token-input">
          <input id="spicy-lyrics-key" type="password" autoComplete="off" spellCheck={false} value={value}
            placeholder="sl_pk_…" maxLength={200} disabled={!nativeAvailable || busy}
            onChange={(event) => setValue(event.target.value)} />
          <button type="submit" className="button-tonal" disabled={!value.trim() || busy}>Save</button>
        </div>
      )}
    </form>
  );
}

/** Musixmatch only gives real lyrics to a signed-in user token. It is kept in the OS credential store. */
function MusixmatchToken({ nativeAvailable }: { nativeAvailable: boolean }) {
  const [saved, setSaved] = useState<boolean | null>(null);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!nativeAvailable) return;
    let active = true;
    void musixmatchTokenSaved().then((found) => { if (active) setSaved(found); });
    return () => { active = false; };
  }, [nativeAvailable]);

  const store = (token: string | null) => {
    setBusy(true);
    setError(null);
    saveMusixmatchToken(token).then((found) => { setSaved(found); setValue(''); }, (failure: unknown) => {
      setError(failure instanceof Error ? failure.message : 'Could not save the token');
    }).finally(() => setBusy(false));
  };

  return (
    <form className="settings-row token-row" onSubmit={(event) => { event.preventDefault(); if (value.trim()) store(value.trim()); }}>
      <div className="settings-row-text">
        <label htmlFor="musixmatch-token">Musixmatch token</label>
        <small>{saved ? 'Saved in your system keychain.' : 'Kept in your system keychain, never shown again.'}</small>
        {error && <small className="field-error" role="alert">{error}</small>}
      </div>
      {saved ? (
        <button type="button" className="button-tonal" onClick={() => store(null)} disabled={busy}>Remove</button>
      ) : (
        <div className="token-input">
          <input id="musixmatch-token" type="password" autoComplete="off" spellCheck={false} value={value}
            placeholder="Paste a user token" maxLength={200} disabled={!nativeAvailable || busy}
            onChange={(event) => setValue(event.target.value)} />
          <button type="submit" className="button-tonal" disabled={!value.trim() || busy}>Save</button>
        </div>
      )}
    </form>
  );
}

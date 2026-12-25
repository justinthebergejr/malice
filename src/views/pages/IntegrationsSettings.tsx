import { openUrl } from '@tauri-apps/plugin-opener';
import { useEffect, useState, type ReactNode } from 'react';
import type { Settings } from '../../core/settings/settings';
import {
  lastfmBegin, lastfmFinish, lastfmSetKeys, lastfmSignOut, lastfmStatus, type LastfmStatus,
} from '../../features/integrations/integrations';
import { useJellyfin } from '../../features/jellyfin/useJellyfin';
import { hasBackend } from '../../core/platform/runtime';
import { showTogether } from '../../features/together/useTogether';
import { ExtendSettings } from './ExtendSettings';

function Row({ title, hint, children }: { title: string; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className="settings-row">
      <div className="settings-row-text"><span>{title}</span>{hint && <small>{hint}</small>}</div>
      {children}
    </div>
  );
}

function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" aria-label={label} checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

const open = (url: string) => { void openUrl(url).catch(() => window.open(url, '_blank')); };

/** Jellyfin sign-in. The password goes straight to Rust; only the server's token is kept. */
function JellyfinSection() {
  const jellyfin = useJellyfin();
  const [server, setServer] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const run = (work: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    work().catch((error: unknown) => setMessage(error instanceof Error ? error.message : String(error))).finally(() => setBusy(false));
  };
  const status = jellyfin.status;
  return (
    <section className="settings-group" aria-label="Jellyfin">
      <h3>Jellyfin</h3>
      <div className="settings-card">
        {status ? (
          <Row title={`Signed in as ${status.user}`} hint={`${status.serverName} · ${status.server}`}>
            <button type="button" className="button-tonal" disabled={busy}
              onClick={() => run(jellyfin.signOut)}>Sign out</button>
          </Row>
        ) : (
          <Row title="Server" hint="Your Jellyfin server's address, username and password.">
            <form className="settings-inline settings-inline-stack"
              onSubmit={(event) => {
                event.preventDefault();
                run(async () => { await jellyfin.signIn(server, username, password); setPassword(''); });
              }}>
              <input className="settings-input" placeholder="http://192.168.1.10:8096" value={server} autoComplete="url"
                onChange={(event) => setServer(event.target.value)} aria-label="Jellyfin server address" />
              <input className="settings-input" placeholder="Username" value={username} autoComplete="username"
                onChange={(event) => setUsername(event.target.value)} aria-label="Jellyfin username" />
              <input className="settings-input" placeholder="Password" type="password" value={password} autoComplete="current-password"
                onChange={(event) => setPassword(event.target.value)} aria-label="Jellyfin password" />
              <button type="submit" className="button-accent" disabled={busy || !server.trim() || !username.trim()}>
                {busy ? 'Signing in…' : 'Sign in'}</button>
            </form>
          </Row>
        )}
        {message && <p className="settings-note settings-error" role="alert">{message}</p>}
      </div>
    </section>
  );
}

/** Discord Rich Presence, Last.fm and Jellyfin. Keys and sessions stay in the OS credential store. */
export function IntegrationsSection({ settings, onChange, nativeAvailable }: {
  settings: Settings; onChange: (patch: Partial<Settings>) => void; nativeAvailable: boolean;
}) {
  const [status, setStatus] = useState<LastfmStatus | null>(null);
  const [key, setKey] = useState('');
  const [secret, setSecret] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    if (!nativeAvailable) return;
    lastfmStatus().then(setStatus, () => undefined);
  }, [nativeAvailable]);

  const run = (work: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    work().catch((error: unknown) => setMessage(error instanceof Error ? error.message : String(error))).finally(() => setBusy(false));
  };

  return (
    <>
      <JellyfinSection />

      <section className="settings-group" aria-label="Discord">
        <h3>Discord</h3>
        <div className="settings-card">
          <Row title="Show what you're listening to" hint="Your Discord status shows the song, artist and cover while Discord is open.">
            <Switch label="Discord status" checked={settings.discordRpc} disabled={!nativeAvailable}
              onChange={(discordRpc) => onChange({ discordRpc })} />
          </Row>
        </div>
      </section>

      <section className="settings-group" aria-label="Last.fm">
        <h3>Last.fm</h3>
        <div className="settings-card">
          {status?.user ? (
            <>
              <Row title={`Signed in as ${status.user}`} hint="Scrobbles after half a song or 4 minutes, and shows Now Playing.">
                <button type="button" className="button-tonal" disabled={busy}
                  onClick={() => run(async () => { setStatus(await lastfmSignOut()); onChange({ lastfm: false }); })}>Sign out</button>
              </Row>
              <Row title="Scrobble" hint="Send what you play to your Last.fm profile.">
                <Switch label="Scrobble to Last.fm" checked={settings.lastfm} onChange={(lastfm) => onChange({ lastfm })} />
              </Row>
            </>
          ) : status?.hasKeys ? (
            <Row title="Connect your Last.fm account" hint={token ? 'Approve Malice on the page that opened, then finish here.' : 'Opens Last.fm in your browser to approve Malice.'}>
              {token ? (
                <button type="button" className="button-accent" disabled={busy}
                  onClick={() => run(async () => { const next = await lastfmFinish(token); setStatus(next); setToken(null); if (next.user) onChange({ lastfm: true }); })}>
                  Finish</button>
              ) : (
                <button type="button" className="button-accent" disabled={busy || !nativeAvailable}
                  onClick={() => run(async () => { const [url, next] = await lastfmBegin(); setToken(next); open(url); })}>Connect</button>
              )}
              <button type="button" className="button-tonal" disabled={busy}
                onClick={() => run(async () => { setStatus(await lastfmSetKeys(null, null)); setToken(null); })}>Remove keys</button>
            </Row>
          ) : (
            <Row title="API account" hint={<>Last.fm needs an API key and shared secret.{' '}
              <a href="https://www.last.fm/api/account/create" onClick={(event) => { event.preventDefault(); open('https://www.last.fm/api/account/create'); }}>Create one</a>,
              {' '}then paste both here. They're kept in your system's credential store.</>}>
              <div className="settings-inline settings-inline-stack">
                <input className="settings-input" placeholder="API key" value={key} onChange={(event) => setKey(event.target.value.trim())} aria-label="Last.fm API key" />
                <input className="settings-input" placeholder="Shared secret" type="password" value={secret}
                  onChange={(event) => setSecret(event.target.value.trim())} aria-label="Last.fm shared secret" />
                <button type="button" className="button-tonal" disabled={busy || key.length !== 32 || secret.length !== 32 || !nativeAvailable}
                  onClick={() => run(async () => { setStatus(await lastfmSetKeys(key, secret)); setKey(''); setSecret(''); })}>Save</button>
              </div>
            </Row>
          )}
          {message && <p className="settings-note settings-error" role="alert">{message}</p>}
        </div>
      </section>
      {hasBackend() && <section className="settings-group" aria-label="Listen together">
        <h3>Listen together</h3>
        <div className="settings-card">
          <Row title="Play the same song at the same time" hint="Each person streams it with their own app.">
            <button type="button" className="button-tonal" onClick={() => showTogether(true)}>Open</button>
          </Row>
        </div>
      </section>}
      {nativeAvailable && <ExtendSettings controlOn={settings.controlApi} onControl={(controlApi) => onChange({ controlApi })} />}
    </>
  );
}

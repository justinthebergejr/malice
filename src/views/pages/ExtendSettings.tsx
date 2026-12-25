import { useEffect, useRef, useState } from 'react';
import { enablePlugin, installPlugin, listPlugins, removePlugin, type PluginInfo, type PluginPermission } from '../../core/platform/remote';
import { copyText } from '../../core/platform/links';
import { setUpSync, stopSync, syncNow, useSyncState } from '../../features/sync/useSync';
import { applyControl, useControl } from '../../features/remote/useRemote';
import { ConfirmDialog } from '../PlaylistDialogs';
import { Icon } from '../Icon';

const MEANING: Record<PluginPermission, string> = {
  read: 'see what’s playing', control: 'control playback', notify: 'show messages',
};
const can = (plugin: PluginInfo) => plugin.permissions.map((permission) => MEANING[permission]).join(', ');
const message = (error: unknown) => (typeof error === 'string' ? error : 'That didn’t work');

function SyncSettings() {
  const sync = useSyncState();
  const [passphrase, setPassphrase] = useState('');
  return (
    <section className="settings-group" aria-label="Sync">
      <h3>Sync</h3>
      <div className="settings-card">
        {sync.folder ? (
          <div className="settings-row">
            <div className="settings-row-text"><span>{`Syncing with “${sync.folder}”`}</span>
              <small>{sync.error ?? (sync.busy ? 'Syncing' : sync.at ? `Last synced ${new Date(sync.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Waiting')}</small></div>
            <button type="button" className="button-tonal" disabled={sync.busy} onClick={() => void syncNow()}>Sync now</button>
            <button type="button" className="button-tonal" disabled={sync.busy} onClick={() => void stopSync()}>Turn off</button>
          </div>
        ) : (
          <div className="settings-row">
            <div className="settings-row-text"><span>Use a shared folder</span>
              <small>{sync.error ?? 'Encrypted. Use the same iCloud Drive or Dropbox folder and passphrase on each device.'}</small></div>
            <form className="settings-inline settings-inline-stack" onSubmit={(event) => { event.preventDefault(); void setUpSync(passphrase).then((done) => { if (done) setPassphrase(''); }); }}>
              <input className="settings-input" type="password" autoComplete="new-password" placeholder="Passphrase" aria-label="Sync passphrase"
                value={passphrase} onChange={(event) => setPassphrase(event.target.value)} />
              <button type="submit" className="button-tonal" disabled={sync.busy || [...passphrase].length < 12}>Choose folder</button>
            </form>
          </div>
        )}
      </div>
    </section>
  );
}

/** Sync, the local control API and plugins (desktop app only). */
export function ExtendSettings({ controlOn, onControl }: { controlOn: boolean; onControl: (on: boolean) => void }) {
  const control = useControl();
  const [copied, setCopied] = useState<string | null>(null);
  const [plugins, setPlugins] = useState<PluginInfo[]>([]);
  const [asking, setAsking] = useState<PluginInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { listPlugins().then(setPlugins, () => undefined); }, []);
  const update = (work: Promise<PluginInfo[]>) => work.then((next) => { setPlugins(next); setError(null); }, (failure: unknown) => setError(message(failure)));
  const copy = (text: string, done: string) => void copyText(text).then(() => setCopied(done), () => setCopied('Copy failed'));
  const { status } = control;
  return (
    <>
      <SyncSettings />
      <section className="settings-group" aria-label="Control API">
        <h3>Control API</h3>
        <div className="settings-card">
          <div className="settings-row">
            <div className="settings-row-text"><span>Allow other programs</span>
              <small>{control.error ?? 'For Stream Deck and scripts on this computer.'}</small></div>
            <label className="switch"><input type="checkbox" role="switch" aria-label="Allow other programs" checked={controlOn}
              onChange={(event) => onControl(event.target.checked)} /></label>
          </div>
          {status && <div className="settings-row">
            <div className="settings-row-text"><span>Access key</span><small>{copied ?? `127.0.0.1:${status.port}`}</small></div>
            <button type="button" className="button-tonal" onClick={() => copy(status.key, 'Key copied')}>Copy key</button>
            <button type="button" className="button-tonal" onClick={() => copy(
              `curl -X POST -H "Authorization: Bearer ${status.key}" http://127.0.0.1:${status.port}/v1/play-pause`, 'Command copied')}>Copy command</button>
            <button type="button" className="button-tonal" onClick={() => void applyControl(true, true).then(() => setCopied('New key made'))}>New key</button>
          </div>}
        </div>
      </section>
      <section className="settings-group" aria-label="Plugins">
        <h3>Plugins</h3>
        <div className="settings-card">
          <div className="settings-row">
            <div className="settings-row-text"><span>Add a plugin</span><small>{error ?? 'A .js file. It can’t reach your files or the internet.'}</small></div>
            <button type="button" className="button-tonal" onClick={() => file.current?.click()}><Icon name="plus" />Add</button>
            <input ref={file} type="file" accept=".js,text/javascript" hidden onChange={(event) => {
              const picked = event.target.files?.[0];
              event.target.value = '';
              if (picked) void update(picked.text().then(installPlugin));
            }} />
          </div>
          {plugins.map((plugin) => (
            <div className="settings-row" key={plugin.id}>
              <div className="settings-row-text"><span>{plugin.name}</span><small>{can(plugin) ? `Can ${can(plugin)}` : 'No permissions'}</small></div>
              <label className="switch"><input type="checkbox" role="switch" aria-label={plugin.name} checked={plugin.enabled}
                onChange={(event) => { if (event.target.checked) setAsking(plugin); else void update(enablePlugin(plugin.id, false)); }} /></label>
              <button type="button" className="ghost-icon" aria-label={`Remove ${plugin.name}`} onClick={() => void update(removePlugin(plugin.id))}><Icon name="trash" /></button>
            </div>
          ))}
        </div>
      </section>
      {asking && <ConfirmDialog title={`Turn on ${asking.name}?`} confirm="Turn on" onCancel={() => setAsking(null)}
        detail={can(asking) ? `It will be able to ${can(asking)}.` : 'It asks for no permissions.'}
        onConfirm={async () => { await update(enablePlugin(asking.id, true)); setAsking(null); }} />}
    </>
  );
}

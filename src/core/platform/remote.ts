import { invoke, listen } from './bridge';

export interface RemotePlayer {
  playing: boolean; title: string | null; artist: string | null; album: string | null;
  positionSec: number; durationSec: number; volume: number;
}
export interface RemoteAction { action: 'play' | 'pause' | 'play-pause' | 'next' | 'previous' | 'seek' | 'volume'; value: number | null }
export interface ControlStatus { port: number; key: string }
export type PluginPermission = 'read' | 'control' | 'notify';
export interface PluginInfo { id: string; name: string; permissions: PluginPermission[]; enabled: boolean }

export const sendRemoteState = (player: RemotePlayer) => invoke<void>('remote_state', { player });
export const onRemoteAction = (run: (action: RemoteAction) => void) => listen<RemoteAction>('remote://action', (event) => run(event.payload));
export const setControl = (on: boolean, renew = false) => invoke<ControlStatus | null>('control_set', { on, renew });

export const listPlugins = () => invoke<PluginInfo[]>('plugins_list');
export const startPlugins = () => invoke<void>('plugins_start');
export const installPlugin = (source: string) => invoke<PluginInfo[]>('plugin_install', { source });
export const enablePlugin = (id: string, on: boolean) => invoke<PluginInfo[]>('plugin_enable', { id, on });
export const removePlugin = (id: string) => invoke<PluginInfo[]>('plugin_remove', { id });
export const onPluginMessage = (run: (text: string) => void) => Promise.all([
  listen<string>('plugin://notice', (event) => run(event.payload)), listen<string>('plugin://stopped', (event) => run(event.payload)),
]).then((stops) => () => { for (const stop of stops) stop(); });

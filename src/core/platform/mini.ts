import { emitTo } from '@tauri-apps/api/event';
import type { ArtworkPalette } from '../theme/tokens';
import { invoke, listen } from './bridge';

/** What the mini player window shows; the main window sends it whenever it changes. */
export interface MiniState {
  title: string | null; artist: string | null; artUrl: string | null;
  playing: boolean; positionSec: number; durationSec: number;
  palette: ArtworkPalette; light: boolean;
  /** The four background colors of Cover Art Inspired; null for the solid look. */
  gradient: readonly string[] | null;
}
export type MiniAction = 'play-pause' | 'next' | 'previous';
const ACTIONS: readonly MiniAction[] = ['play-pause', 'next', 'previous'];

/** Opens the window, or closes it when open; resolves to whether it is open now. */
export const toggleMini = () => invoke<boolean>('mini_toggle');
export const sendMiniState = (state: MiniState) => emitTo('mini', 'mini://state', state);
export const sendMiniAction = (action: MiniAction) => emitTo('main', 'mini://action', action);
/** The window has loaded and needs the current state. */
export const sendMiniReady = () => emitTo('main', 'mini://ready');

export const onMiniState = (handler: (state: MiniState) => void) => listen<MiniState>('mini://state', (event) => handler(event.payload));
export const onMiniAction = (handler: (action: MiniAction) => void) => listen<MiniAction>('mini://action', (event) => {
  if (ACTIONS.includes(event.payload)) handler(event.payload);
});
export const onMiniReady = (handler: () => void) => listen('mini://ready', handler);
export const onMiniClosed = (handler: () => void) => listen('mini://closed', handler);

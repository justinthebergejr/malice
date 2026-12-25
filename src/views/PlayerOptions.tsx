import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { MusicItem } from '../core/music/types';
import { SPEEDS } from '../core/settings/settings';
import { useLyricsOffset } from '../features/settings/useSettings';
import { setSleepTimer, SLEEP_MINUTES, sleepLabel, useSleepTimer } from '../features/player/useSleepTimer';
import { toggleMini } from '../core/platform/mini';
import { hasBackend, isTauri } from '../core/platform/runtime';
import { showTogether } from '../features/together/useTogether';
import type { MenuEntry } from './ContextMenu';
import { Icon, type IconName } from './Icon';
import { formatOffset, LyricsOffset } from './LyricsOffset';
import { useMusic } from './MusicContext';

type Sub = 'speed' | 'timing' | 'sleep';

/**
 * The player's "…" menu: the song's own actions (playlist, like, queue, artist, album, link)
 * and the player's settings for it (speed, lyrics timing, typography style), as one list.
 * Speed and lyrics timing open to the side. Opens above its button; Escape, the button or a
 * click elsewhere closes it.
 */
export function PlayerOptions({ rate, onRate, trackId, lyricsTiming, className, onAddToPlaylist, onTypeStyle, song, onSongInfo, onLyricCard }: {
  rate: number;
  onRate?: (rate: number) => void;
  trackId: string | null;
  /** The song has synced lyrics, so its timing can be nudged. */
  lyricsTiming: boolean;
  className?: string;
  /** Present when signed in and the song is from YouTube Music (used when there's no `song`). */
  onAddToPlaylist?: () => void;
  /** Present while the typography edit is showing: opens its colours and font. */
  onTypeStyle?: () => void;
  /** The song playing, when it's from YouTube Music: its menu comes with it. */
  song?: MusicItem | null;
  /** Present when the song has lyrics: makes an image of some lines. */
  onLyricCard?: () => void;
  /** Opens the song's details. */
  onSongInfo?: () => void;
}) {
  const music = useMusic();
  const [open, setOpen] = useState(false);
  const [sub, setSub] = useState<Sub | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: 0, top: 0 });
  const sleep = useSleepTimer();
  const [offset] = useLyricsOffset(lyricsTiming ? trackId : null);

  useLayoutEffect(() => {
    if (!open || !button.current || !popover.current) return;
    const anchor = button.current.getBoundingClientRect();
    const box = popover.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(anchor.left + anchor.width / 2 - box.width / 2, window.innerWidth - box.width - 8));
    const above = anchor.top - box.height - 8;
    setPlace({ left, top: above >= 8 ? above : Math.min(anchor.bottom + 8, window.innerHeight - box.height - 8) });
    popover.current.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
  }, [open]);

  // A side menu opens to the right, or to the left when there's no room.
  useLayoutEffect(() => {
    const flyout = popover.current?.querySelector<HTMLElement>('.menu-flyout');
    if (!flyout) return;
    flyout.removeAttribute('data-flip');
    if (flyout.getBoundingClientRect().right > window.innerWidth - 8) flyout.setAttribute('data-flip', '');
  }, [sub]);

  useEffect(() => {
    if (!open) { setSub(null); return; }
    const close = (event: Event) => {
      const target = event.target as Node;
      if (!popover.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setOpen(false);
      button.current?.focus();
    };
    const resize = () => setOpen(false);
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('keydown', key, true);
    window.addEventListener('resize', resize);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      document.removeEventListener('keydown', key, true);
      window.removeEventListener('resize', resize);
    };
  }, [open]);

  const choose = (action: () => void) => () => { setOpen(false); action(); };

  // The song's menu, minus Play (it's already playing).
  const entries = song ? music.songMenu(song) : null;
  const library = entries?.library ?? (onAddToPlaylist
    ? [{ label: 'Add to playlist', icon: 'playlist-add' as const, onSelect: onAddToPlaylist }] : []);
  const queue = entries?.play.filter((entry) => entry.label !== 'Play') ?? [];
  const navigate = [
    ...(entries?.navigate ?? []),
    ...(onLyricCard ? [{ label: 'Lyric card', icon: 'image' as const, onSelect: onLyricCard }] : []),
    ...(onSongInfo ? [{ label: 'Song info', icon: 'info' as const, onSelect: onSongInfo }] : []),
  ];

  const item = (entry: MenuEntry) => (
    <button key={entry.label} type="button" role="menuitem" disabled={entry.disabled} data-danger={entry.danger || undefined}
      onMouseEnter={() => setSub(null)} onClick={choose(entry.onSelect)}>
      <Icon name={entry.icon} /><span>{entry.label}</span>
    </button>
  );
  const group = (items: ReactNode[], key: string) => (items.length ? <div className="menu-group" role="group" key={key}>{items}</div> : null);

  const subRow = (id: Sub, label: string, icon: IconName, value: string, disabled = false) => (
    <div className="menu-sub" key={id}>
      <button type="button" role="menuitem" aria-haspopup="true" aria-expanded={sub === id} disabled={disabled}
        onMouseEnter={() => setSub(id)} onClick={() => setSub(sub === id ? null : id)}
        onKeyDown={(event) => { if (event.key === 'ArrowRight') { event.preventDefault(); setSub(id); } }}>
        <Icon name={icon} /><span>{label}</span><span className="menu-value">{value}</span><Icon name="chevron-right" />
      </button>
      {sub === id && (
        <div className="context-menu menu-flyout" role="group" aria-label={label}
          onKeyDown={(event) => { if (event.key === 'ArrowLeft') { event.preventDefault(); setSub(null); } }}>
          {id === 'speed' ? (
            // Every speed, the current one checked.
            <div className="menu-group" role="radiogroup" aria-label="Playback speed">
              {SPEEDS.map((speed) => (
                <button key={speed} type="button" role="menuitemradio" aria-checked={speed === rate} className="menu-check"
                  onClick={() => onRate?.(speed)}>
                  <span>{speed === 1 ? 'Normal' : `${speed}×`}</span>{speed === rate && <Icon name="check" />}
                </button>
              ))}
            </div>
          ) : id === 'sleep' ? (
            <div className="menu-group" role="radiogroup" aria-label="Sleep timer">
              {(['off', ...SLEEP_MINUTES, 'song'] as const).map((choice) => {
                const on = choice === 'off' ? sleep.kind === 'off' : choice === 'song' ? sleep.kind === 'song'
                  : sleep.kind === 'time' && sleep.minutes === choice;
                return (
                  <button key={choice} type="button" role="menuitemradio" aria-checked={on} className="menu-check"
                    onClick={() => setSleepTimer(choice)}>
                    <span>{choice === 'off' ? 'Off' : choice === 'song' ? 'End of song' : `${choice} min`}</span>{on && <Icon name="check" />}
                  </button>
                );
              })}
            </div>
          ) : <LyricsOffset trackId={lyricsTiming ? trackId : null} />}
        </div>
      )}
    </div>
  );

  const settings = [
    ...(onRate ? [subRow('speed', 'Speed', 'speed', `${rate}×`)] : []),
    subRow('sleep', 'Sleep timer', 'moon', sleepLabel(sleep)),
    subRow('timing', 'Lyrics timing', 'lyrics', lyricsTiming ? formatOffset(offset) : 'Off', !lyricsTiming),
    ...(hasBackend() ? [item({ label: 'Listen together', icon: 'user', onSelect: () => showTogether(true) })] : []),
    ...(isTauri() ? [item({ label: 'Mini player', icon: 'pip', onSelect: () => void toggleMini().catch(() => music.notify('Mini player unavailable')) })] : []),
    ...(onTypeStyle ? [item({ label: 'Typography style', icon: 'palette', onSelect: onTypeStyle })] : []),
  ];

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const items = [...(popover.current?.querySelectorAll<HTMLButtonElement>(':scope > .menu-group > [role="menuitem"]:not(:disabled), :scope > .menu-group > .menu-sub > [role="menuitem"]:not(:disabled)') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  };

  return (
    <>
      <button ref={button} type="button" className={className ?? 'ghost-icon'} aria-label="More options" title="More options"
        aria-expanded={open} aria-haspopup="menu" data-active={rate !== 1 || sleep.kind !== 'off' || undefined} onClick={() => setOpen((value) => !value)}>
        <Icon name="more" />
      </button>
      {open && createPortal(
        <div ref={popover} className="context-menu player-menu" role="menu" aria-label="More options" style={place} onKeyDown={move}>
          {group([...library.map(item), ...queue.map(item)], 'song')}
          {group(settings, 'player')}
          {group(navigate.map(item), 'navigate')}
          {group((entries?.share ?? []).map(item), 'share')}
        </div>,
        document.querySelector('.product-shell') ?? document.body,
      )}
    </>
  );
}

import type { CSSProperties, ReactNode } from 'react';
import { CORAL_PALETTE, type ArtworkPalette } from '../core/theme/tokens';
import { NEUTRAL_GRADIENT } from '../core/theme/palette';
import { macTrafficLights } from '../core/platform/window';
import { AmbientBackground } from './AmbientBackground';

export { Icon } from './Icon';

/** The palette as the CSS variables every view uses. */
export function paletteStyle(palette: ArtworkPalette): CSSProperties {
  return {
    ...palette.surfaces,
    '--accent': palette.accent, '--on-accent': palette.onAccent, '--accent-soft': palette.accentSoft,
    '--scrubber-accent': palette.scrubber ?? palette.accent,
  } as CSSProperties;
}

/**
 * Shared product frame: title bar, navigation, main panel, and the persistent player.
 */
export function AppShell({ children, player, titleBar, nav, overlay, palette = CORAL_PALETTE,
  navExpanded = false, playerCollapsed = false, compact = false, playerOpen = false, miniPlayer, artworkInspired = false,
  tight = false, navOver = false, playerOver = false, onCloseOver }: {
  children: ReactNode; player: ReactNode; titleBar?: ReactNode; nav?: ReactNode;
  overlay?: ReactNode; palette?: ArtworkPalette;
  navExpanded?: boolean; playerCollapsed?: boolean;
  /** Taller-than-wide layout: tabs at the bottom, the player opens as a full sheet. */
  compact?: boolean;
  playerOpen?: boolean;
  miniPlayer?: ReactNode;
  /** Cover Art Inspired enables the shared animated cover-color background. */
  artworkInspired?: boolean;
  /** Narrow window: sides on rails; an opened side lies over the page (`navOver`/`playerOver`). */
  tight?: boolean; navOver?: boolean; playerOver?: boolean; onCloseOver?: () => void;
}) {
  const gradient = artworkInspired ? palette.gradient ?? NEUTRAL_GRADIENT : NEUTRAL_GRADIENT;
  const style = {
    ...paletteStyle(palette),
    '--artwork-glow': artworkInspired && palette.glow ? `url("${palette.glow}")` : undefined,
    '--ambient-1': gradient[0], '--ambient-2': gradient[1],
    '--ambient-3': gradient[2], '--ambient-4': gradient[3],
  } as CSSProperties;
  return (
    <div className="product-shell" style={style} data-nav={navExpanded ? 'expanded' : 'rail'}
      data-player={playerCollapsed ? 'mini' : 'full'} data-mac={macTrafficLights() || undefined}
      data-layout={compact ? 'compact' : undefined} data-player-open={compact && playerOpen ? true : undefined}
      data-tight={tight || undefined} data-nav-over={navOver || undefined} data-player-over={playerOver || undefined}
      data-artwork-inspired={artworkInspired || undefined}
      data-light-artwork={artworkInspired && palette.lightArtwork || undefined}
      data-neutral-artwork={artworkInspired && palette.neutralArtwork || undefined}
      data-ambient={artworkInspired && palette.gradient ? true : undefined}>
      <AmbientBackground className="shell-ambient" />
      <a className="skip-link" href="#main-content">Skip to content</a>
      {nav}
      {titleBar}
      <main className="workspace" id="main-content" tabIndex={-1}>{children}</main>
      {(navOver || playerOver) && <div className="over-scrim" aria-hidden="true" onClick={onCloseOver} />}
      <aside className="player-panel" aria-label="Now Playing"
        hidden={compact && !playerOpen ? true : undefined}>
        {compact && playerOpen && artworkInspired && palette.gradient && <AmbientBackground className="sheet-ambient" />}
        {player}
      </aside>
      {compact && miniPlayer}
      {overlay}
    </div>
  );
}

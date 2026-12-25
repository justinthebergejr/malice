import type { PlayerController } from '../core/player/PlayerController';
import type { PlayerSnapshot } from '../core/player/types';
import { usePerformance } from '../features/performance/usePerformance';

const time = (ms: number | null) => (ms === null ? '–' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);

export function PerformanceOverlay({ player, snapshot, enabled }: { player: PlayerController; snapshot: PlayerSnapshot; enabled: boolean }) {
  const figures = usePerformance(player, snapshot, enabled);
  if (!enabled) return null;
  return (
    <dl className="performance-overlay" aria-label="Performance">
      <div><dt>Startup</dt><dd>{time(figures.startupMs)}</dd></div>
      <div><dt>Song load</dt><dd>{time(figures.loadMs)}</dd></div>
      <div><dt>Buffer</dt><dd>{Math.round(figures.bufferSec)} s</dd></div>
      {figures.memoryMb !== null && <div><dt>App memory</dt><dd>{figures.memoryMb} MB</dd></div>}
    </dl>
  );
}

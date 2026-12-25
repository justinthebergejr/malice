import { useMemo, useState } from 'react';
import { clearHistory } from '../../core/history/history';
import { computeStats, listeningTime, type StatsRange } from '../../core/history/stats';
import { useHistory } from '../../features/history/useHistory';
import { ConfirmDialog } from '../PlaylistDialogs';
import { Icon } from '../Icon';
import { artistItem, CardGrid, MediaCard, Segmented, Status, TrackList } from '../media';

/** What was listened to on this device: time, top songs and top artists. */
export function StatsPage() {
  const history = useHistory();
  const [range, setRange] = useState<StatsRange>('week');
  const [clearing, setClearing] = useState(false);
  const stats = useMemo(() => computeStats(history, range), [history, range]);
  const most = Math.max(1, ...stats.bars.map((bar) => bar.seconds));
  const every = stats.bars.length > 12 ? 5 : 1;
  return (
    <div className="page stats-page">
      <header className="page-header">
        <h1>{range === 'year' ? `Your ${new Date().getFullYear()}` : 'Stats'}</h1>
        {history.length > 0 && <button type="button" className="button-tonal" onClick={() => setClearing(true)}><Icon name="trash" />Clear history</button>}
      </header>
      <div className="library-toolbar">
        <Segmented label="Period" value={range} onChange={setRange} options={[
          { value: 'week', label: '7 days' }, { value: 'month', label: '30 days' },
          { value: 'year', label: 'This year' }, { value: 'all', label: 'All time' },
        ]} />
      </div>
      {stats.plays === 0 ? <Status busy={false} error={null} empty="Nothing played yet" /> : <>
        <dl className="stats-totals">
          <div><dt>Listened</dt><dd>{listeningTime(stats.seconds)}</dd></div>
          <div><dt>Plays</dt><dd>{stats.plays.toLocaleString()}</dd></div>
          <div><dt>Songs</dt><dd>{stats.songs.length.toLocaleString()}</dd></div>
          <div><dt>Artists</dt><dd>{stats.artists.length.toLocaleString()}</dd></div>
        </dl>
        <div className="stats-bars" role="img" aria-label={stats.bars.filter((bar) => bar.seconds > 0).map((bar) => `${bar.label}: ${listeningTime(bar.seconds)}`).join(', ')}>
          {stats.bars.map((bar, at) => (
            <div key={`${at}:${bar.label}`} title={`${bar.label} · ${listeningTime(bar.seconds)}`}>
              <span style={{ height: `${(bar.seconds / most) * 100}%` }} data-empty={bar.seconds === 0 || undefined} />
              <small>{(stats.bars.length - 1 - at) % every === 0 ? bar.label : ''}</small>
            </div>
          ))}
        </div>
        <section aria-labelledby="top-artists">
          <div className="section-header"><h2 id="top-artists">Top artists</h2></div>
          <CardGrid label="Top artists" round>
            {stats.artists.slice(0, 5).map((artist) => (
              <MediaCard key={artist.name} round subtitle={`${artist.plays} ${artist.plays === 1 ? 'play' : 'plays'}`}
                item={{ ...artistItem({ name: artist.name, id: artist.id ?? '' }), artUrl: artist.artUrl, available: artist.id !== null }} />
            ))}
          </CardGrid>
        </section>
        <section aria-labelledby="top-songs">
          <div className="section-header"><h2 id="top-songs">Top songs</h2></div>
          <TrackList label="Top songs" detail="plays" items={stats.songs.slice(0, 50).map((song) => ({ ...song.item, detail: String(song.plays) }))} />
        </section>
      </>}
      {clearing && <ConfirmDialog title="Clear listening history?" confirm="Clear"
        detail="Stats and smart playlists start over. This can't be undone."
        onCancel={() => setClearing(false)} onConfirm={async () => { clearHistory(); setClearing(false); }} />}
    </div>
  );
}

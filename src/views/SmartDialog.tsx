import { useState } from 'react';
import { SMART_LIMITS, type SmartPlaylist } from '../core/library/smart';
import { Dialog } from './Dialog';
import { Segmented, SelectMenu } from './media';

const DAYS = [0, 7, 30, 90, 180, 365] as const;
const PLAYS = [0, 1, 2, 3, 5, 10, 25] as const;
const days = (none: string) => DAYS.map((value) => ({ value: String(value), label: value === 0 ? none : value === 365 ? '1 year' : `${value} days` }));

/** The rules a smart playlist fills itself by. */
export function SmartDialog({ initial, onSave, onClose }: {
  initial: SmartPlaylist | null; onSave: (playlist: SmartPlaylist) => void; onClose: () => void;
}) {
  const [rules, setRules] = useState<SmartPlaylist>(() => initial ?? {
    id: `smart-${Date.now().toString(36)}`, name: '', from: 'any', artist: '', minPlays: 0, playedWithinDays: 0, notPlayedDays: 0, sort: 'most', limit: 50,
  });
  const change = (patch: Partial<SmartPlaylist>) => setRules((current) => ({ ...current, ...patch }));
  const withSaved = (options: readonly number[], value: number) => (options.includes(value) ? options : [...options, value].sort((a, b) => a - b));
  const ready = rules.name.trim().length > 0;
  return (
    <Dialog title={initial ? 'Edit smart playlist' : 'New smart playlist'} onClose={onClose} onSubmit={() => { if (ready) onSave(rules); }} wide
      actions={<>
        <button type="button" className="button-tonal" onClick={onClose}>Cancel</button>
        <button type="submit" className="button-accent" disabled={!ready}>{initial ? 'Save' : 'Create'}</button>
      </>}>
      <label className="field"><span>Name</span>
        <input value={rules.name} maxLength={80} onChange={(event) => change({ name: event.target.value })} /></label>
      <fieldset className="field"><legend>Songs from</legend>
        <Segmented label="Songs from" value={rules.from} onChange={(from) => change({ from })} options={[
          { value: 'any', label: 'Played or liked' }, { value: 'played', label: 'Played' }, { value: 'liked', label: 'Liked' },
        ]} /></fieldset>
      <label className="field"><span>Artist</span>
        <input value={rules.artist} maxLength={80} placeholder="Any artist" onChange={(event) => change({ artist: event.target.value })} /></label>
      <div className="smart-rules">
        <div className="field"><span>Plays, at least</span>
          <SelectMenu label="Plays, at least" value={String(rules.minPlays)} onChange={(value) => change({ minPlays: Number(value) })}
            options={withSaved(PLAYS, rules.minPlays).map((value) => ({ value: String(value), label: value === 0 ? 'Any' : String(value) }))} /></div>
        <div className="field"><span>Played in the last</span>
          <SelectMenu label="Played in the last" value={String(rules.playedWithinDays)} onChange={(value) => change({ playedWithinDays: Number(value) })}
            options={days('Any time')} /></div>
        <div className="field"><span>Not played for</span>
          <SelectMenu label="Not played for" value={String(rules.notPlayedDays)} onChange={(value) => change({ notPlayedDays: Number(value) })}
            options={[...days('Off'), { value: '60', label: '60 days' }].sort((a, b) => Number(a.value) - Number(b.value))} /></div>
        <div className="field"><span>Order</span>
          <SelectMenu label="Order" value={rules.sort} onChange={(sort) => change({ sort })} options={[
            { value: 'most', label: 'Most played' }, { value: 'recent', label: 'Recently played' },
            { value: 'least', label: 'Least played' }, { value: 'shuffle', label: 'Shuffled' },
          ]} /></div>
        <div className="field"><span>Songs, at most</span>
          <SelectMenu label="Songs, at most" value={String(rules.limit)} onChange={(value) => change({ limit: Number(value) })}
            options={withSaved(SMART_LIMITS, rules.limit).map((value) => ({ value: String(value), label: String(value) }))} /></div>
      </div>
    </Dialog>
  );
}

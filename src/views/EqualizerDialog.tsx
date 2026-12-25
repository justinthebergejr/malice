import { useRef, useState } from 'react';
import { EQ_BANDS } from '../core/audio/AudioEngine';
import { MAX_BANDS, parseAutoEq, type Band, type BandType, type Curve } from '../core/audio/parametric';
import { EQ_LIMIT_DB, EQ_PRESETS, type Settings } from '../core/settings/settings';
import { Dialog } from './Dialog';
import { Icon } from './Icon';
import { Segmented, SelectMenu } from './media';

type Mode = 'graphic' | 'parametric' | 'headphones';
const bandLabel = (hz: number) => (hz >= 1000 ? `${hz / 1000}k` : String(hz));
const signed = (db: number) => `${db > 0 ? '+' : ''}${db}`;
const TYPES: { value: BandType; label: string }[] = [
  { value: 'peak', label: 'Peak' }, { value: 'lowshelf', label: 'Low shelf' }, { value: 'highshelf', label: 'High shelf' },
];

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <span className="eq-toggle">
      <span>{on ? 'On' : 'Off'}</span>
      <label className="switch"><input type="checkbox" role="switch" aria-label={label} checked={on}
        onChange={(event) => onChange(event.target.checked)} /></label>
    </span>
  );
}

/** Ten fixed bands, the listener's own parametric bands, and a headphone correction. */
export function EqualizerDialog({ settings, onChange, onClose }: {
  settings: Settings; onChange: (patch: Partial<Settings>) => void; onClose: () => void;
}) {
  const [mode, setMode] = useState<Mode>('graphic');
  const reset = () => onChange(mode === 'graphic' ? { eqGains: EQ_PRESETS.Flat.slice(), eqPreset: 'Flat' }
    : mode === 'parametric' ? { parametric: { on: settings.parametric.on, preamp: 0, bands: [] } } : { headphone: null });
  return (
    <Dialog title="Equalizer" onClose={onClose} wide
      actions={<>
        <button type="button" className="button-tonal" onClick={reset}>Reset</button>
        <button type="button" className="button-accent" onClick={onClose}>Done</button>
      </>}>
      <div className="eq-dialog">
        <Segmented label="Equalizer type" value={mode} onChange={setMode} options={[
          { value: 'graphic', label: 'Graphic' }, { value: 'parametric', label: 'Parametric' }, { value: 'headphones', label: 'Headphones' },
        ]} />
        {mode === 'graphic' && <Graphic settings={settings} onChange={onChange} />}
        {mode === 'parametric' && <Parametric curve={settings.parametric} onChange={(parametric) => onChange({ parametric })} />}
        {mode === 'headphones' && <Headphones settings={settings} onChange={onChange} />}
      </div>
    </Dialog>
  );
}

function Graphic({ settings, onChange }: { settings: Settings; onChange: (patch: Partial<Settings>) => void }) {
  const gains = settings.eqGains;
  const setBand = (index: number, db: number) =>
    onChange({ eqGains: gains.map((value, i) => (i === index ? db : value)), eqPreset: null, eqOn: true });
  return (
    <>
      <div className="eq-toolbar">
        <SelectMenu label="Preset" value={settings.eqPreset ?? 'Custom'}
          options={[...Object.keys(EQ_PRESETS), ...(settings.eqPreset ? [] : ['Custom'])].map((name) => ({ value: name, label: name }))}
          onChange={(name) => { if (name in EQ_PRESETS) onChange({ eqGains: EQ_PRESETS[name].slice(), eqPreset: name, eqOn: true }); }} />
        <Toggle label="Equalizer on" on={settings.eqOn} onChange={(eqOn) => onChange({ eqOn })} />
      </div>
      <div className="eq-bands" data-off={!settings.eqOn || undefined}>
        {EQ_BANDS.map((hz, index) => (
          <label key={hz} className="eq-band">
            <span className="eq-value">{signed(gains[index])}</span>
            <input type="range" min={-EQ_LIMIT_DB} max={EQ_LIMIT_DB} step={0.5} value={gains[index]}
              aria-label={`${bandLabel(hz)} Hz`} onChange={(event) => setBand(index, Number(event.target.value))}
              onDoubleClick={() => setBand(index, 0)} />
            <span className="eq-hz">{bandLabel(hz)}</span>
          </label>
        ))}
      </div>
      <p className="settings-note eq-note">Double-click a slider to reset it. ±{EQ_LIMIT_DB} dB per band.</p>
    </>
  );
}

function Parametric({ curve, onChange }: { curve: Curve; onChange: (curve: Curve) => void }) {
  const change = (index: number, patch: Partial<Band>) =>
    onChange({ ...curve, on: true, bands: curve.bands.map((band, at) => (at === index ? { ...band, ...patch } : band)) });
  return (
    <>
      <div className="eq-toolbar">
        <button type="button" className="button-tonal" disabled={curve.bands.length >= MAX_BANDS}
          onClick={() => onChange({ ...curve, on: true, bands: [...curve.bands, { type: 'peak', hz: 1000, gain: 0, q: 1 }] })}><Icon name="plus" />Add band</button>
        <Toggle label="Parametric equalizer on" on={curve.on} onChange={(on) => onChange({ ...curve, on })} />
      </div>
      <label className="eq-preamp"><span>Preamp</span>
        <input type="range" min={-20} max={6} step={0.5} value={curve.preamp} aria-label="Preamp"
          onChange={(event) => onChange({ ...curve, preamp: Number(event.target.value) })} />
        <span className="eq-value">{signed(curve.preamp)} dB</span></label>
      {curve.bands.length > 0 && <ol className="eq-parametric" data-off={!curve.on || undefined}>
        {curve.bands.map((band, index) => (
          <li key={index}>
            <SelectMenu label={`Band ${index + 1} type`} value={band.type} options={TYPES} onChange={(type) => change(index, { type })} compact />
            <NumberField label="Hz" name={`Band ${index + 1} frequency`} value={band.hz} min={20} max={20000} step={1} onChange={(hz) => change(index, { hz })} />
            <NumberField label="dB" name={`Band ${index + 1} gain`} value={band.gain} min={-24} max={24} step={0.5} onChange={(gain) => change(index, { gain })} />
            <NumberField label="Q" name={`Band ${index + 1} width`} value={band.q} min={0.1} max={10} step={0.1} onChange={(q) => change(index, { q })} />
            <button type="button" className="ghost-icon" aria-label={`Remove band ${index + 1}`}
              onClick={() => onChange({ ...curve, bands: curve.bands.filter((_, at) => at !== index) })}><Icon name="close" /></button>
          </li>
        ))}
      </ol>}
    </>
  );
}

/** Applies when the field is left or Enter is pressed, so half-typed numbers do nothing. */
function NumberField({ label, name, value, min, max, step, onChange }: {
  label: string; name: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const next = Number(draft);
    if (draft !== null && draft.trim() && Number.isFinite(next)) onChange(Math.min(max, Math.max(min, next)));
    setDraft(null);
  };
  return (
    <label className="eq-number"><input type="number" aria-label={name} min={min} max={max} step={step} value={draft ?? value}
      onChange={(event) => setDraft(event.target.value)} onBlur={commit}
      onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); commit(); } }} /><span>{label}</span></label>
  );
}

function Headphones({ settings, onChange }: { settings: Settings; onChange: (patch: Partial<Settings>) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const curve = settings.headphone;
  const load = async (picked: File | undefined) => {
    if (!picked) return;
    const parsed = picked.size < 100_000 ? parseAutoEq(await picked.text(), picked.name) : null;
    setError(parsed ? null : 'Not a parametric AutoEq file');
    if (parsed) onChange({ headphone: parsed });
  };
  return (
    <>
      <div className="eq-toolbar">
        <button type="button" className="button-tonal" onClick={() => file.current?.click()}><Icon name="download" />{curve ? 'Replace profile' : 'Load profile'}</button>
        {curve && <Toggle label="Headphone correction on" on={curve.on} onChange={(on) => onChange({ headphone: { ...curve, on } })} />}
        <input ref={file} type="file" accept=".txt,text/plain" hidden onChange={(event) => { void load(event.target.files?.[0]); event.target.value = ''; }} />
      </div>
      {curve ? <p className="dialog-detail">{curve.name} · {curve.bands.length} {curve.bands.length === 1 ? 'filter' : 'filters'} · preamp {signed(curve.preamp)} dB</p>
        : <p className="settings-note eq-note">Export “Parametric EQ” for your model from autoeq.app.</p>}
      {error && <p className="field-error" role="alert">{error}</p>}
    </>
  );
}

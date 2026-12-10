import { useEffect, useState, type KeyboardEvent } from 'react';
import {
  clearTypeStyle, saveTypeStyle, subscribeTypeStyles, typeStyleAt, typeStyleFor,
  TYPE_FONTS, type TypeBackground, type TypeFont, type TypeScope, type TypeStyle,
} from '../core/lyrics/typeStyle';
import { Icon } from './Icon';
import { Segmented } from './media';

/** The typography look for a song: its own, its album's, everywhere's, or the default. */
export function useTypeStyle(song: string | null, album: string | null): { style: TypeStyle; scope: TypeScope | null } {
  const [, setVersion] = useState(0);
  useEffect(() => subscribeTypeStyles(() => setVersion((version) => version + 1)), []);
  return typeStyleFor(song, album);
}

const SCOPES: { value: TypeScope; label: string }[] = [
  { value: 'song', label: 'Song' },
  { value: 'album', label: 'Album' },
  { value: 'global', label: 'Everywhere' },
];

const BACKGROUNDS: { value: TypeBackground; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'solid', label: 'Color' },
  { value: 'gradient', label: 'Gradient' },
];

/**
 * Colours and font for the typography edit. Changes apply straight away and are saved to
 * the chosen scope; Reset removes that scope's choice.
 */
export function TypeStylePanel({ song, album, onClose }: { song: string | null; album: string | null; onClose: () => void }) {
  const { style: shown, scope: from } = useTypeStyle(song, album);
  const [scope, setScope] = useState<TypeScope>(from ?? 'song');
  const keyFor = (which: TypeScope) => (which === 'song' ? song : which === 'album' ? album : null);
  // Edit what is saved at the chosen scope; with nothing there yet, start from what is showing.
  const style = typeStyleAt(scope, keyFor(scope)) ?? shown;
  const savedHere = typeStyleAt(scope, keyFor(scope)) !== null;
  const change = (patch: Partial<TypeStyle>) => saveTypeStyle(scope, keyFor(scope), { ...style, ...patch });
  // A narrower choice still wins for this song, so an album or everywhere edit wouldn't show.
  const shadowed = (scope === 'album' && from === 'song') || (scope === 'global' && (from === 'song' || from === 'album'));
  const scopes = SCOPES.filter((option) => option.value !== 'album' || album);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
  };

  return (
    <div className="type-style-panel" role="dialog" aria-label="Typography style" onKeyDown={onKeyDown}
      onDoubleClick={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
      <div className="type-style-head">
        <h3>Style</h3>
        <button type="button" className="ghost-icon" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
      </div>

      <div className="type-style-row">
        <span>Save for</span>
        <Segmented label="Save for" options={scopes} value={scope} onChange={setScope} />
      </div>
      {shadowed && <p className="type-style-note">This song has its own style.</p>}

      <div className="type-style-row">
        <span>Background</span>
        <Segmented label="Background" options={BACKGROUNDS} value={style.background} onChange={(background) => change({ background })} />
      </div>
      {style.background !== 'auto' && (
        <div className="type-style-row type-style-colors">
          <span />
          <ColorInput label="Background color" value={style.bg1} onChange={(bg1) => change({ bg1 })} />
          {style.background === 'gradient' && <ColorInput label="Second background color" value={style.bg2} onChange={(bg2) => change({ bg2 })} />}
        </div>
      )}

      <div className="type-style-row">
        <span>Text</span>
        <ColorInput label="Text color" value={style.text || '#ffffff'} onChange={(text) => change({ text })}
          reset={style.text ? () => change({ text: '' }) : undefined} />
      </div>
      <div className="type-style-row">
        <span>Highlight</span>
        <ColorInput label="Highlight color" value={style.highlight || '#ff664d'} onChange={(highlight) => change({ highlight })}
          reset={style.highlight ? () => change({ highlight: '' }) : undefined} resetLabel="Accent" />
      </div>

      <div className="type-style-row type-style-fonts" role="radiogroup" aria-label="Font">
        <span>Font</span>
        <div>
          {(Object.keys(TYPE_FONTS) as TypeFont[]).map((font) => (
            <button key={font} type="button" role="radio" aria-checked={style.font === font}
              style={{ fontFamily: TYPE_FONTS[font].family ?? 'var(--heading)', fontWeight: TYPE_FONTS[font].weight }}
              onClick={() => change({ font })}>{TYPE_FONTS[font].label}</button>
          ))}
        </div>
      </div>

      <div className="type-style-foot">
        <button type="button" className="text-button" disabled={!savedHere}
          onClick={() => clearTypeStyle(scope, keyFor(scope))}>Reset</button>
      </div>
    </div>
  );
}

function ColorInput({ label, value, onChange, reset, resetLabel = 'Default' }: {
  label: string; value: string; onChange: (value: string) => void; reset?: () => void; resetLabel?: string;
}) {
  return (
    <span className="type-style-color">
      <label className="color-field">
        <input type="color" aria-label={label} value={value} onChange={(event) => onChange(event.target.value.toLowerCase())} />
        <span className="tabular">{value.toUpperCase()}</span>
      </label>
      {reset && <button type="button" className="text-button" onClick={reset}>{resetLabel}</button>}
    </span>
  );
}

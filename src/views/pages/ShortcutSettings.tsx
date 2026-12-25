import { useEffect, useState } from 'react';
import {
  keysFromEvent, keysLabel, setShortcuts, SHORTCUT_ACTIONS, type ShortcutAction, type ShortcutKeys,
} from '../../core/platform/shortcuts';
import { useShortcutConflicts } from '../../features/player/useGlobalShortcuts';
import { Icon } from '../Icon';

const LABELS: Record<ShortcutAction, string> = {
  'play-pause': 'Play or pause', previous: 'Previous song', next: 'Next song', 'volume-up': 'Volume up', 'volume-down': 'Volume down',
};

/** Records a key combination for each action. Keys are released while recording. */
export function ShortcutRows({ keys, onChange }: { keys: ShortcutKeys; onChange: (keys: ShortcutKeys) => void }) {
  const [recording, setRecording] = useState<ShortcutAction | null>(null);
  const conflicts = useShortcutConflicts();
  const mac = navigator.userAgent.includes('Mac');

  useEffect(() => {
    if (!recording) return;
    // Otherwise pressing a combination already in use would trigger it instead of recording.
    void setShortcuts({}).catch(() => undefined);
    const down = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') { setRecording(null); return; }
      const pressed = keysFromEvent(event);
      if (!pressed) return;
      const next: ShortcutKeys = {};
      for (const action of SHORTCUT_ACTIONS) if (keys[action] && keys[action] !== pressed) next[action] = keys[action];
      onChange({ ...next, [recording]: pressed });
      setRecording(null);
    };
    window.addEventListener('keydown', down, true);
    return () => {
      window.removeEventListener('keydown', down, true);
      void setShortcuts(keys).catch(() => undefined);
    };
  }, [recording, keys, onChange]);

  return SHORTCUT_ACTIONS.map((action) => (
    <div className="settings-row" key={action}>
      <div className="settings-row-text">
        <span>{LABELS[action]}</span>
        {conflicts.includes(action) && keys[action] && <small role="alert">Used by another app</small>}
      </div>
      <button type="button" className="button-tonal" aria-label={`${LABELS[action]} shortcut`} onBlur={() => setRecording(null)}
        onClick={() => setRecording(recording === action ? null : action)}>
        {recording === action ? 'Press keys…' : keys[action] ? keysLabel(keys[action], mac) : 'Set'}
      </button>
      {keys[action] && (
        <button type="button" className="ghost-icon" aria-label={`Remove ${LABELS[action]} shortcut`}
          onClick={() => onChange({ ...keys, [action]: undefined })}><Icon name="trash" /></button>
      )}
    </div>
  ));
}

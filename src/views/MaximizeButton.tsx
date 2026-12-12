import { useRef } from 'react';
import { snapLayoutsOnHover, toggleMaximizeWindow } from '../core/platform/window';
import { Icon } from './Icon';

/** The title bar's maximize button; on Windows 11, resting on it opens Snap Layouts. */
export function MaximizeButton() {
  const cancel = useRef<(() => void) | null>(null);
  const stop = () => { cancel.current?.(); cancel.current = null; };
  return (
    <button type="button" aria-label="Maximize" onClick={() => { stop(); void toggleMaximizeWindow(); }}
      onPointerEnter={(event) => { if (event.pointerType === 'mouse') { stop(); cancel.current = snapLayoutsOnHover(); } }}
      onPointerLeave={stop}>
      <Icon name="maximize" />
    </button>
  );
}

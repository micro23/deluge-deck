import { useLayoutEffect, useRef, useState } from 'react';

// Only a completed drag changes the saved layout. Transient widths stay
// inside this tab, so a cancelled gesture cannot rearrange another dashboard.
export function useColumnResize(widths, setWidths, layoutKey) {
  const drag = useRef(null);
  const [preview, setPreview] = useState(null);
  useLayoutEffect(() => {
    // The same handle can represent a different group after a reflow.
    setPreview(null);
    const stop = () => {
      const active = drag.current;
      if (!active) return;
      drag.current = null;
      cancelAnimationFrame(active.frame);
      document.body.classList.remove('resizing-table-column');
      if (active.handle.hasPointerCapture(active.id)) active.handle.releasePointerCapture(active.id);
    };
    const cancel = event => {
      const active = drag.current;
      if (!active || (event.pointerId != null && active.id !== event.pointerId)) return;
      if (event.type === 'keydown') {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
      }
      stop();
      setPreview(null);
    };
    const move = event => {
      const active = drag.current;
      if (!active || event.pointerId !== active.id) return;
      active.x = event.clientX;
      if (active.frame) return;
      active.frame = requestAnimationFrame(() => {
        active.frame = 0;
        setPreview(active.layout(active.x));
      });
    };
    const finish = event => {
      const active = drag.current;
      if (!active || event.pointerId !== active.id) return;
      stop();
      setPreview(null);
      if (event.clientX !== active.start) setWidths(active.layout(event.clientX));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('lostpointercapture', cancel);
    window.addEventListener('blur', cancel);
    window.addEventListener('keydown', cancel, true);
    return () => {
      stop();
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('lostpointercapture', cancel);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('keydown', cancel, true);
    };
  }, [setWidths, layoutKey]);

  const startResize = (event, width, resize) => {
    if (event.button !== 0 || drag.current) return;
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget;
    const start = event.clientX;
    handle.setPointerCapture(event.pointerId);
    drag.current = {
      handle, id: event.pointerId, start,
      layout: x => x === start ? widths : { ...widths, ...resize(width + x - start) },
    };
    document.body.classList.add('resizing-table-column');
  };
  return [preview ?? widths, startResize];
}

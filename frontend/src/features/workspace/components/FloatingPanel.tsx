import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface Props {
  /** Element the panel hangs from. Clicks on it are left to the anchor's own handler. */
  anchor: HTMLElement | null;
  align?: 'left' | 'right';
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * Menu rendered in document.body with fixed positioning. Parents with overflow clipping (toolbars, the chart grid)
 * cannot cut it off, and it stays inside the viewport.
 */
export const FloatingPanel: React.FC<Props> = ({ anchor, align = 'left', onClose, children }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ top: number; left?: number; right?: number; maxHeight: number } | null>(null);

  useLayoutEffect(() => {
    if (!anchor) return;
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const top = r.bottom + 4;
      setBox({
        top,
        left: align === 'left' ? Math.max(8, r.left) : undefined,
        right: align === 'right' ? Math.max(8, window.innerWidth - r.right) : undefined,
        maxHeight: Math.max(160, window.innerHeight - top - 12),
      });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchor, align]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchor?.contains(t)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [anchor, onClose]);

  if (!anchor || !box) return null;
  return createPortal(
    <div ref={ref} style={{ position: 'fixed', zIndex: 60, top: box.top, left: box.left, right: box.right, maxHeight: box.maxHeight, overflowY: 'auto' }}>
      {children}
    </div>,
    document.body,
  );
};

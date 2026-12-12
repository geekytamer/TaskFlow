import * as React from 'react';

/** A4 upright at 96 dpi. */
export const A4_WIDTH_PX = 794;

/** Draws a sheet at its real size and shrinks it to the room there is (never enlarges it). */
export function useSheetZoom(sheetWidth = A4_WIDTH_PX, gutter = 24) {
  const frame = React.useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = React.useState(1);
  React.useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const fit = () => setZoom(Math.max(0.1, Math.min(1, (el.clientWidth - gutter) / sheetWidth)));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [sheetWidth, gutter]);
  return { frame, zoom };
}

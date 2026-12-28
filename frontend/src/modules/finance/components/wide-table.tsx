'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * A wide table whose sideways scrollbar stays at the bottom of the screen while the list is on it.
 * The table's own bar sits under the last row, out of reach of a mouse in a long list, so it is hidden and this one drives it.
 */
export function WideTable({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  const boxRef = React.useRef<HTMLDivElement>(null);
  const barRef = React.useRef<HTMLDivElement>(null);
  const [size, setSize] = React.useState({ content: 0, view: 0, dir: 'ltr' });

  React.useEffect(() => {
    const scroller = boxRef.current?.firstElementChild as HTMLElement | null;
    const bar = barRef.current;
    if (!scroller || !bar) return;
    const measure = () => {
      const next = { content: scroller.scrollWidth, view: scroller.clientWidth, dir: getComputedStyle(scroller).direction };
      setSize((old) => (old.content === next.content && old.view === next.view && old.dir === next.dir ? old : next));
    };
    // Setting an equal position fires no event, so the two cannot chase each other.
    const fromTable = () => { if (bar.scrollLeft !== scroller.scrollLeft) bar.scrollLeft = scroller.scrollLeft; };
    const fromBar = () => { if (scroller.scrollLeft !== bar.scrollLeft) scroller.scrollLeft = bar.scrollLeft; };
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    if (scroller.firstElementChild) observer.observe(scroller.firstElementChild);
    scroller.addEventListener('scroll', fromTable, { passive: true });
    bar.addEventListener('scroll', fromBar, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      scroller.removeEventListener('scroll', fromTable);
      bar.removeEventListener('scroll', fromBar);
    };
  }, []);

  return (
    <div>
      <div ref={boxRef} className={cn('overflow-hidden rounded-lg border [&>div]:[scrollbar-width:none] [&>div::-webkit-scrollbar]:hidden', className)} {...props}>
        {children}
      </div>
      <div ref={barRef} aria-hidden tabIndex={-1} dir={size.dir} data-wide-table-bar
        className={cn(
          'sticky bottom-0 z-10 mx-px overflow-x-scroll overflow-y-hidden rounded-md bg-muted',
          '[&::-webkit-scrollbar]:h-3.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:border-[3px] [&::-webkit-scrollbar-thumb]:border-solid [&::-webkit-scrollbar-thumb]:border-muted [&::-webkit-scrollbar-thumb]:bg-muted-foreground/70',
          size.content <= size.view + 1 && 'hidden',
        )}>
        <div style={{ width: size.content, height: 1 }} />
      </div>
    </div>
  );
}

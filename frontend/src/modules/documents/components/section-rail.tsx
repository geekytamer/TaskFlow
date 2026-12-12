'use client';

import * as React from 'react';
import {
  Briefcase, Clock, FileSignature, Folder, Image as ImageIcon, Landmark, LayoutGrid, Lock, Palette, Plus, Receipt, Star, Users, type LucideIcon,
} from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { displayName } from '@/lib/display-name';
import { cn } from '@/lib/utils';
import type { LibrarySection } from '@/services/libraryService';

export const SECTION_ICONS: Record<string, LucideIcon> = {
  folder: Folder, palette: Palette, image: ImageIcon, receipt: Receipt, signature: FileSignature, landmark: Landmark, users: Users, briefcase: Briefcase, star: Star, lock: Lock,
};
export const sectionIcon = (name: string): LucideIcon => SECTION_ICONS[name] ?? Folder;

/** The library's sections: a side list, and on a phone a row that scrolls sideways. */
export function SectionRail({ sections, active, mine, onOpen, onMine, onAdd }: {
  sections: LibrarySection[];
  /** undefined: the whole library. */
  active: string | undefined;
  /** The person's own list, when that is what's open. */
  mine?: string;
  onOpen: (id: string | undefined) => void;
  onMine: (mine: 'starred' | 'recent') => void;
  onAdd?: () => void;
}) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const total = sections.reduce((n, s) => n + s.count, 0);
  // On a phone the row may start with the open section out of sight.
  const nav = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    if (nav.current && nav.current.scrollWidth > nav.current.clientWidth) nav.current.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [active, mine, sections.length]);
  const row = (key: string, isOpen: boolean, go: () => void, label: string, Icon: LucideIcon, count?: number, locked = false) => (
    <li key={key} className="shrink-0">
      <button
        type="button"
        onClick={go}
        aria-current={isOpen ? 'page' : undefined}
        className={cn(
          'flex min-h-11 w-full items-center gap-2 whitespace-nowrap rounded-md px-3 text-start text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-9',
          isOpen ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground',
        )}
      >
        <Icon className="h-4 w-4 shrink-0" aria-hidden />
        <bdi className="md:min-w-0 md:flex-1 md:truncate">{label}</bdi>
        {locked && <Lock className="h-3 w-3 shrink-0" aria-label={tr('Chosen people only', 'لأشخاص مختارين')} />}
        {count !== undefined && <span className="text-xs tabular-nums">{count}</span>}
      </button>
    </li>
  );
  return (
    <nav ref={nav} aria-label={tr('Library sections', 'أقسام المكتبة')} className="-mx-4 overflow-x-auto px-4 md:mx-0 md:w-52 md:shrink-0 md:overflow-visible md:px-0">
      <ul className="flex gap-1 pb-1 md:flex-col md:pb-0">
        {row('all', !active && !mine, () => onOpen(undefined), tr('All files', 'كل الملفات'), LayoutGrid, total)}
        {row('starred', mine === 'starred', () => onMine('starred'), tr('Starred', 'المفضلة'), Star)}
        {row('recent', mine === 'recent', () => onMine('recent'), tr('Recently opened', 'آخر ما فتحت'), Clock)}
        <li className="hidden md:my-1 md:block md:border-t" aria-hidden />
        {sections.map((s) => row(s.id, active === s.id, () => onOpen(s.id), displayName({ name: s.name, nameAr: s.nameAr, nameEn: s.name }, language), sectionIcon(s.icon), s.count + s.records, (s.isPrivate && !s.builtIn) || s.restricted))}
        {onAdd && (
          <li className="shrink-0">
            <button
              type="button"
              onClick={onAdd}
              className="flex min-h-11 w-full items-center gap-2 whitespace-nowrap rounded-md px-3 text-start text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-9"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden />
              {tr('New section', 'قسم جديد')}
            </button>
          </li>
        )}
      </ul>
    </nav>
  );
}

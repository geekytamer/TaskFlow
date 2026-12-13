'use client';

/** Files as pictures (any section; designs by default), and company papers as cards. */
import * as React from 'react';
import { format } from 'date-fns';
import { File, FileText, Image as ImageIcon, Landmark, Lock, Star, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import { CompanyLabel } from '@/modules/groups/components/company-cell';
import { fetchFile, type LibraryItem } from '@/services/libraryService';
import { PAPER_TYPES } from '../lib/papers';
import { isPicture } from '../lib/thumb';
import { REVIEWS, StateBadge, TERMS } from './library-badges';

/** Without a small picture, the file itself is loaded, but only a light one. */
const LIGHT = 3 * 1024 * 1024;

/** A file's picture, loaded once its card is near the screen. */
function Picture({ item }: { item: LibraryItem }) {
  const box = React.useRef<HTMLDivElement>(null);
  const [url, setUrl] = React.useState('');
  const path = item.hasThumb ? `/library-files/attachment/${item.id}/thumb`
    : item.kind === 'attachment' && item.hasContent && isPicture(item.mimeType) && (item.sizeBytes ?? Infinity) <= LIGHT ? `/record-attachments/${item.id}/content`
      // Opening a private file is written in its log: looking at the gallery is not opening it.
      : '';
  const allowed = path && (item.hasThumb || !item.isPrivate) ? path : '';
  React.useEffect(() => {
    if (!allowed || !box.current) return undefined;
    let made = '';
    let gone = false;
    const watch = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      watch.disconnect();
      fetchFile(allowed).then((blob) => {
        if (gone) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      }).catch(() => undefined);
    }, { rootMargin: '300px' });
    watch.observe(box.current);
    return () => { gone = true; watch.disconnect(); if (made) URL.revokeObjectURL(made); };
  }, [allowed]);
  const Icon: LucideIcon = isPicture(item.mimeType) ? ImageIcon : item.mimeType === 'application/pdf' ? FileText : File;
  const extension = /\.([a-z0-9]{1,5})$/i.exec(item.name)?.[1]?.toUpperCase();
  return (
    <div ref={box} className="flex aspect-[4/3] items-center justify-center overflow-hidden bg-muted">
      {url
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={url} alt="" className="h-full w-full object-contain" />
        : (
          <div className="flex flex-col items-center gap-1 text-muted-foreground">
            <Icon className="h-8 w-8" aria-hidden />
            {extension && <span className="text-xs font-medium" dir="ltr">{extension}</span>}
          </div>
        )}
    </div>
  );
}

export function StarButton({ item, onStar, className }: { item: LibraryItem; onStar: (item: LibraryItem) => void; className?: string }) {
  const { language } = useI18n();
  const label = item.starred ? (language === 'ar' ? 'إزالة من المفضلة' : 'Remove star') : (language === 'ar' ? 'أضف للمفضلة' : 'Star');
  return (
    <Button size="icon" variant="ghost" className={className} onClick={() => onStar(item)} aria-pressed={item.starred} aria-label={label} title={label}>
      <Star className={cn('h-4 w-4', item.starred && 'fill-primary text-primary')} aria-hidden />
    </Button>
  );
}

interface CardsProps {
  items: LibraryItem[];
  onOpen: (item: LibraryItem) => void;
  onStar: (item: LibraryItem) => void;
  /** The file's menu. */
  menu: (item: LibraryItem) => React.ReactNode;
}

export function DesignGallery({ items, onOpen, onStar, menu }: CardsProps) {
  return (
    <ul className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-4">
      {items.map((item) => (
        <li key={`${item.kind}-${item.id}`} className="flex flex-col overflow-hidden rounded-lg border bg-card">
          <button type="button" onClick={() => onOpen(item)} className="relative block w-full text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
            <Picture item={item} />
            <StateBadge of={REVIEWS} value={item.review?.status} className="absolute start-2 top-2" />
            <span className="flex items-center gap-1 px-3 pt-2 text-sm font-medium">
              <bdi className="truncate">{item.name}</bdi>
              {item.isPrivate && <Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />}
            </span>
          </button>
          <div className="flex flex-1 justify-between gap-1 pb-1 pe-1 ps-3 max-sm:flex-col sm:items-end">
            <div className="min-w-0 pb-1 max-sm:pe-2 text-xs text-muted-foreground">
              {item.campaign && <bdi className="block truncate">{[item.client?.name, item.campaign.name].filter(Boolean).join(' · ')}</bdi>}
              <span className="block truncate"><bdi>{item.uploadedByName}</bdi> <span dir="ltr">{format(item.createdAt, 'd MMM')}</span></span>
              {item.companyId && <CompanyLabel companyId={item.companyId} />}
            </div>
            <div className="flex shrink-0 justify-end"><StarButton item={item} onStar={onStar} className="h-8 w-8" />{menu(item)}</div>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function PaperCards({ items, onOpen, onStar, menu }: CardsProps) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((item) => {
        const type = PAPER_TYPES.find((t) => t.value === item.paperType);
        return (
          <li key={`${item.kind}-${item.id}`} className="flex flex-col rounded-lg border bg-card">
            <button type="button" onClick={() => onOpen(item)} className="flex flex-1 items-start gap-3 rounded-t-lg p-3 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Landmark className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 space-y-0.5">
                <span className="block text-sm font-medium">{type ? tr(type.en, type.ar) : <bdi className="block truncate">{item.name}</bdi>}</span>
                {type && <bdi className="block truncate text-xs text-muted-foreground">{item.paperNumber || item.name}</bdi>}
                {item.companyId && <CompanyLabel companyId={item.companyId} />}
              </span>
            </button>
            <div className="flex items-center justify-between gap-2 pb-1 pe-1 ps-3">
              <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <StateBadge of={TERMS} value={item.term} />
                {item.expiresOn && <bdi dir="ltr" className="tabular-nums">{item.expiresOn}</bdi>}
              </span>
              <span className="flex shrink-0"><StarButton item={item} onStar={onStar} className="h-8 w-8" />{menu(item)}</span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

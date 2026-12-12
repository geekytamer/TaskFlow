import type { LibraryFilters } from '@/services/libraryService';
import { PAPER_TYPES } from './papers';

/** The library's filters live in the address, so a view can be shared, reloaded and gone back to. */
const KEYS = { section: 'section', q: 'q', source: 'source', folder: 'folder', uploader: 'by', from: 'from', to: 'to',
  mine: 'mine', view: 'view', term: 'term', review: 'review', paperType: 'paper', party: 'party', client: 'client', campaign: 'campaign', kind: 'kind', pay: 'pay',
} as const;
export const FILTER_KEYS = Object.keys(KEYS) as Array<keyof typeof KEYS>;

const CHOICES = {
  mine: ['starred', 'recent'], view: ['files', 'agreements'], term: ['active', 'soon', 'expired', 'open'], review: ['draft', 'waiting', 'changes', 'approved'],
  paperType: PAPER_TYPES.map((t) => t.value as string), kind: ['invoice', 'bill'], pay: ['draft', 'unpaid', 'overdue', 'paid'],
} as const;

export function readFilters(params: { get(name: string): string | null }): LibraryFilters {
  const out: LibraryFilters = {};
  for (const key of FILTER_KEYS) {
    const value = params.get(KEYS[key]);
    if (value) out[key] = value;
  }
  // A date typed wrong in the address is dropped, not sent.
  for (const key of ['from', 'to'] as const) if (out[key] && !/^\d{4}-\d{2}-\d{2}$/.test(out[key]!)) delete out[key];
  // So is a value no list has: an old or mistyped link opens the section, not an error.
  for (const [key, known] of Object.entries(CHOICES) as Array<[keyof typeof CHOICES, readonly string[]]>) if (out[key] && !known.includes(out[key]!)) delete out[key];
  return out;
}

/** The address with these filters changed; everything else in it (the open tab) stays. */
export function writeFilters(current: string, change: LibraryFilters): string {
  const params = new URLSearchParams(current);
  for (const key of FILTER_KEYS) {
    if (!(key in change)) continue;
    if (change[key]) params.set(KEYS[key], change[key]!);
    else params.delete(KEYS[key]);
  }
  return params.toString();
}

/** Opening another section starts it clean: its folders and people are not the last one's. */
export const openSection = (section: string | undefined): LibraryFilters => ({
  ...Object.fromEntries(FILTER_KEYS.filter((k) => k !== 'q').map((k) => [k, undefined])), section,
});
/** The person's own list across every section. */
export const openMine = (mine: 'starred' | 'recent'): LibraryFilters => ({ ...openSection(undefined), mine });

/** Whether anything but the open list narrows what is shown. */
export const isFiltered = (f: LibraryFilters): boolean => FILTER_KEYS.some((k) => !['section', 'mine', 'view'].includes(k) && Boolean(f[k]));

import type { LibraryFilters } from '@/services/libraryService';

/** The library's filters live in the address, so a view can be shared, reloaded and gone back to. */
const KEYS = { section: 'section', q: 'q', source: 'source', folder: 'folder', uploader: 'by', from: 'from', to: 'to' } as const;
export const FILTER_KEYS = Object.keys(KEYS) as Array<keyof typeof KEYS>;

export function readFilters(params: { get(name: string): string | null }): LibraryFilters {
  const out: LibraryFilters = {};
  for (const key of FILTER_KEYS) {
    const value = params.get(KEYS[key]);
    if (value) out[key] = value;
  }
  // A date typed wrong in the address is dropped, not sent.
  for (const key of ['from', 'to'] as const) if (out[key] && !/^\d{4}-\d{2}-\d{2}$/.test(out[key]!)) delete out[key];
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
  section, source: undefined, folder: undefined, uploader: undefined, from: undefined, to: undefined,
});

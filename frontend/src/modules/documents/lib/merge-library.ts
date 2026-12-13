import type { LibraryPage, LibrarySection } from '@/services/libraryService';

/** As many as one company's library shows. */
const LIMIT = 500;

/** A section as people know it: built-in ones by id, a company's own by its name (two companies' "Quotations" are one shelf). */
export function sectionKey(s: Pick<LibrarySection, 'id' | 'name' | 'nameAr' | 'builtIn'>): string {
  if (s.builtIn) return s.id;
  const name = (s.nameAr || s.name).toLowerCase().replace(/[\u064b-\u065f\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();
  return `name:${name}`;
}

/** Each section once: the built-in ones are the same in every company; companies' own ones of the same name are one, under the first one's id. */
function mergeSections(pages: Array<{ companyId: string; page: LibraryPage }>): LibrarySection[] {
  const merged = new Map<string, LibrarySection>();
  for (const { companyId, page } of pages) {
    for (const s of page.sections) {
      const key = sectionKey(s);
      const known = merged.get(key);
      // Its name and people are changed where it is this very section, not a namesake.
      const configureIn = s.canConfigure && (!known || known.id === s.id) ? [companyId] : [];
      merged.set(key, known ? {
        ...known,
        count: known.count + s.count,
        records: known.records + s.records,
        restricted: known.restricted || s.restricted,
        canAdd: known.canAdd || s.canAdd,
        canConfigure: known.canConfigure || configureIn.length > 0,
        configureIn: [...(known.configureIn ?? []), ...configureIn],
      } : { ...s, configureIn });
    }
  }
  // Private last, as in one company.
  const rank = (s: LibrarySection) => (s.id === 'private' ? 2 : s.builtIn ? 0 : 1);
  return [...merged.values()].sort((a, b) => rank(a) - rank(b));
}

/** The id a company itself gives a section seen on the whole group: its own one of the same name. */
export function ownSectionId(sections: LibrarySection[], merged: Pick<LibrarySection, 'id' | 'name' | 'nameAr' | 'builtIn'> | undefined, id: string): string | undefined {
  if (sections.some((s) => s.id === id)) return id;
  if (!merged) return undefined;
  return sections.find((s) => sectionKey(s) === sectionKey(merged))?.id;
}

const byName = <T extends { id: string; name: string }>(rows: T[]): T[] =>
  [...new Map(rows.map((r) => [r.id, r])).values()].sort((a, b) => a.name.localeCompare(b.name));

/** Several companies' libraries as one: name matches first when searching, then newest. */
export function mergeLibrary(pages: Array<{ companyId: string; page: LibraryPage }>, query: string): LibraryPage {
  const q = query.trim().toLowerCase();
  const named = (i: LibraryPage['items'][number]) =>
    q !== '' && [i.name, i.recordLabel, i.folder, i.uploadedByName, i.contract?.party, i.client?.name].some((f) => f?.toLowerCase().includes(q));
  const items = pages.flatMap(({ companyId, page }) => page.items.map((i) => ({ ...i, companyId })));
  items.sort((a, b) => Number(named(b)) - Number(named(a)) || (b.openedAt ?? '').localeCompare(a.openedAt ?? '') || b.createdAt.getTime() - a.createdAt.getTime());
  const any = (key: keyof LibraryPage['library']) => pages.some((p) => p.page.library[key]);
  return {
    items: items.slice(0, LIMIT),
    truncated: items.length > LIMIT || pages.some((p) => p.page.truncated),
    total: pages.reduce((n, p) => n + p.page.total, 0),
    folders: [...new Set(pages.flatMap((p) => p.page.folders))].sort((a, b) => a.localeCompare(b)),
    folderCounts: pages.reduce<Record<string, number>>((all, p) => {
      for (const [f, n] of Object.entries(p.page.folderCounts ?? {})) all[f] = (all[f] ?? 0) + n;
      return all;
    }, {}),
    uploaders: byName(pages.flatMap((p) => p.page.uploaders)),
    sections: mergeSections(pages),
    parties: [...new Set(pages.flatMap((p) => p.page.parties))].sort((a, b) => a.localeCompare(b)),
    clients: byName(pages.flatMap((p) => p.page.clients)),
    campaigns: byName(pages.flatMap((p) => p.page.campaigns)),
    library: { hasOwner: any('hasOwner'), isOwner: any('isOwner'), canNameOwners: any('canNameOwners'), canAddSection: any('canAddSection') },
  };
}

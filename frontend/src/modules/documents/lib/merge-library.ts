import type { LibraryPage, LibrarySection } from '@/services/libraryService';

/** As many as one company's library shows. */
const LIMIT = 500;

/** Each section once: the built-in ones are the same in every company, the others belong to one. */
function mergeSections(pages: Array<{ companyId: string; page: LibraryPage }>): LibrarySection[] {
  const merged = new Map<string, LibrarySection>();
  for (const { companyId, page } of pages) {
    for (const s of page.sections) {
      const known = merged.get(s.id);
      const configureIn = s.canConfigure ? [companyId] : [];
      merged.set(s.id, known ? {
        ...known,
        count: known.count + s.count,
        records: known.records + s.records,
        restricted: known.restricted || s.restricted,
        canAdd: known.canAdd || s.canAdd,
        canConfigure: known.canConfigure || s.canConfigure,
        configureIn: [...(known.configureIn ?? []), ...configureIn],
      } : { ...s, configureIn });
    }
  }
  // Private last, as in one company.
  const rank = (s: LibrarySection) => (s.id === 'private' ? 2 : s.builtIn ? 0 : 1);
  return [...merged.values()].sort((a, b) => rank(a) - rank(b));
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

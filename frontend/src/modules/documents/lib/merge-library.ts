import type { LibraryPage } from '@/services/libraryService';

/** As many as one company's library shows. */
const LIMIT = 500;

/** Several companies' libraries as one: name matches first when searching, then newest. */
export function mergeLibrary(pages: Array<{ companyId: string; page: LibraryPage }>, query: string): LibraryPage {
  const q = query.trim().toLowerCase();
  const named = (i: LibraryPage['items'][number]) =>
    q !== '' && [i.name, i.recordLabel, i.folder, i.uploadedByName].some((f) => f?.toLowerCase().includes(q));
  const items = pages.flatMap(({ companyId, page }) => page.items.map((i) => ({ ...i, companyId })));
  items.sort((a, b) => Number(named(b)) - Number(named(a)) || b.createdAt.getTime() - a.createdAt.getTime());
  return {
    items: items.slice(0, LIMIT),
    truncated: items.length > LIMIT || pages.some((p) => p.page.truncated),
    folders: [...new Set(pages.flatMap((p) => p.page.folders))].sort((a, b) => a.localeCompare(b)),
  };
}

/** How a library section shows its files; each section remembers the last choice on this device. */
export type LibraryLayout = 'list' | 'pictures' | 'cards';

/** The choices a section offers: company papers also have their cards. */
export const layoutsFor = (section: string | undefined): LibraryLayout[] =>
  section === 'papers' ? ['cards', 'list', 'pictures'] : ['list', 'pictures'];

/** Before anyone chooses: designs as pictures, papers as cards, the rest as a list. */
export const defaultLayout = (section: string | undefined): LibraryLayout =>
  section === 'design' ? 'pictures' : section === 'papers' ? 'cards' : 'list';

const key = (section: string | undefined) => `library-layout:${section || 'all'}`;

/** A stored choice is kept only if the section still offers it. */
export const readLayout = (section: string | undefined, store: Pick<Storage, 'getItem'> | undefined): LibraryLayout => {
  let saved: string | null = null;
  try { saved = store?.getItem(key(section)) ?? null; } catch { saved = null; }
  return layoutsFor(section).includes(saved as LibraryLayout) ? (saved as LibraryLayout) : defaultLayout(section);
};

export const saveLayout = (section: string | undefined, layout: LibraryLayout, store: Pick<Storage, 'setItem'> | undefined): void => {
  try { store?.setItem(key(section), layout); } catch { /* private browsing: the choice lasts until reload */ }
};

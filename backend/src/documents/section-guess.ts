/**
 * Which library section a file looks like it belongs to (spec 2026-12-13):
 * from its name and folder (strong), the words inside it (weaker), and its kind
 * of file. Only a suggestion: people accept it, and private files are never placed.
 */

export interface GuessSection { id: string; name: string; nameAr?: string; isPrivate?: boolean }
export interface GuessInput { fileName: string; folder?: string; mimeType?: string; text?: string }
export interface Guess { sectionId: string; because: string }

/** Words of the built-in sections, Arabic and English. */
const WORDS: Readonly<Record<string, readonly string[]>> = {
  invoices: ['فاتورة', 'فواتير', 'فاتوره', 'إيصال', 'ايصال', 'سند قبض', 'سند صرف', 'كشف حساب', 'invoice', 'invoices', 'receipt', 'receipts', 'bill', 'bills', 'statement of account', 'tax invoice'],
  contracts: ['عقد', 'عقود', 'اتفاقية', 'اتفاقيه', 'مذكرة تفاهم', 'contract', 'contracts', 'agreement', 'agreements', 'mou', 'nda', 'memorandum of understanding'],
  papers: ['سجل تجاري', 'السجل التجاري', 'رخصة', 'ترخيص', 'شهادة', 'بطاقة ضريبية', 'غرفة التجارة', 'غرفة تجارة', 'عضوية', 'commercial registration', 'license', 'licenses', 'licence', 'certificate', 'certificates', 'tax card', 'vat registration', 'chamber of commerce'],
  design: ['تصميم', 'تصاميم', 'شعار', 'لوقو', 'بوستر', 'هوية بصرية', 'design', 'designs', 'logo', 'logos', 'poster', 'posters', 'banner', 'mockup', 'artwork', 'brand identity'],
};

const DESIGN_EXTS = new Set(['psd', 'ai', 'sketch', 'fig', 'xd', 'eps', 'indd', 'svg', 'cdr', 'afdesign']);
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'heic', 'tif', 'tiff', 'bmp']);

const HARAKAT = /[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g;
/** Lower case, Arabic letter variants folded, everything else a space: words compare whole. */
const fold = (s: string): string => ` ${s.toLowerCase().replace(HARAKAT, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
const has = (hay: string, word: string): boolean => {
  const w = fold(word).trim();
  if (!w) return false;
  // An Arabic word may carry the article or a joined letter in front ("والعقد", "بالفاتورة").
  return hay.includes(` ${w} `) || (/[؀-ۿ]/.test(w) && new RegExp(` (?:و|ف|ب|ل|ك)?(?:ال)?${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} `).test(hay));
};

const NAME_WEIGHT = 3;
const TEXT_WEIGHT = 1;
/** Text alone must say it twice (two different words, or one in name and text...). */
const ENOUGH = 2;
const TEXT_READ = 4000;

/** Folders as library paths: "A / B / C" (bulk-files.ts). */
export const FOLDER_SEP = ' / ';
const folderKey = (folder: string): string => fold(folder).trim();
/** The folder and every folder above it, deepest first: "A / B" → ["A / B", "A"]. */
export const folderChain = (folder: string): string[] => {
  const parts = folder.split('/').map((p) => p.trim()).filter(Boolean);
  return parts.map((_, i) => parts.slice(0, parts.length - i).join(FOLDER_SEP));
};

/** Where people keep the files of each folder (folded folder → section). */
export type FolderHabits = ReadonlyMap<string, string>;
/** Placed files a folder needs before it points the rest of its files somewhere. */
const HABIT_FILES = 2;
/** And how many of them must sit in that one section. */
const HABIT_SHARE = 0.75;

/**
 * Learning from how people already arranged the library: when most files of a
 * folder (or of the folders under it) were put in one section, the rest of that
 * folder's files point there too. Only files someone placed count — not the
 * default work files, and never private ones (pass those in already left out).
 */
export function learnFolders(placed: ReadonlyArray<{ folder?: string | null; sectionId?: string | null }>): Map<string, string> {
  const tally = new Map<string, Map<string, number>>();
  for (const f of placed) {
    if (!f.folder || !f.sectionId || f.sectionId === 'work' || f.sectionId === 'private') continue;
    for (const folder of folderChain(f.folder)) {
      const key = folderKey(folder);
      if (!key) continue;
      const counts = tally.get(key) ?? new Map<string, number>();
      counts.set(f.sectionId, (counts.get(f.sectionId) ?? 0) + 1);
      tally.set(key, counts);
    }
  }
  const habits = new Map<string, string>();
  for (const [key, counts] of tally) {
    const total = [...counts.values()].reduce((a, b) => a + b, 0);
    const [top, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (n >= HABIT_FILES && n / total >= HABIT_SHARE) habits.set(key, top);
  }
  return habits;
}

/** The section people keep this folder's files in, and which folder taught it: the nearest one. */
const habitOf = (folder: string | undefined, habits: FolderHabits | undefined): { sectionId: string; folder: string } | null => {
  if (!folder || !habits?.size) return null;
  for (const f of folderChain(folder)) {
    const sectionId = habits.get(folderKey(f));
    if (sectionId) return { sectionId, folder: f };
  }
  return null;
};

export function guessSection(file: GuessInput, sections: readonly GuessSection[], habits?: FolderHabits): Guess | null {
  const name = fold(`${file.folder ?? ''} ${file.fileName.replace(/\.[a-z0-9]+$/i, '')}`.replace(/[_\-.]+/g, ' '));
  const body = file.text ? fold(file.text.slice(0, TEXT_READ)) : '';
  const ext = file.fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
  const open = sections.filter((s) => !s.isPrivate && s.id !== 'private' && s.id !== 'work');

  const habit = habitOf(file.folder, habits);
  let best: { id: string; score: number; because: string } | null = null;
  for (const s of open) {
    // Spellings that fold the same count once.
    const words = [...new Map([...(WORDS[s.id] ?? []), ...(WORDS[s.id] ? [] : [s.name, s.nameAr ?? ''])]
      .filter(Boolean).map((w) => [fold(w), w] as const)).values()];
    let score = 0;
    let because = '';
    // What people did with this folder's other files beats one word in a name, not two.
    if (habit?.sectionId === s.id) { score += NAME_WEIGHT + 0.5; because = `learned: ${habit.folder}`; }
    for (const w of words) {
      if (has(name, w)) { score += NAME_WEIGHT; because ||= `name: ${w}`; } else if (body && has(body, w)) { score += TEXT_WEIGHT; because ||= `text: ${w}`; }
    }
    if (s.id === 'design' && DESIGN_EXTS.has(ext)) { score += NAME_WEIGHT; because ||= `file type: ${ext}`; }
    if (score > (best?.score ?? 0)) best = { id: s.id, score, because };
  }
  if (best && best.score >= ENOUGH) return { sectionId: best.id, because: best.because };
  // A picture with nothing else to say about it is most likely a design.
  if (IMAGE_EXTS.has(ext) && !body.trim() && open.some((s) => s.id === 'design')) return { sectionId: 'design', because: `file type: ${ext}` };
  return null;
}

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

export function guessSection(file: GuessInput, sections: readonly GuessSection[]): Guess | null {
  const name = fold(`${file.folder ?? ''} ${file.fileName.replace(/\.[a-z0-9]+$/i, '')}`.replace(/[_\-.]+/g, ' '));
  const body = file.text ? fold(file.text.slice(0, TEXT_READ)) : '';
  const ext = file.fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
  const open = sections.filter((s) => !s.isPrivate && s.id !== 'private' && s.id !== 'work');

  let best: { id: string; score: number; because: string } | null = null;
  for (const s of open) {
    // Spellings that fold the same count once.
    const words = [...new Map([...(WORDS[s.id] ?? []), ...(WORDS[s.id] ? [] : [s.name, s.nameAr ?? ''])]
      .filter(Boolean).map((w) => [fold(w), w] as const)).values()];
    let score = 0;
    let because = '';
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

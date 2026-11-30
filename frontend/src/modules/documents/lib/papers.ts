/** Company papers: one row per company, one column per paper (spec 2026-11-30, §6.1). */
export interface Paper {
  id: string; companyId: string; fileName: string; paperType: string;
  paperNumber?: string; issuedOn?: string; expiresOn?: string; hasContent?: boolean; createdAt: Date;
}

export const PAPER_TYPES = [
  { value: 'commercial_register', en: 'Commercial register', ar: 'السجل التجاري' },
  { value: 'tax_certificate', en: 'Tax certificate', ar: 'الشهادة الضريبية' },
  { value: 'chamber', en: 'Chamber of commerce', ar: 'غرفة التجارة' },
  { value: 'municipal_license', en: 'Municipal license', ar: 'الترخيص البلدي' },
  { value: 'bank_iban', en: 'Bank letter / IBAN', ar: 'شهادة البنك / IBAN' },
  { value: 'lease', en: 'Lease contract', ar: 'عقد الإيجار' },
  { value: 'other', en: 'Other', ar: 'أخرى' },
] as const;

/** When a paper took effect: its issue date; without one, when it was added, but never after it expired (an old copy uploaded today is still old). */
const since = (p: Paper) => {
  if (p.issuedOn) return p.issuedOn;
  const added = new Date(p.createdAt).toISOString().slice(0, 10);
  return p.expiresOn && p.expiresOn < added ? p.expiresOn : added;
};
const newestFirst = (a: Paper, b: Paper) => since(b).localeCompare(since(a))
  || (b.expiresOn ?? '').localeCompare(a.expiresOn ?? '') || +new Date(b.createdAt) - +new Date(a.createdAt);

export function cellsOf(papers: Paper[]): Map<string, Paper[]> {
  const cells = new Map<string, Paper[]>();
  for (const p of [...papers].sort(newestFirst)) {
    const key = `${p.companyId}:${p.paperType}`;
    cells.set(key, [...(cells.get(key) ?? []), p]);
  }
  return cells;
}

export function paperState(expiresOn: string | undefined, now: Date): 'ok' | 'soon' | 'expired' | 'none' {
  if (!expiresOn) return 'none';
  const [y, m, d] = expiresOn.split('-').map(Number);
  const days = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5);
  return days < 0 ? 'expired' : days <= 60 ? 'soon' : 'ok';
}

/** Arabic typed loosely: alef forms, taa marbuta, and "ال" at the start of a word. */
const loose = (s: string) => s.toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/(^|\s)ال/g, '$1');

export function matchesPaper(p: Paper, companyName: string, q: string): boolean {
  const type = PAPER_TYPES.find((t) => t.value === p.paperType);
  const text = loose([companyName, type?.en, type?.ar, p.fileName, p.paperNumber].filter(Boolean).join(' '));
  return loose(q).split(/\s+/).filter(Boolean).every((word) => text.includes(word));
}

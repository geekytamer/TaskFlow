/** Library folders as places to open (spec 2026-12-13): paths like "A / B", as bulk-files.ts makes them. */

export const SEP = ' / ';

/** The steps of a folder path: "A / B" → ["A", "A / B"]. */
export function folderSteps(path: string): Array<{ path: string; name: string }> {
  const parts = path.split('/').map((p) => p.trim()).filter(Boolean);
  return parts.map((name, i) => ({ name, path: parts.slice(0, i + 1).join(SEP) }));
}

/** The folders right inside `current` (the top ones when none is open), with how many files each holds. */
export function childFolders(folders: string[], counts: Record<string, number> | undefined, current?: string): Array<{ path: string; name: string; count: number }> {
  const base = current ? folderSteps(current).at(-1)?.path ?? '' : '';
  const depth = base ? folderSteps(base).length : 0;
  const out = new Map<string, { path: string; name: string; count: number }>();
  for (const f of folders) {
    const steps = folderSteps(f);
    if (steps.length <= depth || (base && steps[depth - 1].path !== base)) continue;
    const step = steps[depth];
    if (!out.has(step.path)) out.set(step.path, { ...step, count: counts?.[step.path] ?? 0 });
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Why the sorting points a file somewhere, in words: the server says "name: …", "text: …", "file type: …" or "learned: …". */
export function sortReason(because: string, tr: (en: string, ar: string) => string): string {
  const at = because.indexOf(': ');
  const kind = at < 0 ? '' : because.slice(0, at);
  const what = at < 0 ? because : because.slice(at + 2);
  switch (kind) {
    case 'name': return tr(`its name says “${what}”`, `اسمه فيه «${what}»`);
    case 'text': return tr(`it says “${what}” inside`, `مكتوب بداخله «${what}»`);
    case 'file type': return tr(`a .${what} file`, `ملف من نوع ${what}`);
    case 'learned': return tr(`you keep the files of “${what}” there`, `وضعتَ ملفات «${what}» في هذا القسم`);
    default: return because;
  }
}

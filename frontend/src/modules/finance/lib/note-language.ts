const ARABIC = /[\u0600-\u06FF]/;

/**
 * A note written in both languages, Arabic on one line and English on the other, shows only the reader's line.
 * Any other note is somebody's own words and shows as written.
 */
export function noteFor(note: string | undefined | null, language: string): string {
  const lines = (note ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length !== 2) return note ?? '';
  const arabic = lines.filter((l) => ARABIC.test(l));
  if (arabic.length !== 1) return note ?? '';
  return language === 'ar' ? arabic[0] : lines.find((l) => l !== arabic[0])!;
}

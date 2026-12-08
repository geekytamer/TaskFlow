/**
 * Where an invoice's lines come from, each source once. A campaign invoice has
 * the campaign behind every line, so listing one label per line repeated it
 * down the whole row. Shows the first `max`; the rest is a count.
 */
export function invoiceOrigins(labels: Array<string | undefined>, max = 2): { shown: string[]; hidden: string[] } {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of labels) {
    const label = (raw ?? '').trim();
    const key = label.toLowerCase();
    if (!label || seen.has(key)) continue;
    seen.add(key);
    unique.push(label);
  }
  return { shown: unique.slice(0, max), hidden: unique.slice(max) };
}

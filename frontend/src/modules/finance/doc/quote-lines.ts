/** Helpers for quotation lines (spec 2026-11-19 §4.5): sections are headings, optional lines are priced but not counted. */
type QuoteLine = { lineType?: 'section' | 'discount'; optional?: boolean; amount?: number; lineTotal?: number };

const value = (line: QuoteLine) => Number(line.amount ?? line.lineTotal ?? 0) || 0;

export const countedLines = <T extends QuoteLine>(lines: T[]): T[] => lines.filter((l) => l.lineType !== 'section' && !l.optional);

/** A quote of prices to choose from: every priced line is optional, so nothing is added up. Same rule as the server. */
export const isPriceList = (lines: QuoteLine[]): boolean => {
  const priced = lines.filter((l) => l.lineType !== 'section');
  return priced.length > 0 && priced.every((l) => l.optional);
};

/** Exactly one product with a total: what the one-commodity rows of a trade quotation describe. */
export const isOneLine = (lines: QuoteLine[]): boolean => {
  const priced = lines.filter((l) => l.lineType !== 'section' && l.lineType !== 'discount');
  return priced.length === 1 && !priced[0].optional;
};

export const optionalTotal = (lines: QuoteLine[]): number =>
  Number(lines.filter((l) => l.lineType !== 'section' && l.optional).reduce((sum, l) => sum + value(l), 0).toFixed(2));

/** Printed line numbers: sections and the total discount get none; items (optional ones included) count 1, 2, 3… */
export const itemNumbers = (lines: QuoteLine[]): (number | null)[] => {
  let n = 0;
  return lines.map((l) => (l.lineType === 'section' || l.lineType === 'discount' ? null : ++n));
};

/** The rows a document prints in its table: the discount on the total prints in the totals instead. */
export const tableLines = <T extends QuoteLine>(lines: T[]): T[] => lines.filter((l) => l.lineType !== 'discount');

/**
 * A campaign invoice line names who delivers it, so the client sees each
 * influencer instead of the same deliverable title over and over:
 * "Khalifa Al Balushi – Instagram – PK/502 - Changan RE Design".
 * The person is left out when the title already names them.
 */
export function campaignLineDescription(title: string, person?: string, platform?: string): string {
  const name = (person ?? '').trim();
  const plain = (title ?? '').trim();
  const named = name && !plain.toLowerCase().includes(name.toLowerCase()) ? name : '';
  return [named, (platform ?? '').trim(), plain].filter(Boolean).join(' – ');
}

export type DiscountType = 'amount' | 'percent';

/** A deliverable's discount as stored: a positive amount or percent, else none. */
export function deliverableDiscount(raw: unknown, rawType: unknown): { discount?: number; discountType?: DiscountType } {
  const value = Number(raw);
  if (!(value > 0)) return { discount: undefined, discountType: undefined };
  const discountType: DiscountType = rawType === 'percent' ? 'percent' : 'amount';
  return { discount: discountType === 'percent' ? Math.min(value, 100) : value, discountType };
}

/** What the client pays for a deliverable: its price less its own discount, never below zero. */
export function deliverableNet(price: number | undefined, discount?: number, discountType?: DiscountType): number {
  const gross = Number(price) || 0;
  const value = Number(discount) || 0;
  if (!(value > 0) || !(gross > 0)) return gross;
  const off = discountType === 'percent' ? gross * (Math.min(value, 100) / 100) : Math.min(value, gross);
  return Math.round((gross - off) * 1000) / 1000;
}

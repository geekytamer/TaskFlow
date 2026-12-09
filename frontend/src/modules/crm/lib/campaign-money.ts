/** What the client pays for a deliverable: its price less its own discount, never below zero (same rule as the server). */
export function deliverableNet(price: number | undefined, discount?: number, discountType?: 'amount' | 'percent'): number {
  const gross = Number(price) || 0;
  const value = Number(discount) || 0;
  if (!(value > 0) || !(gross > 0)) return gross;
  const off = discountType === 'percent' ? gross * (Math.min(value, 100) / 100) : Math.min(value, gross);
  return Math.round((gross - off) * 1000) / 1000;
}

type ProposalDeliverable = {
  status: string;
  price?: number;
  discount?: number;
  discountType?: 'amount' | 'percent';
  replacesName?: string;
};

/**
 * The client total a campaign proposal shows: each deliverable at its price
 * after its own discount, less the campaign's discount. Cancelled ones and
 * stand-ins without a price are not offered.
 */
export function proposalTotal(deliverables: ProposalDeliverable[], clientDiscount?: number): number {
  const sum = proposalDeliverables(deliverables).reduce((a, d) => a + deliverableNet(d.price, d.discount, d.discountType), 0);
  return Math.max(0, Math.round((sum - (Number(clientDiscount) || 0)) * 1000) / 1000);
}

export function proposalDeliverables<T extends ProposalDeliverable>(deliverables: T[]): T[] {
  return deliverables.filter((d) => d.status !== 'Cancelled' && !(d.replacesName && !((d.price ?? 0) > 0)));
}

/** "@handle" for an account: the influencer's handle on that platform, else one stored as the name. */
export function accountHandle(contact: { name?: string; influencerHandle?: string; influencerPlatform?: string; influencerAccounts?: Array<{ platform?: string; handle?: string }> } | undefined, platform?: string): string {
  if (!contact) return '';
  const want = (platform ?? '').toLowerCase();
  const onPlatform = contact.influencerAccounts?.find((a) => a.handle && (a.platform ?? '').toLowerCase() === want)?.handle;
  const main = (!want || (contact.influencerPlatform ?? '').toLowerCase() === want) ? contact.influencerHandle : undefined;
  const raw = (onPlatform || main || contact.influencerAccounts?.find((a) => a.handle)?.handle || contact.influencerHandle || (contact.name?.trim().startsWith('@') ? contact.name : '') || '').trim();
  if (!raw) return '';
  return raw.startsWith('@') ? raw : `@${raw.replace(/^https?:\/\/(www\.)?[^/]+\//, '').replace(/\/$/, '')}`;
}

import type { Invoice, InvoiceTemplate, Client } from '@/modules/finance/types';
import type { Company } from '@/modules/companies/types';
import type { DocExtras } from '@/modules/finance/doc/tokens';
import type { RichNode } from '@/modules/finance/doc/types';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:4006';

const toDate = (v: any) => (v ? new Date(v) : undefined);

export interface PublicInvoicePayload {
  invoice: Invoice;
  template?: InvoiceTemplate;
  company?: Company;
  client?: Client;
}

/** Origin used to build the public invoice URL encoded in the QR code. */
export function publicAppOrigin(): string {
  if (process.env.NEXT_PUBLIC_APP_URL) return process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, '');
  if (typeof window !== 'undefined') return window.location.origin;
  return '';
}

export function publicInvoiceUrl(invoiceId: string): string {
  return `${publicAppOrigin()}/invoice/${invoiceId}`;
}

export function publicDeliveryUrl(deliveryId: string): string {
  return `${publicAppOrigin()}/delivery/${deliveryId}`;
}

export function publicQuotationUrl(quotationId: string): string {
  return `${publicAppOrigin()}/quotation/${quotationId}`;
}

export function publicDocumentUrl(documentId: string): string {
  return `${publicAppOrigin()}/document/${documentId}`;
}

const PUBLIC_PATHS: Record<string, string> = {
  invoice: 'invoice',
  quotation: 'quotation',
  delivery: 'delivery',
  document: 'document',
};

/**
 * Finds which public page a scanned record id belongs to. Older printed QR
 * codes all point at /invoice/:id, so a page that cannot find its own kind
 * asks here before saying "not found". Returns a path, or null.
 */
export async function resolvePublicDocumentPath(id: string): Promise<string | null> {
  try {
    const res = await fetch(`${API_BASE}/public/resolve/${encodeURIComponent(id)}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    const segment = PUBLIC_PATHS[data?.kind];
    return segment ? `/${segment}/${encodeURIComponent(id)}` : null;
  } catch {
    return null;
  }
}

/**
 * Fetches a quotation and maps it into the invoice-shaped payload the shared
 * document engine renders: valid-until stands where an invoice's due date is.
 */
export async function getPublicQuotation(id: string): Promise<PublicInvoicePayload & { quoteNumber: string; validUntil: Date; status: string; language?: 'ar' | 'en'; extras: DocExtras; content: Record<string, RichNode | string>; fields: Record<string, string> }> {
  const res = await fetch(`${API_BASE}/public/quotations/${id}`, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(res.status === 404 ? 'Quotation not found.' : 'Could not load quotation.');
  }
  const data = await res.json();
  const q = data.quotation;
  const validUntil = toDate(q.validUntil) || new Date();
  const invoice = {
    id: q.id,
    invoiceNumber: q.quoteNumber,
    companyId: data.company?.id || '',
    clientId: data.client?.id || '',
    issueDate: toDate(q.issueDate) || new Date(),
    dueDate: validUntil,
    status: q.status,
    lineItems: (q.items || []).map((it: any) => ({
      itemType: 'Manual' as const,
      sku: it.sku,
      description: it.description,
      descriptionAr: it.descriptionAr,
      descriptionEn: it.descriptionEn,
      quantity: it.quantity,
      unitPrice: it.unitPrice,
      discount: it.discount,
      discountType: it.discountType,
      amount: it.lineTotal,
      lineType: it.lineType,
      optional: it.optional,
      details: it.details,
      unit: it.unit,
    })),
    total: q.totalAmount,
    taxRate: q.taxRate,
    currency: q.currency,
    notes: q.notes,
  } as unknown as Invoice;
  const template: InvoiceTemplate | undefined = data.template
    ? { ...data.template, createdAt: toDate(data.template.createdAt) || new Date(), updatedAt: toDate(data.template.updatedAt) || new Date() }
    : undefined;
  const language = q.language === 'ar' || q.language === 'en' ? q.language : undefined;
  // The quote's fill-in answers travel inside content.fields; the renderer wants them as field.<name>.
  const { fields: rawFields, ...content } = (q.content ?? {}) as Record<string, any>;
  const fields: Record<string, string> = {};
  if (rawFields && typeof rawFields === 'object' && !Array.isArray(rawFields)) {
    for (const [name, value] of Object.entries(rawFields)) if (typeof value === 'string') fields[`field.${name}`] = value;
  }
  return { invoice, template, company: data.company, client: data.client, quoteNumber: q.quoteNumber, validUntil, status: q.status, language, extras: q.extras ?? {}, content, fields };
}

/**
 * Fetches a delivery note and maps it into the invoice-shaped payload the
 * shared document engine renders. Delivery lines carry quantities only, so
 * unit price/amount are zero — delivery templates hide the money columns.
 */
export async function getPublicDelivery(id: string): Promise<PublicInvoicePayload & { deliveryNumber: string }> {
  const res = await fetch(`${API_BASE}/public/deliveries/${id}`, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(res.status === 404 ? 'Delivery not found.' : 'Could not load delivery.');
  }
  const data = await res.json();
  const d = data.delivery;
  const so = data.salesOrder;
  const notes = [
    d.notes,
    so ? `Sales order: ${so.orderNumber}` : '',
    d.carrier ? `Carrier: ${d.carrier}` : '',
    d.trackingNumber ? `Tracking: ${d.trackingNumber}` : '',
  ].filter(Boolean).join('  ·  ');
  const invoice = {
    id: d.id,
    invoiceNumber: d.deliveryNumber,
    companyId: d.companyId,
    clientId: data.client?.id || so?.clientId || '',
    issueDate: toDate(d.createdAt) || new Date(),
    dueDate: toDate(d.scheduledFor) || toDate(d.createdAt) || new Date(),
    status: d.status || 'Pending',
    lineItems: (d.items || []).map((it: any) => ({
      itemType: 'Manual' as const,
      sku: it.sku,
      description: it.description,
      descriptionAr: it.descriptionAr,
      descriptionEn: it.descriptionEn,
      quantity: it.quantity,
      unitPrice: 0,
      amount: 0,
    })),
    total: 0,
    notes,
  } as unknown as Invoice;
  const template: InvoiceTemplate | undefined = data.template
    ? { ...data.template, createdAt: toDate(data.template.createdAt) || new Date(), updatedAt: toDate(data.template.updatedAt) || new Date() }
    : undefined;
  return { invoice, template, company: data.company, client: data.client, deliveryNumber: d.deliveryNumber };
}

/** Fetches the public, read-only invoice payload (no authentication). */
export async function getPublicInvoice(id: string): Promise<PublicInvoicePayload> {
  const res = await fetch(`${API_BASE}/public/invoices/${id}`, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(res.status === 404 ? 'Invoice not found.' : 'Could not load invoice.');
  }
  const data = await res.json();
  const invoice: Invoice = {
    ...data.invoice,
    issueDate: toDate(data.invoice.issueDate) || new Date(),
    dueDate: toDate(data.invoice.dueDate) || new Date(),
    sentAt: toDate(data.invoice.sentAt),
    paidAt: toDate(data.invoice.paidAt),
  };
  const template: InvoiceTemplate | undefined = data.template
    ? { ...data.template, createdAt: toDate(data.template.createdAt) || new Date(), updatedAt: toDate(data.template.updatedAt) || new Date() }
    : undefined;
  return { invoice, template, company: data.company, client: data.client };
}

/** An influencer agreement as its share link shows it. */
export interface PublicAgreement {
  id: string;
  status: 'draft' | 'sent' | 'accepted' | 'declined';
  sentAt?: string;
  acceptedAt?: string;
  acceptedName?: string;
  declinedAt?: string;
  /** Signing asks for a WhatsApp code sent to this (masked) number. */
  needsCode?: boolean;
  codeTo?: string | null;
  /** The influencer's signature and the proof kept with it. */
  signature?: {
    image: string | null; verified: boolean; phone: string | null; ip: string | null;
    userAgent: string | null; hash: string; at: string;
  } | null;
  companyName: string;
  influencerName: string;
  handles: string[];
  campaignName: string;
  clientName?: string;
  startDate?: string;
  endDate?: string;
  items: Array<{ title: string; platform?: string; dueDate?: string; shootDate?: string }>;
  fee: number;
  currency: string;
  terms: string;
  termsEn: string;
  brand: { logoUrl: string | null; letterheadImageUrl: string | null; signatureUrl: string | null; stampUrl: string | null; accentColor: string | null };
}

const agreementCall = async (path: string, init?: RequestInit): Promise<PublicAgreement> => {
  const res = await fetch(`${API_BASE}/public/agreements/${path}`, { cache: 'no-store', ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.message || (res.status === 404 ? 'Agreement not found.' : 'Something went wrong.'));
  return data as PublicAgreement;
};

export const getPublicAgreement = (id: string) => agreementCall(encodeURIComponent(id));
export const acceptPublicAgreement = (id: string, input: { name: string; signature: string; code?: string; language?: string }) =>
  agreementCall(`${encodeURIComponent(id)}/accept`, { method: 'POST', body: JSON.stringify(input) });

/** Sends the signing code to the influencer's WhatsApp. */
export async function requestAgreementCode(id: string): Promise<{ sentTo: string; minutes: number }> {
  const res = await fetch(`${API_BASE}/public/agreements/${encodeURIComponent(id)}/code`, { method: 'POST', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: '{}' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.message || 'Could not send the code.');
  return data;
}
export const declinePublicAgreement = (id: string, reason?: string) =>
  agreementCall(`${encodeURIComponent(id)}/decline`, { method: 'POST', body: JSON.stringify({ reason }) });

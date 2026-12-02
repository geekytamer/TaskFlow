import { apiFetch } from '@/lib/api-client';
import type { Contact } from '@/services/contactService';
import type { InventoryItem } from '@/modules/operations/types';

/**
 * Linked copies across a group (wave 3): the same client, supplier, service
 * or product kept by several companies. Every call is checked per company on
 * the server.
 */
export type LinkKind = 'contact' | 'item';

/** Companies whose copy kept the old values: the editor may not edit there. */
export interface LinkedSkipped { companyId: string; companyName: string }

export const copyContactTo = (contactId: string, companyId: string) =>
  apiFetch<Contact>(`/contacts/${contactId}/copy-to`, { method: 'POST', body: JSON.stringify({ companyId }) });

export const copyItemTo = (itemId: string, companyId: string) =>
  apiFetch<InventoryItem>(`/inventory-items/${itemId}/copy-to`, { method: 'POST', body: JSON.stringify({ companyId }) });

export const linkRecords = (kind: LinkKind, ids: string[]) =>
  apiFetch<{ groupLinkId: string }>('/group-links', { method: 'POST', body: JSON.stringify({ kind, ids }) });

export const unlinkRecord = (kind: LinkKind, id: string) =>
  apiFetch<{ success: true }>(`/group-links/${kind}/${id}`, { method: 'DELETE' });

export interface LinkSuggestionRecord {
  id: string; companyId: string; companyName: string; name: string; nameAr?: string; nameEn?: string;
  taxNumber?: string; phone?: string; groupLinkId?: string | null; tracksInventory?: boolean;
}
export interface LinkSuggestion { key: string; records: LinkSuggestionRecord[] }

export const getLinkSuggestions = (companyId: string, kind: LinkKind) =>
  apiFetch<{ suggestions: LinkSuggestion[]; missing: string[] }>(`/companies/${companyId}/group-links/suggestions?kind=${kind}`);

import type { Express } from 'express';
import { HttpError } from '../http';
import { SHARED_CONTACT_FIELDS, SHARED_ITEM_FIELDS, isLinkKind, matchKeys, sharedPart, suggestMatches, type LinkKind } from '../groups/links';
import type { Contact, InventoryItem, UserRole } from '../types';
import { asRecord, requiredString } from '../validation';
import type { RouteContext } from './context';
import { type AuthedRequest, companyManagementRoles, handler } from './shared';

/**
 * Linked copies across a group (wave 3): the same client, supplier, service or
 * product kept by several companies. Every check is per company: reading the
 * source, creating in the target, editing each record that is linked.
 */
const MGMT = companyManagementRoles;
const AM: UserRole[] = ['Admin', 'Manager'];
const NAME_FIELDS: readonly string[] = ['name', 'nameAr', 'nameEn'];

export function registerGroupLinkRoutes(app: Express, ctx: RouteContext): void {
  const { store, authMiddleware, requireCompanyRoles, allowsKey, canSee, maskFor, withActor, accessibleCompanyIds } = ctx;

  /** A contact the person may see, or 404 (a hidden contact does not exist for them). */
  const visibleContact = (req: AuthedRequest, id: string, key: string) => {
    const contact = store.getContactById(id);
    if (!contact) throw new HttpError(404, 'Contact not found.');
    requireCompanyRoles(req, contact.companyId, MGMT, key);
    if (!canSee(req, 'contacts', contact.companyId, contact.id)) throw new HttpError(404, 'Contact not found.');
    return contact;
  };

  /** Services sit behind sales, stocked products behind inventory. */
  const itemKeys = (item: InventoryItem) => item.tracksInventory
    ? { view: 'inventory.view', create: 'inventory.create', edit: 'inventory.manage_items', createRoles: MGMT, editRoles: AM }
    : { view: 'sales.view', create: 'sales.create', edit: 'sales.edit', createRoles: MGMT, editRoles: MGMT };

  const itemOf = (id: string) => {
    const item = store.getInventoryItemById(id);
    if (!item) throw new HttpError(404, 'Item not found.');
    return item;
  };

  /** Edit permission on one linked record, in that record's own company. */
  const requireLinkEdit = (req: AuthedRequest, kind: LinkKind, id: string) => {
    if (kind === 'contact') { visibleContact(req, id, 'contacts.manage'); return; }
    const item = itemOf(id);
    const keys = itemKeys(item);
    requireCompanyRoles(req, item.companyId, keys.editRoles, keys.edit);
  };

  app.post('/contacts/:id/copy-to', authMiddleware, handler((req, res) => {
    const source = visibleContact(req, req.params.id, 'contacts.view_details');
    const companyId = requiredString(asRecord(req.body, 'body').companyId, 'companyId');
    requireCompanyRoles(req, companyId, MGMT, 'contacts.create');
    const copy = withActor(req, () => store.copyContactTo(source.id, companyId));
    res.status(201).json(maskFor(req, companyId, 'contact', copy));
  }));

  app.post('/inventory-items/:id/copy-to', authMiddleware, handler((req, res) => {
    const source = itemOf(req.params.id);
    const keys = itemKeys(source);
    requireCompanyRoles(req, source.companyId, MGMT, keys.view);
    const companyId = requiredString(asRecord(req.body, 'body').companyId, 'companyId');
    requireCompanyRoles(req, companyId, keys.createRoles, keys.create);
    const copy = withActor(req, () => store.copyItemTo(source.id, companyId));
    res.status(201).json(maskFor(req, companyId, 'item', copy));
  }));

  app.post('/group-links', authMiddleware, handler((req, res) => {
    const body = asRecord(req.body, 'body');
    if (!isLinkKind(body.kind)) throw new HttpError(400, 'kind must be contact or item.');
    const kind = body.kind;
    if (!Array.isArray(body.ids) || body.ids.length < 2 || body.ids.length > 20) throw new HttpError(400, 'Choose two to twenty records to link.');
    const ids = body.ids.map((id, i) => requiredString(id, `ids[${i}]`));
    for (const id of ids) requireLinkEdit(req, kind, id);
    res.json({ groupLinkId: withActor(req, () => store.linkRecords(kind, ids)) });
  }));

  app.delete('/group-links/:kind/:id', authMiddleware, handler((req, res) => {
    const { kind, id } = req.params;
    if (!isLinkKind(kind)) throw new HttpError(404, 'Not found.');
    requireLinkEdit(req, kind, id);
    withActor(req, () => store.unlinkRecord(kind, id));
    res.json({ success: true });
  }));

  /**
   * Records that look like the same thing in two or more companies of this
   * company's group, unlinked. Only companies the person may read are read;
   * the others are named in `missing`.
   */
  app.get('/companies/:companyId/group-links/suggestions', authMiddleware, handler((req, res) => {
    const { companyId } = req.params;
    const kind: LinkKind = req.query.kind === 'item' ? 'item' : 'contact';
    const readKeys = kind === 'contact' ? ['contacts.view_details'] : ['sales.view', 'inventory.view'];
    // Either key opens the page here (services or products); the gate names the one that fails.
    const reads = (id: string) => readKeys.some((key) => allowsKey(req, id, key, MGMT));
    requireCompanyRoles(req, companyId, MGMT, reads(companyId) ? readKeys.find((key) => allowsKey(req, companyId, key, MGMT)) : readKeys[0]);
    const reach = new Set(accessibleCompanyIds(req.user!));
    const treeIds = [companyId, ...store.sisterCompanyIds(companyId)].filter((id) => !store.isUmbrellaCompany(id));
    const readable: string[] = [];
    const missing: string[] = [];
    for (const id of treeIds) {
      if ((reach.has(id) || req.user?.isSuperAdmin) && reads(id)) readable.push(id);
      else missing.push(store.getCompanyById(id)?.name ?? id);
    }
    const names = new Map(readable.map((id) => [id, store.getCompanyById(id)?.name ?? id]));
    const records = readable.flatMap((id) => store.linkCandidates(kind, id))
      .filter((r) => kind !== 'contact' || canSee(req, 'contacts', r.companyId, r.id));
    const suggestions = suggestMatches(records, (r) => matchKeys(r))
      // Already one link: nothing to suggest.
      .filter((g) => !(g.records[0].groupLinkId && g.records.every((r) => r.groupLinkId === g.records[0].groupLinkId)))
      .map((g) => ({
        key: g.key,
        records: g.records.map((r) => ({
          id: r.id, companyId: r.companyId, companyName: names.get(r.companyId) ?? '', name: r.name, nameAr: r.nameAr, nameEn: r.nameEn,
          taxNumber: r.taxNumber, phone: r.phone, groupLinkId: r.groupLinkId, tracksInventory: r.tracksInventory,
        })),
      }));
    res.json({ suggestions, missing });
  }));
}

/**
 * After an edit of a linked record: the shared fields the edit touched go to
 * each linked copy whose company the editor may edit there. The others are
 * named, so the page can say which companies kept the old values.
 * `touched`: field names of the edit, in the record's own terms.
 */
export function followLinks(
  ctx: Pick<RouteContext, 'store' | 'allowsKey' | 'withActor' | 'accessibleCompanyIds'>,
  req: AuthedRequest,
  kind: LinkKind,
  record: Contact | InventoryItem,
  touched: string[],
): Array<{ companyId: string; companyName: string }> {
  const { store, allowsKey, withActor, accessibleCompanyIds } = ctx;
  const fields = kind === 'contact' ? SHARED_CONTACT_FIELDS : SHARED_ITEM_FIELDS;
  const values: Record<string, unknown> = {};
  for (const f of fields) {
    // A two-language name travels as a whole: any side touched sends all three.
    const asked = touched.includes(f) || (NAME_FIELDS.includes(f) && touched.some((t) => NAME_FIELDS.includes(t)));
    if (asked) values[f] = (record as unknown as Record<string, unknown>)[f] ?? null;
  }
  const shared = sharedPart(fields, values) as Record<string, unknown>;
  if (!Object.keys(shared).length) return [];
  const skipped: Array<{ companyId: string; companyName: string }> = [];
  const item = kind === 'item' ? (record as InventoryItem) : null;
  const key = kind === 'contact' ? 'contacts.manage' : item!.tracksInventory ? 'inventory.manage_items' : 'sales.edit';
  const roles = kind === 'item' && item!.tracksInventory ? AM : MGMT;
  for (const copy of store.linkedCopies(kind, record.id)) {
    const reach = accessibleCompanyIds(req.user!).includes(copy.companyId) || Boolean(req.user?.isSuperAdmin);
    if (!reach || !allowsKey(req, copy.companyId, key, roles)) {
      skipped.push({ companyId: copy.companyId, companyName: store.getCompanyById(copy.companyId)?.name ?? '' });
      continue;
    }
    withActor(req, () => store.applySharedToCopy(kind, copy.id, shared));
  }
  return skipped;
}

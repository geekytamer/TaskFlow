import type { DocumentLanguage, Quotation, QuotationStatus, SalesOrderLineItem } from '../types';
import { HttpError } from '../http';
import { asRecord, enumValue, optionalDateInput, optionalNumber, optionalString, requiredDateInput, requiredString } from '../validation';
import type { RouteContext } from './context';
import { type AuthedRequest, companyManagementRoles, handler } from './shared';
import type { Express } from 'express';
import { PdfUnavailableError, quotationPdf } from '../pdf/document-pdf';

/** Quotations. */

/** `ar` / `en` pick the language a quote prints in; null or "" clears it; absent leaves it. */
const parseDocumentLanguage = (value: unknown): DocumentLanguage | null | undefined => {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (value === 'ar' || value === 'en') return value;
  throw new HttpError(400, 'language must be "ar", "en" or empty.');
};

/** Line numbers (0-based) of optional lines the customer ticked. */
const parseIncludeOptional = (value: unknown): number[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((v) => !Number.isInteger(v) || v < 0)) throw new HttpError(400, 'includeOptional must be a list of line numbers.');
  return value as number[];
};

/** `{ "<line number>": quantity }`: how much of each price-list line the customer takes. */
const parseQuantities = (value: unknown): Record<number, number> => {
  if (value === undefined) return {};
  const out: Record<number, number> = {};
  for (const [key, raw] of Object.entries(asRecord(value, 'quantities'))) {
    const quantity = typeof raw === 'number' ? raw : NaN;
    if (!/^\d{1,3}$/.test(key) || !Number.isFinite(quantity) || quantity < 0.0001 || quantity > 1e9) throw new HttpError(400, 'quantities must give each line number a quantity above zero.');
    out[Number(key)] = quantity;
  }
  return out;
};

/** Quotation lines: a section row needs only a description; other rows parse as sales lines. */
const parseQuotationItems = (value: unknown, parseSalesOrderItems: (v: unknown) => SalesOrderLineItem[]): SalesOrderLineItem[] => {
  if (!Array.isArray(value) || value.length === 0) throw new HttpError(400, 'items must contain at least one line item.');
  if (value.length > 300) throw new HttpError(400, 'A quotation can have at most 300 lines.');
  return value.map((row, index) => {
    const record = asRecord(row, `items[${index}]`);
    if (record.lineType === 'section') {
      return { lineType: 'section', description: requiredString(record.description, `items[${index}].description`), quantity: 0, unitPrice: 0, lineTotal: 0,
        descriptionAr: optionalString(record.descriptionAr), descriptionEn: optionalString(record.descriptionEn) } as SalesOrderLineItem;
    }
    const [line] = parseSalesOrderItems([record]);
    return {
      ...line,
      optional: record.optional === true ? true : undefined,
      details: optionalString(record.details),
      unit: optionalString(record.unit),
    };
  });
};

const SLOT_KEY = /^[a-z][a-zA-Z0-9]{0,39}$/;
/** `{ slot: rich-text JSON | string | null }`; null removes the slot's own text. */
const FIELD_NAME = /^[a-z][a-z0-9_]{0,39}$/;
/** Fill-in answers for {{field.<name>}}: a flat { name: text } object; null removes them all. */
const parseFillIns = (value: unknown): Record<string, string> | null => {
  if (value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'content.fields must be an object of names and text.');
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > 50) throw new HttpError(400, 'content.fields can hold at most 50 entries.');
  const out: Record<string, string> = {};
  for (const [name, text] of entries) {
    if (!FIELD_NAME.test(name)) throw new HttpError(400, `content.fields.${name} is not a valid field name.`);
    if (typeof text !== 'string' || text.length > 2000) throw new HttpError(400, `content.fields.${name} must be text of at most 2000 characters.`);
    out[name] = text;
  }
  return out;
};

const parseDocContent = (value: unknown): Record<string, unknown | null> | undefined => {
  if (value === undefined) return undefined;
  const record = asRecord(value, 'content');
  const out: Record<string, unknown | null> = {};
  for (const [slot, body] of Object.entries(record)) {
    if (slot === 'fields') {
      out.fields = parseFillIns(body);
      continue;
    }
    if (!SLOT_KEY.test(slot)) throw new HttpError(400, `content.${slot} is not a valid slot name.`);
    if (body !== null && typeof body !== 'string' && (typeof body !== 'object' || Array.isArray(body) || typeof (body as any).type !== 'string')) {
      throw new HttpError(400, `content.${slot} must be text or a rich-text document.`);
    }
    if (body !== null && JSON.stringify(body).length > 60000) throw new HttpError(400, `content.${slot} is too long.`);
    out[slot] = body;
  }
  return out;
};

export function registerQuotationRoutes(app: Express, ctx: RouteContext): void {
  const { store, authMiddleware, requireCompanyRoles, withActor, ensureClientBelongsToCompany, parseSalesOrderItems, ensureSalesItemsBelongToCompany, allowsKey, accessibleCompanyIds } = ctx;

  const quotationStatuses: QuotationStatus[] = ['Draft', 'Sent', 'Accepted', 'Declined', 'Expired'];

  const ensureOwner = (ownerUserId: string | null | undefined, companyId: string) => {
    if (!ownerUserId) return;
    const user = store.getUserById(ownerUserId);
    if (!user || !((user.companyIds ?? []).includes(companyId) || store.platformReach(ownerUserId).includes(companyId))) throw new HttpError(400, 'The salesperson must be a member of this company.');
  };
  const withContent = (quote: Quotation) => ({ ...quote, content: store.getDocumentContent('quote', quote.id) });

  const loadQuotation = (req: AuthedRequest) => {
    const quote = store.getQuotationById(req.params.id);
    if (!quote) throw new HttpError(404, 'Quotation not found.');
    requireCompanyRoles(req, quote.companyId, companyManagementRoles);
    return quote;
  };

  const ensureQuoteTemplate = (templateId: string | undefined, companyId: string) => {
    if (!templateId) return;
    const template = store.getInvoiceTemplateById(templateId);
    if (!template || template.companyId !== companyId || template.docType !== 'quote') {
      throw new HttpError(400, 'Choose a quotation template from this company.');
    }
  };

  const asBadRequest = <T>(fn: () => T): T => {
    try {
      return fn();
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, error instanceof Error ? error.message : 'Invalid quotation.');
    }
  };

  app.get(
    '/companies/:companyId/quotations',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      const opportunityId = typeof req.query.opportunityId === 'string' ? req.query.opportunityId : undefined;
      res.json(store.listQuotations(req.params.companyId, { opportunityId }));
    }),
  );

  app.post(
    '/companies/:companyId/quotations',
    authMiddleware,
    handler((req, res) => {
      const companyId = req.params.companyId;
      requireCompanyRoles(req, companyId, companyManagementRoles);
      const body = asRecord(req.body, 'body');
      const opportunityId = optionalString(body.opportunityId);
      let contactId = optionalString(body.contactId);
      let clientId = optionalString(body.clientId);
      if (opportunityId) {
        const opportunity = store.getOpportunityById(opportunityId);
        if (!opportunity || opportunity.companyId !== companyId) throw new HttpError(400, 'Opportunity does not belong to this company.');
        contactId = contactId ?? opportunity.contactId;
      }
      if (contactId) {
        const contact = store.getContactById(contactId);
        if (!contact || !store.sameContactBook(contact.companyId, companyId)) throw new HttpError(400, 'Contact does not belong to this company.');
        clientId = clientId ?? store.getClientById(contactId)?.id ?? contactId;
      }
      if (!clientId) throw new HttpError(400, 'Choose the client this quotation is for.');
      ensureClientBelongsToCompany(clientId, companyId);
      if (!store.getClientById(clientId)) throw new HttpError(400, 'Client not found.');
      const items = parseQuotationItems(body.items, parseSalesOrderItems);
      ensureSalesItemsBelongToCompany(items, companyId);
      const content = parseDocContent(body.content);
      const ownerUserId = optionalString(body.ownerUserId);
      ensureOwner(ownerUserId, companyId);
      const templateId = optionalString(body.templateId);
      ensureQuoteTemplate(templateId, companyId);
      const issueDate = optionalDateInput(body.issueDate) || new Date().toISOString();
      const validUntil = optionalDateInput(body.validUntil)
        || new Date(new Date(issueDate).getTime() + 1000 * 60 * 60 * 24 * 30).toISOString();
      const quote = asBadRequest(() => withActor(req, () => {
        const created = store.createQuotation({
          companyId,
          clientId: clientId!,
          contactId,
          opportunityId,
          issueDate,
          validUntil,
          items,
          taxRate: optionalNumber(body.taxRate),
          currency: optionalString(body.currency),
          exchangeRate: optionalNumber(body.exchangeRate),
          notes: optionalString(body.notes),
          templateId,
          language: parseDocumentLanguage(body.language),
          ownerUserId,
        });
        if (content) store.setDocumentContent(companyId, 'quote', created.id, content);
        return created;
      }));
      res.status(201).json(withContent(quote));
    }),
  );

  app.get(
    '/quotations/:id',
    authMiddleware,
    handler((req, res) => {
      res.json(withContent(loadQuotation(req)));
    }),
  );

  /**
   * The quote as a PDF file: the headless browser prints the same public page a
   * customer opens from the share link, so the file matches print exactly. The
   * quote's own language wins; `?lang` is used only for a quote without one.
   */
  app.get(
    '/quotations/:id/pdf',
    authMiddleware,
    handler(async (req, res) => {
      const quote = loadQuotation(req);
      let file: { pdf: Buffer; fileName: string };
      try {
        file = await quotationPdf(store, quote, req.query.lang);
      } catch (error) {
        if (error instanceof PdfUnavailableError) throw new HttpError(503, error.message);
        throw error;
      }
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
      res.setHeader('Content-Length', file.pdf.length);
      res.end(file.pdf);
    }),
  );

  app.put(
    '/quotations/:id',
    authMiddleware,
    handler((req, res) => {
      const existing = loadQuotation(req);
      const body = asRecord(req.body, 'body');
      const clientId = body.clientId !== undefined ? requiredString(body.clientId, 'clientId') : undefined;
      if (clientId) {
        ensureClientBelongsToCompany(clientId, existing.companyId);
        if (!store.getClientById(clientId)) throw new HttpError(400, 'Client not found.');
      }
      const items = body.items !== undefined ? parseQuotationItems(body.items, parseSalesOrderItems) : undefined;
      if (items) ensureSalesItemsBelongToCompany(items, existing.companyId);
      const contactId = body.contactId !== undefined ? optionalString(body.contactId) ?? null : undefined;
      if (contactId) {
        const contact = store.getContactById(contactId);
        if (!contact || !store.sameContactBook(contact.companyId, existing.companyId)) throw new HttpError(400, 'Contact does not belong to this company.');
      }
      const templateId = body.templateId !== undefined ? optionalString(body.templateId) ?? null : undefined;
      ensureQuoteTemplate(templateId ?? undefined, existing.companyId);
      const content = parseDocContent(body.content);
      const ownerUserId = body.ownerUserId !== undefined ? optionalString(body.ownerUserId) ?? null : undefined;
      if (ownerUserId !== undefined && (ownerUserId ?? undefined) !== (existing.ownerUserId ?? undefined)) ensureOwner(ownerUserId, existing.companyId);
      // Text is part of the offer, like the lines: it freezes when the quote does.
      if (content && (existing.salesOrderId || existing.invoiceId || existing.status === 'Accepted' || existing.status === 'Declined')) {
        throw new HttpError(400, 'An accepted, declined or converted quotation cannot change its text. Reopen it as a draft first.');
      }
      const updated = asBadRequest(() => withActor(req, () => {
        const result = store.updateQuotation(existing.id, {
          clientId,
          contactId,
          issueDate: body.issueDate !== undefined ? requiredDateInput(body.issueDate, 'issueDate') : undefined,
          validUntil: body.validUntil !== undefined ? requiredDateInput(body.validUntil, 'validUntil') : undefined,
          items,
          taxRate: optionalNumber(body.taxRate),
          currency: optionalString(body.currency),
          exchangeRate: optionalNumber(body.exchangeRate),
          notes: body.notes !== undefined ? optionalString(body.notes) ?? null : undefined,
          templateId,
          language: parseDocumentLanguage(body.language),
          ownerUserId,
        });
        if (result && content) store.setDocumentContent(existing.companyId, 'quote', existing.id, content);
        return result;
      }));
      if (!updated) throw new HttpError(404, 'Quotation not found.');
      res.json(withContent(updated));
    }),
  );

  app.patch(
    '/quotations/:id/status',
    authMiddleware,
    handler((req, res) => {
      const existing = loadQuotation(req);
      const status = enumValue(asRecord(req.body, 'body').status, 'status', quotationStatuses);
      const updated = asBadRequest(() => withActor(req, () => store.setQuotationStatus(existing.id, status)));
      if (!updated) throw new HttpError(404, 'Quotation not found.');
      res.json(updated);
    }),
  );

  app.post(
    '/quotations/:id/sales-order',
    authMiddleware,
    handler((req, res) => {
      const quote = loadQuotation(req);
      ctx.store.requireApproved('quotation', quote.id, 'turned into a sales order');
      if (quote.salesOrderId) {
        const existing = store.getSalesOrderById(quote.salesOrderId);
        if (existing) {
          res.json(existing);
          return;
        }
      }
      if (quote.invoiceId) throw new HttpError(409, 'This quotation was already invoiced directly.');
      if (quote.status !== 'Accepted') throw new HttpError(400, 'Only an accepted quotation becomes a sales order.');
      // A sales order is kept in the company's own currency; a dollar price must not become the same number of rials.
      if (quote.currency !== store.getCompanyFinanceSettings(quote.companyId).currencyCode) {
        throw new HttpError(400, `This quotation is in ${quote.currency}. Invoice it directly: sales orders are kept in the company currency.`);
      }
      // Items archived since the quote was written cannot be sold again until restored.
      const body = asRecord(req.body ?? {}, 'body');
      const sale = asBadRequest(() => store.quoteSaleLines(quote, parseIncludeOptional(body.includeOptional), parseQuantities(body.quantities)));
      ensureSalesItemsBelongToCompany(sale.items, quote.companyId);
      const expectedDate = optionalDateInput(body.expectedDate);
      const order = asBadRequest(() => withActor(req, () => {
        const created = store.createSalesOrder({
          companyId: quote.companyId,
          clientId: quote.clientId,
          contactId: quote.contactId,
          orderDate: new Date(optionalDateInput(body.orderDate) || new Date().toISOString()),
          expectedDate: expectedDate ? new Date(expectedDate) : undefined,
          status: 'Confirmed',
          items: sale.items,
          notes: optionalString(body.notes) || `Created from quotation ${quote.quoteNumber}.`,
        });
        store.linkQuotation(quote.id, { salesOrderId: created.id });
        return created;
      }));
      res.status(201).json(order);
    }),
  );

  app.post(
    '/quotations/:id/invoice',
    authMiddleware,
    handler((req, res) => {
      const quote = loadQuotation(req);
      ctx.store.requireApproved('quotation', quote.id, 'invoiced');
      if (quote.invoiceId) {
        const existing = store.getInvoiceById(quote.invoiceId);
        if (existing) {
          res.json(existing);
          return;
        }
      }
      if (quote.salesOrderId) throw new HttpError(409, 'This quotation became a sales order. Invoice the sales order instead.');
      if (quote.status !== 'Accepted') throw new HttpError(400, 'Only an accepted quotation can be invoiced.');
      const body = asRecord(req.body ?? {}, 'body');
      const sale = asBadRequest(() => store.quoteSaleLines(quote, parseIncludeOptional(body.includeOptional), parseQuantities(body.quantities)));
      const templateId = optionalString(body.templateId);
      if (templateId) {
        const template = store.getInvoiceTemplateById(templateId);
        if (!template || template.companyId !== quote.companyId || (template.docType ?? 'invoice') !== 'invoice') {
          throw new HttpError(400, 'Invoice template does not belong to this company or document type.');
        }
      }
      const issueDate = optionalDateInput(body.issueDate) || new Date().toISOString();
      const dueDate = optionalDateInput(body.dueDate) || new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString();
      const invoice = asBadRequest(() => withActor(req, () => {
        const created = store.createInvoice({
          companyId: quote.companyId,
          clientId: quote.clientId,
          contactId: quote.contactId,
          templateId,
          issueDate: new Date(issueDate),
          dueDate: new Date(dueDate),
          lineItems: sale.items.map((item) => ({
            itemType: 'Manual',
            sku: item.sku,
            description: item.description,
            descriptionAr: item.descriptionAr,
            descriptionEn: item.descriptionEn,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            discount: item.discount,
            discountType: item.discountType,
            amount: item.lineTotal,
          })),
          total: sale.totals.totalAmount,
          status: 'Draft',
          notes: optionalString(body.notes) || `Created from quotation ${quote.quoteNumber}.`,
          currency: quote.currency,
          exchangeRate: quote.exchangeRate,
          taxRate: quote.taxRate,
        });
        store.linkQuotation(quote.id, { invoiceId: created.id });
        return created;
      }));
      res.status(201).json(invoice);
    }),
  );

  app.post(
    '/quotations/:id/copy',
    authMiddleware,
    handler((req, res) => {
      const quote = loadQuotation(req);
      const body = req.body && typeof req.body === 'object' ? asRecord(req.body, 'body') : {};
      const companyId = optionalString(body.companyId);
      if (companyId && companyId !== quote.companyId) {
        // Another company of the group (wave 3): create there, with that company's own client and items.
        requireCompanyRoles(req, companyId, companyManagementRoles, 'sales.create');
        const reach = accessibleCompanyIds(req.user!).includes(companyId) || Boolean(req.user?.isSuperAdmin);
        const result = withActor(req, () => store.copyQuotationTo(quote.id, companyId, {
          mayCopyContact: reach && allowsKey(req, companyId, 'contacts.create', companyManagementRoles),
          mayCopyItem: (item) => reach && allowsKey(req, companyId, item.tracksInventory ? 'inventory.create' : 'sales.create', companyManagementRoles),
          exchangeRate: optionalNumber(body.exchangeRate),
        }));
        res.status(201).json({ ...withContent(result.quote), linesKeptAsText: result.linesKeptAsText });
        return;
      }
      ensureSalesItemsBelongToCompany(quote.items.filter((i) => i.lineType !== 'section'), quote.companyId);
      const copy = asBadRequest(() => withActor(req, () => store.copyQuotation(quote.id)));
      res.status(201).json(withContent(copy));
    }),
  );

  app.delete(
    '/quotations/:id',
    authMiddleware,
    handler((req, res) => {
      const quote = loadQuotation(req);
      try {
        withActor(req, () => store.deleteQuotation(quote.id));
      } catch (error) {
        throw new HttpError(409, error instanceof Error ? error.message : 'Could not delete quotation.');
      }
      res.status(204).end();
    }),
  );
}

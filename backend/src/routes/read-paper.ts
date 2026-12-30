import rateLimit from 'express-rate-limit';
import type { Express } from 'express';
import { claudeAsk, claudeConfigFromEnv, type ClaudeAsk } from '../assistant/claude';
import { ModelUnavailableError } from '../assistant/model';
import { assistantAllowed } from '../assistant/settings';
import { checkPaper, type PaperContext } from '../finance/paper-checks';
import { readPaper } from '../finance/read-paper';
import { HttpError } from '../http';
import { asRecord, requiredString } from '../validation';
import type { UserRole } from '../types';
import type { RouteContext } from './context';
import { companyManagementRoles, handler, type AuthedRequest } from './shared';

/**
 * Reading a supplier bill or receipt into the new bill and new expense windows
 * (spec 2026-12-13-read-bills-design). Saves nothing: the person checks the
 * values and saves through the usual routes.
 */
export interface ReadPaperOptions {
  /** Tests hand in a scripted model; otherwise AI_CLAUDE_API_KEY decides. */
  ask?: ClaudeAsk;
}

const day = (d: Date) => d.toISOString().slice(0, 10);
/** Today where the companies are: a bill dated today is not in the future at 1 am. */
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Muscat' }).format(new Date());

export function registerReadPaperRoutes(app: Express, ctx: RouteContext, options: ReadPaperOptions = {}): void {
  const { store, authMiddleware, requireCompanyRoles, allowsKey, accessibleCompanyIds } = ctx;
  const config = options.ask ? null : claudeConfigFromEnv();
  const ask = options.ask ?? (config ? claudeAsk(config, store, (m) => console.warn(m)) : null);

  const perPerson = rateLimit({
    windowMs: 60 * 60_000, limit: 30, standardHeaders: true, legacyHeaders: false, validate: false,
    keyGenerator: (req) => (req as AuthedRequest).user!.id,
    message: { message: 'You have read 30 papers in the last hour. Type this one in, or try again later.', code: 'PAPER_RATE' },
  });

  const contextOf = (req: AuthedRequest, companyId: string): PaperContext => {
    const settings = store.getCompanyFinanceSettings(companyId);
    const sees = (key: string) => allowsKey(req, companyId, key, companyManagementRoles);
    const mine = new Set([...accessibleCompanyIds(req.user!), companyId]);
    return {
      today: today(),
      currency: settings.currencyCode,
      lockedThrough: settings.lockedThroughDate ? day(settings.lockedThroughDate) : undefined,
      companyId,
      companies: store.listCompanies().filter((c) => mine.has(c.id)).map(({ id, name, legalName, taxNumber }) => ({ id, name, legalName, taxNumber })),
      suppliers: sees('contacts.view_details')
        ? store.listSuppliers(companyId).filter((s) => s.isActive).map((s) => ({ id: s.id, name: s.name, taxNumber: s.contactId ? store.getContactById(s.contactId)?.taxNumber : undefined }))
        : [],
      records: [
        ...(sees('vendor-bills.view') ? store.listVendorBills(companyId).map((b) => ({ type: 'vendor_bill' as const, id: b.id, label: b.billNumber, supplierId: b.supplierId, vendor: b.vendorName, reference: b.referenceInvoiceNumber, date: day(b.issueDate), amount: b.amount })) : []),
        ...(sees('finance.view') ? store.listExpenses(companyId).map((e) => ({ type: 'expense' as const, id: e.id, label: e.category, vendor: e.vendor, reference: e.reference, date: day(e.expenseDate), amount: e.amount })) : []),
      ],
    };
  };

  for (const path of ['/companies/:companyId/finance/vendor-bills/read-paper', '/companies/:companyId/expenses/read-paper']) {
    app.post(path, authMiddleware, perPerson, handler(async (req, res) => {
      const { companyId } = req.params;
      requireCompanyRoles(req, companyId, companyManagementRoles);
      const role = (req.user as { companyRoles?: Array<{ companyId: string; role: UserRole }> }).companyRoles?.find((r) => r.companyId === companyId)?.role ?? req.user!.role;
      if (!assistantAllowed(() => store.getAssistantSettingsRaw(companyId), role, Boolean(req.user!.isSuperAdmin))) {
        throw new HttpError(403, 'The assistant is turned off for you in this company.', { code: 'ASSISTANT_OFF' });
      }
      if (!ask) throw new HttpError(503, 'Reading papers is not set up on this server.', { code: 'PAPER_OFF' });
      const content = requiredString(asRecord(req.body, 'body').contentBase64, 'contentBase64', { min: 1 });
      const file = Buffer.from(content.slice(content.indexOf(',') + 1), 'base64');
      let raw;
      try {
        raw = await readPaper(ask, file);
      } catch (err) {
        if (err instanceof ModelUnavailableError) throw new HttpError(503, 'Papers cannot be read right now. Type it in; the file is still attached.', { code: 'PAPER_UNAVAILABLE' });
        throw err;
      }
      res.json(checkPaper(raw, contextOf(req, companyId)));
    }));
  }
}

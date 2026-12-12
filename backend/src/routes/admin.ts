import { parseBranding } from '../branding';
import { isSwitchableModule } from '../permissions/company-modules';
import { type NumberingEntityType } from '../types';
import { HttpError } from '../http';
import { asRecord, enumValue, optionalNumber, optionalString, requiredDateInput, requiredNumber, requiredString } from '../validation';
import type { RouteContext } from './context';
import { handler, type AuthedRequest } from './shared';
import type { Express } from 'express';


/**
 * Every numbered document the settings page lists. Keyed by the type so a new
 * NumberingEntityType fails to compile until it is added here; the old hand list
 * missed quotations, delivery notes and purchase requisitions, so saving those
 * rows answered 400.
 */
const numberingEntityTypeSet: Record<NumberingEntityType, true> = {
  client: true,
  supplier: true,
  inventory_item: true,
  purchase_order: true,
  purchase_requisition: true,
  sales_order: true,
  sales_invoice: true,
  vendor_invoice: true,
  delivery: true,
  quotation: true,
};
const numberingEntityTypes = Object.keys(numberingEntityTypeSet) as NumberingEntityType[];

/** Admin panel, companies and company-wide settings. */
export interface AdminRouteDeps {
  /** People on a group scope follow a company moving in or out of the group. */
  followTreeMove: (req: AuthedRequest, groupIds: string[]) => Promise<Array<{ userId: string; message: string }>>;
  topOf: (companyId: string) => string;
}

export function registerAdminRoutes(app: Express, ctx: RouteContext, deps: AdminRouteDeps): void {
  const { store, authMiddleware, requireCompanyAccess, requireCompanyRoles, requireSuperAdmin, uploadedImage } = ctx;

  app.get('/admin/overview', authMiddleware, handler((req, res) => {
    requireSuperAdmin(req);
    res.json(store.getAdminOverview());
  }));

  app.get('/admin/companies', authMiddleware, handler((req, res) => {
    requireSuperAdmin(req);
    res.json(store.listAdminCompanies());
  }));

  app.get('/admin/users', authMiddleware, handler((req, res) => {
    requireSuperAdmin(req);
    res.json(store.listAdminUsers());
  }));

  app.get('/admin/activity', authMiddleware, handler((req, res) => {
    requireSuperAdmin(req);
    const q = req.query as Record<string, string | undefined>;
    const from = q.from ? new Date(q.from) : undefined;
    const to = q.to ? new Date(q.to) : undefined;
    if (from && Number.isNaN(from.getTime())) throw new HttpError(400, 'Invalid from date');
    if (to && Number.isNaN(to.getTime())) throw new HttpError(400, 'Invalid to date');
    res.json(store.listAdminActivity({
      companyId: q.companyId || undefined,
      entityType: q.entityType || undefined,
      actorUserId: q.actorUserId || undefined,
      action: q.action || undefined,
      from,
      to,
      limit: q.limit ? Number(q.limit) : undefined,
      offset: q.offset ? Number(q.offset) : undefined,
    }));
  }));

  app.get('/admin/health', authMiddleware, handler((req, res) => {
    requireSuperAdmin(req);
    res.json(store.getAdminHealth());
  }));

  // Tools
  app.post('/admin/tools/sweep-overdue-all', authMiddleware, handler((req, res) => {
    requireSuperAdmin(req);
    res.json({ created: store.sweepOverdueInvoiceFollowupsAll() });
  }));

  app.post('/admin/tools/recompute-commissions-all', authMiddleware, handler((req, res) => {
    requireSuperAdmin(req);
    res.json({ recomputed: store.recomputeCommissionsAll() });
  }));

  app.post('/admin/tools/refresh-invoice-statuses', authMiddleware, handler((req, res) => {
    requireSuperAdmin(req);
    res.json({ refreshed: store.refreshAllInvoiceStatuses() });
  }));

  app.get('/admin/tools/backup', authMiddleware, handler((req, res) => {
    requireSuperAdmin(req);
    // The file holds everyone's sign-ins, the platform owner's included.
    if (!store.controlsPlatform(req.user!)) throw new HttpError(403, 'Only the platform owner can do this.', { code: 'PLATFORM_OWNER_ONLY' });
    const bytes = store.readDatabaseFile();
    if (!bytes) throw new HttpError(500, 'Could not read database file.');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="taskflow-${stamp}.db"`);
    res.send(bytes);
  }));

  // Impersonation — Admin steps into another user's session.
  // Frontend stores the original admin token in localStorage and swaps to
  // the returned token; "Exit" restores the original token client-side.
  app.post('/admin/impersonate/:userId', authMiddleware, handler((req, res) => {
    requireSuperAdmin(req);
    const target = store.getUserById(req.params.userId);
    if (!target) throw new HttpError(404, 'User not found.');
    if (target.isPlatformOwner && target.id !== req.user!.id) {
      throw new HttpError(403, 'Nobody can step into the platform owner\'s account.', { code: 'PLATFORM_OWNER' });
    }
    const token = store.issueToken(target.id, req.user!.id);
    // Audit
    store.createActivityEvent({
      companyId: target.companyIds[0] ?? 'system',
      entityType: 'contact',     // no admin entity type; piggyback on contact
      entityId: target.id,
      action: 'admin_impersonate_start',
      summary: `Admin ${req.user!.name} started impersonating ${target.name}.`,
      metadata: { adminUserId: req.user!.id, targetUserId: target.id },
    });
    res.json({ token, user: store.actingUser(target) });
  }));

  /** Validates a list of modules to switch off; undefined when absent. */
  const parseDisabledModules = (value: unknown): string[] | undefined => {
    if (value === undefined) return undefined;
    if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
      throw new HttpError(400, 'disabledModules must be a list of module keys.');
    }
    const invalid = (value as string[]).filter((key) => !isSwitchableModule(key));
    if (invalid.length) {
      throw new HttpError(400, `These modules cannot be switched off: ${invalid.join(', ')}.`);
    }
    return value as string[];
  };

  app.get(
    '/companies',
    authMiddleware,
    handler((req, res) => {
      // Practice companies are visible only to their own trainee, super admins included.
      // Each with the contact book it uses (companies/book.ts): the group's, named even where the group itself isn't open to this person.
      const companies = store.listCompanies().filter((c) => !c.isTraining || c.trainingOwnerUserId === req.user!.id)
        .map((c) => ({ ...c, contactBookId: store.contactBookOf(c.id) }));
      if (req.user!.isSuperAdmin) {
        return res.json(companies);
      }
      const accessible = new Set(ctx.accessibleCompanyIds(req.user!));
      // A parent this person can't open stays unnamed: the company shows as a top.
      res.json(companies
        .filter((company) => accessible.has(company.id))
        .map((company) => (company.parentCompanyId && !accessible.has(company.parentCompanyId)
          ? { ...company, parentCompanyId: undefined }
          : company)));
    }),
  );

  app.get(
    '/companies/:id',
    authMiddleware,
    handler((req, res) => {
      // Super admins see every company in the list, so they may open any of them too.
      if (!req.user!.isSuperAdmin) requireCompanyAccess(req, req.params.id);
      const company = store.getCompanyById(req.params.id);
      if (!company) throw new HttpError(404, 'Company not found.');
      res.json(company);
    }),
  );

  app.post(
    '/companies',
    authMiddleware,
    handler(async (req, res) => {
      requireSuperAdmin(req);
      const body = asRecord(req.body, 'body');
      const company = store.createCompany({
        name: requiredString(body.name, 'name', { min: 2 }),
        website: optionalString(body.website),
        address: optionalString(body.address),
        logoUrl: optionalString(body.logoUrl),
        disabledModules: parseDisabledModules(body.disabledModules),
      });
      res.status(201).json(company);
    }),
  );

  /** Moves a company in the tree: under a group company, or to the top with null. Optional keepsSeparate. */
  app.put(
    '/companies/:id/parent',
    authMiddleware,
    handler(async (req, res) => {
      requireSuperAdmin(req);
      const body = asRecord(req.body, 'body');
      const parent = body.parentCompanyId;
      if (parent !== null && (typeof parent !== 'string' || !parent)) {
        throw new HttpError(400, 'parentCompanyId must be a company id or null.');
      }
      // Optional: joins the group as a separate company (or a shared one) in the same step.
      const keepsSeparate = body.keepsSeparate;
      if (keepsSeparate !== undefined && typeof keepsSeparate !== 'boolean') {
        throw new HttpError(400, 'keepsSeparate must be true or false.');
      }
      const oldTop = store.getCompanyById(req.params.id) ? deps.topOf(req.params.id) : null;
      const moved = store.setCompanyParent(req.params.id, parent as string | null, req.user!.id, { keepsSeparate });
      const notFollowed = await deps.followTreeMove(req, [oldTop, deps.topOf(moved.id), moved.id].filter((x): x is string => Boolean(x)));
      res.json(notFollowed.length ? { ...store.getCompanyById(moved.id), notFollowed } : store.getCompanyById(moved.id));
    }),
  );

  /**
   * A company inside a group that keeps its own work (spec 2026-12-03): out of
   * the group's shared work, staff and admins; still in its structure, papers,
   * HR and dealings between companies. Group staff follow, as after a move.
   */
  app.put(
    '/companies/:id/keeps-separate',
    authMiddleware,
    handler(async (req, res) => {
      requireSuperAdmin(req);
      const on = asRecord(req.body, 'body').keepsSeparate;
      if (typeof on !== 'boolean') throw new HttpError(400, 'keepsSeparate must be true or false.');
      const company = store.setCompanyKeepsSeparate(req.params.id, on, req.user!.id);
      const notFollowed = await deps.followTreeMove(req, [deps.topOf(company.id)]);
      res.json(notFollowed.length ? { ...store.getCompanyById(company.id), notFollowed } : store.getCompanyById(company.id));
    }),
  );

  app.put(
    '/companies/:id',
    authMiddleware,
    handler((req, res) => {
      // Super-admins manage any company; company Admins/Managers manage their own.
      if (!req.user?.isSuperAdmin) {
        requireCompanyRoles(req, req.params.id, ['Admin', 'Manager']);
      }
      const body = asRecord(req.body, 'body');
      if (body.disabledModules !== undefined && !req.user?.isSuperAdmin) {
        throw new HttpError(403, 'Only the platform administrator can switch modules on or off.');
      }
      if (body.isUmbrella !== undefined && !req.user?.isSuperAdmin) {
        throw new HttpError(403, 'Only the platform administrator decides whether a group has a register of its own.');
      }
      // The brand is what every member sees, so only the company's Admins set it.
      if (body.branding !== undefined && !req.user?.isSuperAdmin) {
        requireCompanyRoles(req, req.params.id, ['Admin'], 'settings.edit_branding');
      }
      const branding = body.branding !== undefined ? parseBranding(body.branding) : undefined;
      const optionalText = (value: unknown) => (value !== undefined ? String(value || '') : undefined);
      // Checked before anything is saved; set once the other details passed their checks.
      if (body.isUmbrella === true && store.getCompanyById(req.params.id)?.parentCompanyId) {
        throw new HttpError(400, 'Only a group at the top can have no register of its own.');
      }
      const company = store.updateCompany(req.params.id, {
        name: body.name !== undefined ? requiredString(body.name, 'name', { min: 2 }) : undefined,
        website: optionalText(body.website),
        address: optionalText(body.address),
        logoUrl: body.logoUrl !== undefined ? uploadedImage(body.logoUrl, 'logoUrl') : undefined,
        legalName: optionalText(body.legalName),
        taxNumber: optionalText(body.taxNumber),
        registrationNumber: optionalText(body.registrationNumber),
        phone: optionalText(body.phone),
        email: optionalText(body.email),
        city: optionalText(body.city),
        country: optionalText(body.country),
        taxDetails: optionalText(body.taxDetails),
        payrollAccount: optionalText(body.payrollAccount)?.replace(/\s+/g, '').toUpperCase(),
        payrollBankCode: optionalText(body.payrollBankCode)?.trim().toUpperCase(),
        disabledModules: body.disabledModules !== undefined ? parseDisabledModules(body.disabledModules) : undefined,
      });
      if (!company) throw new HttpError(404, 'Company not found.');
      if (body.isUmbrella !== undefined) store.setCompanyUmbrella(req.params.id, body.isUmbrella === true);
      res.json(branding !== undefined ? store.updateCompanyBranding(req.params.id, branding) : store.getCompanyById(req.params.id));
    }),
  );

  app.delete(
    '/companies/:id',
    authMiddleware,
    handler(async (req, res) => {
      requireSuperAdmin(req);
      const cascade = req.query.cascade === 'true' || req.query.cascade === '1';
      store.deleteCompany(req.params.id, { cascade });
      res.json({ success: true });
    }),
  );

  app.get(
    '/companies/:companyId/numbering-settings',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager']);
      res.json(store.listCompanyNumberingSettings(req.params.companyId));
    }),
  );

  app.put(
    '/companies/:companyId/numbering-settings/:entityType',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager']);
      const entityType = enumValue(
        req.params.entityType,
        'entityType',
        numberingEntityTypes,
      ) as NumberingEntityType;
      const body = asRecord(req.body, 'body');
      try {
        const setting = store.updateCompanyNumberingSetting(req.params.companyId, entityType, {
          prefix: body.prefix !== undefined ? requiredString(body.prefix, 'prefix') : undefined,
          padLength: body.padLength !== undefined ? requiredNumber(body.padLength, 'padLength') : undefined,
          nextNumber: body.nextNumber !== undefined ? requiredNumber(body.nextNumber, 'nextNumber') : undefined,
        });
        res.json(setting);
      } catch (error: any) {
        throw new HttpError(400, error?.message || 'Could not update numbering setting.');
      }
    }),
  );

  app.get(
    '/companies/:companyId/finance/settings',
    authMiddleware,
    handler((req, res) => {
      // Readable by any company member: the currency code (and other operational
      // settings) drive UI formatting for everyone, not just finance roles.
      // Mutating these still requires Admin/Manager (the PUT below).
      requireCompanyAccess(req, req.params.companyId);
      res.json(store.getCompanyFinanceSettings(req.params.companyId));
    }),
  );

  app.put(
    '/companies/:companyId/finance/settings',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, ['Admin', 'Manager']);
      const body = asRecord(req.body, 'body');
      const lockedThroughDate =
        body.lockedThroughDate === null
          ? null
          : body.lockedThroughDate !== undefined
            ? new Date(requiredDateInput(body.lockedThroughDate, 'lockedThroughDate'))
            : undefined;
      try {
        res.json(
          store.updateCompanyFinanceSettings(req.params.companyId, {
            fiscalYearStartMonth:
              body.fiscalYearStartMonth !== undefined
                ? requiredNumber(body.fiscalYearStartMonth, 'fiscalYearStartMonth')
                : undefined,
            lockedThroughDate,
            gratuityEnabled: body.gratuityEnabled !== undefined ? Boolean(body.gratuityEnabled) : undefined,
            gratuityDaysFirstTier: optionalNumber(body.gratuityDaysFirstTier),
            gratuityTierYears: optionalNumber(body.gratuityTierYears),
            gratuityDaysAfterTier: optionalNumber(body.gratuityDaysAfterTier),
            gratuityMinServiceMonths: optionalNumber(body.gratuityMinServiceMonths),
            currencyCode:
              body.currencyCode !== undefined
                ? requiredString(body.currencyCode, 'currencyCode', { min: 3 })
                : undefined,
            poApprovalThreshold:
              body.poApprovalThreshold !== undefined
                ? requiredNumber(body.poApprovalThreshold, 'poApprovalThreshold')
                : undefined,
          }),
        );
      } catch (error: any) {
        throw new HttpError(400, error?.message || 'Could not update finance settings.');
      }
    }),
  );
}

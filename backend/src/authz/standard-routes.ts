/**
 * The platform owner changes what a standard role holds (owner 2026-12-13):
 * for one company, or for every company without its own version. Everyone
 * holding the role follows at once. See standard-roles.ts.
 */
import type { Express, Response } from 'express';
import { HttpError } from '../http';
import type { RouteContext } from '../routes/context';
import { handler, type AuthedRequest } from '../routes/shared';
import { asRecord } from '../validation';
import { validateRole } from './authz-store';
import { ADMIN_KEEPS, isEditableStandardRole, type EditableStandardRole } from './standard-roles';
import { TEMPLATES, type TemplateField, type TemplateGrant } from './templates';

export function registerStandardRoleRoutes(app: Express, ctx: RouteContext): void {
  const { store, authMiddleware } = ctx;

  const gate = (req: AuthedRequest): EditableStandardRole => {
    if (!store.controlsPlatform(req.user!)) {
      throw new HttpError(403, 'Only the platform owner can do this.', { code: 'PLATFORM_OWNER_ONLY' });
    }
    if (!isEditableStandardRole(req.params.key)) throw new HttpError(404, 'This role can\'t be changed.');
    return req.params.key;
  };

  /** A real company's id, or null for every company. */
  const target = (value: unknown): string | null => {
    if (value === null) return null;
    const id = typeof value === 'string' ? value : '';
    if (!id || !store.getCompanyById(id) || store.isTrainingCompany(id)) throw new HttpError(404, 'Company not found.');
    return id;
  };

  const answer = (res: Response, key: EditableStandardRole, companyId: string) => {
    const standard = store.authz.standard;
    const company = { ...standard.content(companyId, key), ...store.authz.standardRoleReach(companyId, key) };
    const all = { ...standard.content(null, key), ...store.authz.standardRoleReach(null, key, companyId) };
    res.json({
      key,
      name: TEMPLATES[key].label.en,
      nameAr: TEMPLATES[key].label.ar,
      company,
      // A change for every company includes the one it is made from; others with their own version keep it.
      all: { ...all, keepOwn: standard.companiesWithOwn(key).filter((id) => id !== companyId).length },
      original: { grants: TEMPLATES[key].grants, fields: TEMPLATES[key].fields },
      // Permissions the screen shows as fixed.
      keeps: key === 'admin' ? ADMIN_KEEPS : [],
    });
  };

  app.get('/companies/:companyId/standard-roles/:key', authMiddleware, handler((req, res) => {
    answer(res, gate(req), target(req.params.companyId)!);
  }));

  /** Body: { everywhere, grants, fields }. The original's own grants put the role back. */
  app.put('/companies/:companyId/standard-roles/:key', authMiddleware, handler((req, res) => {
    const key = gate(req);
    const companyId = target(req.params.companyId)!;
    const body = asRecord(req.body, 'body');
    if (typeof body.everywhere !== 'boolean') throw new HttpError(400, 'everywhere must be true or false.');
    if (!Array.isArray(body.grants) || !Array.isArray(body.fields)) throw new HttpError(400, 'grants and fields must be lists.');
    const content = { grants: body.grants as TemplateGrant[], fields: body.fields as TemplateField[] };
    try {
      validateRole(content.grants, content.fields);
    } catch (error) {
      throw new HttpError(400, error instanceof Error ? error.message : String(error));
    }
    store.transaction(() => {
      if (body.everywhere) store.authz.setStandardRole(companyId, key, null, req.user!.id);
      store.authz.setStandardRole(body.everywhere ? null : companyId, key, content, req.user!.id);
    });
    answer(res, key, companyId);
  }));
}

/**
 * Roles, people and my-permissions API (spec §5; Task 9). Replaces
 * permissions/routes.ts: the old permission-group routes are gone (final
 * review); /auth/permissions stays until 1b.
 *
 * - GET /me/permissions?companyId= — what I may do there, as the server
 *   decides it: legacy/shadow send the legacy-equivalent grants (Ruling D),
 *   v2 the real ones. Plus the locks that are not roles: switched-off modules,
 *   Academy locks and the super-admin bypass.
 * - GET /permissions/catalogue — areas, actions, scopes, limits, sensitive
 *   fields, en/ar labels and the level presets (authz/describe.ts).
 * - Roles: list (with people count), read, create, edit, delete, duplicate,
 *   activate (review of a converted role, Ruling E/G). Standard (system) roles
 *   are read-only and follow the templates (Ruling Q); group roles are
 *   read-only to the company (Task 8).
 * - People: list (main role, add-ons, temporary, group-wide, HR link, plain
 *   summary), one person with the reason for every grant, set roles.
 *
 * Gates: people.view_roles to read roles and people, people.manage_roles to
 * change them (legacy: GROUPS_READ = management roles, ADMINISTRATION =
 * Admin). The platform super admin manages any company. Nobody saves or
 * assigns a role giving more than they hold themselves (super admin exempt).
 * Company reach (Ruling M/P): under v2 people reached through a group
 * assignment count and are listed, read-only, "via group".
 */
import type { Express } from 'express';
import { HttpError } from '../http';
import type { RouteContext } from '../routes/context';
import { handler, type AuthedRequest } from '../routes/shared';
import type { SanitizedUser, UserRole } from '../types';
import { CATALOGUE, SCOPES, SENSITIVE_FIELDS, isPermissionKey, permissionKey } from './catalogue';
import { rolesGranting } from './engine';
import { TEMPLATES, TEMPLATE_KEYS, type TemplateField, type TemplateGrant } from './templates';
import { SCOPE_LABELS, fieldsOut, grantsOut, levelPresets, permissionLabel, summaryLines } from './describe';
import { validateRole, type RoleView } from './authz-store';
import { roleGuards } from './guards';
import { NO_ROLE_KEY } from './personal';
import { MODULES } from '../permissions/catalogue';
import { ALWAYS_ON_MODULES, FEATURE_MODULES, MODULE_AREAS, MODULE_PRESETS } from '../permissions/company-modules';

export interface AuthzRouteExtras {
  /** Academy-locked modules for this person in this company ([] when not enforced). */
  academyLocked: (user: SanitizedUser, companyId: string) => string[];
}

const MGMT: UserRole[] = ['Admin', 'Manager', 'Accountant'];
const ADMIN: UserRole[] = ['Admin'];
/** The legacy role a main role stands for (users.companyRoles follows it while legacy decides). */
const LEGACY_ROLE: Readonly<Record<string, UserRole>> = {
  owner: 'Admin', admin: 'Admin', manager: 'Manager', accountant: 'Accountant', employee: 'Employee',
  // Someone with only their own permissions: the least the old roles know.
  [NO_ROLE_KEY]: 'Employee',
};

/** Store validation errors (plain Error) become 400 (404 for "not found"); HttpErrors keep their status. */
function run<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new HttpError(/not found/i.test(message) ? 404 : 400, message);
  }
}

const body = (req: AuthedRequest): Record<string, unknown> => {
  const b = req.body;
  if (b === undefined || b === null) return {};
  if (typeof b !== 'object' || Array.isArray(b)) throw new HttpError(400, 'body must be an object.');
  return b as Record<string, unknown>;
};

const optionalText = (value: unknown, name: string): string | null | undefined => {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') throw new HttpError(400, `${name} must be text.`);
  return value;
};

const stringList = (value: unknown, name: string): string[] => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) throw new HttpError(400, `${name} must be a list of text.`);
  return value as string[];
};

export function registerAuthzRoutes(app: Express, ctx: RouteContext, extras: AuthzRouteExtras): void {
  const { store, authMiddleware, permissionsEngine: engine, requireCompanyRoles, accessibleCompanyIds, viewerOf } = ctx;

  const guards = roleGuards(store, engine);
  /** The Effective that answers for someone else, by the same rule as viewerOf (Ruling D). */
  const { effectiveOf, guarded } = guards;

  const companyToday = (companyId: string) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: store.authz.companyTimeZone(companyId) }).format(new Date());

  const requireCompany = (companyId: string) => {
    if (!store.getCompanyById(companyId)) throw new HttpError(404, 'Company not found.');
  };

  /** people.view_roles / people.manage_roles in the company; the super admin manages any company. */
  const gate = (req: AuthedRequest, companyId: string, key: 'people.view_roles' | 'people.manage_roles') => {
    if (req.user!.isSuperAdmin) {
      requireCompany(companyId);
      return;
    }
    requireCompanyRoles(req, companyId, key === 'people.view_roles' ? MGMT : ADMIN, key);
  };

  /** No higher than me: 403 naming what the actor would give without holding it. */
  const requireWithin = (req: AuthedRequest, companyId: string, grants: readonly TemplateGrant[], fields: readonly TemplateField[]) => {
    run(() => validateRole(grants, fields));
    if (req.user!.isSuperAdmin) return;
    guards.requireWithin(viewerOf(req).byCompany.get(companyId), grants, fields);
  };

  const loadRole = (companyId: string, id: string): RoleView => {
    const role = store.authz.getRole(id);
    if (!role || role.companyId !== companyId) throw new HttpError(404, 'Role not found.');
    return role;
  };

  const roleOut = (role: RoleView, counts?: Map<string, number>) => ({
    ...role,
    kind: role.holdingGroupId ? 'group' : role.isSystem ? 'system' : 'custom',
    readOnly: Boolean(role.holdingGroupId || role.isSystem),
    peopleCount: (counts ?? store.authz.rolePeopleCounts(role.companyId!)).get(role.id) ?? 0,
  });

  // ── My permissions and the catalogue ────────────────────────────────

  app.get('/me/permissions', authMiddleware, handler((req, res) => {
    const user = req.user!;
    const companyId = typeof req.query.companyId === 'string' ? req.query.companyId : '';
    if (!companyId) throw new HttpError(400, 'companyId is required.');
    const reaches = accessibleCompanyIds(user).includes(companyId);
    if (!reaches && !user.isSuperAdmin) throw new HttpError(403, 'You do not have access to this company.', { code: 'NO_COMPANY_ACCESS' });
    requireCompany(companyId);
    const company = viewerOf(req).byCompany.get(companyId);
    res.json({
      engine,
      version: store.getAuthzVersion(),
      companyId,
      superAdmin: Boolean(user.isSuperAdmin),
      member: reaches,
      grants: grantsOut(company),
      fields: fieldsOut(company),
      disabledModules: store.getDisabledModules(companyId),
      academy: { lockedModules: extras.academyLocked(user, companyId) },
      // The holding group the company belongs to (null: none), so role
      // editors offer the "group" scope only where it means something.
      holdingGroupId: store.authz.holdingGroups().find((g) => g.companyIds.includes(companyId))?.id ?? null,
    });
  }));

  /**
   * M-10: who in the company grants a permission, for a page the person was
   * turned away from (the same names a 403 carries under v2).
   */
  app.get('/me/permissions/ask', authMiddleware, handler((req, res) => {
    const user = req.user!;
    const companyId = typeof req.query.companyId === 'string' ? req.query.companyId : '';
    const key = typeof req.query.key === 'string' ? req.query.key : '';
    if (!companyId || !key) throw new HttpError(400, 'companyId and key are required.');
    if (!accessibleCompanyIds(user).includes(companyId) && !user.isSuperAdmin) {
      throw new HttpError(403, 'You do not have access to this company.', { code: 'NO_COMPANY_ACCESS' });
    }
    requireCompany(companyId);
    if (!isPermissionKey(key)) {
      res.json({ key, roles: [] });
      return;
    }
    // N-6: while legacy decides (legacy, shadow) the standard roles that hold
    // the key decide, so those are named (Owner stands for Admin there).
    const roles = engine === 'v2'
      ? rolesGranting(store, companyId, key)
      : TEMPLATE_KEYS.filter((k) => k !== 'owner' && TEMPLATES[k].grants.some((g) => g.key === key))
        .map((k) => store.authz.systemRole(companyId, k)?.name ?? TEMPLATES[k].label.en);
    res.json({ key, roles });
  }));

  app.get('/permissions/catalogue', authMiddleware, handler((_req, res) => {
    res.json({
      scopes: SCOPES.map((key) => ({ key, label: SCOPE_LABELS[key] })),
      levels: ['none', 'view', 'edit', 'full', 'custom'],
      areas: CATALOGUE.map((area) => ({
        key: area.key,
        label: area.label,
        group: area.group,
        scopes: area.scopes ?? [],
        ownership: area.ownership ?? null,
        actions: area.actions.map((a) => ({
          key: permissionKey(area.key, a.key),
          action: a.key,
          label: a.label,
          scoped: Boolean(a.scoped),
          limit: a.limit ?? null,
        })),
        levels: levelPresets(area),
      })),
      fields: SENSITIVE_FIELDS.map((f) => ({ key: f.key, label: f.label, area: f.area })),
      templates: TEMPLATE_KEYS.map((key) => ({ key, label: TEMPLATES[key].label })),
      // Legacy module:action catalogue for today's permission-group screens
      // (removed with them, Tasks 11/12).
      modules: MODULES,
      alwaysOnModules: [...ALWAYS_ON_MODULES],
      // For choosing a company's modules: features beside the permission
      // modules, the areas the owner sees them in, and the starting presets.
      featureModules: FEATURE_MODULES.map((f) => f.key),
      moduleAreas: MODULE_AREAS,
      modulePresets: MODULE_PRESETS,
    });
  }));

  // guarded(): the lock-out guard (authz/guards.ts). Users have no
  // disabled/suspended state today, so every member counts.

  // ── Roles ──────────────────────────────────────────────────────────

  const roleInput = (req: AuthedRequest) => {
    const b = body(req);
    if (!Array.isArray(b.grants) || !Array.isArray(b.fields)) throw new HttpError(400, 'grants and fields must be lists.');
    return {
      name: optionalText(b.name, 'name') ?? '',
      nameAr: optionalText(b.nameAr, 'nameAr') ?? null,
      description: optionalText(b.description, 'description') ?? null,
      templateKey: optionalText(b.templateKey, 'templateKey'),
      grants: b.grants as TemplateGrant[],
      fields: b.fields as TemplateField[],
    };
  };

  app.get('/companies/:companyId/roles', authMiddleware, handler((req, res) => {
    const { companyId } = req.params;
    gate(req, companyId, 'people.view_roles');
    const counts = store.authz.rolePeopleCounts(companyId);
    // "No role" is a choice for a person, not a role to look after.
    res.json(store.authz.listRoles(companyId).filter((r) => r.key !== NO_ROLE_KEY).map((r) => roleOut(r, counts)));
  }));

  app.post('/companies/:companyId/roles', authMiddleware, handler((req, res) => {
    const { companyId } = req.params;
    gate(req, companyId, 'people.manage_roles');
    const input = roleInput(req);
    requireWithin(req, companyId, input.grants, input.fields);
    const role = run(() => store.authz.saveRole(companyId, { ...input, templateKey: input.templateKey ?? null }, req.user!.id));
    res.status(201).json(roleOut(role));
  }));

  app.get('/companies/:companyId/roles/:id', authMiddleware, handler((req, res) => {
    const { companyId, id } = req.params;
    gate(req, companyId, 'people.view_roles');
    const role = loadRole(companyId, id);
    const people = store.authz.roleHolders(id).map((h) => {
      const u = store.getUserById(h.userId);
      return { ...h, name: u?.name ?? null, email: u?.email ?? null };
    });
    res.json({ ...roleOut(role), people });
  }));

  app.put('/companies/:companyId/roles/:id', authMiddleware, handler((req, res) => {
    const { companyId, id } = req.params;
    gate(req, companyId, 'people.manage_roles');
    loadRole(companyId, id);
    const input = roleInput(req);
    requireWithin(req, companyId, input.grants, input.fields);
    res.json(roleOut(guarded(companyId, () => run(() => store.authz.saveRole(companyId, { ...input, id }, req.user!.id)))));
  }));

  app.delete('/companies/:companyId/roles/:id', authMiddleware, handler((req, res) => {
    const { companyId, id } = req.params;
    gate(req, companyId, 'people.manage_roles');
    loadRole(companyId, id);
    run(() => store.authz.deleteRole(id, req.user!.id));
    res.status(204).end();
  }));

  app.post('/companies/:companyId/roles/:id/duplicate', authMiddleware, handler((req, res) => {
    const { companyId, id } = req.params;
    gate(req, companyId, 'people.manage_roles');
    const source = loadRole(companyId, id);
    const b = body(req);
    requireWithin(req, companyId, source.grants, source.fields);
    const templateKey = source.templateKey
      ?? (source.isSystem && (TEMPLATE_KEYS as readonly string[]).includes(source.key) ? source.key : null);
    const role = run(() => store.authz.saveRole(companyId, {
      name: optionalText(b.name, 'name') || `${source.name} (copy)`,
      nameAr: optionalText(b.nameAr, 'nameAr') ?? (source.nameAr ? `${source.nameAr} (نسخة)` : null),
      description: source.description,
      templateKey,
      grants: source.grants,
      fields: source.fields,
      // A copy of a role still waiting for review waits too.
      needsReview: source.needsReview,
    }, req.user!.id));
    res.status(201).json(roleOut(role));
  }));

  app.post('/companies/:companyId/roles/:id/activate', authMiddleware, handler((req, res) => {
    const { companyId, id } = req.params;
    gate(req, companyId, 'people.manage_roles');
    const role = loadRole(companyId, id);
    requireWithin(req, companyId, role.grants, role.fields);
    res.json(roleOut(run(() => store.authz.activateRole(id, req.user!.id))));
  }));

  // ── People ─────────────────────────────────────────────────────────

  const roleRef = (r: { roleId: string; roleKey: string; roleName: string }) => {
    const role = store.authz.getRole(r.roleId);
    return { id: r.roleId, key: r.roleKey, name: r.roleName, nameAr: role?.nameAr ?? null, needsReview: Boolean(role?.needsReview) };
  };

  /** Group-wide roles reaching this company, per person (Ruling H/M). */
  const groupRolesIn = (companyId: string) => {
    const group = store.authz.holdingGroups().find((g) => g.companyIds.includes(companyId));
    const byUser = new Map<string, Array<{ holdingGroupId: string; groupName: string; key: string; name: string; nameAr: string | null; isMain: boolean; startsAt: string | null; endsAt: string | null }>>();
    if (!group) return { group: undefined, byUser };
    for (const a of store.authz.holdingAssignments(group.id)) {
      const t = store.authz.holdingTemplate(group.id, a.roleKey);
      const list = byUser.get(a.userId) ?? [];
      list.push({ holdingGroupId: group.id, groupName: group.name, key: a.roleKey, name: t?.name ?? a.roleKey, nameAr: t?.nameAr ?? null, isMain: a.isMain, startsAt: a.startsAt, endsAt: a.endsAt });
      byUser.set(a.userId, list);
    }
    return { group, byUser };
  };

  const personalOut = (userId: string, companyId: string, member: boolean) => {
    const own = member ? store.authz.personal.get(userId, companyId) : undefined;
    if (!own) return null;
    return { grants: own.grants, fields: own.fields, endsAt: own.endsAt, ended: own.endsAt !== null && own.endsAt < companyToday(companyId) };
  };

  const personOf = (
    companyId: string,
    userId: string,
    context: { members: Set<string>; linked: Set<string>; groups: ReturnType<typeof groupRolesIn> },
  ) => {
    const u = store.getUserById(userId);
    const assignments = store.authz.assignments(userId, companyId).filter((a) => !a.viaHoldingGroupId);
    const main = assignments.find((a) => a.isMain && !a.endsAt);
    const member = context.members.has(userId);
    const company = effectiveOf(userId).byCompany.get(companyId);
    return {
      userId,
      name: u?.name ?? null,
      email: u?.email ?? null,
      avatar: u?.avatar ?? null,
      mainRole: main ? roleRef(main) : null,
      addOns: assignments.filter((a) => !a.isMain && !a.endsAt).map((a) => ({ ...roleRef(a), isActive: a.isActive })),
      temporary: assignments.filter((a) => a.endsAt).map((a) => ({
        ...roleRef(a), isActive: a.isActive, startsAt: a.startsAt, endsAt: a.endsAt, delegatedBy: a.delegatedBy, reason: a.reason,
      })),
      groupRoles: context.groups.byUser.get(userId) ?? [],
      viaGroup: member ? null : (context.groups.group ? { id: context.groups.group.id, name: context.groups.group.name } : null),
      readOnly: !member,
      // What they hold outside any role (null: nothing); `ended` once its last day has passed.
      personal: personalOut(userId, companyId, member),
      linkedToHr: context.linked.has(userId),
      summary: summaryLines(company, { currency: store.getCompanyFinanceSettings(companyId)?.currencyCode || undefined }),
    };
  };

  const peopleContext = (companyId: string) => {
    const members = new Set(store.listUsersByCompany(companyId).map((u) => u.id));
    // A staff record anywhere in the group counts: a person of the head office may be on a member company's payroll.
    const linked = new Set([companyId, ...store.sisterCompanyIds(companyId)]
      .flatMap((id) => store.authz.employeeLines(id).filter((e) => e.userId).map((e) => e.userId!)));
    return { members, linked, groups: groupRolesIn(companyId) };
  };

  /** Members, and under v2 the people a group assignment brings in (Ruling P). */
  const peopleIds = (companyId: string, members: Set<string>) =>
    [...new Set([...members, ...(engine === 'v2' ? store.authz.holdingUserIds(companyId) : [])])];

  app.get('/companies/:companyId/people', authMiddleware, handler((req, res) => {
    const { companyId } = req.params;
    gate(req, companyId, 'people.view_roles');
    const context = peopleContext(companyId);
    const people = peopleIds(companyId, context.members)
      .map((id) => personOf(companyId, id, context))
      .sort((a, b) => Number(a.readOnly) - Number(b.readOnly) || String(a.name ?? '').localeCompare(String(b.name ?? '')));
    res.json(people);
  }));

  app.get('/companies/:companyId/people/:userId', authMiddleware, handler((req, res) => {
    const { companyId, userId } = req.params;
    gate(req, companyId, 'people.view_roles');
    const context = peopleContext(companyId);
    if (!peopleIds(companyId, context.members).includes(userId)) throw new HttpError(404, 'Person not found in this company.');
    const company = effectiveOf(userId).byCompany.get(companyId);
    res.json({
      ...personOf(companyId, userId, context),
      // Only a super admin is told who else is one.
      ...(req.user!.isSuperAdmin ? { superAdmin: Boolean(store.getUserById(userId)?.isSuperAdmin) } : {}),
      grants: [...(company?.grants ?? new Map()).entries()]
        .map(([key, g]) => ({
          key,
          label: permissionLabel(key),
          ...(g.scope ? { scope: g.scope } : {}),
          ...(g.limit !== undefined ? { limit: g.limit } : {}),
          sources: g.sources,
        }))
        .sort((a, b) => a.key.localeCompare(b.key)),
      fields: SENSITIVE_FIELDS.map((f) => {
        const mine = company?.fields.get(f.key);
        return { key: f.key, label: f.label, view: Boolean(mine?.view), edit: Boolean(mine?.edit), sources: mine?.sources ?? [] };
      }),
    });
  }));

  /** A member whose roles may be changed here (404/403 otherwise). */
  const requireMember = (companyId: string, userId: string) => {
    const context = peopleContext(companyId);
    if (!context.members.has(userId)) {
      if (peopleIds(companyId, context.members).includes(userId)) {
        throw new HttpError(403, 'This person comes from the group. Ask a group administrator to change their roles.', { code: 'GROUP_PERSON' });
      }
      throw new HttpError(404, 'Person not found in this company.');
    }
  };

  /** Nobody changes what someone above them holds (super admin exempt), and only the platform owner their own. */
  const requireNotAbove = (req: AuthedRequest, companyId: string, userId: string) => {
    const target = store.getUserById(userId);
    if (target?.isPlatformOwner && req.user!.id !== userId) {
      throw new HttpError(403, 'Only the platform owner can change their own account.', { code: 'PLATFORM_OWNER' });
    }
    if (req.user!.isSuperAdmin) return;
    if (target?.isSuperAdmin) throw new HttpError(403, 'Only the super admin can change this user.', { code: 'SUPER_ADMIN_ONLY' });
    const current = effectiveOf(userId).byCompany.get(companyId);
    requireWithin(req, companyId, grantsOut(current), fieldsOut(current));
  };

  /** What one person holds outside any role: { grants, fields, endsAt }. Empty lists take it away. */
  app.put('/companies/:companyId/people/:userId/personal', authMiddleware, handler((req, res) => {
    const { companyId, userId } = req.params;
    gate(req, companyId, 'people.manage_roles');
    requireMember(companyId, userId);
    const b = body(req);
    if (!Array.isArray(b.grants) || !Array.isArray(b.fields)) throw new HttpError(400, 'grants and fields must be lists.');
    const grants = b.grants as TemplateGrant[];
    const fields = b.fields as TemplateField[];
    const endsAt = optionalText(b.endsAt, 'endsAt') || null;
    if (!req.user!.isSuperAdmin && userId === req.user!.id) {
      throw new HttpError(403, 'You can\'t change your own personal permissions.', { code: 'SELF_PERSONAL' });
    }
    requireWithin(req, companyId, grants, fields);
    requireNotAbove(req, companyId, userId);
    if (!req.user!.isSuperAdmin) guards.requireLasting(req.user!.id, companyId, grants, fields, endsAt);
    if (endsAt && endsAt < companyToday(companyId)) throw new HttpError(400, 'The last day has already passed.', { code: 'ENDED' });
    guarded(companyId, () => run(() => store.authz.setPersonal(userId, { companyId, grants, fields, endsAt }, req.user!.id)));
    res.json(personOf(companyId, userId, peopleContext(companyId)));
  }));

  /** mainRoleId: a role of the company, or 'none' for someone with only their own permissions. */
  app.put('/companies/:companyId/people/:userId/roles', authMiddleware, handler((req, res) => {
    const { companyId, userId } = req.params;
    gate(req, companyId, 'people.manage_roles');
    requireMember(companyId, userId);
    const b = body(req);
    const asked = optionalText(b.mainRoleId, 'mainRoleId') || null;
    if (!asked) throw new HttpError(400, 'mainRoleId is required.');
    const mainRoleId = asked === 'none' ? store.authz.noRole(companyId) : asked;
    const addOnRoleIds = stringList(b.addOnRoleIds, 'addOnRoleIds');
    const roles = [mainRoleId, ...addOnRoleIds].map((id) => loadRole(companyId, id));
    const main = roles[0];
    if (main.needsReview) throw new HttpError(400, 'That role needs review before it can be anyone\'s main role. Review and activate it first.', { code: 'NEEDS_REVIEW' });
    if (roles.some((r) => r.holdingGroupId)) throw new HttpError(403, 'Group roles are given by the group, not the company.', { code: 'GROUP_ROLE' });
    // No higher than me: the roles given, and the person's current access
    // (nobody changes the roles of someone above them).
    if (!req.user!.isSuperAdmin) {
      for (const role of roles) {
        requireWithin(req, companyId, role.grants, role.fields);
        if (userId === req.user!.id) guards.requireLasting(userId, companyId, role.grants, role.fields, null);
      }
    }
    requireNotAbove(req, companyId, userId);

    guarded(companyId, () => {
      // While legacy decides, users.companyRoles follows a standard main role
      // (Owner stands for Admin); a custom main role leaves it as it is.
      const legacyRole = main.isSystem || main.key === NO_ROLE_KEY ? LEGACY_ROLE[main.key] : undefined;
      const user = store.getUserById(userId)!;
      const companyRoles = user.companyRoles?.length
        ? user.companyRoles
        : (user.companyIds ?? []).map((id) => ({ companyId: id, role: user.role }));
      if (legacyRole && companyRoles.find((r) => r.companyId === companyId)?.role !== legacyRole) {
        store.updateUser(userId, {
          companyRoles: companyRoles.map((r) => (r.companyId === companyId ? { ...r, role: legacyRole } : r)),
        });
      }
      run(() => store.authz.setAssignments(userId, companyId, { mainRoleId, addOnRoleIds }, req.user!.id));
    });
    res.json(personOf(companyId, userId, peopleContext(companyId)));
  }));
}

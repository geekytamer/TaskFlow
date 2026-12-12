import { APPROVAL_DOC_TYPES, APPROVER_ROLES, ApprovalError, CONDITION_FIELDS, TEXT_FIELDS, type ApprovalDocType, type Approver, type ApproverRole, type ConditionField, type StepCondition } from '../approvals/approvals';
import { subtreeIds } from '../companies/tree';
import { HttpError } from '../http';
import { asRecord, enumValue, optionalString, requiredNumber } from '../validation';
import type { RouteContext } from './context';
import { type AuthedRequest, companyManagementRoles, handler } from './shared';
import type { Express } from 'express';

/** Deciding a document stays in server.ts, where the purchase-order and expense routes use it too. */
export interface ApprovalDecisions {
  docSummary: (docType: ApprovalDocType, docId: string) => { companyId: string; number: string; amount: number; party: string | null; date: Date; reason?: string | null } | undefined;
  decideDocument: (req: AuthedRequest, docType: ApprovalDocType, docId: string, companyId: string, decision: 'approve' | 'reject' | 'send_back', note?: string) => object;
}

/** Document types wired so far (wave 1, and wave 2 of 2026-11-04): every type. */
const WIRED_DOC_TYPES: ApprovalDocType[] = APPROVAL_DOC_TYPES;

/** Who may read each kind of document (amounts, parties, history) without being on its request. */
const READ_KEYS: Record<ApprovalDocType, string> = {
  purchase_order: 'purchasing.view', purchase_requisition: 'purchasing.view', expense: 'finance.view',
  vendor_bill: 'vendor-bills.view', vendor_payment: 'vendor-bills.view', invoice: 'invoices.view', credit_note: 'invoices.view',
  quotation: 'sales.view', payroll_run: 'payroll.view', document: 'documents.view', leave_request: 'hr.view',
  attendance_permission: 'hr.view',
};

/** The permission that lets someone decide a step, per kind of document (route-registry HANDLER_CHECKED). */
const DECISION_KEYS: Partial<Record<ApprovalDocType, string>> = {
  purchase_order: 'purchasing.approve_step',
  expense: 'finance.approve_expenses',
};

/** Approval chains. */
export function registerApprovalRoutes(app: Express, ctx: RouteContext, { docSummary, decideDocument }: ApprovalDecisions): void {
  const { store, authMiddleware, requireCompanyRoles, requireCompanyAccess, allowsRule, requirePermission, forbidden } = ctx;

  app.get(
    '/companies/:companyId/approvals/rules',
    authMiddleware,
    handler((req, res) => {
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
      res.json(store.approvals.rules(req.params.companyId));
    }),
  );

  app.put(
    '/companies/:companyId/approvals/rules',
    authMiddleware,
    handler((req, res) => {
      // The management gate is the rules' read permission; ADMINISTRATION (settings.manage_approvals) decides the change.
      requireCompanyRoles(req, req.params.companyId, companyManagementRoles, 'settings.view_approvals');
      // Who signs off what is the company's administration, not day-to-day finance.
      if (!allowsRule(req, req.params.companyId, 'ADMINISTRATION')) {
        if (ctx.permissionsEngine === 'v2') throw forbidden(req.params.companyId, 'settings.manage_approvals');
        throw new HttpError(403, 'Only an administrator can change approval rules.', { code: 'FORBIDDEN', permission: 'settings.manage_approvals' });
      }
      const body = asRecord(req.body, 'body');
      const docType = enumValue(body.docType, 'docType', APPROVAL_DOC_TYPES) as ApprovalDocType;
      if (!Array.isArray(body.rules) || body.rules.length > 10) throw new HttpError(400, 'rules must be a list of up to 10 levels.');
      const rules = (body.rules as unknown[]).map((raw, i) => {
        const r = asRecord(raw, `rules[${i}]`);
        const minAmount = requiredNumber(r.minAmount, `rules[${i}].minAmount`);
        if (!(minAmount > 0)) throw new HttpError(400, 'Each level starts above zero.');
        return { minAmount, approverRole: enumValue(r.approverRole, `rules[${i}].approverRole`, APPROVER_ROLES) as ApproverRole };
      });
      if (new Set(rules.map((r) => r.minAmount)).size !== rules.length) throw new HttpError(400, 'Two levels start at the same amount.');
      store.approvals.setRules(req.params.companyId, docType, rules);
      res.json(store.approvals.rules(req.params.companyId));
    }),
  );

  /**
   * A step's conditions: fields this document records, at least one value
   * each, ids from this company's own records. A group's sign-off runs for
   * other companies' documents, so it takes only the typed-text fields.
   */
  const parseConditions = (companyId: string, docType: ApprovalDocType, raw: unknown, i: number, alsoBelow: boolean): StepCondition[] => {
    if (raw === undefined || raw === null) return [];
    if (!Array.isArray(raw) || raw.length > 5) throw new HttpError(400, `Step ${i + 1}: conditions must be a list of up to 5.`);
    const allowed = CONDITION_FIELDS[docType];
    const owns: Partial<Record<ConditionField, (id: string) => boolean>> = {
      // Clients and suppliers of the company's book (the group's, when it shares the group's work).
      supplier: (id) => { const s = store.getSupplierById(id); return Boolean(s && store.sameContactBook(s.companyId, companyId)); },
      client: (id) => { const c = store.getClientById(id); return Boolean(c && store.sameContactBook(c.companyId, companyId)); },
      project: (id) => { const p = store.getProjectById(id); return Boolean(p && store.projectServes(p, companyId)); },
      leaveType: (id) => store.getLeaveTypeById(id)?.companyId === companyId,
      // Documents are made from the generic templates or the typed ones.
      template: (id) => (store.getDocumentTemplateById(id) ?? store.getInvoiceTemplateById(id))?.companyId === companyId,
    };
    return raw.map((c, j) => {
      const cond = asRecord(c, `steps[${i}].conditions[${j}]`);
      const field = enumValue(cond.field, `steps[${i}].conditions[${j}].field`, allowed as readonly ConditionField[]) as ConditionField;
      const op = enumValue(cond.op ?? 'is', `steps[${i}].conditions[${j}].op`, ['is', 'is_not'] as const) as 'is' | 'is_not';
      if (!Array.isArray(cond.values) || !cond.values.length || cond.values.length > 50) throw new HttpError(400, `Step ${i + 1}: each condition needs from 1 to 50 values.`);
      const seen = new Set<string>();
      // Typed text matches ignoring case, so "Meals" and "meals" are one value.
      const values = cond.values.map((v) => String(v ?? '').trim().slice(0, 120)).filter(Boolean)
        .filter((v) => { const k = TEXT_FIELDS.includes(field) ? v.toLowerCase() : v; if (seen.has(k)) return false; seen.add(k); return true; });
      if (!values.length) throw new HttpError(400, `Step ${i + 1}: each condition needs a value.`);
      if (TEXT_FIELDS.includes(field)) return { field, op, values };
      if (alsoBelow) throw new HttpError(400, `Step ${i + 1}: a group sign-off runs for other companies' documents, so it can only use category or department conditions.`);
      if (!values.every((id) => owns[field]?.(id))) throw new HttpError(400, `Step ${i + 1}: a ${field} in the condition isn't one of this company's.`);
      return { field, op, values };
    });
  };

  /** Who signs off what is the company's administration (settings.manage_approvals). */
  const requireManageApprovals = (req: AuthedRequest, companyId: string) => {
    requireCompanyRoles(req, companyId, companyManagementRoles, 'settings.view_approvals');
    if (!allowsRule(req, companyId, 'ADMINISTRATION')) {
      if (ctx.permissionsEngine === 'v2') throw forbidden(companyId, 'settings.manage_approvals');
      throw new HttpError(403, 'Only an administrator can change approvals.', { code: 'FORBIDDEN', permission: 'settings.manage_approvals' });
    }
  };
  const mayManageApprovals = (req: AuthedRequest, companyId: string) => {
    try { requireManageApprovals(req, companyId); return true; } catch { return false; }
  };
  const runApprovals = <T>(fn: () => T): T => {
    try { return fn(); } catch (e) { if (e instanceof ApprovalError) throw new HttpError(409, e.message); throw e; }
  };
  /**
   * The document's company, or, while its current step is a group's sign-off,
   * that group: a group's people decide its sign-off without a place below.
   */
  const requireDocOrStepAccess = (req: AuthedRequest, docType: ApprovalDocType, docId: string, companyId: string) => {
    const owners = new Set(store.approvals.steps(docType, docId).map((x) => x.ownerCompanyId).filter((id) => id !== companyId));
    if (!owners.size) return requireCompanyAccess(req, companyId);
    try {
      requireCompanyAccess(req, companyId);
    } catch (error) {
      // Only "not a member here" falls through to the group; any other refusal stands.
      const code = (error as { details?: { code?: string } }).details?.code;
      if (!(error instanceof HttpError) || error.status !== 403 || code !== 'NO_COMPANY_ACCESS') throw error;
      // Through the group: only someone on this request (deciding now, or who decided a step).
      if (!store.approvals.involves(docType, docId, req.user!.id)) throw error;
      const owner = [...owners].find((id) => { try { requireCompanyAccess(req, id); return true; } catch { return false; } });
      if (!owner) throw error;
    }
  };

  /** This company and the group companies above it: whose teams a policy may name. */
  const lineage = (companyId: string): string[] => {
    const nodes = store.companyTreeNodes();
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const out: string[] = [];
    // A company that keeps its own work takes nothing from the group above it.
    const separate = store.separateCompanyIds();
    for (let id: string | null = companyId; id && out.length < 32; id = separate.has(id) ? null : byId.get(id)?.parentCompanyId ?? null) out.push(id);
    return out;
  };
  const parseApprovers = (companyId: string, raw: unknown, where: string, groupSignOff = false): Approver[] => {
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > 10) throw new HttpError(400, `${where}: name 1 to 10 approvers.`);
    const teamsHere = new Set(lineage(companyId));
    const tree = new Set(store.sharedTreeIds(companyId));
    return raw.map((item, i) => {
      const a = asRecord(item, `${where}[${i}]`);
      const kind = enumValue(a.kind, `${where}[${i}].kind`, ['role', 'team', 'user', 'manager'] as const);
      if (kind === 'manager') return { kind } as Approver;
      const id = typeof a.id === 'string' ? a.id : '';
      if (kind === 'role') return { kind, id: enumValue(id, `${where}[${i}].id`, APPROVER_ROLES) as ApproverRole };
      if (kind === 'team') {
        const team = store.approvals.team(id);
        if (!team || !teamsHere.has(team.companyId)) throw new HttpError(400, 'That team is not one of this company\'s (or its group\'s).');
        return { kind, id };
      }
      const user = store.getUserById(id);
      // A group's sign-off is decided by the group's own people.
      const where_ = groupSignOff ? [companyId] : [...tree];
      const reaches = user && where_.some((c) => (user.companyIds ?? []).includes(c) || user.companyRoles?.some((r) => r.companyId === c));
      if (!reaches) {
        throw new HttpError(400, groupSignOff
          ? 'A group sign-off is decided by people who work in the group company itself.'
          : 'That person does not work in this company or its group.');
      }
      return { kind, id };
    });
  };

  app.get('/companies/:companyId/approvals/teams', authMiddleware, handler((req, res) => {
    requireCompanyAccess(req, req.params.companyId);
    // A policy may name this company's teams and its group's.
    res.json(lineage(req.params.companyId).flatMap((id) => store.approvals.teams(id)));
  }));

  app.put('/companies/:companyId/approvals/teams', authMiddleware, handler((req, res) => {
    requireManageApprovals(req, req.params.companyId);
    const body = asRecord(req.body, 'body');
    if (!Array.isArray(body.members) || body.members.length > 100) throw new HttpError(400, 'members must be a list of up to 100.');
    const members = (body.members as unknown[]).map((raw, i) => {
      const m = asRecord(raw, `members[${i}]`);
      const kind = enumValue(m.kind, `members[${i}].kind`, ['role', 'user'] as const);
      const value = kind === 'role'
        ? enumValue(m.value, `members[${i}].value`, ['Admin', 'Manager', 'Accountant', 'Employee'] as const)
        : String(m.value ?? '');
      if (kind === 'user') {
        // A team is people of this company's group, never someone from elsewhere.
        const user = store.getUserById(value);
        const tree = new Set(store.sharedTreeIds(lineage(req.params.companyId).at(-1)!));
        const inGroup = user && [...tree].some((c) => (user.companyIds ?? []).includes(c) || user.companyRoles?.some((r) => r.companyId === c));
        if (!inGroup) throw new HttpError(400, `members[${i}]: that person does not work in this company or its group.`);
      }
      return { kind, value };
    });
    res.json(runApprovals(() => store.approvals.saveTeam(req.params.companyId, {
      id: typeof body.id === 'string' ? body.id : undefined, name: String(body.name ?? ''), members,
    })));
  }));

  app.delete('/companies/:companyId/approvals/teams/:teamId', authMiddleware, handler((req, res) => {
    requireManageApprovals(req, req.params.companyId);
    runApprovals(() => store.approvals.deleteTeam(req.params.companyId, req.params.teamId));
    res.status(204).end();
  }));

  /** Every document type's policy as it applies here: own, or the group's (inheritedFrom). */
  app.get('/companies/:companyId/approvals/policies', authMiddleware, handler((req, res) => {
    requireCompanyAccess(req, req.params.companyId);
    const out: Record<string, unknown> = {};
    for (const docType of APPROVAL_DOC_TYPES) {
      const from = store.approvalPolicyCompany(req.params.companyId, docType);
      const rules = store.approvals.rules(from, docType);
      out[docType] = {
        ...store.approvals.policy(from, docType),
        inheritedFrom: from !== req.params.companyId && rules.length ? { id: from, name: store.getCompanyById(from)?.name ?? from } : null,
        steps: rules
          // A fallback to the group's policy shows its ordinary steps; its sign-off is listed below.
          .filter((r) => from === req.params.companyId || !r.alsoBelow)
          .map((r) => ({ approvers: r.approvers.map((a) => ({ ...a, label: store.approvals.label(a) })), need: r.need, minAmount: r.minAmount || null, maxAmount: r.maxAmount, alsoBelow: r.alsoBelow, conditions: r.conditions, alone: r.alone })),
        // Whether this company has companies below (its steps may be their group sign-off).
        hasCompaniesBelow: subtreeIds(store.companyTreeNodes(), req.params.companyId).length > 1,
        // What each group above adds after this company's own steps.
        groupSignOff: lineage(req.params.companyId).slice(1).flatMap((groupId) => {
          const signOff = store.approvals.rules(groupId, docType).filter((r) => r.alsoBelow);
          return signOff.length ? [{
            companyId: groupId, name: store.getCompanyById(groupId)?.name ?? groupId,
            steps: signOff.map((r) => ({ approvers: r.approvers.map((a) => ({ ...a, label: store.approvals.label(a) })), need: r.need, minAmount: r.minAmount || null, maxAmount: r.maxAmount, conditions: r.conditions })),
          }] : [];
        }),
      };
    }
    res.json(out);
  }));

  app.put('/companies/:companyId/approvals/policies/:docType', authMiddleware, handler((req, res) => {
    requireManageApprovals(req, req.params.companyId);
    // Only document types whose next step actually waits for approval take a policy.
    const docType = enumValue(req.params.docType, 'docType', WIRED_DOC_TYPES) as ApprovalDocType;
    const body = asRecord(req.body, 'body');
    if (!Array.isArray(body.steps) || body.steps.length > 10) throw new HttpError(400, 'steps must be a list of up to 10.');
    const steps = (body.steps as unknown[]).map((raw, i) => {
      const st = asRecord(raw, `steps[${i}]`);
      const num = (v: unknown, f: string) => (v === null || v === undefined || v === '' ? null : requiredNumber(v, f));
      const minAmount = num(st.minAmount, `steps[${i}].minAmount`);
      const maxAmount = num(st.maxAmount, `steps[${i}].maxAmount`);
      if (minAmount !== null && maxAmount !== null && maxAmount < minAmount) throw new HttpError(400, `Step ${i + 1}: the "up to" amount is below the "from" amount.`);
      return {
        approvers: parseApprovers(req.params.companyId, st.approvers, `steps[${i}].approvers`, st.alsoBelow === true),
        need: enumValue(st.need ?? 'any', `steps[${i}].need`, ['any', 'all'] as const),
        minAmount, maxAmount, alsoBelow: st.alsoBelow === true,
        conditions: parseConditions(req.params.companyId, docType, st.conditions, i, st.alsoBelow === true),
        alone: st.alone === true,
      };
    });
    const hours = (v: unknown, fallback: number) => {
      const n = v === undefined || v === null ? fallback : Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 24 * 30) throw new HttpError(400, 'Hours are a whole number from 1 to 720.');
      return n;
    };
    store.approvals.setPolicy(req.params.companyId, docType, {
      steps, allowSelf: body.allowSelf === true,
      reminderHours: hours(body.reminderHours, 24), escalateHours: hours(body.escalateHours, 72),
    });
    res.json({ ok: true });
  }));

  app.get('/me/approval-delegation', authMiddleware, handler((req, res) => {
    res.json(store.approvals.delegation(req.user!.id));
  }));

  app.put('/me/approval-delegation', authMiddleware, handler((req, res) => {
    const body = asRecord(req.body, 'body');
    if (body.toUserId === null || body.toUserId === undefined) {
      store.approvals.setDelegation(req.user!.id, null);
      return res.json(null);
    }
    const toUserId = String(body.toUserId);
    if (!store.getUserById(toUserId)) throw new HttpError(400, 'No such person.');
    const date = (v: unknown, f: string) => {
      if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new HttpError(400, `${f} is a date (YYYY-MM-DD).`);
      return v;
    };
    try {
      store.approvals.setDelegation(req.user!.id, { toUserId, startsAt: date(body.startsAt, 'startsAt'), endsAt: date(body.endsAt, 'endsAt') });
    } catch (e) {
      if (e instanceof ApprovalError) throw new HttpError(400, e.message);
      throw e;
    }
    res.json(store.approvals.delegation(req.user!.id));
  }));

  app.get(
    '/companies/:companyId/approvals',
    authMiddleware,
    handler((req, res) => {
      // Anyone can be on a step (a Legal team member may be an Employee): the
      // inbox lists only what this person, or someone they stand in for, decides.
      requireCompanyAccess(req, req.params.companyId);
      const box = (['mine', 'decided', 'open'] as const).find((b) => b === req.query.box) ?? 'waiting';
      // Every waiting request, for whoever runs approvals here (to hand stuck steps on).
      if (box === 'open') requireManageApprovals(req, req.params.companyId);
      const me = req.user!.id;
      const list = box === 'waiting'
        ? store.approvalsWaitingFor(req.params.companyId, me)
        : box === 'mine' ? store.approvals.requestedBy(req.params.companyId, me)
        : box === 'decided' ? store.approvals.decidedBy(req.params.companyId, me) : store.approvals.openFor(req.params.companyId);
      const items = list.map((w) => {
        const view = store.approvalView(w.docType, w.docId);
        return {
          ...w, ...docSummary(w.docType, w.docId), levels: view.steps.length,
          status: view.status, steps: view.steps, requesterId: view.requesterId,
          canDecide: box === 'waiting' || (box === 'open' && store.approvals.canDecide(w.docType, w.docId, me)),
          canReassign: box === 'open' && view.status === 'pending' && (() => {
            const current = view.steps.find((x) => x.status === 'pending');
            return Boolean(current) && mayManageApprovals(req, current!.ownerCompanyId);
          })(),
        };
      }).filter((w) => w.number !== undefined);
      // Stuck first: nobody can decide them until someone hands them on.
      if (box === 'open') items.sort((a, b) => Number(b.steps.some((x) => x.stuck)) - Number(a.steps.some((x) => x.stuck)));
      res.json(items);
    }),
  );

  /** Where each document of one type stands, for the chips on its list. */
  app.get('/companies/:companyId/approvals/status', authMiddleware, handler((req, res) => {
    const docType = enumValue(req.query.docType, 'docType', APPROVAL_DOC_TYPES) as ApprovalDocType;
    // Leave is listed to everyone in the company (as its own list is); other documents to those who run them.
    if (docType === 'leave_request' || docType === 'attendance_permission') requireCompanyAccess(req, req.params.companyId);
    else requireCompanyRoles(req, req.params.companyId, companyManagementRoles, READ_KEYS[docType]);
    res.json(store.approvals.statuses(req.params.companyId, docType));
  }));

  /** One document's request as its reader sees it: steps, trail, and whether I can decide or hand it on. */
  app.get('/approvals/:docType/:docId/view', authMiddleware, handler((req, res) => {
    const docType = enumValue(req.params.docType, 'docType', APPROVAL_DOC_TYPES) as ApprovalDocType;
    const doc = docSummary(docType, req.params.docId);
    if (!doc) throw new HttpError(404, 'Document not found.');
    requireDocOrStepAccess(req, docType, req.params.docId, doc.companyId);
    const view = store.approvalView(docType, req.params.docId);
    const me = req.user!.id;
    // Its amount, party and history are for whoever is on it (asked, decides, decided, hands it on)
    // or runs the document's company; any other member sees nothing.
    const onIt = view.requesterId === me || store.approvals.involves(docType, req.params.docId, me);
    if (!onIt && !mayManageApprovals(req, view.steps.find((s) => s.status === 'pending')?.ownerCompanyId ?? doc.companyId)) {
      requireCompanyRoles(req, doc.companyId, companyManagementRoles, READ_KEYS[docType]);
    }
    const current = view.steps.find((s) => s.status === 'pending');
    const canDecide = store.approvals.canDecide(docType, req.params.docId, me);
    const canReassign = Boolean(current) && view.status === 'pending' && mayManageApprovals(req, current!.ownerCompanyId);
    res.json({ docType, docId: req.params.docId, ...doc, ...view, canDecide, canReassign });
  }));

  /** Hands the current step to one named person (approvals administrators; logged with the reason). */
  app.post('/approvals/:docType/:docId/reassign', authMiddleware, handler((req, res) => {
    const docType = enumValue(req.params.docType, 'docType', APPROVAL_DOC_TYPES) as ApprovalDocType;
    const doc = docSummary(docType, req.params.docId);
    if (!doc) throw new HttpError(404, 'Document not found.');
    const current = store.approvals.steps(docType, req.params.docId).find((s) => s.status === 'pending');
    // Permission first (the step's company, else the document's), then whether anything waits.
    requireManageApprovals(req, current?.ownerCompanyId ?? doc.companyId);
    if (!current) throw new HttpError(409, 'Nothing is waiting for approval on this document.');
    const body = asRecord(req.body, 'body');
    const toUserId = optionalString(body.toUserId);
    if (!toUserId) throw new HttpError(400, 'toUserId is required.');
    try {
      store.reassignApproval(docType, req.params.docId, { id: req.user!.id }, toUserId, optionalString(body.reason) ?? '');
    } catch (e) {
      if (e instanceof ApprovalError) throw new HttpError(409, e.message);
      throw e;
    }
    res.json(store.approvalView(docType, req.params.docId));
  }));

  app.get(
    '/approvals/:docType/:docId',
    authMiddleware,
    handler((req, res) => {
      const docType = enumValue(req.params.docType, 'docType', APPROVAL_DOC_TYPES) as ApprovalDocType;
      const doc = docSummary(docType, req.params.docId);
      if (!doc) throw new HttpError(404, 'Document not found.');
      requireDocOrStepAccess(req, docType, req.params.docId, doc.companyId);
      res.json(store.approvals.steps(docType, req.params.docId));
    }),
  );

  app.post(
    '/approvals/:docType/:docId/decision',
    authMiddleware,
    handler((req, res) => {
      const docType = enumValue(req.params.docType, 'docType', APPROVAL_DOC_TYPES) as ApprovalDocType;
      const doc = docSummary(docType, req.params.docId);
      if (!doc) throw new HttpError(404, 'Document not found.');
      const key = DECISION_KEYS[docType];
      // A step of roles (the classic chain) keeps the step permission; a step
      // naming a team, a person or the manager is decided by being on it.
      const current = store.approvals.steps(docType, req.params.docId).find((x) => x.status === 'pending');
      const roleStep = !current || current.approvers.every((a) => a.kind === 'role');
      // A delegate decides for the person they stand in for: that person's role counts (the engine checks it).
      const standingIn = Boolean(store.approvals.actingFor(docType, req.params.docId, req.user!.id));
      // A group's sign-off is decided by the group's people with their roles in the group, not the company's gate.
      const groupStep = Boolean(current && current.ownerCompanyId !== doc.companyId);
      if (key && roleStep && !standingIn && !groupStep) {
        // Purchase orders and expenses keep their step permission (v2) and its limit.
        requireCompanyRoles(req, doc.companyId, companyManagementRoles, key);
        requirePermission(req, doc.companyId, key, undefined, { amount: doc.amount });
      } else {
        // Elsewhere the policy is the permission: being on the current step decides (checked by the engine).
        requireDocOrStepAccess(req, docType, req.params.docId, doc.companyId);
      }
      const body = asRecord(req.body, 'body');
      const decision = enumValue(body.decision, 'decision', ['approve', 'reject', 'send_back'] as const) as 'approve' | 'reject' | 'send_back';
      res.json(decideDocument(req, docType, req.params.docId, doc.companyId, decision, optionalString(body.note)));
    }),
  );
}

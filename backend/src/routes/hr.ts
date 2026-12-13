import { WpsDataError } from '../hr/wps';
import { parseTime, parseWorkDays } from '../hr/attendance-book';
import { datesBetween } from '../hr/attendance-calc';
import { readDeviceReport } from '../hr/device-report';
import { XlsError } from '../hr/xls';
import { parseEmployeeFile } from '../hr/employee-files';
import { parseLeaveFile } from '../hr/leave-files';
import { subtreeIds, topOf } from '../companies/tree';
import { hrReach } from '../hr/reach';
import type { Employee, PayrollRun } from '../types';
import { HttpError, canAccessCompany } from '../http';
import { asRecord, enumValue, nameOf, optionalString, parseNameSides, requireNamesLeft, requiredNumber, requiredString } from '../validation';
import type { RouteContext } from './context';
import { type AuthedRequest, companyManagementRoles, handler } from './shared';
import type { Express } from 'express';

/** HR: departments, employees, leave, attendance and payroll. */
export function registerHrRoutes(app: Express, ctx: RouteContext): void {
  const { store, authMiddleware, requireCompanyAccess, requireCompanyRoles, withActor, maskFor, seesField, requireFieldEdit, requireFieldEdits, forbidden, viewerOf } = ctx;
  /** Whose HR records the person sees here (hr/reach.ts): null = everyone. */
  const reachOf = (req: AuthedRequest, companyId: string) =>
    hrReach(store.listEmployees(companyId), viewerOf(req), req.user!.id, companyId, Boolean(req.user!.isSuperAdmin), store.ownRecordsElsewhere(req.user!.id, companyId));
  /** A manager is anyone working in a company of the group; nobody manages themselves. */
  const checkManager = (companyId: string, body: Record<string, unknown>, employeeId?: string) => {
    const id = body.managerId;
    if (id === undefined || id === null || id === '') return;
    if (typeof id !== 'string' || id === employeeId || !store.managerChoices(companyId).some((e) => e.id === id)) {
      throw new HttpError(400, 'Choose a manager who works in a company of this group.', { code: 'MANAGER_NOT_IN_GROUP' });
    }
  };
  /** One record outside the person's reach is refused as hr.view. */
  const requireInReach = (req: AuthedRequest, employee: Employee) => {
    const reach = reachOf(req, employee.companyId);
    if (reach && !reach.has(employee.id)) throw forbidden(employee.companyId, 'hr.view');
  };

  app.get('/companies/:companyId/departments', authMiddleware, handler((req, res) => {
    requireCompanyAccess(req, req.params.companyId);
    res.json(store.listDepartments(req.params.companyId));
  }));
  app.post('/companies/:companyId/departments', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name) throw new HttpError(400, 'Department name is required.');
    res.status(201).json(store.createDepartment({ companyId: req.params.companyId, name }));
  }));
  app.put('/departments/:id', authMiddleware, handler((req, res) => {
    const dept = store.getDepartmentById(req.params.id);
    if (!dept) throw new HttpError(404, 'Department not found.');
    requireCompanyRoles(req, dept.companyId, companyManagementRoles);
    res.json(store.updateDepartment(req.params.id, { name: typeof req.body?.name === 'string' ? req.body.name.trim() : undefined }));
  }));

  /**
   * Pay, bank and ID details: the salary / bank_details / personal_ids fields
   * (authz/mask.ts), and always the employee themself.
   */
  const employeeFor = (req: AuthedRequest, employee: Employee, moduleLock = false): Partial<Employee> =>
    maskFor(req, employee.companyId, 'employee', employee, { self: !!employee.userId && employee.userId === req.user?.id, moduleLock });

  /** Payroll runs with each payslip's figures masked (own payslip shown); employees read once. */
  const runsFor = (req: AuthedRequest, companyId: string, runs: PayrollRun[]): PayrollRun[] => {
    const userOf = new Map(store.listEmployees(companyId).map((e) => [e.id, e.userId]));
    return runs.map((run) => ({
      ...run,
      payslips: run.payslips.map((slip) => maskFor(req, run.companyId, 'payslip', slip, { self: !!req.user && userOf.get(slip.employeeId) === req.user.id })),
    }));
  };
  const runFor = (req: AuthedRequest, run: PayrollRun): PayrollRun => runsFor(req, run.companyId, [run])[0];

  /**
   * Linking an employee record to a login makes its pay, IDs and bank details
   * that person's own (the self exception). So setting or changing the link is
   * a write of all three fields, and the person linked must belong to the
   * company. Unlinking takes access away and needs neither.
   */
  /** One employer within a group: an active record in another company of the same tree must end first (group stage 3). */
  const requireOneEmployer = (companyId: string, userId: string) => {
    const nodes = store.companyTreeNodes();
    for (const otherId of subtreeIds(nodes, topOf(nodes, companyId))) {
      if (otherId === companyId) continue;
      const active = store.listEmployees(otherId).find((e) => e.userId === userId && e.status !== 'Terminated');
      if (active) {
        const name = store.getCompanyById(otherId)?.name ?? otherId;
        const person = store.getUserById(userId)?.name ?? 'This person';
        throw new HttpError(409, `${person} already works for ${name} in this group. End that employment first.`, { code: 'ALREADY_EMPLOYED' });
      }
    }
  };
  const requireUserLink = (req: AuthedRequest, companyId: string, body: Record<string, unknown> | undefined, existing?: Employee) => {
    // Bringing back an ended employment that carries a login is a new employment too.
    const reviving = existing?.userId && existing.status === 'Terminated'
      && typeof body?.status === 'string' && body.status !== 'Terminated';
    if (reviving && (body?.userId === undefined || body.userId === existing.userId)) requireOneEmployer(companyId, existing.userId!);
    if (!body || body.userId === undefined) return;
    const next = typeof body.userId === 'string' && body.userId.trim() ? body.userId.trim() : null;
    if (next === null || next === (existing?.userId ?? null)) return;
    const user = store.getUserById(next);
    if (!user || !canAccessCompany(user, companyId)) throw new HttpError(400, 'The linked user is not a member of this company.');
    requireOneEmployer(companyId, next);
    for (const field of ['salary', 'personal_ids', 'bank_details'] as const) requireFieldEdit(req, companyId, field);
  };

  /**
   * How the person's attendance is taken, checked: fingerprint or field, the
   * device number (one person per number in a company), and their own hours
   * (empty = the company's).
   */
  const checkAttendanceFields = (companyId: string, body: Record<string, unknown>, employeeId?: string) => {
    const out: Record<string, unknown> = {};
    if (body.attendanceMode !== undefined) out.attendanceMode = enumValue(body.attendanceMode, 'attendanceMode', ['biometric', 'field']);
    if (body.deviceId !== undefined) {
      const id = body.deviceId === null ? '' : String(body.deviceId).trim();
      if (id.length > 32) throw new HttpError(400, 'The device number is 32 characters at most.');
      const holder = id ? store.listEmployees(companyId).find((e) => e.deviceId === id && e.id !== employeeId) : undefined;
      if (holder) throw new HttpError(409, `Device number ${id} is already ${holder.name}'s.`, { code: 'DEVICE_ID_TAKEN' });
      out.deviceId = id || undefined;
    }
    if (body.workDays !== undefined) out.workDays = body.workDays === null || (Array.isArray(body.workDays) && !body.workDays.length) ? undefined : parseWorkDays(body.workDays);
    for (const key of ['workStart', 'workEnd'] as const) {
      if (body[key] !== undefined) out[key] = body[key] === null || body[key] === '' ? undefined : parseTime(body[key], key);
    }
    if (body.breakMinutes !== undefined) {
      const n = body.breakMinutes === null || body.breakMinutes === '' ? undefined : Number(body.breakMinutes);
      if (n !== undefined && (!Number.isInteger(n) || n < 0 || n > 240)) throw new HttpError(400, 'breakMinutes is a whole number of minutes from 0 to 240.');
      out.breakMinutes = n;
    }
    return out;
  };

  app.get('/companies/:companyId/employees', authMiddleware, handler((req, res) => {
    requireCompanyAccess(req, req.params.companyId);
    const reach = reachOf(req, req.params.companyId);
    // The old PAYROLL_PAY_READ was asked here: payroll off hides pay (moduleLock).
    const staff = store.listEmployees(req.params.companyId);
    // A manager may be registered in another company of the group: their name comes along.
    const here = new Map(staff.map((e) => [e.id, e.name]));
    const outside = new Map(store.authz.employeeRows([...new Set(staff.map((e) => e.managerId).filter((id): id is string => Boolean(id) && !here.has(id!)))])
      .map((m) => [m.id, store.getEmployeeById(m.id)?.name ?? '']));
    res.json(staff.filter((e) => !reach || reach.has(e.id)).map((e) => ({
      ...employeeFor(req, e, true),
      ...(e.managerId ? { managerName: here.get(e.managerId) ?? outside.get(e.managerId) ?? undefined } : {}),
    })));
  }));
  app.post('/companies/:companyId/employees', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    const body = asRecord(req.body ?? {}, 'body');
    const sides = parseNameSides(body);
    const plain = nameOf(body);
    const name = typeof plain === 'string' ? plain.trim() : '';
    if (!name) throw new HttpError(400, 'Employee name is required.');
    requireFieldEdits(req, req.params.companyId, 'employee', req.body, 'create');
    requireUserLink(req, req.params.companyId, req.body);
    const attendance = checkAttendanceFields(req.params.companyId, body);
    checkManager(req.params.companyId, body);
    res.status(201).json(employeeFor(req, store.createEmployee({ ...req.body, ...attendance, ...sides, companyId: req.params.companyId, name })));
  }));
  // Everyone who can be a manager here: working people of every company of the group, with their company.
  app.get('/companies/:companyId/manager-choices', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    res.json(store.managerChoices(req.params.companyId).map((e) => ({
      id: e.id, name: e.name, nameAr: e.nameAr, nameEn: e.nameEn, jobTitle: e.jobTitle, companyId: e.companyId, companyName: e.companyName,
    })));
  }));
  app.get('/employees/:id', authMiddleware, handler((req, res) => {
    const employee = store.getEmployeeById(req.params.id);
    if (!employee) throw new HttpError(404, 'Employee not found.');
    requireCompanyAccess(req, employee.companyId);
    requireInReach(req, employee);
    res.json(employeeFor(req, employee, true));
  }));
  app.put('/employees/:id', authMiddleware, handler((req, res) => {
    const employee = store.getEmployeeById(req.params.id);
    if (!employee) throw new HttpError(404, 'Employee not found.');
    requireCompanyRoles(req, employee.companyId, companyManagementRoles);
    requireFieldEdits(req, employee.companyId, 'employee', req.body, employee);
    requireUserLink(req, employee.companyId, req.body, employee);
    const body = asRecord(req.body ?? {}, 'body');
    if (body.managerId !== employee.managerId) checkManager(employee.companyId, body, employee.id);
    const changes = { ...body, ...checkAttendanceFields(employee.companyId, body, employee.id), ...parseNameSides(body) };
    if (changes.nameAr === undefined) delete changes.nameAr;
    if (changes.nameEn === undefined) delete changes.nameEn;
    requireNamesLeft(changes, employee);
    const updated = store.updateEmployee(req.params.id, changes);
    res.json(updated ? employeeFor(req, updated) : updated);
  }));
  /**
   * Move a person to another company of the same group from a date: the old
   * employment ends, a new one opens there (store.transferEmployee). Needs HR
   * management in both companies and the right to set pay, IDs and bank
   * details, since those are written into the new company.
   */
  app.post('/employees/:id/transfer', authMiddleware, handler((req, res) => {
    const employee = store.getEmployeeById(req.params.id);
    if (!employee) throw new HttpError(404, 'Employee not found.');
    requireCompanyRoles(req, employee.companyId, companyManagementRoles);
    const body = asRecord(req.body ?? {}, 'body');
    const targetId = requiredString(body.companyId, 'companyId');
    const on = new Date(requiredString(body.date, 'date'));
    if (Number.isNaN(on.getTime())) throw new HttpError(400, 'date is not a valid date.');
    requireCompanyAccess(req, targetId);
    requireCompanyRoles(req, targetId, companyManagementRoles);
    for (const companyId of [employee.companyId, targetId]) {
      for (const field of ['salary', 'personal_ids', 'bank_details'] as const) requireFieldEdit(req, companyId, field);
    }
    if (targetId === employee.companyId) throw new HttpError(400, 'The person is already registered in this company.');
    const nodes = store.companyTreeNodes();
    if (topOf(nodes, targetId) !== topOf(nodes, employee.companyId)) throw new HttpError(400, 'A person can only move to a company of the same group.');
    if (employee.status === 'Terminated') throw new HttpError(409, 'This employment has ended; there is nothing to move.', { code: 'ENDED' });
    const pending = store.listLeaveRequests(employee.companyId).filter((r) => r.employeeId === employee.id && r.status === 'Pending');
    if (pending.length) throw new HttpError(409, 'Approve or reject this person\'s waiting leave first.', { code: 'LEAVE_PENDING' });
    const moved = withActor(req, () => store.transferEmployee(employee.id, targetId, on));
    res.status(201).json(employeeFor(req, moved));
  }));
  app.get('/employees/:id/leave-balance', authMiddleware, handler((req, res) => {
    const employee = store.getEmployeeById(req.params.id);
    if (!employee) throw new HttpError(404, 'Employee not found.');
    requireCompanyAccess(req, employee.companyId);
    requireInReach(req, employee);
    const year = req.query.year ? Number(req.query.year) : undefined;
    res.json(store.getLeaveBalance(req.params.id, year));
  }));

  // ─── Attendance ─────────────────────────────────────────────────────────────
  app.get('/companies/:companyId/attendance', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    res.json(store.listAttendance(req.params.companyId, {
      employeeId: optionalString(req.query.employeeId),
      from: optionalString(req.query.from),
      to: optionalString(req.query.to),
    }));
  }));
  app.post('/companies/:companyId/attendance', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    const body = asRecord(req.body, 'body');
    try {
      const record = store.upsertAttendance({
        companyId: req.params.companyId,
        employeeId: requiredString(body.employeeId, 'employeeId'),
        date: requiredString(body.date, 'date'),
        status: enumValue(body.status, 'status', ['present', 'absent', 'leave', 'holiday']) as any,
        hours: body.hours !== undefined ? requiredNumber(body.hours, 'hours') : undefined,
        note: optionalString(body.note),
      });
      res.status(201).json(record);
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, error instanceof Error ? error.message : 'Could not record attendance.');
    }
  }));
  app.delete('/attendance/:id', authMiddleware, handler((req, res) => {
    // Check who is asking before anything is removed.
    const record = store.getAttendanceById(req.params.id);
    if (!record) throw new HttpError(404, 'Attendance record not found.');
    requireCompanyRoles(req, record.companyId, companyManagementRoles);
    store.deleteAttendance(req.params.id);
    res.status(204).end();
  }));

  // ─── Fingerprint attendance: rules, device reports, the month worked out ──
  const isoDay = (value: unknown, fallback: string) => {
    const day = optionalString(value);
    if (day === undefined) return fallback;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) throw new HttpError(400, 'Dates are YYYY-MM-DD.');
    return day;
  };
  /** A range from ?month=YYYY-MM or ?from&to (this month by default), never longer than a year. */
  const rangeOf = (query: Record<string, unknown>) => {
    const month = optionalString(query.month);
    if (month !== undefined) {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new HttpError(400, 'month is YYYY-MM.');
      const [y, m] = month.split('-').map(Number);
      return { from: `${month}-01`, to: `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}` };
    }
    const today = new Date().toISOString().slice(0, 10);
    const to = isoDay(query.to, today);
    const from = isoDay(query.from, `${to.slice(0, 7)}-01`);
    if (from > to) throw new HttpError(400, 'The start is after the end.');
    if (datesBetween(from, to).length > 366) throw new HttpError(400, 'Ask for a year at most.');
    return { from, to };
  };

  app.get('/companies/:companyId/attendance-settings', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    res.json(store.attendanceBook.rules(req.params.companyId));
  }));
  app.put('/companies/:companyId/attendance-settings', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    res.json(store.attendanceBook.setRules(req.params.companyId, asRecord(req.body, 'body')));
  }));
  app.post('/companies/:companyId/attendance/import', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    const body = asRecord(req.body, 'body');
    const file = typeof body.file === 'string' ? Buffer.from(body.file.replace(/^data:[^,]*,/, ''), 'base64') : null;
    if (!file || !file.length) throw new HttpError(400, 'Attach the device report (.xls).');
    let link: Record<string, string> | undefined;
    if (body.link !== undefined) {
      const raw = asRecord(body.link, 'link');
      link = Object.fromEntries(Object.entries(raw).map(([deviceId, employeeId]) => [String(deviceId).trim(), requiredString(employeeId, 'link')]));
    }
    let report;
    try { report = readDeviceReport(file); }
    catch (error) {
      if (error instanceof XlsError) throw new HttpError(400, error.message, { code: 'DEVICE_FILE' });
      throw new HttpError(400, 'This file could not be read as a device report.', { code: 'DEVICE_FILE' });
    }
    res.json(store.attendanceBook.importReport(req.params.companyId, report, {
      dryRun: body.dryRun !== false, link, fileName: optionalString(body.fileName), actorName: req.user?.name,
    }));
  }));
  app.get('/companies/:companyId/attendance/imports', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    res.json(store.attendanceBook.imports(req.params.companyId));
  }));
  app.get('/companies/:companyId/attendance/summary', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    const { from, to } = rangeOf(req.query as Record<string, unknown>);
    res.json(store.attendanceBook.summary(req.params.companyId, from, to, optionalString(req.query.employeeId)));
  }));

  // Permissions to arrive late or leave early, recorded by HR for someone.
  app.get('/companies/:companyId/attendance-permissions', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    res.json(store.listAttendancePermissions(req.params.companyId, {
      employeeId: optionalString(req.query.employeeId),
      status: optionalString(req.query.status),
      from: optionalString(req.query.from),
      to: optionalString(req.query.to),
    }));
  }));
  const permissionInput = (body: Record<string, unknown>) => ({
    date: requiredString(body.date, 'date'),
    kind: enumValue(body.kind, 'kind', ['late', 'early']) as 'late' | 'early',
    time: requiredString(body.time, 'time'),
    reason: optionalString(body.reason) ?? null,
  });
  app.post('/companies/:companyId/attendance-permissions', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    const body = asRecord(req.body, 'body');
    res.status(201).json(withActor(req, () => store.createAttendancePermission({
      companyId: req.params.companyId, employeeId: requiredString(body.employeeId, 'employeeId'), ...permissionInput(body),
    })));
  }));
  app.put('/attendance-permissions/:id/status', authMiddleware, handler((req, res) => {
    const permission = store.getAttendancePermissionById(req.params.id);
    if (!permission) throw new HttpError(404, 'Permission not found.');
    requireCompanyRoles(req, permission.companyId, companyManagementRoles);
    const status = enumValue(req.body?.status, 'status', ['Pending', 'Approved', 'Rejected', 'Cancelled']) as any;
    res.json(withActor(req, () => store.setAttendancePermissionStatus(req.params.id, status, { userId: req.user?.id, name: req.user?.name }, optionalString(req.body?.reviewNote))));
  }));
  app.delete('/attendance-permissions/:id', authMiddleware, handler((req, res) => {
    const permission = store.getAttendancePermissionById(req.params.id);
    if (!permission) throw new HttpError(404, 'Permission not found.');
    requireCompanyRoles(req, permission.companyId, companyManagementRoles);
    store.deleteAttendancePermission(req.params.id);
    res.status(204).end();
  }));

  // ─── Payroll ──────────────────────────────────────────────────────────────
  app.get('/companies/:companyId/payroll-runs', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    res.json(runsFor(req, req.params.companyId, store.listPayrollRuns(req.params.companyId)));
  }));
  app.post('/companies/:companyId/payroll-runs', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    const body = asRecord(req.body, 'body');
    try {
      const run = withActor(req, () =>
        store.createPayrollRun(req.params.companyId, requiredString(body.period, 'period'), optionalString(body.notes)),
      );
      res.status(201).json(runFor(req, run));
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, error instanceof Error ? error.message : 'Could not create payroll run.');
    }
  }));
  const loadPayrollRun = (req: AuthedRequest) => {
    const run = store.getPayrollRunById(req.params.id);
    if (!run) throw new HttpError(404, 'Payroll run not found.');
    requireCompanyRoles(req, run.companyId, companyManagementRoles);
    return run;
  };
  app.get('/payroll-runs/:id', authMiddleware, handler((req, res) => {
    res.json(runFor(req, loadPayrollRun(req)));
  }));
  app.put('/payroll-runs/:id/status', authMiddleware, handler((req, res) => {
    loadPayrollRun(req);
    const body = asRecord(req.body, 'body');
    const status = enumValue(body.status, 'status', ['draft', 'approved', 'paid']) as any;
    const updated = store.updatePayrollRunStatus(req.params.id, status);
    res.json(updated ? runFor(req, updated) : updated);
  }));
  app.delete('/payroll-runs/:id', authMiddleware, handler((req, res) => {
    loadPayrollRun(req);
    store.deletePayrollRun(req.params.id);
    res.status(204).end();
  }));
  // Attendance deductions: suggested from the month's attendance, applied by payroll per payslip.
  app.post('/payroll-runs/:id/attendance-refresh', authMiddleware, handler((req, res) => {
    loadPayrollRun(req);
    requireFieldEdit(req, store.getPayrollRunById(req.params.id)!.companyId, 'salary');
    res.json(runFor(req, withActor(req, () => store.refreshAttendancePay(req.params.id))));
  }));
  app.put('/payroll-runs/:id/attendance-deductions', authMiddleware, handler((req, res) => {
    const run = loadPayrollRun(req);
    requireFieldEdit(req, run.companyId, 'salary');
    const body = asRecord(req.body, 'body');
    let changes: Array<{ payslipId: string; amount: number | null | 'suggested' }>;
    if (body.all === 'suggested' || body.all === null) {
      changes = run.payslips.filter((p) => body.all === null || p.attendanceSuggested !== undefined).map((p) => ({ payslipId: p.id, amount: body.all as 'suggested' | null }));
    } else {
      if (!Array.isArray(body.payslips) || body.payslips.length > 2000) throw new HttpError(400, 'Send payslips: [{ payslipId, amount }], or all: "suggested".');
      changes = body.payslips.map((c: any) => {
        if (!c || typeof c.payslipId !== 'string') throw new HttpError(400, 'Each change names a payslipId.');
        const amount = c.amount === null || c.amount === 'suggested' ? c.amount : Number(c.amount);
        return { payslipId: c.payslipId, amount };
      });
    }
    res.json(runFor(req, withActor(req, () => store.applyAttendancePay(run.id, changes))));
  }));
  app.get('/payroll-runs/:id/wps', authMiddleware, handler((req, res) => {
    const run = loadPayrollRun(req);
    // The bank file pays people: it waits for the run's approval like marking it paid.
    store.requireApproved('payroll_run', run.id, 'sent to the bank');
    // The file carries every employee's pay, IBAN and ID number.
    for (const field of ['salary', 'bank_details', 'personal_ids'] as const) {
      if (!seesField(req, run.companyId, field)) throw forbidden(run.companyId, `field:${field}`);
    }
    let csv: string;
    try { csv = store.buildWpsCsv(req.params.id); }
    catch (error) {
      if (error instanceof WpsDataError) throw new HttpError(409, error.message, { problems: error.problems });
      throw error;
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="wps-${run.period}.csv"`);
    res.send(csv);
  }));

  // ─── My leave: a person's own requests on their own HR record(s) ───────────
  // The record is linked to the login by HR; asking needs no HR rights, and a
  // request always starts Pending, so it goes to the company's approvers.
  // Only where the person still works (a member), HR is on, and the company keeps its own register.
  const myRecords = (req: AuthedRequest) => {
    const member = new Set(store.getUserById(req.user!.id)?.companyIds ?? []);
    return store.employeesOfUser(req.user!.id).filter((e) => member.has(e.companyId)
      && store.isModuleEnabled(e.companyId, 'hr') && !store.isUmbrellaCompany(e.companyId));
  };
  /** Each request with the name of its attached excuse, when there is one. */
  const withFiles = <T extends { id: string }>(companyId: string, requests: T[]) => {
    const names = store.leaveFiles.names(companyId);
    return requests.map((r) => (names.has(r.id) ? { ...r, fileName: names.get(r.id) } : r));
  };
  const myRecord = (req: AuthedRequest, employeeId: unknown) => {
    const record = typeof employeeId === 'string' ? myRecords(req).find((e) => e.id === employeeId) : undefined;
    if (!record) throw new HttpError(404, 'This is not one of your employee records.');
    return record;
  };
  app.get('/me/leave', authMiddleware, handler((req, res) => {
    const year = new Date().getFullYear();
    res.json({
      records: myRecords(req).map((e) => ({
        employeeId: e.id,
        name: e.name,
        companyId: e.companyId,
        companyName: store.getCompanyById(e.companyId)?.name ?? '',
        balance: store.getLeaveBalance(e.id, year),
        leaveTypes: store.listLeaveTypes(e.companyId).map((t) => ({ id: t.id, name: t.name, paid: t.paid, deductsBalance: t.deductsBalance })),
        requests: withFiles(e.companyId, store.listLeaveRequests(e.companyId, { employeeId: e.id })),
      })),
    });
  }));
  app.post('/me/leave-requests', authMiddleware, handler((req, res) => {
    const body = asRecord(req.body, 'body');
    const record = myRecord(req, body.employeeId);
    const leaveTypeId = optionalString(body.leaveTypeId) || null;
    if (leaveTypeId && store.getLeaveTypeById(leaveTypeId)?.companyId !== record.companyId) {
      throw new HttpError(400, 'Choose a leave type of the company you are registered in.');
    }
    const file = body.file === undefined || body.file === null ? undefined : parseLeaveFile(body.file);
    try {
      const made = withActor(req, () => store.createLeaveRequest({
        companyId: record.companyId,
        employeeId: record.id,
        leaveTypeId,
        startDate: requiredString(body.startDate, 'startDate'),
        endDate: requiredString(body.endDate, 'endDate'),
        reason: optionalString(body.reason) ?? null,
        status: 'Pending',
      }));
      res.status(201).json({ ...made, file: file ? store.leaveFiles.put(made, file, actorOf(req)) : undefined });
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, error instanceof Error ? error.message : 'Could not create leave request.');
    }
  }));

  // ─── My attendance and payslips: the same records, read only ───────────────
  const recordView = (e: Employee) => ({ employeeId: e.id, name: e.name, companyId: e.companyId, companyName: store.getCompanyById(e.companyId)?.name ?? '' });
  app.get('/me/attendance', authMiddleware, handler((req, res) => {
    // This month by default; a range never longer than a year.
    const today = new Date().toISOString().slice(0, 10);
    const to = isoDay(req.query.to, today);
    const from = isoDay(req.query.from, `${to.slice(0, 7)}-01`);
    if (from > to) throw new HttpError(400, 'The start is after the end.');
    if (Date.parse(to) - Date.parse(from) > 366 * 86_400_000) throw new HttpError(400, 'Ask for a year at most.');
    res.json({
      from,
      to,
      records: myRecords(req).map((e) => ({
        ...recordView(e),
        days: store.listAttendance(e.companyId, { employeeId: e.id, from, to })
          .map(({ id, date, status, hours, note }) => ({ id, date, status, hours, note })),
      })),
    });
  }));
  app.get('/me/payslips', authMiddleware, handler((req, res) => {
    // Pay where the person is registered: only approved or paid runs, where payroll is on.
    res.json({
      records: myRecords(req).filter((e) => store.isModuleEnabled(e.companyId, 'payroll')).map((e) => ({
        ...recordView(e),
        currency: store.getCompanyFinanceSettings(e.companyId).currencyCode,
        payslips: store.payslipsOfEmployee(e.id)
          .map(({ id, runId, period, status, basic, allowances, deductions, net }) => ({ id, runId, period, status, basic, allowances, deductions, net })),
      })),
    });
  }));

  // My month worked out, and my permissions to be late or leave early.
  app.get('/me/attendance-summary', authMiddleware, handler((req, res) => {
    const { from, to } = rangeOf(req.query as Record<string, unknown>);
    res.json({
      from,
      to,
      records: myRecords(req).map((e) => {
        const summary = store.attendanceBook.summary(e.companyId, from, to, e.id);
        const person = summary.people[0];
        return { ...recordView(e), mode: person?.mode ?? 'biometric', schedule: person?.schedule, totals: person?.totals, days: person?.days ?? [] };
      }),
    });
  }));
  app.get('/me/attendance-permissions', authMiddleware, handler((req, res) => {
    res.json({
      records: myRecords(req).map((e) => ({ ...recordView(e), permissions: store.listAttendancePermissions(e.companyId, { employeeId: e.id }).slice(0, 100) })),
    });
  }));
  app.post('/me/attendance-permissions', authMiddleware, handler((req, res) => {
    const body = asRecord(req.body, 'body');
    const record = myRecord(req, body.employeeId);
    res.status(201).json(withActor(req, () => store.createAttendancePermission({ companyId: record.companyId, employeeId: record.id, ...permissionInput(body) })));
  }));
  app.post('/me/attendance-permissions/:id/cancel', authMiddleware, handler((req, res) => {
    const permission = store.getAttendancePermissionById(req.params.id);
    const mine = permission ? myRecords(req).some((e) => e.id === permission.employeeId) : false;
    if (!permission || !mine) throw new HttpError(404, 'This is not one of your permissions.');
    if (permission.status !== 'Pending') throw new HttpError(409, 'Only a permission still waiting can be cancelled.');
    res.json(withActor(req, () => store.setAttendancePermissionStatus(permission.id, 'Cancelled', { userId: req.user?.id, name: req.user?.name })));
  }));

  // ─── Employee files: contract, passport, ID... ─────────────────────────────
  // HR with the personal IDs field sees and keeps them; the person sees their
  // own and may send one, which waits for HR. Nobody else sees them.
  const requireFileReader = (req: AuthedRequest, employee: Employee) => {
    const self = !!employee.userId && employee.userId === req.user?.id;
    if (!self && !seesField(req, employee.companyId, 'personal_ids')) throw forbidden(employee.companyId, 'field:personal_ids');
  };
  const fileOf = (req: AuthedRequest) => {
    const file = store.employeeFiles.get(req.params.id);
    if (!file) throw new HttpError(404, 'File not found.');
    const employee = store.getEmployeeById(file.employeeId);
    if (!employee) throw new HttpError(404, 'File not found.');
    return { file, employee };
  };
  const sendFile = (res: any, file: { fileName: string; mimeType?: string; content: Buffer }, download: boolean) => {
    const safeName = file.fileName.replace(/[^a-zA-Z0-9._ -]+/g, '_') || 'file';
    res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename="${safeName}"`);
    res.setHeader('Content-Length', String(file.content.length));
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(file.content);
  };
  const actorOf = (req: AuthedRequest) => ({ userId: req.user?.id, name: req.user?.name });

  app.get('/companies/:companyId/employee-files', authMiddleware, handler((req, res) => {
    requireCompanyAccess(req, req.params.companyId);
    if (!seesField(req, req.params.companyId, 'personal_ids')) throw forbidden(req.params.companyId, 'field:personal_ids');
    res.json(store.employeeFiles.overview(req.params.companyId));
  }));
  app.get('/employees/:id/files', authMiddleware, handler((req, res) => {
    const employee = store.getEmployeeById(req.params.id);
    if (!employee) throw new HttpError(404, 'Employee not found.');
    requireCompanyAccess(req, employee.companyId);
    requireFileReader(req, employee);
    res.json(store.employeeFiles.list(employee.id));
  }));
  app.post('/employees/:id/files', authMiddleware, handler((req, res) => {
    const employee = store.getEmployeeById(req.params.id);
    if (!employee) throw new HttpError(404, 'Employee not found.');
    requireCompanyRoles(req, employee.companyId, companyManagementRoles);
    requireFieldEdit(req, employee.companyId, 'personal_ids');
    const input = parseEmployeeFile(asRecord(req.body, 'body'));
    res.status(201).json(withActor(req, () => store.employeeFiles.add(employee, input, actorOf(req), false)));
  }));
  app.get('/employee-files/:id/content', authMiddleware, handler((req, res) => {
    const { file, employee } = fileOf(req);
    requireCompanyAccess(req, employee.companyId);
    requireFileReader(req, employee);
    sendFile(res, store.employeeFiles.content(file.id)!, req.query.download !== undefined);
  }));
  app.put('/employee-files/:id/review', authMiddleware, handler((req, res) => {
    const { file } = fileOf(req);
    requireCompanyRoles(req, file.companyId, companyManagementRoles);
    requireFieldEdit(req, file.companyId, 'personal_ids');
    const body = asRecord(req.body, 'body');
    const decision = enumValue(body.status, 'status', ['approved', 'rejected']) as 'approved' | 'rejected';
    res.json(withActor(req, () => store.employeeFiles.review(file.id, decision, actorOf(req), optionalString(body.note))));
  }));
  app.delete('/employee-files/:id', authMiddleware, handler((req, res) => {
    const { file } = fileOf(req);
    requireCompanyRoles(req, file.companyId, companyManagementRoles);
    requireFieldEdit(req, file.companyId, 'personal_ids');
    store.employeeFiles.remove(file.id);
    res.status(204).end();
  }));

  // My files: what HR keeps for me, and the ones I sent that wait for HR.
  app.get('/me/employee-files', authMiddleware, handler((req, res) => {
    res.json({ records: myRecords(req).map((e) => ({ ...recordView(e), files: store.employeeFiles.list(e.id) })) });
  }));
  app.post('/me/employee-files', authMiddleware, handler((req, res) => {
    const body = asRecord(req.body, 'body');
    const record = myRecord(req, body.employeeId);
    const input = parseEmployeeFile(body);
    res.status(201).json(withActor(req, () => store.employeeFiles.add(record, input, actorOf(req), true)));
  }));
  const myFile = (req: AuthedRequest) => {
    const file = store.employeeFiles.get(req.params.id);
    if (!file || !myRecords(req).some((e) => e.id === file.employeeId)) throw new HttpError(404, 'This is not one of your files.');
    return file;
  };
  app.get('/me/employee-files/:id/content', authMiddleware, handler((req, res) => {
    sendFile(res, store.employeeFiles.content(myFile(req).id)!, req.query.download !== undefined);
  }));
  app.delete('/me/employee-files/:id', authMiddleware, handler((req, res) => {
    const file = myFile(req);
    if (file.status !== 'pending') throw new HttpError(409, 'Only a file still waiting for HR can be taken back.');
    store.employeeFiles.remove(file.id);
    res.status(204).end();
  }));

  app.get('/companies/:companyId/leave-types', authMiddleware, handler((req, res) => {
    requireCompanyAccess(req, req.params.companyId);
    res.json(store.listLeaveTypes(req.params.companyId));
  }));
  app.post('/companies/:companyId/leave-types', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name) throw new HttpError(400, 'Leave type name is required.');
    const deductsBalance = typeof req.body?.deductsBalance === 'boolean' ? req.body.deductsBalance : undefined;
    res.status(201).json(store.createLeaveType({ companyId: req.params.companyId, name, paid: req.body?.paid, deductsBalance }));
  }));
  app.put('/leave-types/:id', authMiddleware, handler((req, res) => {
    const leaveType = store.getLeaveTypeById(req.params.id);
    if (!leaveType) throw new HttpError(404, 'Leave type not found.');
    requireCompanyRoles(req, leaveType.companyId, companyManagementRoles);
    const flag = (v: unknown) => (typeof v === 'boolean' ? v : undefined);
    res.json(store.updateLeaveType(req.params.id, { name: req.body?.name, paid: flag(req.body?.paid), deductsBalance: flag(req.body?.deductsBalance) }));
  }));

  app.get('/companies/:companyId/leave-requests', authMiddleware, handler((req, res) => {
    requireCompanyAccess(req, req.params.companyId);
    const reach = reachOf(req, req.params.companyId);
    res.json(withFiles(req.params.companyId, store.listLeaveRequests(req.params.companyId, {
      status: req.query.status as string | undefined,
      employeeId: req.query.employeeId as string | undefined,
    }).filter((r) => !reach || reach.has(r.employeeId))));
  }));
  app.post('/companies/:companyId/leave-requests', authMiddleware, handler((req, res) => {
    requireCompanyRoles(req, req.params.companyId, companyManagementRoles);
    const body = req.body || {};
    if (!body.employeeId || !body.startDate || !body.endDate) {
      throw new HttpError(400, 'employeeId, startDate, and endDate are required.');
    }
    const file = body.file === undefined || body.file === null ? undefined : parseLeaveFile(body.file);
    try {
      const made = withActor(req, () => store.createLeaveRequest({
        companyId: req.params.companyId,
        employeeId: body.employeeId,
        leaveTypeId: body.leaveTypeId,
        startDate: body.startDate,
        endDate: body.endDate,
        days: body.days,
        reason: body.reason,
        status: body.status,
      }));
      res.status(201).json({ ...made, file: file ? store.leaveFiles.put(made, file, actorOf(req)) : undefined });
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, error instanceof Error ? error.message : 'Could not create leave request.');
    }
  }));
  app.put('/leave-requests/:id/status', authMiddleware, handler((req, res) => {
    const request = store.getLeaveRequestById(req.params.id);
    if (!request) throw new HttpError(404, 'Leave request not found.');
    requireCompanyRoles(req, request.companyId, companyManagementRoles);
    const status = req.body?.status;
    if (!['Pending', 'Approved', 'Rejected', 'Cancelled'].includes(status)) {
      throw new HttpError(400, 'Invalid leave request status.');
    }
    res.json(withActor(req, () => store.setLeaveRequestStatus(req.params.id, status, { userId: req.user?.id, name: req.user?.name }, req.body?.reviewNote)));
  }));

  // ─── The excuse behind a leave request (a sick note...) ─────────────────────
  const leaveOf = (req: AuthedRequest) => {
    const request = store.getLeaveRequestById(req.params.id);
    if (!request) throw new HttpError(404, 'Leave request not found.');
    return request;
  };
  const isMine = (req: AuthedRequest, employeeId: string) => store.employeesOfUser(req.user!.id).some((e) => e.id === employeeId);
  /** Whoever sees the request: the person, its approvers, and those whose HR reach holds the person. */
  const seesLeave = (req: AuthedRequest, request: { id: string; companyId: string; employeeId: string }): boolean => {
    if (isMine(req, request.employeeId) || store.approvals.involves('leave_request', request.id, req.user!.id)) return true;
    if (!canAccessCompany(req.user!, request.companyId)) return false;
    const reach = reachOf(req, request.companyId);
    return !reach || reach.has(request.employeeId);
  };
  /** Attaching one: the person while it waits, or HR who may change leave. */
  const requireLeaveFileEdit = (req: AuthedRequest, request: { companyId: string; employeeId: string; status: string }) => {
    if (isMine(req, request.employeeId) && request.status === 'Pending') return;
    requireCompanyRoles(req, request.companyId, companyManagementRoles, 'hr.edit');
    requireInReach(req, store.getEmployeeById(request.employeeId)!);
  };
  app.get('/leave-requests/:id/file', authMiddleware, handler((req, res) => {
    const request = leaveOf(req);
    if (!seesLeave(req, request)) throw new HttpError(404, 'Leave request not found.');
    const file = store.leaveFiles.content(request.id);
    if (!file) throw new HttpError(404, 'No file is attached to this leave request.');
    sendFile(res, file, req.query.download !== undefined);
  }));
  app.put('/leave-requests/:id/file', authMiddleware, handler((req, res) => {
    const request = leaveOf(req);
    if (!seesLeave(req, request)) throw new HttpError(404, 'Leave request not found.');
    requireLeaveFileEdit(req, request);
    res.json(withActor(req, () => store.leaveFiles.put(request, parseLeaveFile(req.body), actorOf(req))));
  }));
  app.delete('/leave-requests/:id/file', authMiddleware, handler((req, res) => {
    const request = leaveOf(req);
    if (!seesLeave(req, request)) throw new HttpError(404, 'Leave request not found.');
    requireLeaveFileEdit(req, request);
    store.leaveFiles.remove(request.id);
    res.status(204).end();
  }));
}

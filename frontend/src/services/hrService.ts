import { apiFetch, getStoredToken } from '@/lib/api-client';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:4006';

export type EmploymentType = 'Full-time' | 'Part-time' | 'Contractor' | 'Intern';
export type EmployeeStatus = 'Active' | 'On Leave' | 'Terminated';
export type LeaveRequestStatus = 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';

export interface Department {
  id: string;
  companyId: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface Employee {
  id: string;
  companyId: string;
  userId?: string;
  name: string;
  /** Two-language names; `name` stays filled (spec 2026-11-10-bilingual-names-design). */
  nameAr?: string;
  nameEn?: string;
  email?: string;
  phone?: string;
  jobTitle?: string;
  departmentId?: string;
  managerId?: string;
  /** The manager's name, wherever in the group they are registered. */
  managerName?: string;
  employmentType?: EmploymentType;
  status: EmployeeStatus;
  hireDate?: Date;
  endDate?: Date;
  annualLeaveAllowance: number;
  notes?: string;
  basicSalary?: number;
  allowances?: number;
  deductions?: number;
  bankName?: string;
  iban?: string;
  bankCode?: string;
  idType?: 'civil_id' | 'passport';
  idNumber?: string;
  /** Fingerprint (default) or field staff, present on every working day. */
  attendanceMode?: AttendanceMode;
  /** The person's number on the fingerprint device. */
  deviceId?: string;
  /** Own hours; empty means the company's. Weekdays 0 = Sunday. */
  workDays?: number[];
  workStart?: string;
  workEnd?: string;
  breakMinutes?: number;
  createdAt: Date;
  updatedAt: Date;
}

export type AttendanceMode = 'biometric' | 'field';
export type AttendanceStatus = 'present' | 'absent' | 'leave' | 'holiday';

export interface AttendanceRecord {
  id: string;
  companyId: string;
  employeeId: string;
  date: string;
  status: AttendanceStatus;
  hours: number;
  note?: string;
  firstIn?: string;
  lastOut?: string;
  punchCount?: number;
  source?: 'device' | 'manual';
  createdAt: string;
}

export type PayrollRunStatus = 'draft' | 'approved' | 'paid';

export interface Payslip {
  id: string;
  runId: string;
  companyId: string;
  employeeId: string;
  employeeName: string;
  basic: number;
  allowances: number;
  deductions: number;
  net: number;
  /** What attendance suggests taking off; not in net until applied. */
  attendanceSuggested?: number;
  /** The attendance deduction applied: part of deductions and net. */
  attendanceApplied?: number;
  attendanceDetail?: { absentDays: number; lateMinutes: number; earlyMinutes: number; dayPay: number; minutePay: number };
}

export interface PayrollRun {
  id: string;
  companyId: string;
  period: string;
  status: PayrollRunStatus;
  notes?: string;
  payslips: Payslip[];
  totalNet: number;
  createdAt: string;
}

export interface LeaveType {
  id: string;
  companyId: string;
  name: string;
  paid: boolean;
  /** Its days use up the annual balance (sick and special leave do not). */
  deductsBalance: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface LeaveRequest {
  id: string;
  companyId: string;
  employeeId: string;
  leaveTypeId?: string;
  startDate: Date;
  endDate: Date;
  days: number;
  reason?: string;
  status: LeaveRequestStatus;
  reviewedByUserId?: string;
  reviewedByName?: string;
  reviewedAt?: Date;
  reviewNote?: string;
  /** The name of the excuse attached to it (a sick note...), when there is one. */
  fileName?: string;
  createdAt: Date;
  updatedAt: Date;
}

/** An excuse to attach: sent with the request, or later. */
export interface LeaveFileUpload { fileName: string; mimeType?: string; contentBase64: string }

export interface LeaveBalance {
  employeeId: string;
  year: number;
  allowance: number;
  used: number;
  pending: number;
  remaining: number;
}

const toDate = (v: any) => (v ? new Date(v) : undefined);

const decodeEmployee = (r: any): Employee => ({
  ...r,
  hireDate: toDate(r.hireDate),
  endDate: toDate(r.endDate),
  annualLeaveAllowance: Number(r.annualLeaveAllowance ?? 0),
  createdAt: toDate(r.createdAt) ?? new Date(),
  updatedAt: toDate(r.updatedAt) ?? new Date(),
});

const decodeRequest = (r: any): LeaveRequest => ({
  ...r,
  startDate: toDate(r.startDate) ?? new Date(),
  endDate: toDate(r.endDate) ?? new Date(),
  days: Number(r.days ?? 0),
  reviewedAt: toDate(r.reviewedAt),
  createdAt: toDate(r.createdAt) ?? new Date(),
  updatedAt: toDate(r.updatedAt) ?? new Date(),
});

// ── Departments ──────────────────────────────────────────────────────────────
export async function getDepartments(companyId: string): Promise<Department[]> {
  return apiFetch<Department[]>(`/companies/${companyId}/departments`);
}
export async function createDepartment(companyId: string, name: string): Promise<Department> {
  return apiFetch<Department>(`/companies/${companyId}/departments`, { method: 'POST', body: JSON.stringify({ name }) });
}
export async function updateDepartment(id: string, name: string): Promise<Department> {
  return apiFetch<Department>(`/departments/${id}`, { method: 'PUT', body: JSON.stringify({ name }) });
}
export async function deleteDepartment(id: string): Promise<void> {
  await apiFetch(`/departments/${id}`, { method: 'DELETE' });
}

// ── Employees ────────────────────────────────────────────────────────────────
export async function getEmployees(companyId: string): Promise<Employee[]> {
  const data = await apiFetch<any[]>(`/companies/${companyId}/employees`);
  return data.map(decodeEmployee);
}
export async function createEmployee(companyId: string, input: Partial<Employee>): Promise<Employee> {
  const data = await apiFetch<any>(`/companies/${companyId}/employees`, {
    method: 'POST',
    body: JSON.stringify({ ...input, hireDate: input.hireDate instanceof Date ? input.hireDate.toISOString() : input.hireDate }),
  });
  return decodeEmployee(data);
}
/** Who can be a manager: working people of every company of the group, with their company. */
export interface ManagerChoice { id: string; name: string; nameAr?: string; nameEn?: string; jobTitle?: string; companyId: string; companyName: string }
export const getManagerChoices = (companyId: string) => apiFetch<ManagerChoice[]>(`/companies/${companyId}/manager-choices`);

/** Moves a person to another company of the group from a date; returns the new employment. */
export async function transferEmployee(id: string, companyId: string, date: string): Promise<Employee> {
  const data = await apiFetch<any>(`/employees/${id}/transfer`, { method: 'POST', body: JSON.stringify({ companyId, date }) });
  return decodeEmployee(data);
}

export async function updateEmployee(id: string, updates: Partial<Employee>): Promise<Employee> {
  const data = await apiFetch<any>(`/employees/${id}`, {
    method: 'PUT',
    body: JSON.stringify({ ...updates, hireDate: updates.hireDate instanceof Date ? updates.hireDate.toISOString() : updates.hireDate }),
  });
  return decodeEmployee(data);
}
export async function deleteEmployee(id: string): Promise<void> {
  await apiFetch(`/employees/${id}`, { method: 'DELETE' });
}
export async function getLeaveBalance(employeeId: string, year?: number): Promise<LeaveBalance> {
  const q = year ? `?year=${year}` : '';
  return apiFetch<LeaveBalance>(`/employees/${employeeId}/leave-balance${q}`);
}

// ── Leave types ──────────────────────────────────────────────────────────────
export async function getLeaveTypes(companyId: string): Promise<LeaveType[]> {
  return apiFetch<LeaveType[]>(`/companies/${companyId}/leave-types`);
}
export async function createLeaveType(companyId: string, name: string, paid: boolean, deductsBalance?: boolean): Promise<LeaveType> {
  return apiFetch<LeaveType>(`/companies/${companyId}/leave-types`, { method: 'POST', body: JSON.stringify({ name, paid, deductsBalance }) });
}
export async function updateLeaveType(id: string, name: string, paid: boolean, deductsBalance?: boolean): Promise<LeaveType> {
  return apiFetch<LeaveType>(`/leave-types/${id}`, { method: 'PUT', body: JSON.stringify({ name, paid, deductsBalance }) });
}
export async function deleteLeaveType(id: string): Promise<void> {
  await apiFetch(`/leave-types/${id}`, { method: 'DELETE' });
}

// ── Leave requests ───────────────────────────────────────────────────────────
export async function getLeaveRequests(companyId: string, filters?: { status?: string; employeeId?: string }): Promise<LeaveRequest[]> {
  const params = new URLSearchParams();
  if (filters?.status) params.set('status', filters.status);
  if (filters?.employeeId) params.set('employeeId', filters.employeeId);
  const q = params.toString() ? `?${params.toString()}` : '';
  const data = await apiFetch<any[]>(`/companies/${companyId}/leave-requests${q}`);
  return data.map(decodeRequest);
}
export async function createLeaveRequest(
  companyId: string,
  input: { employeeId: string; leaveTypeId?: string; startDate: string; endDate: string; reason?: string; file?: LeaveFileUpload },
): Promise<LeaveRequest> {
  const data = await apiFetch<any>(`/companies/${companyId}/leave-requests`, { method: 'POST', body: JSON.stringify(input) });
  return decodeRequest(data);
}
// ── My leave: the person's own HR records (linked to their login) ───────────
export interface MyLeaveRecord {
  employeeId: string;
  name: string;
  companyId: string;
  companyName: string;
  balance: LeaveBalance;
  leaveTypes: Array<{ id: string; name: string; paid: boolean; deductsBalance: boolean }>;
  requests: LeaveRequest[];
}
export async function getMyLeave(): Promise<MyLeaveRecord[]> {
  const data = await apiFetch<{ records: any[] }>('/me/leave');
  return (data.records ?? []).map((r) => ({ ...r, requests: (r.requests ?? []).map(decodeRequest) }));
}
/** Always Pending: it goes to the approvers of the company the person is registered in. */
export async function requestMyLeave(input: { employeeId: string; leaveTypeId?: string; startDate: string; endDate: string; reason?: string; file?: LeaveFileUpload }): Promise<LeaveRequest> {
  return decodeRequest(await apiFetch<any>('/me/leave-requests', { method: 'POST', body: JSON.stringify(input) }));
}
/** Attaches (or replaces) a request's excuse: the person while it waits, or HR. */
export const putLeaveFile = (leaveRequestId: string, file: LeaveFileUpload) =>
  apiFetch<{ fileName: string }>(`/leave-requests/${leaveRequestId}/file`, { method: 'PUT', body: JSON.stringify(file) });
/** Opens a request's excuse; the bytes come through the API with the login. */
export async function openLeaveFile(leaveRequestId: string): Promise<void> {
  const token = getStoredToken();
  const res = await fetch(`${API_BASE}/leave-requests/${leaveRequestId}/file`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    let message = 'Could not open the file.';
    try { const data = await res.json(); if (data?.message) message = data.message; } catch { /* keep the default */ }
    throw new Error(message);
  }
  const url = URL.createObjectURL(await res.blob());
  window.open(url, '_blank', 'noopener,noreferrer');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
export async function setLeaveRequestStatus(id: string, status: LeaveRequestStatus, reviewNote?: string): Promise<LeaveRequest> {
  const data = await apiFetch<any>(`/leave-requests/${id}/status`, { method: 'PUT', body: JSON.stringify({ status, reviewNote }) });
  return decodeRequest(data);
}
export async function deleteLeaveRequest(id: string): Promise<void> {
  await apiFetch(`/leave-requests/${id}`, { method: 'DELETE' });
}

// ─── Attendance ──────────────────────────────────────────────────────────────

export async function getAttendance(
  companyId: string, filters?: { employeeId?: string; from?: string; to?: string },
): Promise<AttendanceRecord[]> {
  if (!companyId) return [];
  const q = new URLSearchParams();
  if (filters?.employeeId) q.set('employeeId', filters.employeeId);
  if (filters?.from) q.set('from', filters.from);
  if (filters?.to) q.set('to', filters.to);
  const qs = q.toString();
  return apiFetch<AttendanceRecord[]>(`/companies/${companyId}/attendance${qs ? `?${qs}` : ''}`);
}

export async function upsertAttendance(
  companyId: string,
  data: { employeeId: string; date: string; status: AttendanceStatus; hours?: number; note?: string },
): Promise<AttendanceRecord> {
  return apiFetch<AttendanceRecord>(`/companies/${companyId}/attendance`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteAttendance(id: string): Promise<void> {
  await apiFetch(`/attendance/${id}`, { method: 'DELETE' });
}

// ── My attendance and payslips: read only, on the person's own HR records ──
export interface MyRecordHead {
  employeeId: string;
  name: string;
  companyId: string;
  companyName: string;
}
export interface MyAttendanceRecord extends MyRecordHead {
  days: Array<{ id: string; date: string; status: AttendanceStatus; hours: number; note?: string }>;
}
export async function getMyAttendance(range?: { from?: string; to?: string }): Promise<{ from: string; to: string; records: MyAttendanceRecord[] }> {
  const q = new URLSearchParams();
  if (range?.from) q.set('from', range.from);
  if (range?.to) q.set('to', range.to);
  const qs = q.toString();
  const data = await apiFetch<{ from: string; to: string; records?: MyAttendanceRecord[] }>(`/me/attendance${qs ? `?${qs}` : ''}`);
  return { from: data.from, to: data.to, records: data.records ?? [] };
}
export interface MyPayslip {
  id: string;
  runId: string;
  period: string;
  status: PayrollRunStatus;
  basic: number;
  allowances: number;
  deductions: number;
  net: number;
}
export interface MyPayslipsRecord extends MyRecordHead {
  currency: string;
  payslips: MyPayslip[];
}
/** Approved or paid runs only, where the person is registered and payroll is on. */
export async function getMyPayslips(): Promise<MyPayslipsRecord[]> {
  const data = await apiFetch<{ records?: MyPayslipsRecord[] }>('/me/payslips');
  return data.records ?? [];
}

// ─── Payroll ─────────────────────────────────────────────────────────────────

export async function getPayrollRuns(companyId: string): Promise<PayrollRun[]> {
  if (!companyId) return [];
  return apiFetch<PayrollRun[]>(`/companies/${companyId}/payroll-runs`);
}

export async function getPayrollRun(id: string): Promise<PayrollRun> {
  return apiFetch<PayrollRun>(`/payroll-runs/${id}`);
}

export async function createPayrollRun(
  companyId: string, period: string, notes?: string,
): Promise<PayrollRun> {
  return apiFetch<PayrollRun>(`/companies/${companyId}/payroll-runs`, {
    method: 'POST',
    body: JSON.stringify({ period, notes }),
  });
}

export async function setPayrollRunStatus(id: string, status: PayrollRunStatus): Promise<PayrollRun> {
  return apiFetch<PayrollRun>(`/payroll-runs/${id}/status`, {
    method: 'PUT',
    body: JSON.stringify({ status }),
  });
}

export async function deletePayrollRun(id: string): Promise<void> {
  await apiFetch(`/payroll-runs/${id}`, { method: 'DELETE' });
}

/** The bank file cannot be built: `problems` names each missing detail. */
export class WpsDownloadError extends Error {
  constructor(message: string, public readonly problems: string[]) { super(message); }
}

/** Fetch the WPS CSV (authenticated) and trigger a browser download. */
export async function downloadWps(runId: string, period: string): Promise<void> {
  const res = await fetch(`${API_BASE}/payroll-runs/${runId}/wps`, {
    headers: { Authorization: `Bearer ${getStoredToken() ?? ''}` },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new WpsDownloadError(body?.message || 'Could not download the WPS file.', Array.isArray(body?.problems) ? body.problems : []);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `wps-${period}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ── Fingerprint attendance: the company's rules, device reports, the month worked out ──
export interface AttendanceRules {
  workDays: number[];
  start: string;
  end: string;
  breakMinutes: number;
  lateGraceMinutes: number;
  lateFrom: 'start' | 'grace';
  earlyGraceMinutes: number;
  holidays: Array<{ date: string; name: string }>;
  /** Weekdays with other hours (a short Thursday): "0"…"6" → start and end. */
  dayHours?: Record<string, { start: string; end: string }>;
  /** Payroll: suggest taking absent days, and late and early minutes, off pay. */
  deductAbsence?: boolean;
  deductLateEarly?: boolean;
  payBasis?: 'basic' | 'gross';
  dayDivisor?: 'thirty' | 'workdays';
}
export const getAttendanceRules = (companyId: string) => apiFetch<AttendanceRules>(`/companies/${companyId}/attendance-settings`);
export const saveAttendanceRules = (companyId: string, rules: Partial<AttendanceRules>) =>
  apiFetch<AttendanceRules>(`/companies/${companyId}/attendance-settings`, { method: 'PUT', body: JSON.stringify(rules) });

export interface DeviceImportPreview {
  from: string;
  to: string;
  matched: Array<{ deviceId: string; deviceName: string; employeeId: string; employeeName: string; days: number }>;
  unmatched: Array<{ deviceId: string; name: string; department: string; days: number }>;
  unlinkedEmployees: Array<{ id: string; name: string }>;
  daysWritten: number;
  keptManual: number;
  dryRun: boolean;
}
/** A device report (.xls, base64) into one company: a preview unless dryRun is false. */
export const importDeviceReport = (companyId: string, input: { file: string; fileName?: string; dryRun: boolean; link?: Record<string, string> }) =>
  apiFetch<DeviceImportPreview>(`/companies/${companyId}/attendance/import`, { method: 'POST', body: JSON.stringify(input) });
export interface AttendanceImport { id: string; from: string; to: string; fileName?: string; people: number; days: number; createdByName?: string; createdAt: string }
export const getAttendanceImports = (companyId: string) => apiFetch<AttendanceImport[]>(`/companies/${companyId}/attendance/imports`);

export type DayKind = 'present' | 'absent' | 'leave' | 'holiday' | 'off' | 'nodata' | 'not_employed';
export interface AttendanceDay {
  date: string;
  kind: DayKind;
  firstIn?: string;
  lastOut?: string;
  workedMinutes: number;
  lateMinutes: number;
  earlyMinutes: number;
  excused: boolean;
  needsReview: boolean;
  extraDay: boolean;
  holiday?: string;
  note?: string;
}
export interface AttendanceTotals {
  workDays: number; present: number; absent: number; leave: number; holidays: number;
  lateDays: number; lateMinutes: number; earlyDays: number; earlyMinutes: number; excusedDays: number;
  workedMinutes: number; needsReview: number; extraDays: number; noData: number;
}
export interface PersonMonth {
  employeeId: string;
  name: string;
  jobTitle?: string;
  mode: AttendanceMode;
  deviceId?: string;
  schedule: { workDays: number[]; start: string; end: string; breakMinutes: number };
  totals: AttendanceTotals;
  days: AttendanceDay[];
}
export const getAttendanceSummary = (companyId: string, month: string, employeeId?: string) =>
  apiFetch<{ from: string; to: string; rules: AttendanceRules; people: PersonMonth[] }>(
    `/companies/${companyId}/attendance/summary?month=${encodeURIComponent(month)}${employeeId ? `&employeeId=${encodeURIComponent(employeeId)}` : ''}`,
  );

export type PermissionKind = 'late' | 'early';
export interface AttendancePermission {
  id: string;
  companyId: string;
  employeeId: string;
  date: string;
  kind: PermissionKind;
  time: string;
  reason?: string;
  status: LeaveRequestStatus;
  reviewedByName?: string;
  reviewNote?: string;
  createdAt: string;
}
export const getAttendancePermissions = (companyId: string, filters: { status?: string; from?: string; to?: string } = {}) => {
  const q = new URLSearchParams(Object.entries(filters).filter(([, v]) => v) as Array<[string, string]>).toString();
  return apiFetch<AttendancePermission[]>(`/companies/${companyId}/attendance-permissions${q ? `?${q}` : ''}`);
};
export const createAttendancePermission = (companyId: string, input: { employeeId: string; date: string; kind: PermissionKind; time: string; reason?: string }) =>
  apiFetch<AttendancePermission>(`/companies/${companyId}/attendance-permissions`, { method: 'POST', body: JSON.stringify(input) });
export const setAttendancePermissionStatus = (id: string, status: LeaveRequestStatus, reviewNote?: string) =>
  apiFetch<AttendancePermission>(`/attendance-permissions/${id}/status`, { method: 'PUT', body: JSON.stringify({ status, reviewNote }) });
export const deleteAttendancePermission = (id: string) => apiFetch<void>(`/attendance-permissions/${id}`, { method: 'DELETE' });

// Mine: my month worked out, my permissions.
export interface MyMonthRecord extends MyRecordHead {
  mode: AttendanceMode;
  schedule?: PersonMonth['schedule'];
  totals?: AttendanceTotals;
  days: AttendanceDay[];
}
export const getMyAttendanceSummary = (month: string) =>
  apiFetch<{ from: string; to: string; records: MyMonthRecord[] }>(`/me/attendance-summary?month=${encodeURIComponent(month)}`);
export interface MyPermissionsRecord extends MyRecordHead { permissions: AttendancePermission[] }
export const getMyPermissions = () => apiFetch<{ records: MyPermissionsRecord[] }>('/me/attendance-permissions').then((r) => r.records ?? []);
export const requestMyPermission = (input: { employeeId: string; date: string; kind: PermissionKind; time: string; reason?: string }) =>
  apiFetch<AttendancePermission>('/me/attendance-permissions', { method: 'POST', body: JSON.stringify(input) });
export const cancelMyPermission = (id: string) => apiFetch<AttendancePermission>(`/me/attendance-permissions/${id}/cancel`, { method: 'POST' });

// Attendance deductions on a draft payroll run.
export const refreshAttendancePay = (runId: string) => apiFetch<PayrollRun>(`/payroll-runs/${runId}/attendance-refresh`, { method: 'POST' });
export const applyAttendancePay = (runId: string, input: { all: 'suggested' | null } | { payslips: Array<{ payslipId: string; amount: number | null | 'suggested' }> }) =>
  apiFetch<PayrollRun>(`/payroll-runs/${runId}/attendance-deductions`, { method: 'PUT', body: JSON.stringify(input) });

// ─── Employee files: contract, passport, ID… ─────────────────────────────────
export const EMPLOYEE_FILE_TYPES = ['contract', 'cv', 'passport', 'id_card', 'visa', 'certificate', 'other'] as const;
export type EmployeeFileType = (typeof EMPLOYEE_FILE_TYPES)[number];
export interface EmployeeFile {
  id: string;
  companyId: string;
  employeeId: string;
  fileType: EmployeeFileType;
  number?: string;
  issuedOn?: string;
  expiresOn?: string;
  note?: string;
  fileName: string;
  mimeType?: string;
  sizeBytes: number;
  status: 'pending' | 'approved' | 'rejected';
  sentBySelf: boolean;
  createdByName?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  reviewNote?: string;
  createdAt: string;
  current: boolean;
}
export interface PersonFiles {
  employeeId: string;
  name: string;
  missing: EmployeeFileType[];
  expiring: Array<{ id: string; fileType: EmployeeFileType; expiresOn: string; days: number }>;
  pending: number;
  files: number;
}
export interface EmployeeFileUpload {
  fileType: EmployeeFileType;
  fileName: string;
  mimeType?: string;
  contentBase64: string;
  number?: string;
  issuedOn?: string;
  expiresOn?: string;
  note?: string;
}
export const getEmployeeFilesOverview = (companyId: string) => apiFetch<PersonFiles[]>(`/companies/${companyId}/employee-files`);
export const getEmployeeFiles = (employeeId: string) => apiFetch<EmployeeFile[]>(`/employees/${employeeId}/files`);
export const addEmployeeFile = (employeeId: string, input: EmployeeFileUpload) =>
  apiFetch<EmployeeFile>(`/employees/${employeeId}/files`, { method: 'POST', body: JSON.stringify(input) });
export const reviewEmployeeFile = (id: string, status: 'approved' | 'rejected', note?: string) =>
  apiFetch<EmployeeFile>(`/employee-files/${id}/review`, { method: 'PUT', body: JSON.stringify({ status, note }) });
export const deleteEmployeeFile = (id: string) => apiFetch<void>(`/employee-files/${id}`, { method: 'DELETE' });
export interface MyFilesRecord extends MyRecordHead { files: EmployeeFile[] }
export const getMyFiles = () => apiFetch<{ records: MyFilesRecord[] }>('/me/employee-files').then((r) => r.records ?? []);
export const sendMyFile = (input: EmployeeFileUpload & { employeeId: string }) =>
  apiFetch<EmployeeFile>('/me/employee-files', { method: 'POST', body: JSON.stringify(input) });
export const takeBackMyFile = (id: string) => apiFetch<void>(`/me/employee-files/${id}`, { method: 'DELETE' });

/** Open (or save) an employee file: the bytes come through the API with the login. */
export async function openEmployeeFile(file: Pick<EmployeeFile, 'id' | 'fileName'>, options: { mine?: boolean; download?: boolean } = {}): Promise<void> {
  const token = getStoredToken();
  const base = options.mine ? `/me/employee-files/${file.id}/content` : `/employee-files/${file.id}/content`;
  const res = await fetch(`${API_BASE}${base}${options.download ? '?download=1' : ''}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    let message = 'Could not open the file.';
    try { const data = await res.json(); if (data?.message) message = data.message; } catch { /* keep the default */ }
    throw new Error(message);
  }
  const url = URL.createObjectURL(await res.blob());
  if (options.download) {
    const link = document.createElement('a');
    link.href = url;
    link.download = file.fileName || 'file';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}

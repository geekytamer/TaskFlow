/**
 * Helpers for the fingerprint month: one device report read by every company
 * of a group (each matches its own staff), and how minutes and days read.
 */

export interface CompanyPreview {
  companyId: string;
  preview: {
    from: string;
    to: string;
    matched: Array<{ deviceId: string; deviceName: string; employeeId: string; employeeName: string; days: number }>;
    unmatched: Array<{ deviceId: string; name: string; department: string; days: number }>;
    unlinkedEmployees: Array<{ id: string; name: string }>;
    daysWritten: number;
    keptManual: number;
  };
}

/** "companyId:employeeId", what a link picker holds. */
export const employeeKey = (companyId: string, employeeId: string) => `${companyId}:${employeeId}`;

/**
 * The previews of every company as one: who matched where, who on the device
 * no company knows, and the staff not linked to a device number yet.
 */
export function mergePreviews(list: CompanyPreview[]) {
  const matched = list.flatMap(({ companyId, preview }) => preview.matched.map((m) => ({ ...m, companyId })));
  const known = new Set(matched.map((m) => m.deviceId));
  const unmatched = new Map<string, CompanyPreview['preview']['unmatched'][number]>();
  for (const { preview } of list) for (const u of preview.unmatched) if (!known.has(u.deviceId)) unmatched.set(u.deviceId, u);
  const first = list[0]?.preview;
  return {
    from: first?.from ?? '',
    to: first?.to ?? '',
    matched,
    unmatched: [...unmatched.values()].sort((a, b) => a.deviceId.localeCompare(b.deviceId, undefined, { numeric: true })),
    unlinked: list.flatMap(({ companyId, preview }) => preview.unlinkedEmployees.map((e) => ({ ...e, companyId, key: employeeKey(companyId, e.id) }))),
    daysWritten: list.reduce((n, { preview }) => n + preview.daysWritten, 0),
    keptManual: list.reduce((n, { preview }) => n + preview.keptManual, 0),
  };
}

/** Device number → picked "companyId:employeeId", split per company for each import call. */
export function linksByCompany(links: Record<string, string>): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const [deviceId, key] of Object.entries(links)) {
    if (!key) continue;
    const at = key.indexOf(':');
    if (at < 1) continue;
    const companyId = key.slice(0, at);
    (out[companyId] ??= {})[deviceId] = key.slice(at + 1);
  }
  return out;
}

/** One employee picked for two device numbers: the second pick would take it from the first. */
export function doubleLinks(links: Record<string, string>): string[] {
  const seen = new Map<string, string>();
  const twice: string[] = [];
  for (const [deviceId, key] of Object.entries(links)) {
    if (!key) continue;
    if (seen.has(key)) twice.push(deviceId);
    else seen.set(key, deviceId);
  }
  return twice;
}

/** Minutes as "2:05" (hours:minutes); zero is a dash. */
export const hm = (minutes: number) => {
  if (!minutes) return '—';
  const m = Math.round(minutes);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
};

/** This month, YYYY-MM. */
export const thisMonth = () => new Date().toISOString().slice(0, 7);

/** Weekday names, 0 = Sunday. */
export const WEEKDAYS: Array<[string, string]> = [
  ['Sun', 'الأحد'], ['Mon', 'الاثنين'], ['Tue', 'الثلاثاء'], ['Wed', 'الأربعاء'], ['Thu', 'الخميس'], ['Fri', 'الجمعة'], ['Sat', 'السبت'],
];

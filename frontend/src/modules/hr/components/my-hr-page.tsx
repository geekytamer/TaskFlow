'use client';

/**
 * The person's own HR, across every company of the group: leave, attendance
 * and payslips on the record(s) linked to their login. Each record is in the
 * company the person is registered in, where they are counted and paid. No HR
 * rights are needed and nothing here changes a record but a leave request.
 */
import * as React from 'react';
import Link from 'next/link';
import { UserRound } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useCompanyScope } from '@/context/company-scope-context';
import { useI18n } from '@/context/i18n-context';
import { usePermissions } from '@/context/permissions-context';
import {
  getMyAttendanceSummary, getMyPayslips,
  type MyMonthRecord, type MyPayslipsRecord, type PayrollRunStatus,
} from '@/services/hrService';
import { MyLeaveCard } from './my-leave-card';
import { MyPermissionsCard } from './my-permissions-card';
import { MyFilesCard } from './employee-files';
import { DayRows } from './attendance-days';
import { hm } from '../lib/attendance-month';

const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function MyHrPage() {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  // The employer is set on Settings → People, whole-group tab: only there, and only with people.manage.
  const { isGroup } = useCompanyScope();
  const { can } = usePermissions();
  const canLink = isGroup && can('people.manage');
  const [month, setMonth] = React.useState(() => new Date().toISOString().slice(0, 7));
  const [attendance, setAttendance] = React.useState<MyMonthRecord[] | null>(null);
  const [version, setVersion] = React.useState(0);
  const [payslips, setPayslips] = React.useState<MyPayslipsRecord[] | null>(null);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    getMyPayslips().then((r) => { if (active) setPayslips(r); }).catch(() => { if (active) { setPayslips([]); setFailed(true); } });
    return () => { active = false; };
  }, []);
  React.useEffect(() => {
    let active = true;
    getMyAttendanceSummary(month)
      .then((r) => { if (active) setAttendance(r.records); })
      .catch(() => { if (active) { setAttendance([]); setFailed(true); } });
    return () => { active = false; };
  }, [month, version]);
  const runLabel: Record<PayrollRunStatus, string> = { draft: tr('Draft', 'مسودة'), approved: tr('Approved', 'معتمد'), paid: tr('Paid', 'مدفوع') };
  const loading = attendance === null || payslips === null;
  // The same linked records answer every card: none means HR has not linked the login yet.
  const unlinked = !loading && !failed && attendance.length === 0;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-bold font-headline">{tr('My HR', 'ملفي الوظيفي')}</h1>
        <p className="text-muted-foreground mt-1">{tr('Your leave, attendance and payslips, in the company you are registered in.', 'إجازاتك وحضورك وقسائم راتبك في الشركة المسجّل فيها.')}</p>
      </div>

      {unlinked && (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed py-12 text-center">
          <UserRound className="h-8 w-8 text-muted-foreground" />
          <p className="max-w-md text-sm text-muted-foreground">
            {canLink
              ? tr('Your login is not linked to an employee record yet. Set your employer in Settings → People: it links your record there, or creates one.', 'حسابك غير مرتبط بسجل موظف بعد. حدّد جهة عملك من الإعدادات ← الأشخاص: يُربط سجلك فيها أو يُنشأ لك سجل.')
              : tr('Your login is not linked to an employee record yet. Ask your admin to set your employer in Settings → People.', 'حسابك غير مرتبط بسجل موظف بعد. اطلب من مسؤول النظام تحديد جهة عملك من الإعدادات ← الأشخاص.')}
          </p>
          {canLink && (
            <Link href="/settings/people" className="text-sm font-medium text-primary underline-offset-4 hover:underline">
              {tr('Set my employer', 'تحديد جهة عملي')}
            </Link>
          )}
        </div>
      )}

      <MyLeaveCard onChanged={() => setVersion((v) => v + 1)} />
      <MyPermissionsCard onChanged={() => setVersion((v) => v + 1)} />
      <MyFilesCard />

      {!unlinked && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-3 space-y-0 pb-3">
            <div>
              <CardTitle className="text-base">{tr('My attendance', 'حضوري')}</CardTitle>
              <CardDescription>{tr('From the fingerprint device and HR’s records, with your approved leave and permissions.', 'من جهاز البصمة وسجلات الموارد البشرية، مع إجازاتك واستئذاناتك المعتمدة.')}</CardDescription>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="my-attendance-month" className="text-xs">{tr('Month', 'الشهر')}</Label>
              <Input id="my-attendance-month" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="w-44" />
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {attendance === null ? <Skeleton className="h-24 w-full" /> : attendance.map((r) => {
              const t = r.totals;
              return (
                <div key={r.employeeId} className="space-y-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                    <span className="text-muted-foreground">
                      {tr('Registered in', 'مسجّل في')} <span className="font-medium text-foreground">{r.companyName}</span>
                      {r.schedule && <span> · {r.schedule.start}–{r.schedule.end}</span>}
                      {r.mode === 'field' && <span> · {tr('Field staff', 'ميداني')}</span>}
                    </span>
                    {t && (
                      <span className="flex flex-wrap gap-3 tabular-nums">
                        <span>{tr('Present', 'حاضر')}: <b>{t.present}</b>/{t.workDays}</span>
                        <span>{tr('Absent', 'غائب')}: <b>{t.absent}</b></span>
                        <span>{tr('Leave', 'إجازة')}: <b>{t.leave}</b></span>
                        <span>{tr('Late', 'تأخير')}: <b>{t.lateDays}</b>{t.lateMinutes ? ` (${hm(t.lateMinutes)})` : ''}</span>
                        <span>{tr('Early', 'انصراف مبكر')}: <b>{t.earlyDays}</b>{t.earlyMinutes ? ` (${hm(t.earlyMinutes)})` : ''}</span>
                        {t.excusedDays > 0 && <span>{tr('Excused', 'معفى')}: <b>{t.excusedDays}</b></span>}
                      </span>
                    )}
                  </div>
                  <DayRows days={r.days} />
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {!unlinked && (payslips === null || payslips.length > 0) && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">{tr('My payslips', 'قسائم راتبي')}</CardTitle>
            <CardDescription>{tr('Approved and paid payroll runs of the company that pays you.', 'مسيرات الرواتب المعتمدة والمدفوعة في الشركة التي تدفع راتبك.')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {payslips === null ? <Skeleton className="h-24 w-full" /> : payslips.map((r) => (
              <div key={r.employeeId} className="space-y-2">
                <div className="text-sm text-muted-foreground">{tr('Paid by', 'تدفعه')} <span className="font-medium text-foreground">{r.companyName}</span></div>
                {r.payslips.length === 0 ? (
                  <p className="rounded-md border border-dashed py-4 text-center text-sm text-muted-foreground">{tr('No payslips yet.', 'لا توجد قسائم بعد.')}</p>
                ) : (
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{tr('Period', 'الفترة')}</TableHead>
                          <TableHead className="text-end">{tr('Basic', 'الأساسي')}</TableHead>
                          <TableHead className="text-end">{tr('Allowances', 'البدلات')}</TableHead>
                          <TableHead className="text-end">{tr('Deductions', 'الاستقطاعات')}</TableHead>
                          <TableHead className="text-end">{tr('Net', 'الصافي')} ({r.currency})</TableHead>
                          <TableHead>{tr('Status', 'الحالة')}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {r.payslips.map((p) => (
                          <TableRow key={p.id}>
                            <TableCell className="tabular-nums font-medium">{p.period}</TableCell>
                            <TableCell className="text-end tabular-nums">{money(p.basic)}</TableCell>
                            <TableCell className="text-end tabular-nums">{money(p.allowances)}</TableCell>
                            <TableCell className="text-end tabular-nums">{money(p.deductions)}</TableCell>
                            <TableCell className="text-end tabular-nums font-semibold">{money(p.net)}</TableCell>
                            <TableCell><Badge variant={p.status === 'paid' ? 'default' : 'secondary'}>{runLabel[p.status] ?? p.status}</Badge></TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

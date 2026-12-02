'use client';

/**
 * A company's working rules: the working week, the hours and break, how much
 * lateness is allowed before it counts, and public holidays. A person's own
 * hours (on their employee record) replace these for them. Changing a rule
 * changes every month's figures: nothing is stored worked out.
 */
import * as React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useI18n } from '@/context/i18n-context';
import { useCompanyScope } from '@/context/company-scope-context';
import { useToast } from '@/hooks/use-toast';
import { getAttendanceRules, saveAttendanceRules, type AttendanceRules } from '@/services/hrService';
import { WEEKDAYS } from '../lib/attendance-month';
import { useHrCompanies } from '../hooks/use-hr-companies';

export function WorkDaysPicker({ value, onChange, disabled, idPrefix }: { value: number[]; onChange: (days: number[]) => void; disabled?: boolean; idPrefix: string }) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  return (
    <div className="flex flex-wrap gap-3">
      {WEEKDAYS.map((names, day) => (
        <label key={day} htmlFor={`${idPrefix}-${day}`} className="flex items-center gap-1.5 text-sm">
          <Checkbox id={`${idPrefix}-${day}`} checked={value.includes(day)} disabled={disabled}
            onCheckedChange={(on) => onChange(on ? [...value, day].sort() : value.filter((d) => d !== day))} />
          {tr(...names)}
        </label>
      ))}
    </div>
  );
}

export function AttendanceSettings() {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const { companyName } = useCompanyScope();
  const { ids, wait, can } = useHrCompanies('/hr/attendance');
  const [companyId, setCompanyId] = React.useState('');
  const [rules, setRules] = React.useState<AttendanceRules | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [holiday, setHoliday] = React.useState({ date: '', name: '' });

  React.useEffect(() => {
    if (wait) return;
    setCompanyId((cur) => (ids.includes(cur) ? cur : ids[0] ?? ''));
  }, [wait, ids]);
  React.useEffect(() => {
    if (!companyId) return;
    let active = true;
    setRules(null);
    getAttendanceRules(companyId).then((r) => { if (active) setRules(r); }).catch(() => { if (active) setRules(null); });
    return () => { active = false; };
  }, [companyId]);

  const editable = !!companyId && can(companyId, 'hr.edit');
  const set = <K extends keyof AttendanceRules>(key: K, value: AttendanceRules[K]) => setRules((p) => (p ? { ...p, [key]: value } : p));

  const save = async () => {
    if (!rules || !companyId) return;
    setSaving(true);
    try {
      setRules(await saveAttendanceRules(companyId, rules));
      toast({ title: tr('Working rules saved', 'تم حفظ قواعد الدوام') });
    } catch (e: any) {
      toast({ variant: 'destructive', title: tr('Could not save', 'تعذر الحفظ'), description: e?.message });
    } finally {
      setSaving(false);
    }
  };

  if (!companyId) return wait ? <Skeleton className="h-64 w-full rounded-lg" /> : <p className="text-sm text-muted-foreground">{tr('No company to set.', 'لا توجد شركة للإعداد.')}</p>;

  const minutesField = (key: 'breakMinutes' | 'lateGraceMinutes' | 'earlyGraceMinutes', label: string, hint?: string) => (
    <div className="space-y-1">
      <Label htmlFor={`rules-${key}`}>{label}</Label>
      <Input id={`rules-${key}`} type="number" min={0} max={240} className="w-32" disabled={!editable}
        value={rules?.[key] ?? 0} onChange={(e) => set(key, Math.max(0, Math.min(240, Number(e.target.value) || 0)))} />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      {ids.length > 1 && (
        <div className="space-y-1">
          <Label>{tr('Company', 'الشركة')}</Label>
          <Select value={companyId} onValueChange={setCompanyId}>
            <SelectTrigger className="w-72" aria-label={tr('Company', 'الشركة')}><SelectValue /></SelectTrigger>
            <SelectContent>{ids.map((id) => <SelectItem key={id} value={id}>{companyName(id)}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      )}
      {!rules ? <Skeleton className="h-64 w-full rounded-lg" /> : (
        <div className="space-y-6 rounded-lg border bg-card p-5">
          <section className="space-y-2">
            <h3 className="font-semibold">{tr('Working week', 'أيام العمل')}</h3>
            <WorkDaysPicker idPrefix="rules-day" value={rules.workDays} onChange={(d) => set('workDays', d)} disabled={!editable} />
          </section>
          <section className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="rules-start">{tr('Starts', 'بداية الدوام')}</Label>
              <Input id="rules-start" type="time" className="w-32" disabled={!editable} value={rules.start} onChange={(e) => set('start', e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="rules-end">{tr('Ends', 'نهاية الدوام')}</Label>
              <Input id="rules-end" type="time" className="w-32" disabled={!editable} value={rules.end} onChange={(e) => set('end', e.target.value)} />
            </div>
            {minutesField('breakMinutes', tr('Break (minutes)', 'الاستراحة (دقيقة)'), tr('Taken off a day longer than 5 hours.', 'تُخصم من اليوم الأطول من 5 ساعات.'))}
          </section>
          <section className="space-y-2">
            <h3 className="font-semibold">{tr('Days with other hours', 'أيام بساعات مختلفة')}</h3>
            <p className="text-xs text-muted-foreground">{tr('A shorter day, such as Thursday. People with their own hours keep theirs.', 'يوم أقصر مثل الخميس. من له ساعات خاصة تبقى ساعاته.')}</p>
            <div className="space-y-2">
              {rules.workDays.map((d) => {
                const other = rules.dayHours?.[String(d)];
                const setDay = (next: { start: string; end: string } | null) => {
                  const all = { ...(rules.dayHours ?? {}) };
                  if (next) all[String(d)] = next; else delete all[String(d)];
                  set('dayHours', all);
                };
                return (
                  <div key={d} className="flex flex-wrap items-center gap-3 text-sm">
                    <label htmlFor={`rules-other-${d}`} className="flex w-36 items-center gap-1.5">
                      <Checkbox id={`rules-other-${d}`} checked={!!other} disabled={!editable}
                        onCheckedChange={(on) => setDay(on ? { start: rules.start, end: rules.end } : null)} />
                      {tr(...WEEKDAYS[d])}
                    </label>
                    {other && (
                      <>
                        <Input type="time" className="w-32" disabled={!editable} aria-label={tr(`${WEEKDAYS[d][0]} starts`, `بداية ${WEEKDAYS[d][1]}`)}
                          value={other.start} onChange={(e) => setDay({ ...other, start: e.target.value })} />
                        <span className="text-muted-foreground">–</span>
                        <Input type="time" className="w-32" disabled={!editable} aria-label={tr(`${WEEKDAYS[d][0]} ends`, `نهاية ${WEEKDAYS[d][1]}`)}
                          value={other.end} onChange={(e) => setDay({ ...other, end: e.target.value })} />
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
          <section className="grid gap-4 sm:grid-cols-3">
            {minutesField('lateGraceMinutes', tr('Late allowed (minutes)', 'التأخير المسموح (دقيقة)'), tr('Arriving this late or less is not late.', 'من يحضر خلال هذه المدة لا يُحسب متأخرًا.'))}
            <div className="space-y-1">
              <Label>{tr('Past it, late counts from', 'بعدها يُحسب التأخير من')}</Label>
              <Select value={rules.lateFrom} disabled={!editable} onValueChange={(v) => set('lateFrom', v as AttendanceRules['lateFrom'])}>
                <SelectTrigger className="w-56" aria-label={tr('Late counts from', 'يُحسب التأخير من')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="start">{tr('The start of the day', 'بداية الدوام')}</SelectItem>
                  <SelectItem value="grace">{tr('The end of the allowance', 'نهاية المدة المسموحة')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {minutesField('earlyGraceMinutes', tr('Early leave allowed (minutes)', 'الانصراف المبكر المسموح (دقيقة)'))}
          </section>
          <section className="space-y-2">
            <h3 className="font-semibold">{tr('Public holidays', 'العطل الرسمية')}</h3>
            {rules.holidays.length > 0 && (
              <ul className="divide-y rounded-md border text-sm">
                {rules.holidays.map((h) => (
                  <li key={h.date} className="flex items-center justify-between gap-2 px-3 py-1.5">
                    <span className="tabular-nums">{h.date} <span className="text-muted-foreground">{h.name}</span></span>
                    {editable && (
                      <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={tr(`Remove ${h.date}`, `حذف ${h.date}`)}
                        onClick={() => set('holidays', rules.holidays.filter((x) => x.date !== h.date))}><Trash2 className="h-4 w-4" /></Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {editable && (
              <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <Label htmlFor="holiday-date" className="text-xs">{tr('Date', 'التاريخ')}</Label>
                  <Input id="holiday-date" type="date" className="w-44" value={holiday.date} onChange={(e) => setHoliday((p) => ({ ...p, date: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="holiday-name" className="text-xs">{tr('Name', 'الاسم')}</Label>
                  <Input id="holiday-name" className="w-56" value={holiday.name} onChange={(e) => setHoliday((p) => ({ ...p, name: e.target.value }))} />
                </div>
                <Button variant="outline" disabled={!holiday.date} onClick={() => {
                  set('holidays', [...rules.holidays.filter((x) => x.date !== holiday.date), holiday].sort((a, b) => a.date.localeCompare(b.date)));
                  setHoliday({ date: '', name: '' });
                }}><Plus className="me-2 h-4 w-4" />{tr('Add', 'إضافة')}</Button>
              </div>
            )}
          </section>
          <section className="space-y-3">
            <h3 className="font-semibold">{tr('Taking it off pay', 'الخصم من الراتب')}</h3>
            <p className="text-xs text-muted-foreground">{tr(
              'Payroll gets a suggested deduction per person when a run is made; nothing is taken until payroll applies it. Leave, approved permissions and holidays cost nothing.',
              'يظهر في المسيّر خصم مقترح لكل موظف عند إنشائه، ولا يُخصم شيء حتى يطبّقه المحاسب. الإجازات والاستئذانات المعتمدة والعطل لا تُخصم.')}</p>
            <label htmlFor="rules-deduct-absence" className="flex items-center gap-2 text-sm">
              <Checkbox id="rules-deduct-absence" checked={!!rules.deductAbsence} disabled={!editable} onCheckedChange={(on) => set('deductAbsence', on === true)} />
              {tr('Absent days: a day\'s pay each', 'أيام الغياب: أجر يوم عن كل يوم')}
            </label>
            <label htmlFor="rules-deduct-late" className="flex items-center gap-2 text-sm">
              <Checkbox id="rules-deduct-late" checked={!!rules.deductLateEarly} disabled={!editable} onCheckedChange={(on) => set('deductLateEarly', on === true)} />
              {tr('Late and early minutes: by the minute', 'دقائق التأخير والانصراف المبكر: بالدقيقة')}
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>{tr('A day\'s pay is worked out from', 'أجر اليوم يُحسب من')}</Label>
                <Select value={rules.payBasis ?? 'basic'} disabled={!editable} onValueChange={(v) => set('payBasis', v as 'basic' | 'gross')}>
                  <SelectTrigger className="w-64" aria-label={tr('Pay basis', 'أساس الأجر')}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="basic">{tr('The basic salary', 'الراتب الأساسي')}</SelectItem>
                    <SelectItem value="gross">{tr('Basic plus allowances', 'الأساسي مع البدلات')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>{tr('Divided by', 'مقسومًا على')}</Label>
                <Select value={rules.dayDivisor ?? 'thirty'} disabled={!editable} onValueChange={(v) => set('dayDivisor', v as 'thirty' | 'workdays')}>
                  <SelectTrigger className="w-64" aria-label={tr('Divided by', 'مقسومًا على')}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="thirty">{tr('30 days', '30 يومًا')}</SelectItem>
                    <SelectItem value="workdays">{tr('The month\'s working days', 'أيام العمل في الشهر')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">{tr('A minute\'s pay is a day\'s pay over the person\'s working minutes in a day.', 'أجر الدقيقة = أجر اليوم ÷ دقائق عمل الموظف في اليوم.')}</p>
          </section>
          {editable && (
            <div className="flex justify-end">
              <Button onClick={save} disabled={saving || rules.workDays.length === 0}>{tr('Save', 'حفظ')}</Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

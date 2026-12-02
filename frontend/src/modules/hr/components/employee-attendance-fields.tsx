'use client';

/**
 * How a person's attendance is taken, set when they are registered:
 * fingerprint (with their number on the device) or field staff (present on
 * every working day, no punching), and their own hours when they differ from
 * the company's.
 */
import * as React from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useI18n } from '@/context/i18n-context';
import type { AttendanceMode, Employee } from '@/services/hrService';
import { WorkDaysPicker } from './attendance-settings';

export interface AttendanceForm {
  attendanceMode: AttendanceMode;
  deviceId: string;
  ownHours: boolean;
  workDays: number[];
  workStart: string;
  workEnd: string;
  breakMinutes: string;
}

export const attendanceFormOf = (e?: Employee | null): AttendanceForm => ({
  attendanceMode: e?.attendanceMode ?? 'biometric',
  deviceId: e?.deviceId ?? '',
  ownHours: !!(e?.workDays?.length || e?.workStart || e?.workEnd || e?.breakMinutes !== undefined && e?.breakMinutes !== null),
  workDays: e?.workDays?.length ? e.workDays : [0, 1, 2, 3, 4],
  workStart: e?.workStart ?? '08:00',
  workEnd: e?.workEnd ?? '17:00',
  breakMinutes: e?.breakMinutes !== undefined && e?.breakMinutes !== null ? String(e.breakMinutes) : '60',
});

/** What is sent: own hours cleared (null) when the company's apply. */
export const attendancePayload = (f: AttendanceForm) => ({
  attendanceMode: f.attendanceMode,
  deviceId: f.attendanceMode === 'biometric' ? f.deviceId.trim() || null : null,
  workDays: f.ownHours ? f.workDays : null,
  workStart: f.ownHours ? f.workStart || null : null,
  workEnd: f.ownHours ? f.workEnd || null : null,
  breakMinutes: f.ownHours && f.breakMinutes !== '' ? Number(f.breakMinutes) : null,
});

export function EmployeeAttendanceFields({ value, onChange }: { value: AttendanceForm; onChange: (next: AttendanceForm) => void }) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const set = <K extends keyof AttendanceForm>(key: K, v: AttendanceForm[K]) => onChange({ ...value, [key]: v });
  return (
    <>
      <div className="sm:col-span-2 mt-1 border-t pt-3">
        <p className="text-sm font-semibold text-muted-foreground">{tr('Attendance', 'الحضور')}</p>
      </div>
      <div className="space-y-1">
        <Label>{tr('Attendance by', 'طريقة الحضور')}</Label>
        <Select value={value.attendanceMode} onValueChange={(v) => set('attendanceMode', v as AttendanceMode)}>
          <SelectTrigger aria-label={tr('Attendance by', 'طريقة الحضور')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="biometric">{tr('Fingerprint device', 'جهاز البصمة')}</SelectItem>
            <SelectItem value="field">{tr('Field staff (no fingerprint)', 'ميداني (بدون بصمة)')}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {value.attendanceMode === 'biometric' ? (
        <div className="space-y-1">
          <Label htmlFor="employee-device-id">{tr('Number on the device', 'الرقم في جهاز البصمة')}</Label>
          <Input id="employee-device-id" value={value.deviceId} maxLength={32} onChange={(e) => set('deviceId', e.target.value)} />
        </div>
      ) : (
        <p className="self-end pb-2 text-xs text-muted-foreground">{tr('Present on every working day unless on leave.', 'يُحسب حاضرًا في كل أيام العمل ما لم يكن في إجازة.')}</p>
      )}
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <Switch checked={value.ownHours} onCheckedChange={(on) => set('ownHours', on)} />
        {tr('Own working hours (otherwise the company’s)', 'ساعات عمل خاصة (وإلا فساعات الشركة)')}
      </label>
      {value.ownHours && (
        <>
          <div className="space-y-1 sm:col-span-2">
            <Label>{tr('Working days', 'أيام العمل')}</Label>
            <WorkDaysPicker idPrefix="employee-day" value={value.workDays} onChange={(d) => set('workDays', d)} />
          </div>
          <div className="grid grid-cols-3 gap-3 sm:col-span-2">
            <div className="space-y-1">
              <Label htmlFor="employee-work-start">{tr('Starts', 'البداية')}</Label>
              <Input id="employee-work-start" type="time" value={value.workStart} onChange={(e) => set('workStart', e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="employee-work-end">{tr('Ends', 'النهاية')}</Label>
              <Input id="employee-work-end" type="time" value={value.workEnd} onChange={(e) => set('workEnd', e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="employee-break">{tr('Break (min)', 'الاستراحة (د)')}</Label>
              <Input id="employee-break" type="number" min={0} max={240} value={value.breakMinutes} onChange={(e) => set('breakMinutes', e.target.value)} />
            </div>
          </div>
        </>
      )}
    </>
  );
}

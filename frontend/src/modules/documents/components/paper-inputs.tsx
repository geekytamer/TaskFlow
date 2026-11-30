'use client';

/** The details of a company paper, shared by adding one and by editing a library file. */
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useI18n } from '@/context/i18n-context';
import type { PaperFields } from '@/services/libraryService';
import { PAPER_TYPES } from '../lib/papers';

export interface PaperForm { paperType: string; paperNumber: string; issuedOn: string; expiresOn: string }
export const NO_PAPER: PaperForm = { paperType: '', paperNumber: '', issuedOn: '', expiresOn: '' };

export const badPaperDates = (p: PaperForm): boolean => p.issuedOn !== '' && p.expiresOn !== '' && p.expiresOn < p.issuedOn;

/** A file that stops being a paper drops its paper details. */
export const paperFields = (p: PaperForm): PaperFields => (p.paperType
  ? { paperType: p.paperType, paperNumber: p.paperNumber.trim() || null, issuedOn: p.issuedOn || null, expiresOn: p.expiresOn || null }
  : { paperType: null, paperNumber: null, issuedOn: null, expiresOn: null });

/** The paper details that differ from what the row had. */
export function changedPaper(before: PaperFields, after: PaperFields): PaperFields {
  const out: PaperFields = {};
  for (const k of ['paperType', 'paperNumber', 'issuedOn', 'expiresOn'] as const) {
    if ((before[k] ?? null) !== (after[k] ?? null)) out[k] = after[k] ?? null;
  }
  return out;
}

const NONE = 'none';

export function PaperInputs({ value, onChange, withType = false }: { value: PaperForm; onChange: (p: PaperForm) => void; withType?: boolean }) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  return (
    <>
      {withType && (
        <div className="space-y-1">
          <Label htmlFor="paper-type">{tr('Company paper', 'ورقة الشركة')}</Label>
          <Select value={value.paperType || NONE} onValueChange={(v) => onChange({ ...value, paperType: v === NONE ? '' : v })}>
            <SelectTrigger id="paper-type"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{tr('Not a company paper', 'ليست ورقة رسمية')}</SelectItem>
              {PAPER_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{tr(t.en, t.ar)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      )}
      {(!withType || value.paperType) && (
        <>
          <div className="space-y-1">
            <Label htmlFor="paper-number">{tr('Number', 'الرقم')}</Label>
            <Input id="paper-number" value={value.paperNumber} maxLength={80} dir="auto" onChange={(e) => onChange({ ...value, paperNumber: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="paper-issued">{tr('Issued', 'الإصدار')}</Label>
              <Input id="paper-issued" type="date" value={value.issuedOn} onChange={(e) => onChange({ ...value, issuedOn: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="paper-expires">{tr('Expires', 'الانتهاء')}</Label>
              <Input id="paper-expires" type="date" value={value.expiresOn} onChange={(e) => onChange({ ...value, expiresOn: e.target.value })} />
            </div>
          </div>
          {badPaperDates(value) && <p className="text-xs text-destructive">{tr('The expiry date is before the issue date.', 'تاريخ الانتهاء قبل تاريخ الإصدار.')}</p>}
        </>
      )}
    </>
  );
}

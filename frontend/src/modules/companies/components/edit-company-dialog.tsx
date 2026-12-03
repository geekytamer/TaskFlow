'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ImageUpload } from '@/components/ui/image-upload';
import { useToast } from '@/hooks/use-toast';
import { setCompanyKeepsSeparate, setCompanyParent, updateCompany } from '@/services/companyService';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { groupChoices } from '@/lib/company-tree';
import type { Company } from '../types';
import { CompanyMark } from './company-mark';
import { useI18n } from '@/context/i18n-context';
import { useCompany } from '@/context/company-context';
import { CompanyModulesField } from './company-modules-field';

export function EditCompanyDialog({
  company,
  open,
  onOpenChange,
  onSaved,
}: {
  company: Company | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (company: Company) => void;
}) {
  const [form, setForm] = React.useState({
    name: '', website: '', address: '', logoUrl: undefined as string | undefined,
    legalName: '', taxNumber: '', registrationNumber: '', phone: '', email: '', city: '', country: '', taxDetails: '',
    disabledModules: [] as string[],
    isUmbrella: false,
    keepsSeparate: false,
    parentId: '',
  });
  const [saving, setSaving] = React.useState(false);
  const { toast } = useToast();
  const { t, language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { currentUser, companies } = useCompany();
  const isSuperAdmin = Boolean(currentUser?.isSuperAdmin);
  // Only a group at the top can be a name over its companies' registers.
  const topGroup = Boolean(company && !company.parentCompanyId && companies.some((c) => c.parentCompanyId === company.id));
  // The groups it can sit under (empty for a group itself or a practice company).
  const choices = React.useMemo(() => (company ? groupChoices(companies, company.id) : []), [companies, company]);
  const nameOf = (id: string) => companies.find((c) => c.id === id)?.name ?? id;
  const wasIn = Boolean(company?.parentCompanyId);
  const leaving = wasIn && !form.parentId;
  const joining = !wasIn && Boolean(form.parentId);

  React.useEffect(() => {
    if (company) {
      setForm({
        name: company.name,
        website: company.website || '',
        address: company.address || '',
        logoUrl: company.logoUrl,
        legalName: company.legalName || '',
        taxNumber: company.taxNumber || '',
        registrationNumber: company.registrationNumber || '',
        phone: company.phone || '',
        email: company.email || '',
        city: company.city || '',
        country: company.country || '',
        taxDetails: company.taxDetails || '',
        disabledModules: company.disabledModules ?? [],
        isUmbrella: Boolean(company.isUmbrella),
        keepsSeparate: Boolean(company.keepsSeparate),
        parentId: company.parentCompanyId ?? '',
      });
    }
  }, [company]);

  const save = async () => {
    if (!company || form.name.trim().length < 2) return;
    setSaving(true);
    try {
      let updated = await updateCompany(company.id, {
        name: form.name.trim(),
        website: form.website.trim(),
        address: form.address.trim(),
        logoUrl: form.logoUrl || '',
        legalName: form.legalName.trim(),
        taxNumber: form.taxNumber.trim(),
        registrationNumber: form.registrationNumber.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        city: form.city.trim(),
        country: form.country.trim(),
        taxDetails: form.taxDetails.trim(),
        // Only the platform administrator may send this; the server refuses anyone else.
        ...(isSuperAdmin ? { disabledModules: form.disabledModules } : {}),
        ...(isSuperAdmin && (topGroup || company.isUmbrella) ? { isUmbrella: form.isUmbrella } : {}),
      });
      if (isSuperAdmin && form.parentId !== (company.parentCompanyId ?? '')) {
        // Moved in, out or to another group: the separate choice goes with the move, in one step.
        updated = await setCompanyParent(company.id, form.parentId || null, form.parentId ? form.keepsSeparate : undefined);
      } else if (isSuperAdmin && company.parentCompanyId && form.keepsSeparate !== Boolean(company.keepsSeparate)) {
        updated = await setCompanyKeepsSeparate(company.id, form.keepsSeparate);
      }
      onSaved(updated);
      onOpenChange(false);
      toast({ title: t('companyEdit.updated') });
    } catch (error: any) {
      toast({ variant: 'destructive', title: t('companyEdit.updateFailed'), description: error?.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={`${isSuperAdmin ? 'sm:max-w-2xl' : 'sm:max-w-md'} max-h-[85vh] overflow-y-auto`}>
        <DialogHeader>
          <DialogTitle>{t('companyEdit.title')}</DialogTitle>
          <DialogDescription>{t('companyEdit.description')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="flex items-center gap-3">
            <CompanyMark company={{ name: form.name || 'Company', logoUrl: form.logoUrl }} className="h-14 w-14" />
            <ImageUpload value={form.logoUrl} onChange={(logoUrl) => setForm((current) => ({ ...current, logoUrl }))} label={t('companyEdit.uploadLogo')} />
          </div>
          <div className="space-y-1"><Label>{t('companyEdit.name')}</Label><Input value={form.name} onChange={(e) => setForm((current) => ({ ...current, name: e.target.value }))} /></div>
          <div className="space-y-1"><Label>{t('companyEdit.website')}</Label><Input value={form.website} onChange={(e) => setForm((current) => ({ ...current, website: e.target.value }))} /></div>
          <div className="space-y-1"><Label>{t('companyEdit.address')}</Label><Input value={form.address} onChange={(e) => setForm((current) => ({ ...current, address: e.target.value }))} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1"><Label>{t('companyEdit.legalName', 'Legal name')}</Label><Input value={form.legalName} onChange={(e) => setForm((c) => ({ ...c, legalName: e.target.value }))} /></div>
            <div className="space-y-1"><Label>{t('companyEdit.taxNumber', 'VAT Number')}</Label><Input value={form.taxNumber} onChange={(e) => setForm((c) => ({ ...c, taxNumber: e.target.value }))} /></div>
            <div className="space-y-1"><Label>{t('companyEdit.registrationNumber', 'Registration number')}</Label><Input value={form.registrationNumber} onChange={(e) => setForm((c) => ({ ...c, registrationNumber: e.target.value }))} /></div>
            <div className="space-y-1"><Label>{t('companyEdit.phone', 'Phone')}</Label><Input value={form.phone} onChange={(e) => setForm((c) => ({ ...c, phone: e.target.value }))} /></div>
            <div className="space-y-1"><Label>{t('companyEdit.email', 'Email')}</Label><Input value={form.email} onChange={(e) => setForm((c) => ({ ...c, email: e.target.value }))} /></div>
            <div className="space-y-1"><Label>{t('companyEdit.city', 'City')}</Label><Input value={form.city} onChange={(e) => setForm((c) => ({ ...c, city: e.target.value }))} /></div>
            <div className="space-y-1"><Label>{t('companyEdit.country', 'Country')}</Label><Input value={form.country} onChange={(e) => setForm((c) => ({ ...c, country: e.target.value }))} /></div>
          </div>
          <div className="space-y-1"><Label>{t('companyEdit.taxDetails', 'Tax details')}</Label><Input value={form.taxDetails} onChange={(e) => setForm((c) => ({ ...c, taxDetails: e.target.value }))} /></div>
          {isSuperAdmin && (topGroup || company?.isUmbrella) && (
            <div className="flex items-start justify-between gap-4 rounded-md border p-3">
              <div className="space-y-1">
                <Label htmlFor="company-umbrella">{tr('Group with no register of its own', 'مجموعة بلا سجل تجاري خاص')}</Label>
                <p className="text-xs text-muted-foreground">
                  {tr(
                    'It only gathers its companies. Quotes, invoices, contacts, stock and papers are made in one of its companies, never in the group.',
                    'تجمع شركاتها فقط. عروض الأسعار والفواتير وجهات الاتصال والمخزون والأوراق تُسجَّل في إحدى شركاتها، لا في المجموعة.',
                  )}
                </p>
              </div>
              <Switch id="company-umbrella" checked={form.isUmbrella} onCheckedChange={(isUmbrella) => setForm((c) => ({ ...c, isUmbrella }))} />
            </div>
          )}
          {isSuperAdmin && (choices.length > 0 || wasIn) && (
            <div className="space-y-1 rounded-md border p-3">
              <Label htmlFor="company-group">{tr('Belongs to a group', 'تتبع مجموعة')}</Label>
              <Select value={form.parentId || 'none'} onValueChange={(v) => setForm((c) => ({ ...c, parentId: v === 'none' ? '' : v }))}>
                <SelectTrigger id="company-group"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{tr('On its own (not in a group)', 'شركة مستقلة (خارج أي مجموعة)')}</SelectItem>
                  {choices.map((id) => <SelectItem key={id} value={id}>{nameOf(id)}</SelectItem>)}
                </SelectContent>
              </Select>
              {joining && (
                <p className="text-xs text-muted-foreground">
                  {tr(
                    'Joins the group. Choose below whether it shares the group\'s work or keeps its own: a separate company never lets group staff in.',
                    'تدخل المجموعة. اختر تحت هل تشارك المجموعة شغلها أو تبقى منفصلة: الشركة المنفصلة لا يدخلها موظفو المجموعة أبداً.',
                  )}
                </p>
              )}
              {leaving && (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  {tr(
                    'Leaves the group: group staff stop working in it and it leaves the group pages. Its own tasks, finance and quotations stay as they are.',
                    'تخرج من المجموعة: موظفو المجموعة يتوقفون عن العمل فيها وتختفي من صفحات المجموعة. مهامها وماليتها وعروض أسعارها تبقى كما هي.',
                  )}
                </p>
              )}
            </div>
          )}
          {isSuperAdmin && form.parentId && (
            <div className="flex items-start justify-between gap-4 rounded-md border p-3">
              <div className="space-y-1">
                <Label htmlFor="company-separate">{tr('Keeps its own work', 'شركة منفصلة في المجموعة')}</Label>
                <p className="text-xs text-muted-foreground">
                  {tr(
                    'Stays in the group with its papers, HR and dealings between companies, but its tasks, finance, quotations and contacts are not mixed with the group, and group staff don\'t work in it.',
                    'تبقى في المجموعة بأوراقها ومواردها البشرية والتعامل بين الشركات، لكن مهامها وماليتها وعروض أسعارها وجهات اتصالها لا تختلط مع المجموعة، وموظفو المجموعة لا يعملون فيها.',
                  )}
                </p>
              </div>
              <Switch id="company-separate" checked={form.keepsSeparate} onCheckedChange={(keepsSeparate) => setForm((c) => ({ ...c, keepsSeparate }))} />
            </div>
          )}
          {isSuperAdmin && (
            <CompanyModulesField
              value={form.disabledModules}
              onChange={(disabledModules) => setForm((c) => ({ ...c, disabledModules }))}
            />
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button disabled={saving || form.name.trim().length < 2} onClick={save}>{saving ? t('companyEdit.saving') : t('common.save')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

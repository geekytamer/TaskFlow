'use client';

import * as React from 'react';
import { Copy, Pencil, PlusCircle, Stamp, Trash2 } from 'lucide-react';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { copyTargets, copyTemplateInput } from '../template-copy';
import { getDocumentTemplateType } from '@/modules/documents/document-template-types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { useCompany } from '@/context/company-context';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import {
  createInvoiceTemplate,
  createWorkTemplate,
  deleteInvoiceTemplate,
  deleteWorkTemplate,
  getDocumentIdentity,
  getTemplateLibrary,
  moveTemplateIssuer,
  updateInvoiceTemplate,
  updateWorkTemplate,
} from '@/services/financeService';
import type { InvoiceTemplateInput, LibraryTemplate, TemplateLibrary } from '@/services/financeService';
import { issuerChoices, pickTemplate } from '@/lib/template-library';
import type { CompanyIdentity, InvoiceTemplate, TemplateDocumentType } from '../types';
import { CompanyIdentityDialog } from './company-identity-dialog';
import { letterheadRoom } from './template-assets';
import { TemplateEditor, type TemplateDraft } from './template-editor';
import { TemplateSheetPreview } from './template-sheet-preview';
import { easyChoicesOf, refreshEasyDoc } from '../doc/easy-doc';
import { isSheetDoc, openDoc, starterDoc } from '../doc/edit-doc';
import { sheetStarters } from '../doc/sheet-starters';
import { useCompanyCurrency } from '@/lib/currency';

const emptyForm: InvoiceTemplateInput = {
  name: '',
  docType: 'invoice',
  layout: 'classic',
  isDefault: false,
  primaryColor: '#111827',
  accentColor: '#2563eb',
  logoUrl: '',
  headerImageUrl: '',
  footerImageUrl: '',
  letterheadPdfUrl: '',
  letterheadImageUrl: '',
  stampUrl: '',
  signatureUrl: '',
  signatureLabel: '',
  paymentInstructions: '',
  terms: '',
  footerNote: '',
  watermarkEnabled: false,
  watermarkText: 'DRAFT',
  watermarkOpacity: 0.12,
  showCompanyAddress: true,
  showTaxId: true,
  columns: undefined,
  bankAccounts: undefined,
  qrEnabled: true,
  qrPosition: 'center',
  sectionBreaks: undefined,
};

const toForm = (template: InvoiceTemplate): InvoiceTemplateInput => ({
  name: template.name,
  docType: template.docType ?? 'invoice',
  layout: template.layout,
  isDefault: template.isDefault,
  followsIdentity: template.followsIdentity === true,
  primaryColor: template.primaryColor,
  accentColor: template.accentColor,
  logoUrl: template.logoUrl || '',
  headerImageUrl: template.headerImageUrl || '',
  footerImageUrl: template.footerImageUrl || '',
  letterheadPdfUrl: template.letterheadPdfUrl || '',
  letterheadImageUrl: template.letterheadImageUrl || '',
  stampUrl: template.stampUrl || '',
  signatureUrl: template.signatureUrl || '',
  signatureLabel: template.signatureLabel || '',
  columns: template.columns,
  bankAccounts: template.bankAccounts,
  qrEnabled: template.qrEnabled !== false,
  qrPosition: template.qrPosition || 'center',
  sectionBreaks: template.sectionBreaks,
  doc: template.doc,
  paymentInstructions: template.paymentInstructions || '',
  terms: template.terms || '',
  footerNote: template.footerNote || '',
  watermarkEnabled: template.watermarkEnabled === true,
  watermarkText: template.watermarkText || 'DRAFT',
  watermarkOpacity: template.watermarkOpacity ?? 0.12,
  showCompanyAddress: template.showCompanyAddress,
  showTaxId: template.showTaxId,
});

const cleanForm = (form: InvoiceTemplateInput): InvoiceTemplateInput => ({
  ...form,
  name: form.name.trim(),
  // Send null (not undefined) when an asset is cleared so the value is included
  // in the payload and the backend persists the removal instead of treating the
  // missing key as "no change".
  logoUrl: form.logoUrl?.trim() || null,
  headerImageUrl: form.headerImageUrl?.trim() || null,
  footerImageUrl: form.footerImageUrl?.trim() || null,
  letterheadPdfUrl: form.letterheadPdfUrl?.trim() || null,
  letterheadImageUrl: form.letterheadImageUrl?.trim() || null,
  stampUrl: form.stampUrl?.trim() || null,
  signatureUrl: form.signatureUrl?.trim() || null,
  signatureLabel: form.signatureLabel?.trim() || null,
  columns: form.columns && form.columns.length > 0 ? form.columns : undefined,
  bankAccounts: form.bankAccounts && form.bankAccounts.length > 0 ? form.bankAccounts : undefined,
  qrEnabled: form.qrEnabled !== false,
  qrPosition: form.qrPosition || 'center',
  sectionBreaks: form.sectionBreaks && form.sectionBreaks.length > 0 ? form.sectionBreaks : undefined,
  paymentInstructions: form.paymentInstructions?.trim() || undefined,
  terms: form.terms?.trim() || undefined,
  footerNote: form.footerNote?.trim() || undefined,
  watermarkEnabled: form.watermarkEnabled === true,
  watermarkText: form.watermarkText?.trim() || undefined,
  watermarkOpacity: Number.isFinite(Number(form.watermarkOpacity))
    ? Math.max(0.05, Math.min(0.4, Number(form.watermarkOpacity)))
    : 0.12,
});

export function InvoiceTemplatePanel({
  docType = 'invoice',
  onChanged,
  onOpenType,
}: {
  docType?: TemplateDocumentType;
  onChanged?: () => void;
  /** Show another kind's templates (after copying a template as that kind). */
  onOpenType?: (type: TemplateDocumentType) => void;
} = {}) {
  const { selectedCompany, companies: allCompanies } = useCompany();
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const documentTypeLabel = {
    invoice: tr('Invoice', 'فاتورة'),
    delivery: tr('Delivery note', 'إشعار تسليم'),
    bill: tr('Vendor bill', 'فاتورة مورّد'),
    quote: tr('Quotation', 'عرض سعر'),
    letter: tr('Business letter', 'خطاب عمل'),
    memo: tr('Internal memo', 'مذكرة داخلية'),
    certificate: tr('Certificate', 'شهادة'),
    statement: tr('Account statement', 'كشف حساب'),
    custom: tr('Custom document', 'مستند مخصص'),
  }[docType];
  // A company with a brand starts new templates in its own colour.
  const brandColour = selectedCompany?.branding?.enabled ? selectedCompany.branding.primaryColor : undefined;
  const newTemplateForm = React.useMemo(
    () => ({ ...emptyForm, docType, ...(brandColour ? { accentColor: brandColour } : {}) }),
    [docType, brandColour],
  );
  // The group's one library (a separate or single company: its own): each template with its issuing company.
  const [library, setLibrary] = React.useState<TemplateLibrary>({ templates: [], companies: [], missing: [] });
  const templates: LibraryTemplate[] = library.templates;
  const [selectedTemplateId, setSelectedTemplateId] = React.useState<string | undefined>();
  /** The issuing company of a new template. */
  const [issuerId, setIssuerId] = React.useState('');
  const issuers = React.useMemo(() => issuerChoices(library.companies, docType), [library.companies, docType]);
  const manyIssuers = library.companies.length > 1;
  const isGroupCompany = (id: string) => Boolean(library.companies.find((c) => c.id === id)?.isGroup);
  const issuerName = (id: string) => {
    const c = library.companies.find((x) => x.id === id);
    return c?.isGroup ? tr('Group — no company', 'المجموعة — بدون شركة') : (c?.name ?? '');
  };
  const defaultIssuer = (list = issuers) => (list.some((c) => c.id === selectedCompany?.id) ? selectedCompany!.id : list[0]?.id ?? '');
  const reload = async () => {
    const data = await getTemplateLibrary(selectedCompany!.id, docType);
    setLibrary(data);
    return data;
  };
  const [form, setForm] = React.useState<InvoiceTemplateInput>(newTemplateForm);
  const [loading, setLoading] = React.useState(true);
  /** The template open on the sheet editor. */
  const [editing, setEditing] = React.useState<{ start: TemplateDraft; isNew: boolean } | null>(null);
  /** Choosing what a new template starts from, when there is more than one ready sheet. */
  const [choosing, setChoosing] = React.useState(false);
  const starters = sheetStarters(docType);
  const { currencyCode } = useCompanyCurrency();
  const [saving, setSaving] = React.useState(false);
  /** Papers kept once, by company; null when a company has none. */
  const [identities, setIdentities] = React.useState<Record<string, CompanyIdentity | null>>({});
  /** The company whose identity is open. */
  const [identityOf, setIdentityOf] = React.useState<string | null>(null);
  const identityFor = async (companyId: string): Promise<CompanyIdentity | null> => {
    if (!companyId) return null;
    if (companyId in identities) return identities[companyId];
    const found = await getDocumentIdentity(companyId).then((d) => d.identity, () => undefined);
    if (found === undefined) return null;
    setIdentities((now) => ({ ...now, [companyId]: found }));
    return found;
  };

  const loadTemplates = React.useCallback(async () => {
    if (!selectedCompany) {
      setLibrary({ templates: [], companies: [], missing: [] });
      setSelectedTemplateId(undefined);
      setForm(newTemplateForm);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await getTemplateLibrary(selectedCompany.id, docType);
      setLibrary(data);
      const nextSelected = pickTemplate(data.templates, '', selectedCompany.id);
      setSelectedTemplateId(nextSelected?.id);
      setForm(nextSelected ? toForm(nextSelected) : newTemplateForm);
      setIssuerId(defaultIssuer(issuerChoices(data.companies, docType)));
    } catch (error: any) {
      setLibrary({ templates: [], companies: [], missing: [] });
      toast({
        variant: 'destructive',
        title: tr('Templates unavailable', 'القوالب غير متاحة'),
        description: error?.message || tr('Could not load invoice templates.', 'تعذّر تحميل قوالب الفواتير.'),
      });
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCompany, toast, docType, newTemplateForm]);

  React.useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  // The editor draws a template with its company's papers, so they are read before it opens.
  const paperOf = templates.find((t) => t.id === selectedTemplateId)?.companyId ?? issuerId;
  React.useEffect(() => {
    if (paperOf && issuers.some((c) => c.id === paperOf)) void identityFor(paperOf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paperOf, issuers]);

  const selectTemplate = (template: InvoiceTemplate) => {
    setSelectedTemplateId(template.id);
    setForm(toForm(template));
  };

  const newTemplate = () => { if (starters.length > 1) setChoosing(true); else void startNewTemplate(); };
  const startNewTemplate = async (starter = starters[0]) => {
    setChoosing(false);
    const issuer = defaultIssuer();
    const identity = await identityFor(issuer);
    setSelectedTemplateId(undefined);
    setIssuerId(issuer);
    // The company's papers are the same on every template: start from the ones it already uploaded.
    let own = templates.filter((t) => t.companyId === issuer);
    if (!own.length && docType !== 'invoice' && selectedCompany) {
      // The first of its kind: the papers are with the company's invoices. A certificate lies sideways, off the letterhead.
      const invoices = await getTemplateLibrary(selectedCompany.id, 'invoice').catch(() => undefined);
      own = (invoices?.templates ?? []).filter((t) => t.companyId === issuer)
        .map((t) => (docType === 'certificate' && t.letterheadImageUrl ? { ...t, letterheadImageUrl: '', doc: undefined } : t));
    }
    const last = own.find((t) => t.letterheadImageUrl) ?? own.find((t) => t.isDefault) ?? own[0];
    const from = last ? toForm(last) : undefined;
    const start: InvoiceTemplateInput = {
      ...newTemplateForm,
      // The company's papers are kept once: a new template prints with them.
      followsIdentity: Boolean(identity),
      name: starters.length > 1 ? tr(starter.name.en, starter.name.ar) : `${documentTypeLabel} ${templates.length + 1}`,
      isDefault: templates.length === 0,
      primaryColor: brandColour ?? newTemplateForm.primaryColor,
      accentColor: brandColour ?? newTemplateForm.primaryColor,
      ...(from ? {
        logoUrl: from.logoUrl, letterheadImageUrl: from.letterheadImageUrl, stampUrl: from.stampUrl, signatureUrl: from.signatureUrl,
        signatureLabel: from.signatureLabel, bankAccounts: from.bankAccounts, paymentInstructions: from.paymentInstructions,
        primaryColor: from.primaryColor, accentColor: from.primaryColor,
      } : {}),
    };
    const doc = starterDoc(docType, start, language === 'ar' ? 'ar' : 'en', starter?.key);
    // The text keeps where the last template had it, or inside the empty part of the letterhead.
    const margin = last && (isSheetDoc(last.doc) || easyChoicesOf(last.doc))
      ? openDoc(toForm(last)).page.margin
      : start.letterheadImageUrl ? await letterheadRoom(start.letterheadImageUrl) : undefined;
    setEditing({ start: { form: start, doc: margin ? { ...doc, page: { ...doc.page, margin: { ...doc.page.margin, ...margin } } } : doc }, isNew: true });
  };

  const closeEditor = () => {
    setEditing(null);
    const current = templates.find((t) => t.id === selectedTemplateId) ?? pickTemplate(templates, '', selectedCompany?.id ?? '');
    setSelectedTemplateId(current?.id);
    setForm(current ? toForm(current) : newTemplateForm);
  };

  const handleSave = async (draft: TemplateDraft) => {
    if (!selectedCompany) return;
    const payload: InvoiceTemplateInput = { ...cleanForm(draft.form), docType, doc: draft.doc };
    if (!payload.name) {
      toast({
        variant: 'destructive',
        title: tr('Template name required', 'اسم القالب مطلوب'),
        description: tr('Enter a name before saving the template.', 'أدخل اسماً قبل حفظ القالب.'),
      });
      return;
    }
    const current = templates.find((t) => t.id === selectedTemplateId);
    if (!current && !issuerId) {
      toast({ variant: 'destructive', title: tr('Choose the issuing company', 'اختر الشركة المُصدِرة') });
      return;
    }
    setSaving(true);
    try {
      // A group template (no issuing company) is kept through the group's own routes.
      const saved = current
        ? await (isGroupCompany(current.companyId) ? updateWorkTemplate : updateInvoiceTemplate)(current.id, payload)
        : await (isGroupCompany(issuerId) ? createWorkTemplate : createInvoiceTemplate)(issuerId, payload);
      await reload();
      setSelectedTemplateId(saved.id);
      setForm(toForm(saved));
      setEditing(null);
      onChanged?.();
      toast({
        title: tr('Template saved', 'تم حفظ القالب'),
        description: tr(`${saved.name} is ready to use.`, `${saved.name} جاهز للاستخدام.`),
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: tr('Save failed', 'فشل الحفظ'),
        description: error?.message || tr('Could not save invoice template.', 'تعذّر حفظ قالب الفاتورة.'),
      });
    } finally {
      setSaving(false);
    }
  };

  // Copy: what is on screen (unsaved edits included), under a new name, as this or a sibling kind.
  // The copy may be issued by another company of the group (the way to reuse a template already in use).
  const [copying, setCopying] = React.useState<{ name: string; docType: TemplateDocumentType; companyId: string } | null>(null);
  const copyIssuers = copying ? issuerChoices(library.companies, copying.docType) : [];
  const startCopy = () => {
    const current = templates.find((t) => t.id === selectedTemplateId);
    const own = current && issuers.some((c) => c.id === current.companyId) ? current.companyId : defaultIssuer();
    setCopying({ name: tr(`${form.name} (copy)`, `${form.name} (نسخة)`), docType, companyId: own });
  };
  const handleCopy = async () => {
    const current = templates.find((t) => t.id === selectedTemplateId);
    if (!copying || !current || !selectedCompany || !copying.companyId) return;
    setSaving(true);
    try {
      const input = copyTemplateInput({ ...current, ...cleanForm(form) } as InvoiceTemplate, copying);
      const saved = await (isGroupCompany(copying.companyId) ? createWorkTemplate : createInvoiceTemplate)(copying.companyId, input);
      setCopying(null);
      onChanged?.();
      if (copying.docType === docType) {
        await reload();
        setSelectedTemplateId(saved.id);
        setForm(toForm(saved));
      } else {
        onOpenType?.(copying.docType);
      }
      toast({ title: tr('Copy saved', 'تم حفظ النسخة'), description: saved.name });
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not copy the template', 'تعذّر نسخ القالب'), description: error?.message });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    const current = templates.find((t) => t.id === selectedTemplateId);
    if (!current || !selectedCompany) return;
    setSaving(true);
    try {
      await (isGroupCompany(current.companyId) ? deleteWorkTemplate : deleteInvoiceTemplate)(current.id);
      await loadTemplates();
      onChanged?.();
      toast({
        title: tr('Template deleted', 'تم حذف القالب'),
        description: tr('The template was removed.', 'تمت إزالة القالب.'),
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: tr('Delete failed', 'فشل الحذف'),
        description: error?.message || tr('Could not delete invoice template.', 'تعذّر حذف قالب الفاتورة.'),
      });
    } finally {
      setSaving(false);
    }
  };

  /** Another issuing company for an unused template (the server says when it is in use). */
  const handleMove = async (companyId: string) => {
    const current = templates.find((t) => t.id === selectedTemplateId);
    if (!current || current.companyId === companyId) return;
    setSaving(true);
    try {
      await moveTemplateIssuer(current.id, companyId);
      await reload();
      onChanged?.();
      toast({ title: tr('Issuing company changed', 'تم تغيير الشركة المُصدِرة'), description: issuerName(companyId) });
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not change the issuing company', 'تعذّر تغيير الشركة المُصدِرة'), description: error?.message });
    } finally {
      setSaving(false);
    }
  };

  if (!selectedCompany) {
    return (
      <div className="rounded-lg border">
        <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">
          {tr('Select a company to manage invoice templates.', 'اختر شركة لإدارة قوالب الفواتير.')}
        </div>
      </div>
    );
  }

  const selectedTemplate = templates.find((t) => t.id === selectedTemplateId);
  // The issuing company's own details print on the template: preview and design with them.
  const issuingCompany = allCompanies.find((c) => c.id === (selectedTemplate?.companyId ?? issuerId)) ?? selectedCompany;
  const readOnly = Boolean(selectedTemplate && !selectedTemplate.canEdit);
  // Another issuing company chosen while a new template is open brings its own papers.
  const editingIssuer = selectedTemplate?.companyId ?? issuerId;
  const identityDialog = identityOf && (
    <CompanyIdentityDialog
      companies={(editing ? issuers.filter((c) => c.id === identityOf) : issuers).map((c) => ({ id: c.id, name: issuerName(c.id), company: allCompanies.find((x) => x.id === c.id) }))}
      companyId={identityOf}
      currency={currencyCode}
      brandColour={brandColour}
      onClose={() => setIdentityOf(null)}
      onSaved={(companyId, saved) => {
        setIdentityOf(null);
        setIdentities((now) => ({ ...now, [companyId]: saved.identity }));
        void reload().then((data) => {
          const current = data.templates.find((t) => t.id === selectedTemplateId);
          if (current) setForm(toForm(current));
        });
        onChanged?.();
      }}
    />
  );
  const issuerPicker = manyIssuers && (
            <div className="space-y-1">
              <Label>{tr('Issued by', 'الشركة المُصدِرة')}</Label>
              {!selectedTemplate ? (
                <Select value={issuerId} onValueChange={setIssuerId}>
                  <SelectTrigger className="max-w-sm"><SelectValue placeholder={tr('Choose a company', 'اختر شركة')} /></SelectTrigger>
                  <SelectContent>
                    {issuers.map((c) => <SelectItem key={c.id} value={c.id}>{issuerName(c.id)}</SelectItem>)}
                  </SelectContent>
                </Select>
              ) : selectedTemplate.canEdit && issuers.length > 0 ? (
                <Select value={selectedTemplate.companyId} onValueChange={(id) => void handleMove(id)} disabled={saving}>
                  <SelectTrigger className="max-w-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {!issuers.some((c) => c.id === selectedTemplate.companyId) && (
                      <SelectItem value={selectedTemplate.companyId}>{issuerName(selectedTemplate.companyId)}</SelectItem>
                    )}
                    {issuers.map((c) => <SelectItem key={c.id} value={c.id}>{issuerName(c.id)}</SelectItem>)}
                  </SelectContent>
                </Select>
              ) : (
                <p className="text-sm">{issuerName(selectedTemplate.companyId)}</p>
              )}
              <p className="text-xs text-muted-foreground">
                {tr(
                  'Its logo, numbering, tax and bank come from this company, and what is made from it is recorded there.',
                  'منها يأخذ الشعار والترقيم والضريبة والحساب البنكي، وما يُنشأ منه يُسجَّل فيها.',
                )}
              </p>
              {readOnly && (
                <p className="text-xs text-muted-foreground">{tr('You can use this template but not change it.', 'يمكنك استخدام هذا القالب لكن لا يمكنك تعديله.')}</p>
              )}
            </div>
          );
  if (editing) {
    return (
      <>
      <TemplateEditor
        start={editing.start}
        isNew={editing.isNew}
        docType={docType}
        company={issuingCompany}
        currency={currencyCode}
        saving={saving}
        header={issuerPicker || undefined}
        identity={identities[editingIssuer]}
        onIdentity={issuers.some((c) => c.id === editingIssuer) ? () => setIdentityOf(editingIssuer) : undefined}
        onSave={(draft) => void handleSave(draft)}
        onClose={closeEditor}
      />
      {identityDialog}
      </>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
      <div className="space-y-3">
        <Button type="button" className="w-full justify-start" onClick={newTemplate} disabled={issuers.length === 0}>
          <PlusCircle className="me-2 h-4 w-4" />
          {tr('New Template', 'قالب جديد')}
        </Button>
        {issuers.length > 0 && (
          <Button type="button" variant="outline" className="w-full justify-start" onClick={() => setIdentityOf(defaultIssuer())}>
            <Stamp className="me-2 h-4 w-4" />
            {tr('Company identity', 'هوية الشركة')}
          </Button>
        )}
        <div className="space-y-2">
          {loading && (
            <div className="rounded-lg border p-4 text-sm text-muted-foreground">
              {tr('Loading templates...', 'جارٍ تحميل القوالب...')}
            </div>
          )}
          {!loading && templates.map((template) => (
            <button
              key={template.id}
              type="button"
              onClick={() => selectTemplate(template)}
              className={`w-full rounded-lg border p-3 text-start transition-colors ${
                template.id === selectedTemplateId ? 'border-primary bg-muted' : 'hover:bg-muted/50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{template.name}</span>
                {template.isDefault && <Badge>{tr('Default', 'افتراضي')}</Badge>}
              </div>
              {manyIssuers && (
                <div className="mt-1 text-xs text-muted-foreground">
                  {template.issuingCompanyName ?? tr('Group — choose a company to issue it', 'المجموعة — اختر شركة تُصدِره')}
                </div>
              )}
              <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                <span
                  className="h-3 w-3 rounded-full border"
                  style={{ backgroundColor: template.primaryColor }}
                />
                <span
                  className="h-3 w-3 rounded-full border"
                  style={{ backgroundColor: template.accentColor }}
                />
                {template.followsIdentity && <span>{tr('Company identity', 'هوية الشركة')}</span>}
              </div>
            </button>
          ))}
          {library.missing.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {tr(`Not shown (no access): ${library.missing.join(', ')}`, `غير معروضة (لا صلاحية): ${library.missing.join('، ')}`)}
            </p>
          )}
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle>
            {selectedTemplateId
              ? tr(`Edit ${documentTypeLabel} Template`, `تعديل قالب ${documentTypeLabel}`)
              : tr(`New ${documentTypeLabel} Template`, `قالب ${documentTypeLabel} جديد`)}
          </CardTitle>
          <div className="flex gap-2">
            {selectedTemplateId && !readOnly && (
              <Button type="button" size="sm" onClick={() => setEditing({ start: { form, doc: openDoc({ ...form, docType } as never) }, isNew: false })}>
                <Pencil className="me-2 h-4 w-4" />
                {tr('Edit', 'تعديل')}
              </Button>
            )}
            {selectedTemplateId && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={startCopy}
                disabled={saving || issuers.length === 0}
              >
                <Copy className="me-2 h-4 w-4" />
                {tr('Copy', 'نسخ')}
              </Button>
            )}
            {selectedTemplateId && !readOnly && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleDelete}
                disabled={saving || (docType === 'invoice' && templates.filter((t) => t.companyId === selectedTemplate?.companyId).length <= 1)}
              >
                <Trash2 className="me-2 h-4 w-4" />
                {tr('Delete', 'حذف')}
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          {issuerPicker}
          {selectedTemplate ? (
            <>
              <TemplateSheetPreview template={{ ...refreshEasyDoc({ ...form, docType } as unknown as InvoiceTemplate), id: selectedTemplate.id }} company={issuingCompany} currency={currencyCode} />
            </>
          ) : !loading && (
            <div className="flex flex-col items-center gap-3 py-10 text-center text-sm text-muted-foreground">
              {tr('No template yet. Start from a ready sheet and write on it.', 'ما فيه قالب بعد. ابدأ بنموذج جاهز واكتب عليه مباشرة.')}
              <Button type="button" onClick={newTemplate} disabled={issuers.length === 0}><PlusCircle className="me-2 h-4 w-4" />{tr('New template', 'قالب جديد')}</Button>
            </div>
          )}
        </CardContent>
      </Card>

      {identityDialog}

      <Dialog open={choosing} onOpenChange={setChoosing}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{tr('What do you start from?', 'من أي نموذج تبدأ؟')}</DialogTitle>
            <DialogDescription>{tr('Each one opens on the sheet, where you change any word or piece.', 'كل نموذج ينفتح على الورقة، وتغيّر فيه أي كلمة أو جزء.')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 sm:grid-cols-2">
            {starters.map((starter) => (
              <button key={starter.key} type="button" onClick={() => void startNewTemplate(starter)} className="rounded-lg border p-3 text-start transition-transform duration-150 ease-out hover:bg-muted active:scale-[.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span className="block font-medium">{tr(starter.name.en, starter.name.ar)}</span>
                <span className="block text-sm text-muted-foreground">{tr(starter.description.en, starter.description.ar)}</span>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={copying !== null} onOpenChange={(open) => { if (!open) setCopying(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tr('Copy template', 'نسخ القالب')}</DialogTitle>
            <DialogDescription>
              {tr(
                'Everything is copied — look, logo, bank details, terms and design. Change only what differs.',
                'ينسخ كل شيء — الشكل والشعار وبيانات البنك والشروط والتصميم. غيّر فقط اللي يختلف.',
              )}
            </DialogDescription>
          </DialogHeader>
          {copying && (
            <div className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="copy-name">{tr('Name of the copy', 'اسم النسخة')}</Label>
                <Input id="copy-name" dir="auto" value={copying.name} onChange={(event) => setCopying({ ...copying, name: event.target.value })} />
              </div>
              <div className="space-y-1">
                <Label>{tr('Use it for', 'استخدمها لـ')}</Label>
                <Select value={copying.docType} onValueChange={(value) => setCopying({ ...copying, docType: value as TemplateDocumentType })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {copyTargets(docType).map((type) => {
                      const meta = getDocumentTemplateType(type);
                      return <SelectItem key={type} value={type}>{tr(meta.label, meta.labelAr)}</SelectItem>;
                    })}
                  </SelectContent>
                </Select>
                {copying.docType !== docType && (
                  <p className="text-xs text-muted-foreground">
                    {tr('The heading word changes with it (e.g. INVOICE → QUOTATION).', 'كلمة العنوان تتغير معها (مثلاً: فاتورة ← عرض سعر).')}
                  </p>
                )}
              </div>
              {manyIssuers && (
                <div className="space-y-1">
                  <Label>{tr('Issued by', 'الشركة المُصدِرة')}</Label>
                  <Select value={copyIssuers.some((c) => c.id === copying.companyId) ? copying.companyId : ''} onValueChange={(id) => setCopying({ ...copying, companyId: id })}>
                    <SelectTrigger><SelectValue placeholder={tr('Choose a company', 'اختر شركة')} /></SelectTrigger>
                    <SelectContent>
                      {copyIssuers.map((c) => <SelectItem key={c.id} value={c.id}>{issuerName(c.id)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setCopying(null)}>{tr('Cancel', 'إلغاء')}</Button>
            <Button onClick={handleCopy} disabled={saving || !copying?.name.trim() || !copyIssuers.some((c) => c.id === copying?.companyId)}>
              <Copy className="me-2 h-4 w-4" />
              {tr('Make the copy', 'إنشاء النسخة')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

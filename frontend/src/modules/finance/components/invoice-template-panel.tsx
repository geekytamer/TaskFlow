'use client';

import * as React from 'react';
import { Check, Copy, Eye, Pencil, PlusCircle, Trash2 } from 'lucide-react';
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
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { useCompany } from '@/context/company-context';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import {
  createInvoiceTemplate,
  createWorkTemplate,
  deleteInvoiceTemplate,
  deleteWorkTemplate,
  getTemplateLibrary,
  moveTemplateIssuer,
  updateInvoiceTemplate,
  updateWorkTemplate,
} from '@/services/financeService';
import type { InvoiceTemplateInput, LibraryTemplate, TemplateLibrary } from '@/services/financeService';
import { issuerChoices, pickTemplate } from '@/lib/template-library';
import type { InvoiceTemplate, InvoiceTemplateLayout, InvoiceColumn, InvoiceColumnAlign, InvoiceBankAccount, InvoiceSectionKey, Invoice, Client, TemplateDocumentType } from '../types';
import { invoiceSections } from '../types';
import type { Company } from '@/modules/companies/types';
import { InvoiceDocument } from './invoice-document';
import { InvoiceDesigner } from './invoice-designer';
import { EasyTemplateEditor, TemplateSheetPreview, type EasyAsset } from './easy-template-editor';
import { buildEasyDoc, defaultEasyChoices, easyChoicesOf, isEasyType, refreshEasyDoc, type EasyChoices } from '../doc/easy-doc';
import { useCompanyCurrency } from '@/lib/currency';
import { ArrowUp, ArrowDown } from 'lucide-react';

const makeId = () =>
  (typeof crypto !== 'undefined' && 'randomUUID' in crypto)
    ? crypto.randomUUID()
    : `id-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const defaultColumns = (): InvoiceColumn[] => [
  { id: 'description', key: 'description', label: 'Description', visible: true, width: 55, align: 'left' },
  { id: 'quantity', key: 'quantity', label: 'Qty', visible: true, width: 15, align: 'right' },
  { id: 'unitPrice', key: 'unitPrice', label: 'Unit', visible: true, width: 15, align: 'right' },
  { id: 'amount', key: 'amount', label: 'Amount', visible: true, width: 15, align: 'right' },
];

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

const layoutLabels: Record<InvoiceTemplateLayout, string> = {
  classic: 'Classic',
  modern: 'Modern',
  compact: 'Compact',
  letterhead: 'Letterhead',
};

const toForm = (template: InvoiceTemplate): InvoiceTemplateInput => ({
  name: template.name,
  docType: template.docType ?? 'invoice',
  layout: template.layout,
  isDefault: template.isDefault,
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

const MAX_UPLOAD_SIZE_BYTES = 8 * 1024 * 1024;

const readFileAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read selected file.'));
    reader.readAsDataURL(file);
  });

interface AssetUploadFieldProps {
  label: string;
  value?: string;
  accept: string;
  onFileSelected: (file: File | null) => Promise<void> | void;
  onClear: () => void;
  hint?: string;
}

function AssetUploadField({
  label,
  value,
  accept,
  onFileSelected,
  onClear,
  hint,
}: AssetUploadFieldProps) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const isImage = Boolean(value && value.startsWith('data:image'));
  const isPdf = Boolean(value && value.startsWith('data:application/pdf'));

  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <div className="flex items-center gap-2">
        <Input
          ref={inputRef}
          type="file"
          accept={accept}
          onChange={(event) => onFileSelected(event.target.files?.[0] || null)}
        />
        {value && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              onClear();
              if (inputRef.current) inputRef.current.value = '';
            }}
          >
            {tr('Clear', 'مسح')}
          </Button>
        )}
      </div>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      {isImage && (
        <img
          src={value}
          alt=""
          className="max-h-20 rounded border object-contain"
        />
      )}
      {isPdf && (
        <p className="text-xs text-muted-foreground">{tr('PDF uploaded', 'تم رفع ملف PDF')}</p>
      )}
    </div>
  );
}

const samplePreviewLines = [
  { itemType: 'Manual' as const, sku: 'SKU-001', description: 'Project implementation', quantity: 1, unitPrice: 1200, amount: 1200 },
  { itemType: 'Manual' as const, sku: 'SKU-002', description: 'Support retainer', quantity: 2, unitPrice: 250, amount: 500 },
  { itemType: 'Manual' as const, sku: 'SKU-003', description: 'On-site consultation', quantity: 3, unitPrice: 150, amount: 450 },
];

function InvoiceTemplatePreview({ template }: { template: InvoiceTemplateInput }) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const now = new Date();
  const previewInvoice = {
    id: 'preview', invoiceNumber: 'INV-0042', companyId: 'preview', clientId: 'preview',
    issueDate: now, dueDate: new Date(now.getTime() + 30 * 86400000),
    lineItems: samplePreviewLines, total: 2257.5, status: 'Draft' as const, currency: 'USD', taxRate: 5,
  } as unknown as Invoice;
  const previewClient = { id: 'preview', name: 'Acme Trading LLC', address: 'Muscat Business District\nSultanate of Oman', email: 'accounts@acme.example' } as unknown as Client;
  const previewCompany = { id: 'preview', name: 'Your Company', address: 'Company address line\nCity, Country' } as unknown as Company;
  const previewTemplate = { ...template, id: 'preview', companyId: 'preview', createdAt: now, updatedAt: now } as unknown as InvoiceTemplate;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Eye className="h-4 w-4 text-muted-foreground" />
        <h3 className="font-semibold">{tr('Preview', 'معاينة')}</h3>
      </div>
      <div className="overflow-x-auto rounded-lg border bg-muted/30 p-4">
        <div className="mx-auto w-[760px] max-w-full origin-top">
          <InvoiceDocument invoice={previewInvoice} client={previewClient} company={previewCompany} template={previewTemplate} />
        </div>
      </div>
    </div>
  );
}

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
  // A vendor bill carries amounts and tax like an invoice does, so it gets the
  // same money-aware editing controls.
  const financialDocument = ['invoice', 'quote', 'statement', 'bill'].includes(docType);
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
  const layoutLabel = (layout: InvoiceTemplateLayout) => {
    const map: Record<InvoiceTemplateLayout, string> = {
      classic: tr('Classic', 'كلاسيكي'),
      modern: tr('Modern', 'حديث'),
      compact: tr('Compact', 'مدمج'),
      letterhead: tr('Letterhead', 'ترويسة'),
    };
    return map[layout];
  };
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
  const [designing, setDesigning] = React.useState(false);
  /** The easy setup, when open: its choices (the rest lives in the form). */
  const [easy, setEasy] = React.useState<EasyChoices | null>(null);
  const easyStart = React.useRef('');
  const easyType = isEasyType(docType);
  const { currencyCode } = useCompanyCurrency();
  const [saving, setSaving] = React.useState(false);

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

  const updateForm = <K extends keyof InvoiceTemplateInput>(key: K, value: InvoiceTemplateInput[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  // ─── Column manager ───────────────────────────────────────────────────────
  const columns = form.columns ?? defaultColumns();
  const setColumns = (next: InvoiceColumn[]) => updateForm('columns', next);
  const updateColumn = (id: string, patch: Partial<InvoiceColumn>) =>
    setColumns(columns.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const moveColumn = (index: number, dir: -1 | 1) => {
    const next = [...columns];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setColumns(next);
  };
  const addCustomColumn = () =>
    setColumns([...columns, { id: makeId(), key: 'custom', label: 'New column', visible: true, width: 15, align: 'left' }]);
  const removeColumn = (id: string) => setColumns(columns.filter((c) => c.id !== id));

  // ─── Bank accounts ────────────────────────────────────────────────────────
  const bankAccounts = form.bankAccounts ?? [];
  const setBankAccounts = (next: InvoiceBankAccount[]) => updateForm('bankAccounts', next);
  const addBankAccount = () => setBankAccounts([...bankAccounts, { id: makeId() }]);
  const updateBankAccount = (id: string, patch: Partial<InvoiceBankAccount>) =>
    setBankAccounts(bankAccounts.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  const removeBankAccount = (id: string) => setBankAccounts(bankAccounts.filter((b) => b.id !== id));

  // ─── Section page placement ───────────────────────────────────────────────
  const sectionBreaks = form.sectionBreaks ?? [];
  const toggleSectionBreak = (key: InvoiceSectionKey, on: boolean) =>
    updateForm('sectionBreaks', on ? [...sectionBreaks, key] : sectionBreaks.filter((k) => k !== key));

  const selectTemplate = (template: InvoiceTemplate) => {
    setSelectedTemplateId(template.id);
    setForm(toForm(template));
  };

  const openEasy = (nextForm: InvoiceTemplateInput, choices: EasyChoices) => {
    easyStart.current = JSON.stringify([nextForm, choices]);
    setForm(nextForm);
    setEasy(choices);
  };

  const startNewTemplate = () => {
    const issuer = defaultIssuer();
    setSelectedTemplateId(undefined);
    setIssuerId(issuer);
    if (!easyType) {
      setForm({ ...newTemplateForm, name: `Template ${templates.length + 1}` });
      return;
    }
    // The company's papers are the same on every template: start from the ones it already uploaded.
    const own = templates.filter((t) => t.companyId === issuer);
    const last = own.find((t) => t.letterheadImageUrl) ?? own.find((t) => t.isDefault) ?? own[0];
    const from = last ? toForm(last) : undefined;
    const choices = defaultEasyChoices(docType);
    const start: InvoiceTemplateInput = {
      ...newTemplateForm,
      name: `${documentTypeLabel} ${templates.length + 1}`,
      isDefault: templates.length === 0,
      primaryColor: brandColour ?? newTemplateForm.primaryColor,
      accentColor: brandColour ?? newTemplateForm.primaryColor,
      ...(from ? {
        logoUrl: from.logoUrl, letterheadImageUrl: from.letterheadImageUrl, stampUrl: from.stampUrl, signatureUrl: from.signatureUrl,
        signatureLabel: from.signatureLabel, bankAccounts: from.bankAccounts, paymentInstructions: from.paymentInstructions,
        primaryColor: from.primaryColor, accentColor: from.accentColor,
      } : {}),
    };
    const space = easyChoicesOf(last?.doc)?.space;
    openEasy(start, space ? { ...choices, space } : choices);
    if (!space && start.letterheadImageUrl) void fitLetterhead(start.letterheadImageUrl);
  };

  const editEasy = () => {
    const choices = easyChoicesOf(form.doc);
    openEasy(form, choices ?? defaultEasyChoices(docType));
    if (!choices && form.letterheadImageUrl) void fitLetterhead(form.letterheadImageUrl);
  };

  /** Keep the text inside the empty part of the letterhead. */
  const fitLetterhead = async (image: string) => {
    try {
      const { measureLetterhead } = await import('@/lib/pdf-raster');
      const space = await measureLetterhead(image);
      setEasy((current) => (current ? { ...current, space: { ...current.space, ...space } } : current));
    } catch { /* The sliders are still there. */ }
  };

  const closeEasy = () => {
    if (JSON.stringify([form, easy]) !== easyStart.current
      && !window.confirm(tr('Leave without saving?', 'تطلع بدون حفظ؟'))) return;
    setEasy(null);
    const current = templates.find((t) => t.id === selectedTemplateId) ?? pickTemplate(templates, '', selectedCompany?.id ?? '');
    setSelectedTemplateId(current?.id);
    setForm(current ? toForm(current) : newTemplateForm);
  };

  const handleSave = async () => {
    if (!selectedCompany) return;
    const cleaned = cleanForm(form);
    const payload = easy
      ? { ...cleaned, docType, doc: buildEasyDoc(easy, { ...cleaned, docType } as unknown as InvoiceTemplate) }
      : refreshEasyDoc(cleaned as never) as InvoiceTemplateInput;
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
      setEasy(null);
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

  const handleAssetUpload = async (
    field: 'logoUrl' | 'headerImageUrl' | 'footerImageUrl' | 'letterheadPdfUrl' | 'stampUrl' | 'signatureUrl',
    file: File | null,
  ) => {
    if (!file) return;
    if (file.size > MAX_UPLOAD_SIZE_BYTES) {
      toast({
        variant: 'destructive',
        title: tr('File too large', 'الملف كبير جداً'),
        description: tr('Please upload a file smaller than 8 MB.', 'يرجى رفع ملف أصغر من 8 ميجابايت.'),
      });
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      // The letterhead backs the page, and only letterheadImageUrl is ever
      // rendered. Keeping the raw upload as well used to store the same asset
      // twice inside one request, which pushed large letterheads past the body
      // limit and failed the save with a 413. Store the rendered background
      // only, downscaled and JPEG-encoded so it stays small.
      if (field === 'letterheadPdfUrl') {
        try {
          const isImage = dataUrl.startsWith('data:image/');
          const { rasterizePdfFirstPage, rasterizeImageToBackground } = await import('@/lib/pdf-raster');
          const image = isImage
            ? await rasterizeImageToBackground(dataUrl)
            : await rasterizePdfFirstPage(dataUrl);
          updateForm('letterheadImageUrl', image);
          updateForm('letterheadPdfUrl', '');
          if (easy) { await fitLetterhead(image); return; }
          toast({
            title: tr('Letterhead ready', 'الترويسة جاهزة'),
            description: isImage
              ? tr('Image set as the page background.', 'تم تعيين الصورة كخلفية للصفحة.')
              : tr('First page set as the page background.', 'تم تعيين الصفحة الأولى كخلفية للصفحة.'),
          });
        } catch (rasterError: any) {
          toast({
            variant: 'destructive',
            title: tr('Could not render letterhead', 'تعذّر عرض الترويسة'),
            description: rasterError?.message || tr('The file could not be converted to a background image.', 'تعذّر تحويل الملف إلى صورة خلفية.'),
          });
        }
        return;
      }
      updateForm(field, dataUrl);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: tr('Upload failed', 'فشل الرفع'),
        description: error?.message || tr('Could not process selected file.', 'تعذّرت معالجة الملف المحدد.'),
      });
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
  if (easy) {
    return (
      <EasyTemplateEditor
        form={form}
        choices={easy}
        company={issuingCompany}
        currency={currencyCode}
        saving={saving}
        replacesDesign={Boolean(form.doc && !easyChoicesOf(form.doc))}
        header={issuerPicker || undefined}
        onForm={(patch) => setForm((current) => ({ ...current, ...patch }))}
        onChoices={setEasy}
        onUpload={(field: EasyAsset, file) => handleAssetUpload(field, file)}
        onSave={() => void handleSave()}
        onClose={closeEasy}
      />
    );
  }
  if (designing && selectedTemplate) {
    return (
      <InvoiceDesigner
        template={selectedTemplate}
        company={issuingCompany}
        onClose={() => setDesigning(false)}
        onSaved={() => {
          setDesigning(false);
          loadTemplates();
          onChanged?.();
        }}
      />
    );
  }

  const settings = (
    <>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1">
              <Label>{tr('Name', 'الاسم')}</Label>
              <Input value={form.name} onChange={(event) => updateForm('name', event.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>{tr('Layout', 'التخطيط')}</Label>
              <Select
                value={form.layout}
                onValueChange={(value) => updateForm('layout', value as InvoiceTemplateLayout)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(layoutLabels) as InvoiceTemplateLayout[]).map((layout) => (
                    <SelectItem key={layout} value={layout}>
                      {layoutLabel(layout)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{tr('Primary Color', 'اللون الأساسي')}</Label>
              <div className="flex gap-2">
                <Input
                  type="color"
                  value={form.primaryColor}
                  onChange={(event) => updateForm('primaryColor', event.target.value)}
                  className="h-10 w-16 p-1"
                />
                <Input
                  value={form.primaryColor}
                  onChange={(event) => updateForm('primaryColor', event.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>{tr('Accent Color', 'اللون المميّز')}</Label>
              <div className="flex gap-2">
                <Input
                  type="color"
                  value={form.accentColor}
                  onChange={(event) => updateForm('accentColor', event.target.value)}
                  className="h-10 w-16 p-1"
                />
                <Input
                  value={form.accentColor}
                  onChange={(event) => updateForm('accentColor', event.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <AssetUploadField
              label={tr('Logo', 'الشعار')}
              value={form.logoUrl || ''}
              accept="image/*"
              onFileSelected={(file) => handleAssetUpload('logoUrl', file)}
              onClear={() => updateForm('logoUrl', '')}
            />
            <AssetUploadField
              label={tr('Header Image', 'صورة الترويسة')}
              value={form.headerImageUrl || ''}
              accept="image/*"
              onFileSelected={(file) => handleAssetUpload('headerImageUrl', file)}
              onClear={() => updateForm('headerImageUrl', '')}
            />
            <AssetUploadField
              label={tr('Footer Image', 'صورة التذييل')}
              value={form.footerImageUrl || ''}
              accept="image/*"
              onFileSelected={(file) => handleAssetUpload('footerImageUrl', file)}
              onClear={() => updateForm('footerImageUrl', '')}
            />
            <AssetUploadField
              label={tr('Letterhead Background', 'خلفية الترويسة')}
              // Preview the rendered background — that is what actually prints,
              // and the raw upload is no longer retained.
              value={form.letterheadImageUrl || form.letterheadPdfUrl || ''}
              accept="image/*,application/pdf"
              onFileSelected={(file) => handleAssetUpload('letterheadPdfUrl', file)}
              onClear={() => { updateForm('letterheadPdfUrl', ''); updateForm('letterheadImageUrl', ''); }}
              hint={tr('PDF or image. The page is sized to a fixed sheet with this as the background.', 'ملف PDF أو صورة. يتم ضبط حجم الصفحة على ورقة ثابتة باستخدام هذا كخلفية.')}
            />
            <AssetUploadField
              label={tr('Stamp', 'الختم')}
              value={form.stampUrl || ''}
              accept="image/*"
              onFileSelected={(file) => handleAssetUpload('stampUrl', file)}
              onClear={() => updateForm('stampUrl', '')}
              hint={tr('Shown near the signature on the document.', 'يظهر بجانب التوقيع على المستند.')}
            />
            <AssetUploadField
              label={tr('Signature', 'التوقيع')}
              value={form.signatureUrl || ''}
              accept="image/*"
              onFileSelected={(file) => handleAssetUpload('signatureUrl', file)}
              onClear={() => updateForm('signatureUrl', '')}
            />
          </div>

          <div className="space-y-1">
            <Label>{tr('Signature label', 'تسمية التوقيع')}</Label>
            <Input
              value={form.signatureLabel || ''}
              onChange={(event) => updateForm('signatureLabel', event.target.value)}
              placeholder={tr('Authorized signature', 'التوقيع المعتمد')}
            />
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div className={financialDocument ? 'space-y-1' : 'hidden'}>
              <Label>{tr('Payment Instructions', 'تعليمات الدفع')}</Label>
              <Textarea
                value={form.paymentInstructions || ''}
                onChange={(event) => updateForm('paymentInstructions', event.target.value)}
                rows={4}
              />
            </div>
            <div className="space-y-1">
              <Label>{tr('Terms', 'الشروط')}</Label>
              <Textarea
                value={form.terms || ''}
                onChange={(event) => updateForm('terms', event.target.value)}
                rows={4}
              />
            </div>
            <div className="space-y-1">
              <Label>{tr('Footer Note', 'ملاحظة التذييل')}</Label>
              <Textarea
                value={form.footerNote || ''}
                onChange={(event) => updateForm('footerNote', event.target.value)}
                rows={4}
              />
            </div>
          </div>

          {/* Line-item columns */}
          <div className={`${financialDocument ? '' : 'hidden'} rounded-lg border p-4 space-y-3`}>
            <div className="flex items-center justify-between">
              <div>
                <Label className="text-sm font-semibold">{tr('Line-item columns', 'أعمدة البنود')}</Label>
                <p className="text-xs text-muted-foreground">{tr('Show/hide, reorder, rename and add custom columns.', 'إظهار/إخفاء وإعادة ترتيب وإعادة تسمية وإضافة أعمدة مخصصة.')}</p>
              </div>
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setColumns(defaultColumns())}>{tr('Reset', 'إعادة تعيين')}</Button>
                <Button type="button" size="sm" variant="outline" onClick={addCustomColumn}>
                  <PlusCircle className="me-1 h-3.5 w-3.5" /> {tr('Custom column', 'عمود مخصص')}
                </Button>
              </div>
            </div>
            <div className="space-y-2">
              {columns.map((col, index) => (
                <div key={col.id} className="flex flex-wrap items-center gap-2 rounded border bg-muted/20 p-2">
                  <div className="flex flex-col">
                    <button type="button" className="text-muted-foreground hover:text-foreground disabled:opacity-30" disabled={index === 0} onClick={() => moveColumn(index, -1)}><ArrowUp className="h-3.5 w-3.5" /></button>
                    <button type="button" className="text-muted-foreground hover:text-foreground disabled:opacity-30" disabled={index === columns.length - 1} onClick={() => moveColumn(index, 1)}><ArrowDown className="h-3.5 w-3.5" /></button>
                  </div>
                  <Switch checked={col.visible} onCheckedChange={(v) => updateColumn(col.id, { visible: v })} />
                  <Input className="h-8 w-40" value={col.label} onChange={(e) => updateColumn(col.id, { label: e.target.value })} placeholder={tr('Header', 'العنوان')} />
                  <Badge variant="outline" className="text-[10px]">{col.key === 'custom' ? tr('custom', 'مخصص') : col.key}</Badge>
                  <Input className="h-8 w-20" type="number" min="5" max="80" value={col.width ?? ''} onChange={(e) => updateColumn(col.id, { width: e.target.value ? Number(e.target.value) : undefined })} placeholder={tr('width%', 'العرض٪')} />
                  <Select value={col.align ?? 'left'} onValueChange={(v) => updateColumn(col.id, { align: v as InvoiceColumnAlign })}>
                    <SelectTrigger className="h-8 w-24"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="left">{tr('Left', 'يسار')}</SelectItem>
                      <SelectItem value="center">{tr('Center', 'وسط')}</SelectItem>
                      <SelectItem value="right">{tr('Right', 'يمين')}</SelectItem>
                    </SelectContent>
                  </Select>
                  {col.key === 'custom' && (
                    <Button type="button" size="sm" variant="ghost" className="h-8 px-2 text-muted-foreground hover:text-destructive" onClick={() => removeColumn(col.id)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Payment / bank accounts */}
          <div className={`${financialDocument ? '' : 'hidden'} rounded-lg border p-4 space-y-3`}>
            <div className="flex items-center justify-between">
              <div>
                <Label className="text-sm font-semibold">{tr('Bank accounts', 'الحسابات البنكية')}</Label>
                <p className="text-xs text-muted-foreground">{tr('Shown in the payment section of the invoice.', 'تظهر في قسم الدفع من الفاتورة.')}</p>
              </div>
              <Button type="button" size="sm" variant="outline" onClick={addBankAccount}>
                <PlusCircle className="me-1 h-3.5 w-3.5" /> {tr('Add account', 'إضافة حساب')}
              </Button>
            </div>
            {bankAccounts.length === 0 && <p className="text-xs text-muted-foreground">{tr('No bank accounts added.', 'لم تتم إضافة حسابات بنكية.')}</p>}
            <div className="space-y-3">
              {bankAccounts.map((bank) => (
                <div key={bank.id} className="rounded border bg-muted/20 p-3 space-y-2">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Input className="h-8" value={bank.bankName ?? ''} onChange={(e) => updateBankAccount(bank.id, { bankName: e.target.value })} placeholder={tr('Bank name', 'اسم البنك')} />
                    <Input className="h-8" value={bank.accountHolder ?? ''} onChange={(e) => updateBankAccount(bank.id, { accountHolder: e.target.value })} placeholder={tr('Account holder', 'صاحب الحساب')} />
                    <Input className="h-8" value={bank.accountNumber ?? ''} onChange={(e) => updateBankAccount(bank.id, { accountNumber: e.target.value })} placeholder={tr('Account number', 'رقم الحساب')} />
                    <Input className="h-8" value={bank.iban ?? ''} onChange={(e) => updateBankAccount(bank.id, { iban: e.target.value })} placeholder="IBAN" />
                    <Input className="h-8" value={bank.swift ?? ''} onChange={(e) => updateBankAccount(bank.id, { swift: e.target.value })} placeholder="SWIFT / BIC" />
                    <Input className="h-8" value={bank.currency ?? ''} onChange={(e) => updateBankAccount(bank.id, { currency: e.target.value })} placeholder={tr('Currency (e.g. USD)', 'العملة (مثل USD)')} />
                  </div>
                  <div className="flex justify-end">
                    <Button type="button" size="sm" variant="ghost" className="h-7 text-xs text-muted-foreground hover:text-destructive gap-1" onClick={() => removeBankAccount(bank.id)}>
                      <Trash2 className="h-3.5 w-3.5" /> {tr('Remove', 'إزالة')}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* QR code */}
          <div className="rounded-lg border p-4 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <Label className="text-sm font-semibold">{tr('QR code', 'رمز الاستجابة السريعة')}</Label>
                <p className="text-xs text-muted-foreground">{tr('A scannable code linking to a public, downloadable copy of the document.', 'رمز قابل للمسح يربط بنسخة عامة قابلة للتنزيل من المستند.')}</p>
              </div>
              <Switch checked={form.qrEnabled !== false} onCheckedChange={(v) => updateForm('qrEnabled', v)} />
            </div>
            {form.qrEnabled !== false && (
              <div className="space-y-1 max-w-[200px]">
                <Label className="text-xs">{tr('Footer position', 'موضع التذييل')}</Label>
                <Select value={form.qrPosition || 'center'} onValueChange={(v) => updateForm('qrPosition', v as 'left' | 'center' | 'right')}>
                  <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="left">{tr('Left', 'يسار')}</SelectItem>
                    <SelectItem value="center">{tr('Center', 'وسط')}</SelectItem>
                    <SelectItem value="right">{tr('Right', 'يمين')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          {/* Page placement */}
          <div className={`${financialDocument ? '' : 'hidden'} rounded-lg border p-4 space-y-3`}>
            <div>
              <Label className="text-sm font-semibold">{tr('Page placement', 'توزيع الصفحات')}</Label>
              <p className="text-xs text-muted-foreground">{tr('Push a section onto its own page when printing. Everything from that section onward starts on a new page.', 'دفع قسم إلى صفحة خاصة به عند الطباعة. كل ما يلي ذلك القسم يبدأ في صفحة جديدة.')}</p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {invoiceSections.map((section) => (
                <label key={section.key} className="flex items-center justify-between gap-2 rounded border bg-muted/20 px-3 py-2 text-sm">
                  <span>{section.label}</span>
                  <Switch
                    checked={(form.sectionBreaks ?? []).includes(section.key)}
                    onCheckedChange={(v) => toggleSectionBreak(section.key, v)}
                  />
                </label>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-6">
            <label className="flex items-center gap-2 text-sm">
              <Switch
                checked={form.isDefault}
                onCheckedChange={(checked) => updateForm('isDefault', checked)}
              />
              {tr('Default template', 'القالب الافتراضي')}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Switch
                checked={form.showCompanyAddress}
                onCheckedChange={(checked) => updateForm('showCompanyAddress', checked)}
              />
              {tr('Show company address', 'إظهار عنوان الشركة')}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Switch
                checked={form.showTaxId}
                onCheckedChange={(checked) => updateForm('showTaxId', checked)}
              />
              {tr('Show VAT Number', 'إظهار رقم ضريبة القيمة المضافة')}
            </label>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div className="flex items-center gap-2 pt-6">
              <Switch
                checked={form.watermarkEnabled}
                onCheckedChange={(checked) => updateForm('watermarkEnabled', checked)}
              />
              <Label>{tr('Enable watermark', 'تفعيل العلامة المائية')}</Label>
            </div>
            <div className="space-y-1">
              <Label>{tr('Watermark Text', 'نص العلامة المائية')}</Label>
              <Input
                value={form.watermarkText || ''}
                onChange={(event) => updateForm('watermarkText', event.target.value)}
                placeholder="DRAFT"
              />
            </div>
            <div className="space-y-1">
              <Label>{tr('Watermark Opacity', 'شفافية العلامة المائية')} ({Math.round((form.watermarkOpacity ?? 0.12) * 100)}%)</Label>
              <Input
                type="range"
                min="0.05"
                max="0.4"
                step="0.01"
                value={form.watermarkOpacity ?? 0.12}
                onChange={(event) => updateForm('watermarkOpacity', Number(event.target.value))}
              />
            </div>
          </div>

    </>
  );

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
      <div className="space-y-3">
        <Button type="button" className="w-full justify-start" onClick={startNewTemplate} disabled={issuers.length === 0}>
          <PlusCircle className="me-2 h-4 w-4" />
          {tr('New Template', 'قالب جديد')}
        </Button>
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
              className={`w-full rounded-lg border p-3 text-left transition-colors ${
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
                {!easyType && <span>{layoutLabel(template.layout)}</span>}
                <span
                  className="h-3 w-3 rounded-full border"
                  style={{ backgroundColor: template.primaryColor }}
                />
                <span
                  className="h-3 w-3 rounded-full border"
                  style={{ backgroundColor: template.accentColor }}
                />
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
            {easyType && selectedTemplateId && !readOnly && (
              <Button type="button" size="sm" onClick={editEasy}>
                <Pencil className="me-2 h-4 w-4" />
                {tr('Edit', 'تعديل')}
              </Button>
            )}
            {!easyType && selectedTemplateId && !readOnly && (
              <Button type="button" variant="secondary" size="sm" onClick={() => setDesigning(true)}>
                {tr('Design visually', 'تصميم مرئي')}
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
            {!easyType && (
            <Button type="button" size="sm" onClick={handleSave} disabled={saving || readOnly}>
              <Check className="me-2 h-4 w-4" />
              {tr('Save', 'حفظ')}
            </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          {issuerPicker}
          {easyType ? (selectedTemplate ? (
            <>
              <TemplateSheetPreview template={{ ...refreshEasyDoc({ ...form, docType } as unknown as InvoiceTemplate), id: selectedTemplate.id }} company={issuingCompany} currency={currencyCode} />
              {!readOnly && (
                <details className="rounded-lg border p-4">
                  <summary className="cursor-pointer text-sm font-semibold">{tr('Advanced settings', 'إعدادات متقدمة')}</summary>
                  <div className="space-y-5 pt-4">
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button type="button" variant="outline" size="sm" onClick={() => setDesigning(true)}>{tr('Design piece by piece', 'تصميم قطعة قطعة')}</Button>
                      <Button type="button" size="sm" onClick={handleSave} disabled={saving}><Check className="me-2 h-4 w-4" />{tr('Save', 'حفظ')}</Button>
                    </div>
                    {settings}
                  </div>
                </details>
              )}
            </>
          ) : !loading && (
            <div className="flex flex-col items-center gap-3 py-10 text-center text-sm text-muted-foreground">
              {tr('No template yet. Upload your letterhead, pick a look, and it is ready.', 'ما فيه قالب بعد. ارفع ورقتكم الرسمية واختر الشكل ويجهز.')}
              <Button type="button" onClick={startNewTemplate} disabled={issuers.length === 0}><PlusCircle className="me-2 h-4 w-4" />{tr('New template', 'قالب جديد')}</Button>
            </div>
          )) : (
            <>
              {settings}
              <InvoiceTemplatePreview template={form} />
            </>
          )}
        </CardContent>
      </Card>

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

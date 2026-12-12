'use client';

import { bookOwnerOf, oncePerContact } from '@/lib/contact-book';
import { allNames, displayName } from '@/lib/display-name';
import * as React from 'react';
import { STANDARD_VAT_RATE } from '@/lib/vat';
import { format } from 'date-fns';
import { CopyPlus, Download, FileText, Languages, Loader2, MessageCircle, MoreHorizontal, PlusCircle, Printer } from 'lucide-react';
import { SendDocumentDialog } from '@/modules/whatsapp/components/send-document-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { useConfirm } from '@/components/ui/confirm-dialog';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useCompany } from '@/context/company-context';
import { useI18n } from '@/context/i18n-context';
import { usePermissions } from '@/context/permissions-context';
import { useToast } from '@/hooks/use-toast';
import type { InvoiceTemplate, Quotation, QuotationStatus } from '@/modules/finance/types';
import { chooseTemplateId } from '@/modules/finance/template-selection';
import { templateSlots, templateFields, fieldLabel, tokenName } from '@/modules/finance/doc/tokens';
import { docStrings, localizeLabel } from '@/modules/finance/doc/strings';
import { getCompanyMembers } from '@/services/userService';
import { quoteMatches } from '../lib/quote-search';
import { OptionalLinesPicker, optionalIndexes, takenPayload, type TakenLines } from './optional-lines-picker';
import { isPriceList } from '@/modules/finance/doc/quote-lines';
import { currencyLabel, formatCurrency, supportedCurrencies } from '@/lib/currency';
import { Switch } from '@/components/ui/switch';
import { isModuleOn } from '@/modules/companies/lib/company-modules';
import type { InventoryItem } from '@/modules/operations/types';
import { getContacts, type Contact } from '@/services/contactService';
import { getInvoiceTemplates } from '@/services/financeService';
import { getInventoryItems } from '@/services/operationsService';
import { getServices } from '@/services/servicesService';
import { createContact } from '@/services/contactService';
import { ServiceDialog } from './services-panel';
import {
  convertQuotationToInvoice, convertQuotationToSalesOrder, copyQuotation, copyQuotationTo, createQuotation, deleteQuotation, downloadQuotationPdf, getQuotation, getQuotations,
  setQuotationStatus, updateQuotation,
} from '@/services/quotationService';
import { SalesLineItemsEditor, emptyItemRow, formDiscountTotals, formItemsTotal, formOptionalTotal, itemsToForm, prepareItems, type SalesItemForm } from './sales-line-items';
import { ApprovalChip } from '@/modules/approvals/components/approval-chip';
import type { MissingCompany } from '@/lib/fan-out';
import { sumByCurrency } from '@/lib/money-by-currency';
import { CompanyLabel } from '@/modules/groups/components/company-cell';
import { TemplateTargetSelect, useTemplateTarget } from '@/modules/groups/components/template-target';
import { CurrencyTotals } from '@/modules/groups/components/currency-totals';
import { InCompany } from '@/modules/groups/components/in-company';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import { useAcross } from '@/modules/groups/hooks/use-across';
import { useCompanyAccess } from '@/modules/groups/hooks/use-company-access';
import { useModuleSkip } from '@/modules/groups/hooks/use-module-skip';
import { useRowMoney } from '@/modules/groups/hooks/use-row-money';
import { pickerOptions } from '@/modules/groups/lib/fold-links';
import { useCompanyScope } from '@/context/company-scope-context';
import { ApiError } from '@/lib/api-client';
import { copyContactTo, copyItemTo } from '@/services/groupLinkService';
import { useApprovalStatuses } from '@/modules/approvals/hooks/use-approval-statuses';

const statusStyles: Record<QuotationStatus, string> = {
  Draft: 'bg-muted text-foreground/80 border-border',
  Sent: 'bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-500/30',
  Accepted: 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30',
  Declined: 'bg-red-100 dark:bg-red-500/15 text-red-700 dark:text-red-300 border-red-200 dark:border-red-500/30',
  Expired: 'bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-500/30',
};

const STATUSES: QuotationStatus[] = ['Draft', 'Sent', 'Accepted', 'Declined', 'Expired'];

type QuoteForm = {
  contactId: string;
  issueDate: string;
  validUntil: string;
  taxRate: string;
  templateId: string;
  /** '' follows whoever opens the quote. */
  language: '' | 'ar' | 'en';
  /** '' is the company's own currency; another one needs its rate. */
  currency: string;
  exchangeRate: string;
  /** Prices to choose from: every line is optional and nothing is added up. */
  priceList: boolean;
  notes: string;
  items: SalesItemForm[];
  ownerUserId: string;
  /** Written text per template slot (plain text); '' uses the template's own. */
  content: Record<string, string>;
  /** Slots whose stored text is rich and not yet touched: left as they are on save. */
  richSlots: string[];
  /** Answers to the template's fill-in boxes, by name without the "field." prefix. */
  fields: Record<string, string>;
};

const SLOT_LABELS: Record<string, [string, string]> = {
  intro: ['Introduction', 'مقدمة'], scope: ['Scope of work', 'نطاق العمل'], terms: ['Terms', 'الشروط'], closing: ['Closing', 'الخاتمة'],
};

/** Plain text of a stored slot value: text as is, rich-text JSON as its paragraphs. */
const slotPlainText = (value: unknown): { text: string; rich: boolean } => {
  if (typeof value === 'string') return { text: value, rich: false };
  if (value && typeof value === 'object') {
    const node = value as { content?: Array<{ content?: Array<{ text?: string }> }> };
    return { text: (node.content || []).map((p) => (p.content || []).map((t) => t.text || '').join('')).join('\n'), rich: true };
  }
  return { text: '', rich: false };
};

const blankForm = (): QuoteForm => ({
  contactId: '',
  issueDate: format(new Date(), 'yyyy-MM-dd'),
  validUntil: format(new Date(Date.now() + 30 * 86400000), 'yyyy-MM-dd'),
  taxRate: String(STANDARD_VAT_RATE),
  templateId: '',
  language: '',
  currency: '',
  exchangeRate: '',
  priceList: false,
  notes: '',
  items: [emptyItemRow()],
  ownerUserId: '',
  content: {},
  richSlots: [],
  fields: {},
});

/**
 * Quotations: the whole list on the sales page, or one opportunity's own when
 * `opportunityId` is given (the client then comes from the opportunity).
 */
export function QuotationsPanel({ opportunityId, compact = false }: { opportunityId?: string; compact?: boolean }) {
  const { selectedCompany, companies } = useCompany();
  const { t, language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const confirm = useConfirm();
  const { can, moduleOn } = usePermissions();
  // A group open whole: one list of every company's quotes; each row works in its own company (wave 3).
  const { inTree, read, key: scopeKey } = useAcross();
  const multi = inTree && !opportunityId;
  const { accessOf } = useCompanyAccess();
  const skipOff = useModuleSkip();
  const { amountIn, currencyOf } = useRowMoney();
  // On a group: the quotation template chosen decides the company (its numbering, tax and bank).
  const createTarget = useTemplateTarget('quote', 'sales.create');
  const ownId = selectedCompany?.id || '';
  const canIn = (companyId: string, key: string) => (multi ? accessOf(companyId).can(key) : can(key));
  const canCreate = multi ? createTarget.choices.length > 0 : can('sales.create');
  const locale = language === 'ar' ? 'ar-u-nu-latn' : 'en-GB';
  /** The company of the quote being made or edited: its numbering, template, clients and items. */
  const [formCompany, setFormCompany] = React.useState('');
  const companyId = multi ? formCompany : ownId;
  const canAddClient = canIn(companyId, 'contacts.create');
  const [form, setForm] = React.useState<QuoteForm>(blankForm);
  const baseCurrency = currencyOf(companyId);
  const foreignCurrency = form.currency && form.currency !== baseCurrency ? form.currency : '';
  const formCurrency = foreignCurrency || baseCurrency;
  const money = (value: number) => (formCurrency ? formatCurrency(value, formCurrency) : value.toFixed(3));
  // Inventory can be switched off for a company (agencies): its route is refused then, so don't ask.
  const inventoryOnIn = (id: string) => isModuleOn(companies.find((c) => c.id === id) ?? null, 'inventory');

  const [quotes, setQuotes] = React.useState<Quotation[]>([]);
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);
  /** Every company's clients in view: names on the list; the picker shows the quote company's. */
  const [allClients, setAllClients] = React.useState<Contact[]>([]);
  const approvalStatus = useApprovalStatuses('quotation', quotes);
  const [members, setMembers] = React.useState<Awaited<ReturnType<typeof getCompanyMembers>>>([]);
  // The quote company's clients: its book (the group's, when it shares the group's work).
  const clients = React.useMemo(() => allClients.filter((c) => !multi || bookOwnerOf(companies, c.companyId) === bookOwnerOf(companies, companyId)), [allClients, multi, companyId, companies]);
  const setClients = (update: (prev: Contact[]) => Contact[]) => setAllClients(update);
  const [inventory, setInventory] = React.useState<InventoryItem[]>([]);
  /** Every company's price list in view: a quote may take a line from another company's (wave 3). */
  const [allItems, setAllItems] = React.useState<InventoryItem[]>([]);
  const { treeCompanyIds, companyName } = useCompanyScope();
  // A typed line being saved to the price list, and the quick new-client form.
  const [serviceLine, setServiceLine] = React.useState<number | null>(null);
  const [newClient, setNewClient] = React.useState<{ name: string; phone: string; email: string } | null>(null);
  const [savingClient, setSavingClient] = React.useState(false);
  const [quoteTemplates, setQuoteTemplates] = React.useState<InvoiceTemplate[]>([]);
  const [invoiceTemplates, setInvoiceTemplates] = React.useState<InvoiceTemplate[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'all' | QuotationStatus>('all');
  const [editing, setEditing] = React.useState<Quotation | 'new' | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [invoicing, setInvoicing] = React.useState<Quotation | null>(null);
  const [invoiceTemplateId, setInvoiceTemplateId] = React.useState('');
  // Quotes with optional lines ask which ones the client took before converting.
  const [ordering, setOrdering] = React.useState<Quotation | null>(null);
  const [taken, setTaken] = React.useState<TakenLines>({});

  /** What the form needs from one company: its items, quote templates and people. */
  const formFor = React.useRef('');
  const loadFormData = React.useCallback(async (id: string) => {
    if (!id) return;
    formFor.current = id;
    const [itemData, quoteTemplateData, memberData] = await Promise.all([
      // With inventory off the price list is the company's services (behind sales).
      inventoryOnIn(id) ? getInventoryItems(id) : getServices(id),
      getInvoiceTemplates(id, 'quote'),
      getCompanyMembers(id).catch(() => []),
    ]);
    if (formFor.current !== id) return;
    setInventory(itemData);
    setQuoteTemplates(quoteTemplateData);
    setMembers(memberData);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companies]);

  const load = React.useCallback(async () => {
    if (!ownId || !scopeKey) { setLoading(false); return; }
    setLoading(true);
    try {
      if (multi) {
        const [quoteData, clientData] = await Promise.all([
          read((id) => getQuotations(id, { opportunityId }), skipOff('sales')),
          read((id) => getContacts(id, 'Client'), skipOff('sales')),
          read((id) => (inventoryOnIn(id) ? getInventoryItems(id) : getServices(id)), skipOff('sales'))
            .then((answer) => setAllItems(answer.rows), () => setAllItems([])),
        ]);
        setQuotes(quoteData.rows);
        setMissing(quoteData.missing);
        // A group's book: every company answers with the same clients, kept once.
        setAllClients(oncePerContact(clientData.rows));
        return;
      }
      const [quoteData, clientData, invoiceTemplateData] = await Promise.all([
        getQuotations(ownId, { opportunityId }),
        opportunityId ? Promise.resolve([] as Contact[]) : getContacts(ownId, 'Client'),
        getInvoiceTemplates(ownId, 'invoice'),
        loadFormData(ownId),
      ]);
      setQuotes(quoteData);
      setAllClients(clientData);
      setInvoiceTemplates(invoiceTemplateData);
      setMissing([]);
    } catch (error: any) {
      toast({ variant: 'destructive', title: t('quotes.unavailable'), description: error?.message });
    } finally {
      setLoading(false);
    }
  }, [ownId, scopeKey, multi, read, skipOff, opportunityId, loadFormData, toast, t]);

  React.useEffect(() => { load(); }, [load]);

  // The quote company's own records first, then the same kind kept only by other companies of the group.
  const clientChoices = React.useMemo(
    () => {
      if (!multi) return { own: clients, others: [] as Contact[] };
      const choices = pickerOptions(allClients, companyId, treeCompanyIds);
      // A private contact stays in its company.
      return { own: choices.own, others: choices.others.filter((c) => c.visibility !== 'Private') };
    },
    [multi, allClients, clients, companyId, treeCompanyIds],
  );
  const otherItems = React.useMemo(
    () => (multi ? pickerOptions(allItems, companyId, treeCompanyIds).others.map((item) => ({ item, companyName: companyName(item.companyId) })) : undefined),
    [multi, allItems, companyId, treeCompanyIds, companyName],
  );
  const cantAdd = (error: unknown) => toast({
    variant: 'destructive',
    title: error instanceof ApiError && error.status === 403
      ? tr(`You can't add it to ${companyName(companyId)}. Ask someone who can.`, `لا يمكنك إضافته إلى ${companyName(companyId)}. اطلب ذلك ممن يملك الصلاحية.`)
      : tr("Couldn't add it", 'تعذرت الإضافة'),
    description: error instanceof ApiError && error.status !== 403 ? error.message : undefined,
  });
  /** A client of another company picked for this quote: its copy in the quote's company (made or reused). */
  const pickOtherClient = async (sourceId: string) => {
    try {
      const copy = await copyContactTo(sourceId, companyId);
      setAllClients((prev) => [...prev.filter((c) => c.id !== copy.id), copy]);
      setForm((prev) => ({ ...prev, contactId: copy.id }));
    } catch (error) { cantAdd(error); }
  };
  const pickOtherItem = async (source: InventoryItem): Promise<InventoryItem | null> => {
    try {
      const copy = await copyItemTo(source.id, companyId);
      setInventory((prev) => [...prev.filter((i) => i.id !== copy.id), copy]);
      setAllItems((prev) => [...prev.filter((i) => i.id !== copy.id), copy]);
      return copy;
    } catch (error) { cantAdd(error); return null; }
  };

  const clientName = React.useMemo(() => {
    const map = new Map<string, string>();
    const names = new Map<string, string[]>();
    // Every company's clients: a row's client is in the row's own company, not the form's.
    allClients.forEach((c) => {
      map.set(c.id, c.name); if (c.clientId) map.set(c.clientId, c.name);
      const all = [c.name, c.nameAr, c.nameEn].filter(Boolean) as string[];
      names.set(c.id, all); if (c.clientId) names.set(c.clientId, all);
    });
    const find = (quote: Quotation) => map.get(quote.contactId || '') || map.get(quote.clientId) || '';
    find.names = (quote: Quotation) => names.get(quote.contactId || '') || names.get(quote.clientId) || [];
    return find;
  }, [allClients]);
  const clientPhone = React.useCallback(
    (quote: Quotation) => allClients.find((c) => c.id === quote.contactId || c.id === quote.clientId || c.clientId === quote.clientId)?.phone || undefined,
    [allClients],
  );
  // WhatsApp: needs the company's number connected and the right to send (in the quote's own company).
  const canWhatsapp = (quote: Quotation) => (multi
    ? accessOf(quote.companyId).can('whatsapp.send') && accessOf(quote.companyId).moduleOn('whatsapp')
    : can('whatsapp.send') && moduleOn('whatsapp'));
  const [whatsappQuote, setWhatsappQuote] = React.useState<Quotation | null>(null);
  const inventoryMap = React.useMemo(() => new Map(inventory.map((item) => [item.id, item])), [inventory]);

  const shown = React.useMemo(() => {
    return quotes.filter((quote) => {
      const matchesQuery = quoteMatches(quote, search, { client: clientName.names(quote) });
      return matchesQuery && (statusFilter === 'all' || quote.status === statusFilter);
    });
  }, [quotes, search, statusFilter, clientName]);

  // Open quotes (draft or sent), per currency: never added across currencies.
  const openTotals = React.useMemo(
    () => sumByCurrency(shown.filter((q) => q.status === 'Draft' || q.status === 'Sent'), (q) => q.currency, (q) => q.totalAmount, selectedCompany?.id ?? ''),
    [shown, selectedCompany],
  );
  const dateLabel = (value: Date) => value.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
  const statusLabel = (status: QuotationStatus) => t(`quotes.status.${status}`);

  const [downloading, setDownloading] = React.useState<string | null>(null);
  const download = async (quote: Quotation) => {
    setDownloading(quote.id);
    try {
      await downloadQuotationPdf(quote.id, quote.quoteNumber, language);
    } catch (error) {
      toast({ variant: 'destructive', title: tr('Could not download the quote', 'تعذّر تنزيل عرض السعر'), description: (error as Error).message });
    } finally {
      setDownloading(null);
    }
  };
  const openNew = async () => {
    // On a group: the chosen company's numbering, templates, clients and items.
    let templates = quoteTemplates;
    if (multi) {
      if (!createTarget.target) return;
      setFormCompany(createTarget.target);
      try { await loadFormData(createTarget.target); } catch (error: any) {
        toast({ variant: 'destructive', title: t('quotes.unavailable'), description: error?.message });
        return;
      }
      templates = await getInvoiceTemplates(createTarget.target, 'quote').catch(() => []);
    }
    const picked = multi && templates.some((tpl) => tpl.id === createTarget.templateId) ? createTarget.templateId : chooseTemplateId(templates);
    setForm({ ...blankForm(), templateId: picked, language: language === 'ar' ? 'ar' : 'en' });
    setEditing('new');
  };
  // Documents → New document → Quotation lands here with ?new=1: open the form once loaded, then drop the flag.
  const askedNew = React.useRef(false);
  React.useEffect(() => {
    if (loading || askedNew.current || typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('new') !== '1') return;
    askedNew.current = true;
    url.searchParams.delete('new');
    window.history.replaceState(null, '', url.toString());
    if (canCreate) openNew();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, canCreate]);
  const editRequest = React.useRef(0);
  const openEdit = async (quote: Quotation) => {
    // The list carries no written text: fetch the whole quote.
    const request = ++editRequest.current;
    let full = quote;
    try {
      if (multi) { setFormCompany(quote.companyId); await loadFormData(quote.companyId); }
      full = await getQuotation(quote.id);
    } catch (error: any) {
      if (request !== editRequest.current) return;
      toast({ variant: 'destructive', title: t('quotes.unavailable'), description: error?.message });
      return;
    }
    // A newer edit click started while this one was loading: drop this result.
    if (request !== editRequest.current) return;
    const content: Record<string, string> = {};
    const richSlots: string[] = [];
    const fields: Record<string, string> = {};
    Object.entries(full.content || {}).forEach(([slot, value]) => {
      if (slot === 'fields') {
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          Object.entries(value as Record<string, unknown>).forEach(([name, text]) => { if (typeof text === 'string') fields[name] = text; });
        }
        return;
      }
      const { text, rich } = slotPlainText(value);
      if (text) content[slot] = text;
      if (rich) richSlots.push(slot);
    });
    setForm({
      contactId: quote.contactId || quote.clientId,
      issueDate: format(quote.issueDate, 'yyyy-MM-dd'),
      validUntil: format(quote.validUntil, 'yyyy-MM-dd'),
      taxRate: String(quote.taxRate),
      templateId: quote.templateId || '',
      language: quote.language ?? '',
      currency: quote.currency,
      exchangeRate: quote.exchangeRate ? String(quote.exchangeRate) : '',
      priceList: isPriceList(quote.items),
      notes: quote.notes || '',
      items: itemsToForm(quote.items),
      ownerUserId: full.ownerUserId || '',
      content,
      richSlots,
      fields,
    });
    setEditing(quote);
  };

  const formTemplate = React.useMemo(
    () => quoteTemplates.find((tpl) => tpl.id === (form.templateId || chooseTemplateId(quoteTemplates))),
    [quoteTemplates, form.templateId],
  );
  const slots = React.useMemo(() => templateSlots(formTemplate?.doc, (form.language || language) === 'ar' ? 'ar' : 'en'), [formTemplate, form.language, language]);
  // Boxes the template asks to fill in for each quote ({{field.<name>}}); names the server would refuse are left out.
  const fillIns = React.useMemo(() => templateFields(formTemplate?.doc).filter((token) => /^field\.[a-z][a-z0-9_]{0,39}$/.test(token)), [formTemplate]);
  const optionalTotal = formOptionalTotal(form.items);
  const subtotal = formItemsTotal(form.items);
  const disc = formDiscountTotals(form.items);
  const vat = Math.round(subtotal * (Number(form.taxRate) || 0)) / 100;

  const save = async () => {
    const items = prepareItems(form.items, inventoryMap).map((item) => (form.priceList && item.lineType !== 'section' ? { ...item, optional: true } : item));
    if ((!opportunityId && !form.contactId) || !items.length) {
      toast({ variant: 'destructive', title: t('quotes.missingClient') });
      return;
    }
    if (!items.some((item) => item.lineType !== 'section' && (form.priceList || !item.optional))) {
      toast({ variant: 'destructive', title: tr('Add at least one priced line', 'أضف بندًا واحدًا على الأقل بسعر') });
      return;
    }
    if (foreignCurrency && !(Number(form.exchangeRate) > 0)) {
      toast({ variant: 'destructive', title: tr('Enter the exchange rate', 'أدخل سعر الصرف'), description: tr(`How many ${baseCurrency} is one ${foreignCurrency} worth?`, `كم يساوي 1 ${foreignCurrency} بعملة ${baseCurrency}؟`) });
      return;
    }
    // A written box: text when filled, null when emptied (back to the template's own); untouched rich text is not sent.
    const content: Record<string, string | Record<string, string> | null> = {};
    slots.forEach(({ slot }) => {
      if (form.richSlots.includes(slot)) return;
      content[slot] = (form.content[slot] || '').trim() || null;
    });
    // Fill-in answers travel together in the reserved `fields` slot; all empty removes them.
    const answers: Record<string, string> = {};
    fillIns.forEach((token) => {
      const name = token.replace(/^field\./, '');
      const text = (form.fields[name] || '').trim();
      if (text) answers[name] = text;
    });
    content.fields = Object.keys(answers).length ? answers : null;
    const contact = clients.find((c) => c.id === form.contactId);
    const payload = {
      issueDate: new Date(form.issueDate),
      validUntil: new Date(form.validUntil),
      items,
      taxRate: Number(form.taxRate) || 0,
      currency: formCurrency,
      exchangeRate: foreignCurrency ? Number(form.exchangeRate) : undefined,
      notes: form.notes || undefined,
      templateId: form.templateId || undefined,
      language: form.language || undefined,
      ownerUserId: form.ownerUserId || undefined,
      content,
    };
    // On edit an emptied field is sent as null so the server clears it.
    const editPayload = { ...payload, notes: form.notes || null, templateId: form.templateId || null, language: form.language || null, ownerUserId: form.ownerUserId || null } as any;
    setSaving(true);
    try {
      if (editing === 'new') {
        await createQuotation(companyId, opportunityId
          ? { ...payload, opportunityId }
          : { ...payload, contactId: contact ? contact.id : undefined, clientId: contact?.clientId || form.contactId });
      } else if (editing) {
        await updateQuotation(editing.id, opportunityId
          ? editPayload
          : { ...editPayload, clientId: contact?.clientId || form.contactId, contactId: contact ? contact.id : null });
      }
      setEditing(null);
      await load();
      toast({ title: t('quotes.saved') });
    } catch (error: any) {
      toast({ variant: 'destructive', title: t('quotes.saveFailed'), description: error?.message });
    } finally {
      setSaving(false);
    }
  };

  const run = async (action: () => Promise<unknown>, success?: string) => {
    try {
      await action();
      await load();
      if (success) toast({ title: success });
    } catch (error: any) {
      toast({ variant: 'destructive', title: t('quotes.updateFailed'), description: error?.message });
    }
  };

  /** Copy to another company of the group; a rate is asked only when its currency needs one. */
  const [copyRate, setCopyRate] = React.useState<{ quote: Quotation; companyId: string; message: string; rate: string } | null>(null);
  const copyTo = async (quote: Quotation, target: string, rate?: number) => {
    const name = companyName(target);
    try {
      const { quote: copy, linesKeptAsText } = await copyQuotationTo(quote.id, target, rate);
      setCopyRate(null);
      toast({
        title: tr(`Copied to ${name} as ${copy.quoteNumber}`, `نُسخ إلى ${name} برقم ${copy.quoteNumber}`),
        description: linesKeptAsText > 0
          ? tr(`${linesKeptAsText} line(s) kept as text: the item isn't in ${name}.`, `${linesKeptAsText} سطر بقي نصًا: الصنف غير موجود في ${name}.`)
          : undefined,
      });
      await load();
    } catch (error) {
      if (error instanceof ApiError && error.status === 400 && /exchange rate/i.test(error.message) && rate === undefined) {
        setCopyRate({ quote, companyId: target, message: error.message, rate: '' });
        return;
      }
      toast({
        variant: 'destructive',
        title: error instanceof ApiError && error.status === 403
          ? tr(`You can't copy it to ${name}. Ask someone who can.`, `لا يمكنك النسخ إلى ${name}. اطلب ذلك ممن يملك الصلاحية.`)
          : tr("Couldn't copy", 'تعذر النسخ'),
        description: error instanceof Error && !(error instanceof ApiError && error.status === 403) ? error.message : undefined,
      });
    }
  };

  const move = (quote: Quotation, status: QuotationStatus) => run(() => setQuotationStatus(quote.id, status));
  const makeOrder = (quote: Quotation, choice: ReturnType<typeof takenPayload> = undefined) => run(async () => {
    const order = await convertQuotationToSalesOrder(quote.id, choice ?? {});
    toast({ title: t('quotes.orderCreated', undefined, { number: order.orderNumber }) });
  });
  const toOrder = (quote: Quotation) => {
    if (optionalIndexes(quote).length) { setTaken({}); setOrdering(quote); return; }
    return makeOrder(quote);
  };
  const askInvoice = async (quote: Quotation) => {
    // The invoice is made in the quote's own company, with its own templates.
    let templates = invoiceTemplates;
    if (multi) {
      templates = await getInvoiceTemplates(quote.companyId, 'invoice').catch(() => []);
      setInvoiceTemplates(templates);
    }
    setInvoiceTemplateId(chooseTemplateId(templates)); setTaken({}); setInvoicing(quote);
  };
  const remove = async (quote: Quotation) => {
    if (!(await confirm({
      title: t('quotes.deleteTitle'),
      description: t('quotes.deleteDesc', undefined, { number: quote.quoteNumber }),
      confirmText: t('common.delete'),
      cancelText: t('common.cancel'),
      destructive: true,
    }))) return;
    await run(() => deleteQuotation(quote.id), t('quotes.deleted'));
  };
  const invoice = async () => {
    if (!invoicing) return;
    const quote = invoicing;
    await run(async () => {
      const created = await convertQuotationToInvoice(quote.id, {
        templateId: invoiceTemplateId || undefined,
        ...(optionalIndexes(quote).length ? takenPayload(quote, taken) : {}),
      });
      toast({ title: t('quotes.invoiceCreated', undefined, { number: created.invoiceNumber }) });
    });
    setInvoicing(null);
  };

  /** Sales orders are kept in the company's currency: a quote in another one is invoiced directly. */
  const isForeign = (quote: Quotation) => { const base = currencyOf(quote.companyId); return Boolean(base && quote.currency && quote.currency !== base); };
  const converted = (quote: Quotation) => Boolean(quote.salesOrderId || quote.invoiceId);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {!compact && (
          <>
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('quotes.searchPlaceholder')} className="max-w-xs" />
            <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as 'all' | QuotationStatus)}>
              <SelectTrigger className="w-[170px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('quotes.allStatuses')}</SelectItem>
                {STATUSES.map((status) => <SelectItem key={status} value={status}>{statusLabel(status)}</SelectItem>)}
              </SelectContent>
            </Select>
          </>
        )}
        {multi && <div className="ms-auto"><TemplateTargetSelect {...createTarget} /></div>}
        {canCreate && (
          <Button className={multi ? '' : 'ms-auto'} size={compact ? 'sm' : 'default'} onClick={() => void openNew()} disabled={!opportunityId && !(multi ? allClients.some((c) => bookOwnerOf(companies, c.companyId) === bookOwnerOf(companies, createTarget.target)) || canIn(createTarget.target, 'contacts.create') : clients.length)}>
            <PlusCircle className="me-2 h-4 w-4" />{t('quotes.new')}
          </Button>
        )}
      </div>

      <MissingCompanies missing={missing} />
      {multi && openTotals.length > 0 && (
        <p className="text-sm text-muted-foreground">{tr('Open quotes: ', 'العروض المفتوحة: ')}<span className="font-medium text-foreground"><CurrencyTotals totals={openTotals} /></span></p>
      )}
      {loading ? (
        <p className="py-6 text-center text-sm text-muted-foreground">{t('quotes.loading')}</p>
      ) : quotes.length === 0 ? (
        <div className="rounded-lg border border-dashed px-4 py-8 text-center">
          <p className="font-medium">{opportunityId ? t('quotes.emptyOpportunity') : t('quotes.empty')}</p>
          {!opportunityId && <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{t('quotes.emptyBody')}</p>}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('quotes.number')}</TableHead>
                {!opportunityId && <TableHead>{t('quotes.client')}</TableHead>}
                <TableHead>{t('quotes.validUntil')}</TableHead>
                <TableHead className="text-end">{t('quotes.total')}</TableHead>
                <TableHead>{t('quotes.status')}</TableHead>
                <TableHead className="text-end">{t('quotes.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((quote) => (
                <TableRow key={quote.id}>
                  <TableCell className="font-medium"><bdi>{quote.quoteNumber}</bdi>{multi && <CompanyLabel companyId={quote.companyId} />}</TableCell>
                  {!opportunityId && <TableCell><bdi>{clientName(quote) || t('quotes.client.unknown')}</bdi></TableCell>}
                  <TableCell>
                    <div className="text-sm">{dateLabel(quote.validUntil)}</div>
                    <div className="text-xs text-muted-foreground">{dateLabel(quote.issueDate)}</div>
                  </TableCell>
                  <TableCell className="text-end tabular-nums">
                    {isPriceList(quote.items)
                      ? <span className="text-muted-foreground">{tr('Prices only', 'أسعار فقط')}</span>
                      : amountIn(quote.totalAmount, quote.currency, quote.companyId)}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={statusStyles[quote.status]}>{statusLabel(quote.status)}</Badge>
                    <div className="mt-1"><ApprovalChip docType="quotation" row={approvalStatus.statusOf(quote.id)} onChanged={() => { void approvalStatus.reload(); void load(); }} /></div>
                    {quote.salesOrderId && <div className="mt-1 text-xs text-muted-foreground">{t('quotes.convertedOrder')}</div>}
                    {quote.invoiceId && <div className="mt-1 text-xs text-muted-foreground">{t('quotes.convertedInvoice')}</div>}
                    {quote.status === 'Expired' && <div className="mt-1 max-w-[14rem] text-xs text-muted-foreground">{t('quotes.expiredHint')}</div>}
                  </TableCell>
                  <TableCell className="text-end">
                    <div className="flex justify-end gap-2">
                      {quote.status === 'Accepted' && !converted(quote) && canIn(quote.companyId, 'sales.edit') && (
                        isForeign(quote)
                          ? <Button size="sm" onClick={() => void askInvoice(quote)}>{t('quotes.toInvoice')}</Button>
                          : <Button size="sm" onClick={() => toOrder(quote)}>{t('quotes.toOrder')}</Button>
                      )}
                      {(quote.status === 'Draft' || quote.status === 'Sent') && canIn(quote.companyId, 'sales.edit') && (
                        <Button size="sm" variant="outline" onClick={() => move(quote, 'Accepted')}>{t('quotes.accept')}</Button>
                      )}
                      <Button size="sm" variant="outline" onClick={() => window.open(`/quotation/${quote.id}`, '_blank', 'noopener')} aria-label={t('quotes.print')}>
                        <Printer className="h-4 w-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => download(quote)}
                        disabled={downloading === quote.id}
                        aria-label={tr('Download PDF', 'تنزيل PDF')}
                        title={tr('Download PDF', 'تنزيل PDF')}
                      >
                        {downloading === quote.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                      </Button>
                      {canWhatsapp(quote) && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setWhatsappQuote(quote)}
                          aria-label={tr('Send by WhatsApp', 'إرسال عبر واتساب')}
                          title={tr('Send by WhatsApp', 'إرسال عبر واتساب')}
                        >
                          <MessageCircle className="h-4 w-4" />
                        </Button>
                      )}
                      {canIn(quote.companyId, 'sales.edit') && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button size="sm" variant="ghost" aria-label={t('quotes.more')}><MoreHorizontal className="h-4 w-4" /></Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {!converted(quote) && quote.status !== 'Accepted' && quote.status !== 'Declined' && (
                              <DropdownMenuItem onClick={() => openEdit(quote)}>{t('quotes.edit')}</DropdownMenuItem>
                            )}
                            {(quote.status === 'Draft' || quote.status === 'Expired') && (
                              <DropdownMenuItem onClick={() => move(quote, 'Sent')}>{t('quotes.markSent')}</DropdownMenuItem>
                            )}
                            {(quote.status === 'Draft' || quote.status === 'Sent') && (
                              <DropdownMenuItem onClick={() => move(quote, 'Declined')}>{t('quotes.decline')}</DropdownMenuItem>
                            )}
                            {quote.status === 'Accepted' && !converted(quote) && (
                              <DropdownMenuItem onClick={() => void askInvoice(quote)}>
                                <FileText className="me-2 h-4 w-4" />{t('quotes.toInvoice')}
                              </DropdownMenuItem>
                            )}
                            {(quote.status === 'Accepted' || quote.status === 'Declined') && !converted(quote) && (
                              <DropdownMenuItem onClick={() => move(quote, 'Draft')}>{t('quotes.reopen')}</DropdownMenuItem>
                            )}
                            <DropdownMenuSeparator />
                            {canIn(quote.companyId, 'sales.create') && (
                              <DropdownMenuItem onClick={() => run(async () => {
                                const c = await copyQuotation(quote.id);
                                toast({ title: tr(`Copied as ${c.quoteNumber}`, `تم النسخ برقم ${c.quoteNumber}`) });
                              })}>{tr('Copy quote', 'نسخ العرض')}</DropdownMenuItem>
                            )}
                            {multi && createTarget.choices.filter((id) => id !== quote.companyId).map((id) => (
                              <DropdownMenuItem key={`copy-${id}`} onClick={() => void copyTo(quote, id)}>
                                <CopyPlus className="me-2 h-4 w-4" />{tr('Copy to ', 'نسخ إلى ')}<bdi>{companyName(id)}</bdi>
                              </DropdownMenuItem>
                            ))}
                            {(['ar', 'en'] as const).map((lang) => (
                              <DropdownMenuItem
                                key={lang}
                                disabled={quote.language === lang}
                                onClick={() => run(() => updateQuotation(quote.id, { language: lang }), tr('Quote language saved', 'تم حفظ لغة عرض السعر'))}
                              >
                                <Languages className="me-2 h-4 w-4" />
                                {lang === 'ar' ? tr('Print in Arabic', 'اطبعه بالعربي') : tr('Print in English', 'اطبعه بالإنجليزي')}
                                {quote.language === lang ? ' ✓' : ''}
                              </DropdownMenuItem>
                            ))}
                            {converted(quote) && (
                              <>
                                <DropdownMenuSeparator />
                                {/* Say why there is no Delete instead of leaving it out silently. */}
                                <DropdownMenuItem disabled className="whitespace-normal text-xs">
                                  {tr('To delete this quote, delete the sales order or invoice it became first.', 'لحذف هذا العرض، احذف أمر البيع أو الفاتورة اللي صار لها أولاً.')}
                                </DropdownMenuItem>
                              </>
                            )}
                            {!converted(quote) && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem className="text-destructive" onClick={() => remove(quote)}>{t('common.delete')}</DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={editing !== null} onOpenChange={(open) => { if (!open) setEditing(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {editing === 'new' || !editing ? t('quotes.new') : t('quotes.editTitle', undefined, { number: editing.quoteNumber })}
            </DialogTitle>
            <DialogDescription>{t('quotes.createDescription')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2 sm:grid-cols-2">
            {!opportunityId && (
              <div className="space-y-1 sm:col-span-2">
                <Label>{t('quotes.client')}</Label>
                <div className="flex gap-2">
                  <div className="min-w-0 flex-1">
                    <Combobox
                      options={[
                        ...clientChoices.own.map((c) => ({ value: c.id, label: displayName(c, language), keywords: allNames(c) })),
                        ...clientChoices.others.map((c) => ({ value: `other:${c.id}`, label: `${displayName(c, language)} · ${companyName(c.companyId)}`, keywords: `${allNames(c)} ${companyName(c.companyId)}` })),
                      ]}
                      value={form.contactId}
                      onValueChange={(value) => {
                        if (value.startsWith('other:')) { void pickOtherClient(value.slice(6)); return; }
                        setForm((prev) => ({ ...prev, contactId: value }));
                      }}
                      placeholder={t('sales.selectClient')}
                      searchPlaceholder={t('sales.selectClient')}
                    />
                  </div>
                  {canAddClient && (
                    <Button type="button" variant="outline" onClick={() => setNewClient({ name: '', phone: '', email: '' })}>
                      {language === 'ar' ? '+ عميل جديد' : '+ New client'}
                    </Button>
                  )}
                </div>
              </div>
            )}
            <div className="space-y-1">
              <Label htmlFor="quote-date">{t('quotes.issueDate')}</Label>
              <Input id="quote-date" type="date" value={form.issueDate} onChange={(e) => setForm((prev) => ({ ...prev, issueDate: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="quote-valid">{t('quotes.validUntil')}</Label>
              <Input id="quote-valid" type="date" min={form.issueDate} value={form.validUntil} onChange={(e) => setForm((prev) => ({ ...prev, validUntil: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="quote-vat">{t('quotes.vat')}</Label>
              <Input id="quote-vat" type="number" min="0" max="100" step="0.01" className="text-end" value={form.taxRate} onChange={(e) => setForm((prev) => ({ ...prev, taxRate: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label>{t('quotes.template')}</Label>
              <Select value={form.templateId || 'default'} onValueChange={(value) => setForm((prev) => ({ ...prev, templateId: value === 'default' ? '' : value }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">{t('quotes.defaultTemplate')}</SelectItem>
                  {quoteTemplates.map((template) => <SelectItem key={template.id} value={template.id}>{template.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{tr('Quote language', 'لغة عرض السعر')}</Label>
              <Select value={form.language || 'auto'} onValueChange={(value) => setForm((prev) => ({ ...prev, language: value === 'auto' ? '' : value as 'ar' | 'en' }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ar">العربية</SelectItem>
                  <SelectItem value="en">English</SelectItem>
                  <SelectItem value="auto">{tr("Reader's language", 'لغة من يفتحه')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="quote-currency">{tr('Currency', 'العملة')}</Label>
              <Select
                value={formCurrency ?? ''}
                // The rial is fixed to the dollar, so that rate is filled in; any other is typed.
                onValueChange={(value) => setForm((prev) => ({ ...prev, currency: value, exchangeRate: value === 'USD' && baseCurrency === 'OMR' ? '0.3845' : '' }))}
              >
                <SelectTrigger id="quote-currency"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {formCurrency && !supportedCurrencies.some((c) => c.code === formCurrency) && <SelectItem value={formCurrency}>{formCurrency}</SelectItem>}
                  {supportedCurrencies.map((c) => <SelectItem key={c.code} value={c.code}>{c.code} · {currencyLabel(c, language)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {foreignCurrency && (
              <div className="space-y-1">
                <Label htmlFor="quote-rate">{tr(`1 ${foreignCurrency} in ${baseCurrency}`, `1 ${foreignCurrency} بعملة ${baseCurrency}`)}</Label>
                <Input id="quote-rate" type="number" inputMode="decimal" min="0" step="any" className="text-end" value={form.exchangeRate} onChange={(e) => setForm((prev) => ({ ...prev, exchangeRate: e.target.value }))} />
              </div>
            )}
            <div className="space-y-1">
              <Label>{tr('Salesperson', 'مسؤول المبيعات')}</Label>
              <Combobox
                options={members.map((m) => ({ value: m.id, label: displayName(m, language), keywords: allNames(m) }))}
                value={form.ownerUserId}
                onValueChange={(value) => setForm((prev) => ({ ...prev, ownerUserId: value }))}
                placeholder={tr('Me', 'أنا')}
                searchPlaceholder={tr('Search people…', 'ابحث عن شخص…')}
              />
            </div>
          </div>
          <label className="flex items-center gap-2 rounded-md border p-3 text-sm">
            <Switch
              checked={form.priceList}
              onCheckedChange={(on) => setForm((prev) => ({ ...prev, priceList: on, items: prev.items.map(({ optional: _o, ...row }) => row) }))}
            />
            <span>
              <span className="font-medium">{tr('Prices only, no total', 'أسعار فقط بدون إجمالي')}</span>
              <span className="block text-xs text-muted-foreground">{tr('Each product prints with its own price and the client chooses.', 'كل منتج يطلع بسعره، والعميل يختار منها.')}</span>
            </span>
          </label>
          {/* The line table is wider than the dialog: it scrolls on its own instead of stretching the form. */}
          <div className="min-w-0 overflow-x-auto">
            <SalesLineItemsEditor rows={form.items} onChange={(rows) => setForm((prev) => ({ ...prev, items: rows }))} inventory={inventory} onSaveAsService={canCreate ? setServiceLine : undefined} documentLanguage={form.language || undefined} quoteLines priceList={form.priceList} currencyCode={formCurrency} otherItems={otherItems} onPickOther={pickOtherItem} />
          </div>
          {!form.priceList && <dl className="ms-auto grid w-full max-w-xs grid-cols-2 gap-y-1 text-sm">
            {disc.discount > 0 && <>
              <dt className="text-muted-foreground">{tr('Total before discount', 'الإجمالي قبل الخصم')}</dt><dd className="text-end tabular-nums">{money(disc.gross)}</dd>
              <dt className="text-muted-foreground">{tr('Discount', 'الخصم')}</dt><dd className="text-end tabular-nums text-destructive">{money(-disc.discount)}</dd>
            </>}
            <dt className="text-muted-foreground">{disc.discount > 0 ? tr('Total after discount', 'الإجمالي بعد الخصم') : t('quotes.subtotal')}</dt><dd className="text-end tabular-nums">{money(subtotal)}</dd>
            <dt className="text-muted-foreground">{t('quotes.vatAmount')}</dt><dd className="text-end tabular-nums">{money(vat)}</dd>
            <dt className="font-medium">{t('quotes.total')}</dt><dd className="text-end font-semibold tabular-nums">{money(subtotal + vat)}</dd>
            {optionalTotal > 0 && <>
              <dt className="text-muted-foreground">{tr('Optional extras', 'إضافات اختيارية')}</dt><dd className="text-end tabular-nums">{money(optionalTotal)}</dd>
            </>}
          </dl>}
          <div className="space-y-1">
            <Label htmlFor="quote-notes">{t('quotes.notes')}</Label>
            <Textarea id="quote-notes" dir="auto" value={form.notes} onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))} />
          </div>
          {fillIns.length > 0 && (
            <div className="space-y-2 rounded-md border p-3">
              <p className="text-sm font-medium">{tr('Details for this quote', 'تفاصيل هذا العرض')}</p>
              {fillIns.map((token) => {
                const name = token.replace(/^field\./, '');
                const ds = docStrings(form.language || (language === 'ar' ? 'ar' : 'en'));
                const label = formTemplate?.doc?.fieldLabels?.[token] || localizeLabel(fieldLabel(token), ds);
                return (
                  <div key={token} className="space-y-1">
                    <Label htmlFor={`quote-field-${name}`}>{label}</Label>
                    <Input
                      id={`quote-field-${name}`}
                      dir="auto"
                      maxLength={2000}
                      value={form.fields[name] ?? ''}
                      onChange={(e) => setForm((prev) => ({ ...prev, fields: { ...prev.fields, [name]: e.target.value } }))}
                    />
                  </div>
                );
              })}
            </div>
          )}
          {slots.map(({ slot, title, fallback }) => {
            const [en, ar] = SLOT_LABELS[slot] || [slot, slot];
            const ds = docStrings(form.language || (language === 'ar' ? 'ar' : 'en'));
            return (
              <div key={slot} className="space-y-1">
                <Label htmlFor={`quote-slot-${slot}`}>{title ? localizeLabel(title, ds) : ((form.language || language) === 'ar' ? ar : en)}</Label>
                <Textarea
                  id={`quote-slot-${slot}`}
                  dir="auto"
                  rows={3}
                  value={form.content[slot] ?? ''}
                  placeholder={typeof fallback === 'string' && fallback ? localizeLabel(fallback, ds).replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, token) => `[${tokenName(token, 'quote', form.language || language, formTemplate?.doc?.fieldLabels)}]`) : tr("Empty uses the template's text", 'اتركه فارغًا لاستخدام نص القالب')}
                  onChange={(e) => setForm((prev) => ({
                    ...prev,
                    content: { ...prev.content, [slot]: e.target.value },
                    richSlots: prev.richSlots.filter((r) => r !== slot),
                  }))}
                />
              </div>
            );
          })}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>{t('common.cancel')}</Button>
            <Button onClick={save} disabled={saving}>{saving ? t('common.loading') : t('quotes.save')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={copyRate !== null} onOpenChange={(open) => { if (!open) setCopyRate(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tr('Exchange rate', 'سعر الصرف')}</DialogTitle>
            <DialogDescription>{copyRate?.message}</DialogDescription>
          </DialogHeader>
          {copyRate && (
            <div className="space-y-1">
              <Label htmlFor="copy-rate">{tr(`1 ${copyRate.quote.currency ?? ''} =`, `1 ${copyRate.quote.currency ?? ''} =`)}</Label>
              <Input id="copy-rate" type="number" min="0" step="any" dir="ltr" className="text-end" value={copyRate.rate} onChange={(e) => setCopyRate({ ...copyRate, rate: e.target.value })} />
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setCopyRate(null)}>{t('common.cancel')}</Button>
            <Button disabled={!copyRate || !(Number(copyRate.rate) > 0)} onClick={() => copyRate && void copyTo(copyRate.quote, copyRate.companyId, Number(copyRate.rate))}>{tr('Copy', 'نسخ')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ServiceDialog
        companyId={companyId}
        service={serviceLine === null ? null : 'new'}
        initial={serviceLine === null ? undefined : {
          name: form.items[serviceLine]?.description.trim(),
          salePrice: Number(form.items[serviceLine]?.unitPrice || 0),
        }}
        onClose={() => setServiceLine(null)}
        onSaved={(service) => {
          const index = serviceLine;
          setServiceLine(null);
          setInventory((prev) => [...prev, service]);
          if (index === null) return;
          setForm((prev) => ({
            ...prev,
            items: prev.items.map((row, i) => (i === index ? { ...row, inventoryItemId: service.id, sku: service.sku } : row)),
          }));
        }}
      />

      <Dialog open={newClient !== null} onOpenChange={(open) => { if (!open) setNewClient(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{language === 'ar' ? 'عميل جديد' : 'New client'}</DialogTitle>
            <DialogDescription>{language === 'ar' ? 'الاسم يكفي؛ تقدر تكمل بياناته لاحقاً من جهات الاتصال.' : 'A name is enough; complete the details later in Contacts.'}</DialogDescription>
          </DialogHeader>
          {newClient && (
            <div className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="new-client-name">{language === 'ar' ? 'الاسم' : 'Name'}</Label>
                <Input id="new-client-name" dir="auto" value={newClient.name} onChange={(e) => setNewClient({ ...newClient, name: e.target.value })} />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="new-client-phone">{language === 'ar' ? 'الهاتف (اختياري)' : 'Phone (optional)'}</Label>
                  <Input id="new-client-phone" dir="ltr" value={newClient.phone} onChange={(e) => setNewClient({ ...newClient, phone: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="new-client-email">{language === 'ar' ? 'البريد (اختياري)' : 'Email (optional)'}</Label>
                  <Input id="new-client-email" type="email" dir="ltr" value={newClient.email} onChange={(e) => setNewClient({ ...newClient, email: e.target.value })} />
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewClient(null)}>{t('common.cancel')}</Button>
            <Button
              disabled={!newClient?.name.trim() || savingClient}
              onClick={async () => {
                if (!newClient || !companyId) return;
                setSavingClient(true);
                try {
                  const created = await createContact({
                    companyId,
                    kind: 'Organization',
                    name: newClient.name.trim(),
                    phone: newClient.phone.trim() || undefined,
                    email: newClient.email.trim() || undefined,
                    roles: ['Client'],
                  });
                  setClients((prev) => [...prev, created]);
                  setForm((prev) => ({ ...prev, contactId: created.id }));
                  setNewClient(null);
                } catch (error: any) {
                  toast({ variant: 'destructive', title: language === 'ar' ? 'تعذّر إضافة العميل' : 'Could not add the client', description: error?.message });
                } finally {
                  setSavingClient(false);
                }
              }}
            >
              {language === 'ar' ? 'إضافة' : 'Add'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(invoicing)} onOpenChange={(open) => { if (!open) setInvoicing(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('quotes.invoiceTitle')}</DialogTitle>
            <DialogDescription>{invoicing ? <bdi>{invoicing.quoteNumber}</bdi> : null}</DialogDescription>
          </DialogHeader>
          {invoicing && <OptionalLinesPicker quote={invoicing} value={taken} onChange={setTaken} />}
          <div className="space-y-2">
            <Label>{t('finance.invoiceTemplate')}</Label>
            <Select value={invoiceTemplateId} onValueChange={setInvoiceTemplateId}>
              <SelectTrigger><SelectValue placeholder={t('createInvoice.selectTemplate')} /></SelectTrigger>
              <SelectContent>
                {invoiceTemplates.map((template) => <SelectItem key={template.id} value={template.id}>{template.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInvoicing(null)}>{t('common.cancel')}</Button>
            <Button onClick={invoice} disabled={Boolean(invoicing && isPriceList(invoicing.items) && !takenPayload(invoicing, taken))}>{t('quotes.toInvoice')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(ordering)} onOpenChange={(open) => { if (!open) setOrdering(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('quotes.toOrder')}</DialogTitle>
            <DialogDescription>{ordering ? <bdi>{ordering.quoteNumber}</bdi> : null}</DialogDescription>
          </DialogHeader>
          {ordering && <OptionalLinesPicker quote={ordering} value={taken} onChange={setTaken} />}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOrdering(null)}>{t('common.cancel')}</Button>
            <Button disabled={!ordering || !takenPayload(ordering, taken)} onClick={() => { const quote = ordering; setOrdering(null); if (quote) void makeOrder(quote, takenPayload(quote, taken)); }}>{t('quotes.toOrder')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {whatsappQuote && (
        <InCompany companyId={whatsappQuote.companyId} orElseHere>
        <SendDocumentDialog
          open={Boolean(whatsappQuote)}
          onOpenChange={(open) => !open && setWhatsappQuote(null)}
          kind="quotation"
          id={whatsappQuote.id}
          number={whatsappQuote.quoteNumber}
          defaultPhone={clientPhone(whatsappQuote)}
          documentLanguage={whatsappQuote.language || undefined}
        />
        </InCompany>
      )}
    </div>
  );
}

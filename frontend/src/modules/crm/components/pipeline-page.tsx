'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Combobox } from '@/components/ui/combobox';
import { CreatableCombobox } from '@/components/ui/creatable-combobox';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useCompany } from '@/context/company-context';
import { useCompanyScope } from '@/context/company-scope-context';
import { useI18n } from '@/context/i18n-context';
import { useCurrentUser } from '@/hooks/use-current-user';
import { useToast } from '@/hooks/use-toast';
import { defaultCurrencyCode, useCompanyCurrency } from '@/lib/currency';
import { latest, type MissingCompany } from '@/lib/fan-out';
import type { CurrencyTotal } from '@/lib/money-by-currency';
import { CompanyLabel } from '@/modules/groups/components/company-cell';
import { CreateInGroup, ForCompanyLine } from '@/modules/groups/components/create-in-group';
import { CurrencyTotals } from '@/modules/groups/components/currency-totals';
import { InCompany } from '@/modules/groups/components/in-company';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import { useAcross } from '@/modules/groups/hooks/use-across';
import { useCompanyAccess } from '@/modules/groups/hooks/use-company-access';
import { useKnownCurrencyOf } from '@/modules/groups/hooks/use-currency-of';
import { useModuleSkip } from '@/modules/groups/hooks/use-module-skip';
import { mergeSummaries, revenueByCurrency } from '../lib/pipeline-merge';
import { SectionEmptyState } from '@/modules/operations/components/section-empty-state';
import { SectionPageShell } from '@/modules/operations/components/section-page-shell';
import { ContributorsPanel } from './contributors-panel';
import { QuotationsPanel } from '@/modules/sales/components/quotations-panel';
import { usePermissions } from '@/context/permissions-context';
import { CustomFieldsForm } from '@/components/ui/custom-fields-form';
import { getCustomFieldDefinitions, type CustomFieldDefinition } from '@/services/customFieldService';
import {
  ContactFormFields,
  emptyContactForm,
  buildContactPayload,
  type ContactForm,
} from '@/modules/contacts/components/contact-form-fields';
import { createContact, getContacts, type Contact, type ContactRoleType } from '@/services/contactService';
import {
  createOpportunity,
  deleteOpportunity,
  getCrmDashboard,
  getOpportunities,
  leadSources,
  leadStatuses,
  opportunityStages,
  updateOpportunity,
  updateOpportunityStage,
  type CrmDashboardSummary,
  type Opportunity,
} from '@/services/crmService';
import {
  CheckCircle2,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Trash2,
  TrendingUp,
  DollarSign,
  Target,
  Calendar,
  ChevronRight,
  ChevronLeft,
  AlertCircle,
  User,
} from 'lucide-react';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { isApiError } from '@/lib/api-client';
import { opportunityRefusal } from '../opportunity-refusal';

// ─── types ────────────────────────────────────────────────────────────────────

type OpportunityForm = {
  contactId: string;
  title: string;
  serviceType: string;
  expectedRevenue: string;
  probability: string;
  expectedCloseDate: string;
  notes: string;
};

type QuickEntryForm = {
  type: ContactRoleType;
  name: string;
  phone: string;
  email: string;
  priority: 'High' | 'Medium' | 'Low';
  status: 'New' | 'Qualified' | 'Follow-up' | 'Proposal' | 'Won' | 'Lost' | 'Archived';
  source: 'Instagram' | 'TikTok' | 'WhatsApp' | 'Referral' | 'Website' | 'Campaign' | 'Former Client' | 'Other';
  nextFollowupDate: string;
  notes: string;
};

const emptyOpportunityForm = (): OpportunityForm => ({
  contactId: '', title: '', serviceType: '',
  expectedRevenue: '', probability: '50',
  expectedCloseDate: '', notes: '',
});

const emptyQuickEntryForm = (): QuickEntryForm => ({
  type: 'Lead', name: '', phone: '', email: '',
  priority: 'Medium', status: 'New', source: 'Referral',
  nextFollowupDate: '', notes: '',
});

const inputDate = (value?: Date) => value ? new Date(value).toISOString().slice(0, 10) : '';

// ─── stage config ─────────────────────────────────────────────────────────────

const stageConfig: Record<string, { color: string; bg: string; border: string; topBorder: string }> = {
  New:         { color: 'text-sky-700 dark:text-sky-300',    bg: 'bg-sky-50 dark:bg-sky-500/10',    border: 'border-sky-200 dark:border-sky-500/30',    topBorder: 'border-t-sky-400' },
  Qualified:   { color: 'text-blue-700 dark:text-blue-300',   bg: 'bg-blue-50 dark:bg-blue-500/10',   border: 'border-blue-200 dark:border-blue-500/30',   topBorder: 'border-t-blue-500' },
  Proposal:    { color: 'text-violet-700 dark:text-violet-300', bg: 'bg-violet-50 dark:bg-violet-500/10', border: 'border-violet-200 dark:border-violet-500/30', topBorder: 'border-t-violet-500' },
  Negotiation: { color: 'text-amber-700 dark:text-amber-300',  bg: 'bg-amber-50 dark:bg-amber-500/10',  border: 'border-amber-200 dark:border-amber-500/30',  topBorder: 'border-t-amber-500' },
  Won:         { color: 'text-green-700 dark:text-green-300',  bg: 'bg-green-50 dark:bg-green-500/10',  border: 'border-green-200 dark:border-green-500/30',  topBorder: 'border-t-green-500' },
};

const listStageBadge: Record<string, string> = {
  New: 'bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-500/30',
  Qualified: 'bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-500/30',
  Proposal: 'bg-violet-50 dark:bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-500/30',
  Negotiation: 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30',
  Won: 'bg-green-50 dark:bg-green-500/10 text-green-700 dark:text-green-300 border-green-200 dark:border-green-500/30',
  Lost: 'bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-300 border-red-200 dark:border-red-500/30',
  Cancelled: 'bg-muted text-muted-foreground border-border',
};

function StageBadge({ stage, label }: { stage: string; label?: string }) {
  const cls = listStageBadge[stage] ?? 'bg-muted text-muted-foreground border-border';
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${cls}`}>{label ?? stage}</span>;
}

function StatCard({ icon: Icon, label, value, sub, color = 'text-foreground' }: {
  icon: React.ElementType; label: string; value: React.ReactNode; sub?: string; color?: string;
}) {
  return (
    <div className="rounded-xl border bg-card p-4 flex items-start gap-3">
      <div className="rounded-lg bg-muted p-2 shrink-0">
        <Icon className="h-4 w-4 text-muted-foreground" />
      </div>
      <div>
        <p className="text-xs text-muted-foreground">{label}</p>
        <div className={`mt-0.5 text-xl font-bold leading-none ${color}`}>{value}</div>
        {sub && <p className="text-xs text-muted-foreground mt-1">{sub}</p>}
      </div>
    </div>
  );
}

// ─── Opportunity dialog (new / edit) ─────────────────────────────────────────
// Works on the company in context: the open one, or (a group open whole) the
// record's own company, via InCompany / CreateInGroup.

function OpportunityDialog({ open, onOpenChange, editing, contacts, serviceTypeOptions, companyId, onSaved, onRemove, onCancelOpp }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: Opportunity | null;
  contacts: Contact[];
  serviceTypeOptions: string[];
  /** Set when a group is open whole: the company the new record goes to. */
  companyId?: string;
  onSaved: () => void | Promise<void>;
  onRemove: (item: Opportunity) => void;
  onCancelOpp: (item: Opportunity) => void;
}) {
  const { selectedCompany } = useCompany();
  // Quotations live in Sales; only people who can read Sales see them here.
  const canSeeQuotations = usePermissions().can('sales.view');
  const { toast } = useToast();
  const { t, language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const [oppForm, setOppForm] = React.useState<OpportunityForm>(emptyOpportunityForm());
  const [submitting, setSubmitting] = React.useState(false);

  // Each opening starts from the record being edited, or blank for a new one.
  React.useEffect(() => {
    if (!open) return;
    setOppForm(editing ? {
      contactId: editing.contactId,
      title: editing.title,
      serviceType: editing.serviceType,
      expectedRevenue: String(editing.expectedRevenue || ''),
      probability: String(editing.probability || 0),
      expectedCloseDate: inputDate(editing.expectedCloseDate),
      notes: editing.notes || '',
    } : emptyOpportunityForm());
  }, [open, editing]);

  const saveOpp = async () => {
    if (!selectedCompany || !oppForm.contactId || !oppForm.title.trim() || !oppForm.serviceType.trim()) return;
    setSubmitting(true);
    try {
      const payload = {
        contactId: oppForm.contactId,
        title: oppForm.title.trim(),
        serviceType: oppForm.serviceType.trim(),
        expectedRevenue: Number(oppForm.expectedRevenue || 0),
        probability: Number(oppForm.probability || 0),
        expectedCloseDate: oppForm.expectedCloseDate ? new Date(oppForm.expectedCloseDate) : undefined,
        notes: oppForm.notes.trim() || undefined,
      };
      if (editing) {
        // On edit an emptied field is sent as null so the server clears it.
        await updateOpportunity(editing.id, {
          ...payload,
          expectedCloseDate: payload.expectedCloseDate ?? (null as any),
          notes: payload.notes ?? (null as any),
        });
        toast({ title: t('pipelinePage.toastOpportunityUpdated') });
      } else {
        await createOpportunity(selectedCompany.id, payload);
        toast({ title: t('pipelinePage.toastOpportunityCreated') });
      }
      onOpenChange(false);
      setOppForm(emptyOpportunityForm());
      await onSaved();
    } catch (error: any) {
      toast({ variant: 'destructive', title: t('pipelinePage.toastSaveFailed'), description: error?.message });
    } finally { setSubmitting(false); }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => {
      if (!v) setOppForm(emptyOpportunityForm());
      onOpenChange(v);
    }}>
      <DialogContent className={editing ? 'max-h-[90vh] max-w-2xl overflow-y-auto' : 'max-w-lg'}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Target className="h-5 w-5 text-primary" />
            {editing ? t('pipelinePage.editOpportunity') : t('pipelinePage.newOpportunity')}
          </DialogTitle>
          <ForCompanyLine companyId={companyId} />
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label>{t('pipelinePage.fieldContact')} <span className="text-destructive">*</span></Label>
            <Combobox
              options={contacts.map((c) => ({ value: c.id, label: c.name }))}
              value={oppForm.contactId}
              onValueChange={(v) => setOppForm((p) => ({ ...p, contactId: v }))}
              placeholder={t('pipelinePage.fieldSelectContact')}
              searchPlaceholder={t('pipelinePage.fieldSelectContact')}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t('pipelinePage.fieldTitle')} <span className="text-destructive">*</span></Label>
            <Input placeholder={t('pipelinePage.fieldTitlePh')} value={oppForm.title} onChange={(e) => setOppForm((p) => ({ ...p, title: e.target.value }))} />
          </div>
          <div className="space-y-1.5">
            <Label>{t('pipelinePage.fieldServiceType')} <span className="text-destructive">*</span></Label>
            <CreatableCombobox
              options={serviceTypeOptions}
              value={oppForm.serviceType}
              onValueChange={(v) => setOppForm((p) => ({ ...p, serviceType: v }))}
              placeholder={t('pipelinePage.fieldServiceTypePh')}
              searchPlaceholder={t('pipelinePage.fieldServiceTypePh')}
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5 col-span-2">
              <Label>{t('pipelinePage.fieldExpectedRevenue')}</Label>
              <Input type="number" placeholder="0.00" value={oppForm.expectedRevenue} onChange={(e) => setOppForm((p) => ({ ...p, expectedRevenue: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>{t('pipelinePage.fieldProbability')}</Label>
              <Input type="number" min="0" max="100" placeholder="50" value={oppForm.probability} onChange={(e) => setOppForm((p) => ({ ...p, probability: e.target.value }))} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>{t('pipelinePage.fieldExpectedCloseDate')}</Label>
            <Input type="date" value={oppForm.expectedCloseDate} onChange={(e) => setOppForm((p) => ({ ...p, expectedCloseDate: e.target.value }))} />
          </div>
          <div className="space-y-1.5">
            <Label>{t('pipelinePage.fieldNotes')}</Label>
            <Textarea placeholder={t('pipelinePage.fieldNotesPh')} rows={2} value={oppForm.notes} onChange={(e) => setOppForm((p) => ({ ...p, notes: e.target.value }))} />
          </div>
          {editing && selectedCompany && (
            <div className="pt-2 border-t">
              <ContributorsPanel
                companyId={selectedCompany.id}
                sourceType="opportunity"
                sourceId={editing.id}
                compact
              />
            </div>
          )}
          {editing && canSeeQuotations && (
            <section className="space-y-2 border-t pt-3" aria-labelledby="opp-quotations">
              <h3 id="opp-quotations" className="text-sm font-semibold">{t('quotes.forOpportunity')}</h3>
              <QuotationsPanel opportunityId={editing.id} compact />
            </section>
          )}
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          {editing ? (
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => onRemove(editing)}>
                <Trash2 className="me-1.5 h-3.5 w-3.5" /> {tr('Delete', 'حذف')}
              </Button>
              {!['Won', 'Lost', 'Cancelled'].includes(editing.stage) && (
                <Button type="button" variant="ghost" className="text-muted-foreground" onClick={() => onCancelOpp(editing)}>
                  {tr('Cancel opportunity', 'إلغاء الفرصة')}
                </Button>
              )}
            </div>
          ) : <span />}
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button onClick={saveOpp} disabled={submitting || !oppForm.contactId || !oppForm.title.trim() || !oppForm.serviceType.trim()}>
            {submitting ? t('pipelinePage.saving') : editing ? t('pipelinePage.saveChanges') : t('pipelinePage.createOpportunity')}
          </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Quick entry (add lead/contact) dialog ───────────────────────────────────

function QuickLeadDialog({ open, onOpenChange, companyId, onSaved }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Set when a group is open whole: the company the contact goes to. */
  companyId?: string;
  onSaved: () => void | Promise<void>;
}) {
  const { selectedCompany } = useCompany();
  const { user } = useCurrentUser();
  const { toast } = useToast();
  const { t } = useI18n();
  const [quickForm, setQuickForm] = React.useState<QuickEntryForm>(emptyQuickEntryForm());
  const [leadContact, setLeadContact] = React.useState<ContactForm>(emptyContactForm());
  const [customFieldDefs, setCustomFieldDefs] = React.useState<CustomFieldDefinition[]>([]);
  const [createCustomValues, setCreateCustomValues] = React.useState<Record<string, unknown>>({});
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (!selectedCompany) { setCustomFieldDefs([]); return; }
    let cancelled = false;
    getCustomFieldDefinitions(selectedCompany.id, 'contact')
      .then((defs) => { if (!cancelled) setCustomFieldDefs(defs); })
      .catch(() => { if (!cancelled) setCustomFieldDefs([]); });
    return () => { cancelled = true; };
  }, [selectedCompany]);

  const resetQuickEntry = () => {
    setQuickForm(emptyQuickEntryForm());
    setLeadContact(emptyContactForm());
    setCreateCustomValues({});
  };

  const saveQuickEntry = async () => {
    if (!selectedCompany || !leadContact.name.trim()) return;
    setSubmitting(true);
    try {
      await createContact({
        companyId: selectedCompany.id,
        ...buildContactPayload(leadContact, { customFields: createCustomValues }),
        // The "type" selector is this page's role driver; CRM fields stay below.
        roles: [quickForm.type],
        leadStatus: quickForm.type === 'Client' ? 'Won' : quickForm.status,
        leadSource: quickForm.source,
        priority: quickForm.priority,
        ownerUserId: user?.id,
        ownerName: user?.name,
        nextFollowupDate: quickForm.nextFollowupDate ? new Date(quickForm.nextFollowupDate) : undefined,
        nextFollowupNote: leadContact.notes.trim() || undefined,
      });
      resetQuickEntry();
      onOpenChange(false);
      toast({ title: t('pipelinePage.toastLeadAdded') });
      await onSaved();
    } catch (error: any) {
      toast({ variant: 'destructive', title: t('pipelinePage.toastLeadFailed'), description: error?.message });
    } finally { setSubmitting(false); }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) resetQuickEntry(); onOpenChange(v); }}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Plus className="h-5 w-5 text-primary" /> {t('pipelinePage.quickEntryTitle')}
          </DialogTitle>
          <ForCompanyLine companyId={companyId} />
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>{t('pipelinePage.fieldType')}</Label>
              <Select value={quickForm.type} onValueChange={(v: ContactRoleType) => setQuickForm((p) => ({ ...p, type: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Lead">{t('pipelinePage.typeLead')}</SelectItem>
                  <SelectItem value="Client">{t('pipelinePage.typeClient')}</SelectItem>
                  <SelectItem value="Vendor">{t('pipelinePage.typeVendor')}</SelectItem>
                  <SelectItem value="Influencer">{t('pipelinePage.typeInfluencer')}</SelectItem>
                  <SelectItem value="Partner">{t('pipelinePage.typePartner')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{t('pipelinePage.fieldPriority')}</Label>
              <Select value={quickForm.priority} onValueChange={(v: QuickEntryForm['priority']) => setQuickForm((p) => ({ ...p, priority: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="High">{t('pipelinePage.priorityHigh')}</SelectItem>
                  <SelectItem value="Medium">{t('pipelinePage.priorityMedium')}</SelectItem>
                  <SelectItem value="Low">{t('pipelinePage.priorityLow')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <ContactFormFields form={leadContact} setForm={setLeadContact} hideRoles />
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>{t('pipelinePage.fieldLeadStatus')}</Label>
              <Select value={quickForm.status} onValueChange={(v: QuickEntryForm['status']) => setQuickForm((p) => ({ ...p, status: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{leadStatuses.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{t('pipelinePage.fieldLeadSource')}</Label>
              <Select value={quickForm.source} onValueChange={(v: QuickEntryForm['source']) => setQuickForm((p) => ({ ...p, source: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{leadSources.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>{t('pipelinePage.fieldNextFollowup')}</Label>
            <Input type="date" value={quickForm.nextFollowupDate} onChange={(e) => setQuickForm((p) => ({ ...p, nextFollowupDate: e.target.value }))} />
          </div>
          {customFieldDefs.length > 0 && (
            <div className="border-t pt-3">
              <CustomFieldsForm
                definitions={customFieldDefs}
                values={createCustomValues}
                onChange={setCreateCustomValues}
              />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button onClick={saveQuickEntry} disabled={submitting || !leadContact.name.trim()}>
            {submitting ? t('pipelinePage.adding') : t('pipelinePage.addLead')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── PipelinePage ─────────────────────────────────────────────────────────────
// A group open whole shows ONE page: every company's deals on one board (the
// stages are the same everywhere), each card naming its company, money in each
// company's own currency, and totals one figure per currency.

type Row<T> = T & { companyId: string };

export function PipelinePage() {
  const { selectedCompany } = useCompany();
  const { user } = useCurrentUser();
  const { toast } = useToast();
  const confirm = useConfirm();
  const { amount, amountIn } = useCompanyCurrency();
  const { t, language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const stageLabel = React.useCallback(
    (stage: string) => t(`pipelinePage.stage${stage.replace(/\s/g, '')}`, stage),
    [t],
  );
  const { inTree } = useCompanyScope();
  const across = useAcross();
  const moduleSkip = useModuleSkip();
  const { accessOf } = useCompanyAccess();
  const knownCurrencyOf = useKnownCurrencyOf();
  const currencyOf = (companyId: string) => knownCurrencyOf(companyId) ?? defaultCurrencyCode;
  // In a group each card is gated by its own company; one company open keeps the page as it was.
  const rowCan = (companyId: string, key: string) => !inTree || accessOf(companyId).can(key);

  const [loading, setLoading] = React.useState(true);
  const [dashboards, setDashboards] = React.useState<Array<Row<CrmDashboardSummary>>>([]);
  const [myDashboards, setMyDashboards] = React.useState<Array<Row<CrmDashboardSummary>>>([]);
  const [contacts, setContacts] = React.useState<Array<Row<Contact>>>([]);
  const [opportunities, setOpportunities] = React.useState<Array<Row<Opportunity>>>([]);
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);
  const [view, setView] = React.useState<'kanban' | 'list'>('kanban');
  const dashboard = inTree ? null : dashboards[0] ?? null;
  const myDashboard = inTree ? null : myDashboards[0] ?? null;

  const serviceTypesOf = React.useCallback(
    (companyId?: string) => Array.from(new Set(
      opportunities.filter((o) => !companyId || o.companyId === companyId).map((o) => o.serviceType).filter(Boolean),
    )) as string[],
    [opportunities],
  );
  const contactsOf = React.useCallback(
    (companyId?: string) => (companyId ? contacts.filter((c) => c.companyId === companyId) : contacts),
    [contacts],
  );

  // dialogs
  const [oppDialogOpen, setOppDialogOpen] = React.useState(false);
  const [quickDialogOpen, setQuickDialogOpen] = React.useState(false);
  const [editingOpportunity, setEditingOpportunity] = React.useState<Row<Opportunity> | null>(null);

  const tickets = React.useRef(latest());
  const load = React.useCallback(async () => {
    if (!selectedCompany) {
      setDashboards([]); setMyDashboards([]);
      setContacts([]); setOpportunities([]); setMissing([]);
      setLoading(false); return;
    }
    const ticket = tickets.current.next();
    setLoading(true);
    // A group leaves out, without asking, companies where CRM is switched off.
    const skip = inTree ? moduleSkip('crm') : undefined;
    const none = { rows: [] as Array<Row<CrmDashboardSummary>>, missing: [] as MissingCompany[] };
    try {
      const [dashData, myDashData, contactData, oppData] = await Promise.all([
        across.read(async (id) => [await getCrmDashboard(id)], skip),
        user ? across.read(async (id) => [await getCrmDashboard(id, 'me')], skip) : Promise.resolve(none),
        across.read((id) => getContacts(id), skip),
        across.read((id) => getOpportunities(id), skip),
      ]);
      if (!tickets.current.isCurrent(ticket)) return;
      setDashboards(dashData.rows);
      setMyDashboards(myDashData.rows);
      setContacts(contactData.rows);
      setOpportunities(oppData.rows);
      const seen = new Set<string>();
      setMissing([...oppData.missing, ...dashData.missing, ...contactData.missing].filter((m) => !seen.has(m.companyId) && seen.add(m.companyId)));
    } catch (error: any) {
      if (!tickets.current.isCurrent(ticket)) return;
      toast({ variant: 'destructive', title: t('crm.toastUnavailableTitle'), description: error?.message });
    } finally { if (tickets.current.isCurrent(ticket)) setLoading(false); }
  }, [selectedCompany, toast, user, inTree, moduleSkip, across.read]);

  React.useEffect(() => { load(); }, [load]);

  const contactName = React.useCallback(
    (id: string) => contacts.find((c) => c.id === id)?.name ?? id,
    [contacts],
  );

  const stageFlow: Opportunity['stage'][] = ['New', 'Qualified', 'Proposal', 'Negotiation', 'Won'];
  const nextStage = (stage: Opportunity['stage']): Opportunity['stage'] | null => {
    const i = stageFlow.indexOf(stage);
    return i >= 0 && i < stageFlow.length - 1 ? stageFlow[i + 1] : null;
  };
  const prevStage = (stage: Opportunity['stage']): Opportunity['stage'] | null => {
    const i = stageFlow.indexOf(stage);
    return i > 0 ? stageFlow[i - 1] : null;
  };
  // Moving a deal backwards out of a closed stage is a real reversal, so confirm.
  const moveStage = async (item: Opportunity, to: Opportunity['stage']) => {
    const reopening = item.stage === 'Won' || item.stage === 'Lost' || item.stage === 'Cancelled';
    if (reopening) {
      const ok = await confirm({
        title: t('pipelinePage.reopenTitle'),
        description: t('pipelinePage.reopenDesc')
          .replace('{title}', item.title)
          .replace('{stage}', stageLabel(to)),
        confirmText: t('pipelinePage.reopenConfirm'),
        cancelText: t('common.cancel'),
      });
      if (!ok) return;
    }
    await updateOpportunityStage(item.id, to);
    await load();
  };

  // Delete removes the deal for good (the server refuses while other records depend on it);
  // Cancel keeps it, moved out of the pipeline.
  const removeOpp = async (item: Opportunity) => {
    const ok = await confirm({
      title: tr('Delete this opportunity?', 'حذف هذه الفرصة؟'),
      description: tr(
        `"${item.title}" will be removed with its draft proposals and follow-ups. This can't be undone.`,
        `ستُحذف «${item.title}» مع مسودات العروض والمتابعات الخاصة بها. لا يمكن التراجع عن ذلك.`,
      ),
      confirmText: tr('Delete', 'حذف'),
      cancelText: t('common.cancel'),
      destructive: true,
    });
    if (!ok) return;
    try {
      await deleteOpportunity(item.id, { permanent: true });
      toast({ title: tr('Opportunity deleted', 'تم حذف الفرصة') });
      if (editingOpportunity?.id === item.id) {
        setOppDialogOpen(false);
        setEditingOpportunity(null);
      }
      await load();
    } catch (error: any) {
      const refusal = isApiError(error) && error.status === 409
        ? opportunityRefusal((error.details as { dependents?: unknown } | undefined)?.dependents, language === 'ar' ? 'ar' : 'en')
        : null;
      toast({ variant: 'destructive', title: tr("Couldn't delete the opportunity", 'تعذّر حذف الفرصة'), description: refusal ?? error?.message });
    }
  };

  const cancelOpp = async (item: Opportunity) => {
    const ok = await confirm({
      title: tr('Cancel this opportunity?', 'إلغاء هذه الفرصة؟'),
      description: tr(
        `"${item.title}" moves to Cancelled and leaves the pipeline. You can reopen it later.`,
        `تنتقل «${item.title}» إلى الملغاة وتخرج من مسار المبيعات. يمكنك إعادة فتحها لاحقاً.`,
      ),
      confirmText: tr('Cancel opportunity', 'إلغاء الفرصة'),
      cancelText: tr('Keep it', 'إبقاؤها'),
    });
    if (!ok) return;
    try {
      await deleteOpportunity(item.id);
      setOppDialogOpen(false);
      setEditingOpportunity(null);
      await load();
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr("Couldn't cancel the opportunity", 'تعذّر إلغاء الفرصة'), description: error?.message });
    }
  };

  const openNewOpp = () => {
    setEditingOpportunity(null);
    setOppDialogOpen(true);
  };

  const openEditOpp = (item: Row<Opportunity>) => {
    setEditingOpportunity(item);
    setOppDialogOpen(true);
  };

  if (!selectedCompany) return (
    <SectionPageShell title={t('pipelinePage.title')} description={t('pipelinePage.shortDescription')}>
      <SectionEmptyState title={t('pipelinePage.chooseCompanyTitle')} description={t('pipelinePage.chooseCompanyDesc')} />
    </SectionPageShell>
  );

  const openPipeline = opportunities.filter((o) => !['Won', 'Lost', 'Cancelled'].includes(o.stage));
  const wonRevenue = opportunities.filter((o) => o.stage === 'Won').reduce((s, o) => s + o.expectedRevenue, 0);
  const forecast = dashboard?.forecastValue ?? openPipeline.reduce((s, o) => s + (o.expectedRevenue * (o.probability / 100)), 0);
  // A group: every company's figures, counts added, money one figure per currency.
  const group = inTree ? mergeSummaries(dashboards, knownCurrencyOf) : null;
  const myGroup = inTree ? mergeSummaries(myDashboards, knownCurrencyOf) : null;
  const followups = group ? group.upcomingFollowups : (dashboard?.upcomingFollowups ?? []).map((f) => ({ ...f, companyId: selectedCompany.id }));
  const totalsView = (totals: CurrencyTotal[]) => (totals.length ? <CurrencyTotals totals={totals} /> : amount(0));
  const dealAmount = (o: Row<Opportunity>) => (inTree ? amountIn(o.expectedRevenue, currencyOf(o.companyId)) : amount(o.expectedRevenue));

  // The opportunity dialog: one company open as before; in a group, inside the record's company.
  const editDialog = (
    <OpportunityDialog
      open={oppDialogOpen}
      onOpenChange={(v) => { if (!v) setEditingOpportunity(null); setOppDialogOpen(v); }}
      editing={editingOpportunity}
      contacts={inTree ? contactsOf(editingOpportunity?.companyId) : contacts}
      serviceTypeOptions={serviceTypesOf(inTree ? editingOpportunity?.companyId : undefined)}
      onSaved={load}
      onRemove={removeOpp}
      onCancelOpp={cancelOpp}
    />
  );

  return (
    <SectionPageShell title={t('pipelinePage.title')} description={t('pipelinePage.description')}>

      <MissingCompanies missing={missing} />

      {/* ── Summary stats ─────────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={Target}
          label={t('pipelinePage.statOpenDeals')}
          value={loading ? <Skeleton className="h-6 w-8" /> : group ? group.counts.openOpportunities : dashboard?.openOpportunities ?? openPipeline.length}
          sub={t('pipelinePage.statActiveLeads').replace('{count}', String(group ? group.counts.openLeads : dashboard?.openLeads ?? '–'))}
          color="text-blue-600 dark:text-blue-400"
        />
        <StatCard
          icon={DollarSign}
          label={t('pipelinePage.statPipelineValue')}
          value={loading ? <Skeleton className="h-6 w-20" /> : group ? totalsView(group.money.openOpportunityValue) : amount(dashboard?.openOpportunityValue ?? openPipeline.reduce((s, o) => s + o.expectedRevenue, 0))}
          color="text-violet-600 dark:text-violet-400"
        />
        <StatCard
          icon={TrendingUp}
          label={t('pipelinePage.statForecast')}
          value={loading ? <Skeleton className="h-6 w-20" /> : group ? totalsView(group.money.forecastValue) : amount(forecast)}
          sub={t('pipelinePage.statForecastSub')}
          color="text-amber-600 dark:text-amber-400"
        />
        <StatCard
          icon={CheckCircle2}
          label={t('pipelinePage.statWonRevenue')}
          value={loading ? <Skeleton className="h-6 w-20" /> : group ? totalsView(group.money.wonRevenue) : amount(dashboard?.wonRevenue ?? wonRevenue)}
          sub={t('pipelinePage.statClosedDeals').replace('{count}', String(opportunities.filter((o) => o.stage === 'Won').length))}
          color="text-green-600 dark:text-green-400"
        />
      </div>

      {/* ── Personal home + follow-ups ──────────────────────────────────── */}
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="rounded-xl border bg-card p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-semibold">{t('pipelinePage.myWorkload')}</h2>
              <p className="text-xs text-muted-foreground mt-0.5">{t('pipelinePage.myWorkloadSub')}</p>
            </div>
            {myGroup ? (myDashboards.length > 0 && (
              <span className="text-xs rounded-full bg-primary/10 text-primary px-2.5 py-1 font-medium">
                {(myGroup.counts.openTasks !== 1 ? t('pipelinePage.openTasks') : t('pipelinePage.openTask')).replace('{count}', String(myGroup.counts.openTasks))}
              </span>
            )) : myDashboard?.openTasks !== undefined && (
              <span className="text-xs rounded-full bg-primary/10 text-primary px-2.5 py-1 font-medium">
                {(myDashboard.openTasks !== 1 ? t('pipelinePage.openTasks') : t('pipelinePage.openTask')).replace('{count}', String(myDashboard.openTasks))}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {[
              { label: t('pipelinePage.myContacts'), value: myGroup ? myGroup.counts.activeContacts : myDashboard?.activeContacts ?? 0 },
              { label: t('pipelinePage.wonDeals'), value: myGroup ? myGroup.counts.wonDeals : myDashboard?.wonDeals ?? 0 },
              { label: t('pipelinePage.followupsDue'), value: myGroup ? myGroup.counts.openFollowups : myDashboard?.openFollowups ?? 0 },
              { label: t('pipelinePage.myCommission'), value: loading ? '–' : myGroup ? totalsView(myGroup.money.commissionApproved) : amount(myDashboard?.commissionApproved ?? 0) },
            ].map(({ label, value }) => (
              <div key={label} className="min-w-0 rounded-lg bg-muted/40 p-3">
                <p className="text-xs text-muted-foreground">{label}</p>
                <div className="mt-1 text-lg font-bold">{loading ? <Skeleton className="h-5 w-8" /> : value}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border bg-card p-5">
          <h2 className="font-semibold mb-3">{t('pipelinePage.upcomingFollowups')}</h2>
          <div className="space-y-2">
            {loading && [...Array(3)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
            {!loading && followups.slice(0, 4).map((item) => (
              <div key={item.id} className="flex items-start gap-2 rounded-lg border p-2.5">
                <div className="rounded-full bg-primary/10 p-1.5 shrink-0 mt-0.5">
                  <User className="h-3 w-3 text-primary" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{item.contactName}</p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(item.nextFollowupDate).toLocaleDateString()}
                    {item.nextFollowupNote ? ` · ${item.nextFollowupNote}` : ''}
                  </p>
                  <CompanyLabel companyId={item.companyId} />
                </div>
              </div>
            ))}
            {!loading && !followups.length && (
              <p className="text-sm text-muted-foreground text-center py-4">{t('pipelinePage.noFollowups')}</p>
            )}
          </div>
        </div>
      </div>

      {/* ── Toolbar ─────────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-1 rounded-lg border bg-muted/40 p-1">
          <button
            onClick={() => setView('kanban')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all ${
              view === 'kanban' ? 'bg-background shadow text-foreground' : 'text-muted-foreground hover:text-foreground'
            }`}
            data-tutorial="opportunities-view-toggle"
          >
            <LayoutGrid className="h-3.5 w-3.5" /> {t('pipelinePage.viewKanban')}
          </button>
          <button
            onClick={() => setView('list')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all ${
              view === 'list' ? 'bg-background shadow text-foreground' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <List className="h-3.5 w-3.5" /> {t('pipelinePage.viewList')}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <CreateInGroup
            permission="contacts.create"
            label={t('pipelinePage.addLead')}
            outside={(
              <Button variant="outline" size="sm" onClick={() => setQuickDialogOpen(true)}>
                <Plus className="me-1.5 h-3.5 w-3.5" /> {t('pipelinePage.addLead')}
              </Button>
            )}
          >
            {({ open, onOpenChange, companyId }) => (
              <QuickLeadDialog open={open} onOpenChange={onOpenChange} companyId={companyId} onSaved={load} />
            )}
          </CreateInGroup>
          <CreateInGroup
            permission="crm.create"
            label={t('pipelinePage.newOpportunity')}
            outside={(
              <Button size="sm" onClick={openNewOpp} data-tutorial="pipeline-create-opp">
                <Plus className="me-1.5 h-3.5 w-3.5" /> {t('pipelinePage.newOpportunity')}
              </Button>
            )}
          >
            {({ open, onOpenChange, companyId }) => (
              <OpportunityDialog
                open={open}
                onOpenChange={onOpenChange}
                editing={null}
                companyId={companyId}
                contacts={contactsOf(companyId)}
                serviceTypeOptions={serviceTypesOf(companyId)}
                onSaved={load}
                onRemove={removeOpp}
                onCancelOpp={cancelOpp}
              />
            )}
          </CreateInGroup>
        </div>
      </div>

      {/* ── Kanban board ────────────────────────────────────────────────── */}
      {view === 'kanban' && (
        <div className="flex gap-3 overflow-x-auto pb-2" data-tutorial="opportunities-kanban">
          {(opportunityStages.filter((s) => !['Cancelled', 'Lost'].includes(s)) as Opportunity['stage'][]).map((stage) => {
            const items = opportunities.filter((o) => o.stage === stage);
            const stageValue = items.reduce((s, o) => s + o.expectedRevenue, 0);
            const cfg = stageConfig[stage] ?? { color: '', bg: '', border: '', topBorder: '' };

            return (
              <div key={stage} className={`rounded-xl border border-t-4 bg-card shrink-0 w-64 flex flex-col ${cfg.topBorder}`}>
                <div className="px-3 pt-3 pb-2 border-b">
                  <div className="flex items-center justify-between">
                    <span className={`text-sm font-semibold ${cfg.color}`}>{stageLabel(stage)}</span>
                    <span className={`text-xs rounded-full px-2 py-0.5 font-medium ${cfg.bg} ${cfg.color} border ${cfg.border}`}>
                      {items.length}
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5">
                    {inTree ? totalsView(revenueByCurrency(items, knownCurrencyOf)) : amount(stageValue)}
                  </div>
                </div>

                <div className="flex flex-col gap-2 p-2 flex-1 min-h-[120px]">
                  {loading && <Skeleton className="h-20 w-full" />}
                  {!loading && items.map((item) => {
                    const canEdit = rowCan(item.companyId, 'crm.edit');
                    const canDelete = rowCan(item.companyId, 'crm.delete');
                    const moveTo = canEdit ? nextStage(item.stage) : null;
                    const moveBack = canEdit ? prevStage(item.stage) : null;
                    const isOverdue = item.expectedCloseDate
                      && new Date(item.expectedCloseDate) < new Date()
                      && !['Won', 'Lost', 'Cancelled'].includes(item.stage);

                    return (
                      <div key={item.id}
                        className="rounded-lg border bg-background p-3 hover:shadow-md transition-all cursor-default group"
                      >
                        <div className="flex items-start justify-between gap-1">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold leading-snug [overflow-wrap:anywhere]">{item.title}</p>
                            <CompanyLabel companyId={item.companyId} />
                          </div>
                          <div className="flex shrink-0 items-center gap-0.5 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
                            {canEdit && (
                              <button
                                type="button"
                                className="rounded p-1 hover:bg-muted"
                                aria-label={tr(`Edit ${item.title}`, `تعديل ${item.title}`)}
                                onClick={() => openEditOpp(item)}
                              >
                                <Pencil className="h-3 w-3 text-muted-foreground" />
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                aria-label={tr(`Delete ${item.title}`, `حذف ${item.title}`)}
                                onClick={() => removeOpp(item)}
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">{contactName(item.contactId)}</p>
                        <p className="text-xs text-muted-foreground">{item.serviceType}</p>

                        <div className="mt-2.5 flex items-center justify-between gap-1">
                          <span className="text-sm font-bold text-green-700 dark:text-green-300">{dealAmount(item)}</span>
                          {item.probability > 0 && (
                            <span className="text-xs text-muted-foreground">{item.probability}%</span>
                          )}
                        </div>

                        {item.expectedCloseDate && (
                          <div className={`mt-1.5 flex items-center gap-1 text-xs ${isOverdue ? 'text-red-500 font-medium' : 'text-muted-foreground'}`}>
                            {isOverdue && <AlertCircle className="h-3 w-3 shrink-0" />}
                            <Calendar className="h-3 w-3 shrink-0" />
                            {new Date(item.expectedCloseDate).toLocaleDateString()}
                          </div>
                        )}

                        {(moveTo || moveBack) && (
                          <div className="mt-2 flex items-center gap-1">
                            {moveBack && (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-6 px-1.5 text-xs text-muted-foreground"
                                title={t('pipelinePage.moveBack').replace('{stage}', stageLabel(moveBack))}
                                onClick={() => moveStage(item, moveBack)}
                              >
                                <ChevronLeft className="h-3 w-3" />
                              </Button>
                            )}
                            {moveTo && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-6 flex-1 text-xs gap-1"
                                onClick={() => moveStage(item, moveTo)}
                              >
                                {t('pipelinePage.moveTo').replace('{stage}', stageLabel(moveTo))} <ChevronRight className="h-3 w-3" />
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {!loading && items.length === 0 && (
                    <div className="flex-1 rounded-lg border border-dashed flex items-center justify-center p-4">
                      <p className="text-xs text-muted-foreground text-center">{t('pipelinePage.dropHere')}</p>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── List view ───────────────────────────────────────────────────── */}
      {view === 'list' && (
        <div className="rounded-xl border overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow className="">
                <TableHead>{t('pipelinePage.colDeal')}</TableHead>
                <TableHead>{t('pipelinePage.colContact')}</TableHead>
                <TableHead>{t('pipelinePage.colStage')}</TableHead>
                <TableHead className="text-right">{t('pipelinePage.colRevenue')}</TableHead>
                <TableHead>{t('pipelinePage.colProbability')}</TableHead>
                <TableHead>{t('pipelinePage.colCloseDate')}</TableHead>
                <TableHead className="text-right">{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && [...Array(4)].map((_, i) => (
                <TableRow key={i}><TableCell colSpan={7}><Skeleton className="h-8 w-full" /></TableCell></TableRow>
              ))}
              {!loading && opportunities.map((item) => {
                const canEdit = rowCan(item.companyId, 'crm.edit');
                const canDelete = rowCan(item.companyId, 'crm.delete');
                const moveTo = canEdit ? nextStage(item.stage) : null;
                const moveBack = canEdit ? prevStage(item.stage) : null;
                const isOverdue = item.expectedCloseDate
                  && new Date(item.expectedCloseDate) < new Date()
                  && !['Won', 'Lost', 'Cancelled'].includes(item.stage);

                return (
                  <TableRow key={item.id} className={`hover:bg-muted/30 transition-colors ${isOverdue ? 'bg-red-50/30' : ''}`}>
                    <TableCell>
                      <div className="font-semibold text-sm">{item.title}</div>
                      <div className="text-xs text-muted-foreground">{item.serviceType}</div>
                      <CompanyLabel companyId={item.companyId} />
                    </TableCell>
                    <TableCell className="text-sm">{contactName(item.contactId)}</TableCell>
                    <TableCell><StageBadge stage={item.stage} label={stageLabel(item.stage)} /></TableCell>
                    <TableCell className="text-right font-semibold text-sm">{dealAmount(item)}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-16 rounded-full bg-muted overflow-hidden">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${item.probability}%` }}
                          />
                        </div>
                        <span className="text-xs text-muted-foreground">{item.probability}%</span>
                      </div>
                    </TableCell>
                    <TableCell className={`text-sm ${isOverdue ? 'text-red-500 font-medium' : 'text-muted-foreground'}`}>
                      {item.expectedCloseDate
                        ? <span className="flex items-center gap-1">
                            {isOverdue && <AlertCircle className="h-3.5 w-3.5 shrink-0" />}
                            {new Date(item.expectedCloseDate).toLocaleDateString()}
                          </span>
                        : '—'}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        {canEdit && (
                          <Button size="sm" variant="ghost" className="h-7 w-7 p-0" aria-label={tr(`Edit ${item.title}`, `تعديل ${item.title}`)} onClick={() => openEditOpp(item)}>
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        {moveBack && (
                          <Button size="sm" variant="ghost" className="h-7 px-1.5 text-xs text-muted-foreground gap-1"
                            title={t('pipelinePage.moveBack').replace('{stage}', stageLabel(moveBack))}
                            onClick={() => moveStage(item, moveBack)}>
                            <ChevronLeft className="h-3 w-3" /> {stageLabel(moveBack)}
                          </Button>
                        )}
                        {moveTo && (
                          <Button size="sm" variant="outline" className="h-7 text-xs gap-1"
                            onClick={() => moveStage(item, moveTo)}>
                            {stageLabel(moveTo)} <ChevronRight className="h-3 w-3" />
                          </Button>
                        )}
                        {item.stage !== 'Won' && canEdit && (
                          <Button size="sm" className="h-7 text-xs bg-green-600 hover:bg-green-700 text-white gap-1"
                            onClick={async () => { await updateOpportunityStage(item.id, 'Won'); await load(); }}>
                            <CheckCircle2 className="h-3 w-3" /> {t('pipelinePage.markWon')}
                          </Button>
                        )}
                        {canDelete && (
                          <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                            aria-label={tr(`Delete ${item.title}`, `حذف ${item.title}`)}
                            title={tr('Delete', 'حذف')}
                            onClick={() => removeOpp(item)}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
              {!loading && opportunities.length === 0 && (
                <TableRow><TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                  {t('pipelinePage.emptyList')}
                </TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      )}

      {/* ── New / Edit Opportunity dialog ────────────────────────────────── */}
      {inTree
        ? editingOpportunity && <InCompany key={editingOpportunity.companyId} companyId={editingOpportunity.companyId}>{editDialog}</InCompany>
        : editDialog}

      {/* ── Quick Entry (add lead/contact) dialog: one company open; a group uses CreateInGroup above ── */}
      {!inTree && <QuickLeadDialog open={quickDialogOpen} onOpenChange={setQuickDialogOpen} onSaved={load} />}
    </SectionPageShell>
  );
}

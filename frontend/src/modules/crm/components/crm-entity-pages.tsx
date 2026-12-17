'use client';

import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogDescription,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Combobox } from '@/components/ui/combobox';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useCompany } from '@/context/company-context';
import { usePermissions } from '@/context/permissions-context';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { useCompanyCurrency } from '@/lib/currency';
import { SectionEmptyState } from '@/modules/operations/components/section-empty-state';
import { SectionPageShell } from '@/modules/operations/components/section-page-shell';
import { CampaignPortalTab } from '@/modules/portal-access/components/campaign-portal-tab';
import { InfluencerAvatar, useInfluencerPhotos } from '@/modules/influencers/components/influencer-avatar';
import { Checkbox } from '@/components/ui/checkbox';
import { CampaignScheduleTab } from './campaign-schedule-tab';
import { CampaignAgreementsTab } from './campaign-agreements-tab';
import { GamesLink } from '@/modules/games/components/games-link';
import { useCanManagePortal } from '@/modules/portal-access/lib/use-can-manage-portal';
import { getContacts, type Contact, type ContactRoleType } from '@/services/contactService';
import {
  createCampaign,
  createCampaignAssignment,
  createCampaignDeliverable,
  createCampaignExpense,
  createProposal,
  createVendorRequest,
  deleteCampaign,
  deleteCampaignAssignment,
  deleteCampaignDeliverable,
  deleteCampaignExpense,
  deleteProposal,
  deleteVendorRequest,
  getCampaignAssignments,
  getCampaignDeliverables,
  getCampaignExpenses,
  getCampaigns,
  getCommissions,
  getOpportunities,
  getProposals,
  getVendorRequests,
  generateCampaignInvoice,
  generateCampaignVendorBills,
  syncCampaignInvoice,
  setCampaignInvoiceLock,
  updateCampaign,
  setCampaignOutcome,
  updateCampaignAssignment,
  updateCampaignDeliverable,
  updateCampaignExpense,
  updateCommissionStatus,
  updateProposalStatus,
  updateProposal,
  updateVendorRequestStatus,
  getCampaignHealth,
  type CampaignAssignment,
  type CampaignDeliverable,
  type CampaignDeliverableStatus,
  campaignDeliverableStatuses,
  type CampaignHealth,
  type CampaignIssue,
  type CampaignExpense,
  type CrmCampaign,
  type CrmProposal,
  type Opportunity,
  type VendorRequest,
  type Commission,
} from '@/services/crmService';
import { deliverableNet } from '../lib/campaign-money';
import { firstReason } from '../lib/followups-merge';
import { formatCurrency } from '@/lib/currency';
import type { MissingCompany } from '@/lib/fan-out';
import { sumByCurrency } from '@/lib/money-by-currency';
import { useAcross } from '@/modules/groups/hooks/use-across';
import { useModuleSkip } from '@/modules/groups/hooks/use-module-skip';
import { useCompanyAccess } from '@/modules/groups/hooks/use-company-access';
import { useCurrencyOf } from '@/modules/groups/hooks/use-currency-of';
import { CompanyLabel } from '@/modules/groups/components/company-cell';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import { CreateInGroup, ForCompanyLine } from '@/modules/groups/components/create-in-group';
import { InCompany } from '@/modules/groups/components/in-company';
import { CurrencyTotals } from '@/modules/groups/components/currency-totals';
import {
  CheckCircle2,
  Plus,
  Trash2,
  FileText,
  Megaphone,
  Receipt,
  UserRoundSearch,
  BadgeDollarSign,
  Send,
  XCircle,
  ChevronLeft,
  Calendar,
  DollarSign,
  Users,
  ClipboardList,
  TrendingUp,
  Clock,
  AlertCircle,
  Pencil,
  Undo2,
  RefreshCw,
  Lock,
  LockOpen,
  Search,
  X,
} from 'lucide-react';

// ─── helpers ─────────────────────────────────────────────────────────────────

const proposalStatusColor: Record<string, string> = {
  Draft: 'bg-muted text-foreground/80 border-border',
  Sent: 'bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-500/30',
  Accepted: 'bg-green-50 dark:bg-green-500/10 text-green-700 dark:text-green-300 border-green-200 dark:border-green-500/30',
  Declined: 'bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-300 border-red-200 dark:border-red-500/30',
  Expired: 'bg-orange-50 dark:bg-orange-500/10 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-500/30',
};

/** Default campaign order: running work, then offers waiting for the client, then finished. */
const CAMPAIGN_ORDER: Record<string, number> = {
  Active: 0, 'On Hold': 1, Planned: 2, Proposal: 3, Completed: 4, Lost: 5, Cancelled: 6, Archived: 7,
};

const campaignStatusColor: Record<string, string> = {
  Proposal: 'bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-500/30',
  Lost: 'bg-stone-100 dark:bg-stone-500/10 text-stone-600 dark:text-stone-300 border-stone-300 dark:border-stone-500/30 line-through decoration-stone-400/60',
  Planned: 'bg-purple-50 dark:bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-500/30',
  Active: 'bg-green-50 dark:bg-green-500/10 text-green-700 dark:text-green-300 border-green-200 dark:border-green-500/30',
  'On Hold': 'bg-yellow-50 dark:bg-yellow-500/10 text-yellow-700 dark:text-yellow-300 border-yellow-200 dark:border-yellow-500/30',
  Completed: 'bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-500/30',
  Cancelled: 'bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-300 border-red-200 dark:border-red-500/30',
  Archived: 'bg-muted text-muted-foreground border-border',
};

const vendorStatusColor: Record<string, string> = {
  New: 'bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-500/30',
  'Under Review': 'bg-yellow-50 dark:bg-yellow-500/10 text-yellow-700 dark:text-yellow-300 border-yellow-200 dark:border-yellow-500/30',
  Approved: 'bg-green-50 dark:bg-green-500/10 text-green-700 dark:text-green-300 border-green-200 dark:border-green-500/30',
  Rejected: 'bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-300 border-red-200 dark:border-red-500/30',
  Converted: 'bg-purple-50 dark:bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-500/30',
  Archived: 'bg-muted text-muted-foreground border-border',
};

const commissionStatusColor: Record<string, string> = {
  Draft: 'bg-muted text-foreground/80 border-border',
  Approved: 'bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-500/30',
  Paid: 'bg-green-50 dark:bg-green-500/10 text-green-700 dark:text-green-300 border-green-200 dark:border-green-500/30',
};

function ColorBadge({ status, map, label }: { status: string; map: Record<string, string>; label?: string }) {
  const cls = map[status] ?? 'bg-muted text-foreground/80 border-border';
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${cls}`}>{label ?? status}</span>;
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
        <div className={`mt-0.5 text-xl font-bold ${color}`}>{value}</div>
        {sub && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
      </div>
    </div>
  );
}

// ─── shared data hook ─────────────────────────────────────────────────────────

function useCrmBaseData() {
  const { selectedCompany } = useCompany();
  const { toast } = useToast();
  const { t } = useI18n();
  const [loading, setLoading] = React.useState(false);
  const [contacts, setContacts] = React.useState<Contact[]>([]);
  const [opportunities, setOpportunities] = React.useState<Opportunity[]>([]);

  const loadBase = React.useCallback(async () => {
    if (!selectedCompany) { setContacts([]); setOpportunities([]); setLoading(false); return; }
    setLoading(true);
    try {
      const [contactData, opportunityData] = await Promise.allSettled([
        getContacts(selectedCompany.id),
        getOpportunities(selectedCompany.id),
      ]);
      if (contactData.status === 'fulfilled') setContacts(contactData.value);
      if (opportunityData.status === 'fulfilled') setOpportunities(opportunityData.value);
    } catch (error: any) {
      toast({ variant: 'destructive', title: t('crm.toastUnavailableTitle'), description: error?.message });
    } finally {
      setLoading(false);
    }
  }, [selectedCompany]); // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(() => { loadBase(); }, [loadBase]);

  const contactName = React.useCallback(
    (id?: string) => id ? (contacts.find((c) => c.id === id)?.name ?? id) : '-',
    [contacts],
  );

  return { selectedCompany, loading, contacts, opportunities, contactName, loadBase };
}

// Social platforms used by campaign deliverables and vendor/influencer requests.
const CAMPAIGN_PLATFORMS = ['Instagram', 'TikTok', 'YouTube', 'LinkedIn', 'Snapchat', 'Twitter/X', 'Facebook', 'Other'] as const;

/** Badge tones for campaign records: one tinted background, a darker text of the same hue. */
const tone = {
  slate: 'bg-muted/50 text-foreground/80 border-border',
  blue: 'bg-blue-50 dark:bg-blue-500/10 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-500/30',
  amber: 'bg-amber-50 dark:bg-amber-500/10 text-amber-900 dark:text-amber-300 border-amber-200 dark:border-amber-500/30',
  emerald: 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30',
  green: 'bg-green-50 dark:bg-green-500/10 text-green-800 dark:text-green-300 border-green-200 dark:border-green-500/30',
  red: 'bg-red-50 dark:bg-red-500/10 text-red-800 dark:text-red-300 border-red-200 dark:border-red-500/30',
} as const;
const deliverableStatusColor: Record<string, string> = {
  Planned: tone.slate, 'In Progress': tone.blue, Submitted: tone.amber, Approved: tone.emerald, Published: tone.green, Cancelled: tone.red,
};
const assignmentStatusColor: Record<string, string> = {
  Planned: tone.slate, Contacted: tone.amber, Confirmed: tone.green, Completed: tone.blue, Cancelled: tone.red,
};
const campaignExpenseStatusColor: Record<string, string> = {
  Draft: tone.slate, Submitted: tone.amber, Approved: tone.green, Rejected: tone.red, Paid: tone.blue,
};

// ─── Proposals Page ──────────────────────────────────────────────────────────

export function ProposalsPage() {
  const { selectedCompany, loading, opportunities, contactName } = useCrmBaseData();
  const { amount } = useCompanyCurrency();
  const { toast } = useToast();
  const { t, language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const confirm = useConfirm();
  const proposalStatusLabel = (s: string) => t(`proposalsPage.status${s}`, s);
  const [proposals, setProposals] = React.useState<CrmProposal[]>([]);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  type LineForm = { description: string; quantity: string; unitPrice: string };
  const emptyLine = (): LineForm => ({ description: '', quantity: '1', unitPrice: '' });
  const [form, setForm] = React.useState({ opportunityId: '', title: '', validUntil: '', notes: '' });
  const [lines, setLines] = React.useState<LineForm[]>([emptyLine()]);
  /** The draft being edited; null while creating. Only drafts change: sent ones are with the client. */
  const [editing, setEditing] = React.useState<CrmProposal | null>(null);
  const setLine = (i: number, patch: Partial<LineForm>) => setLines((p) => p.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const cleanLines = lines
    .filter((l) => l.description.trim())
    .map((l) => ({ description: l.description.trim(), quantity: Number(l.quantity || 1), unitPrice: Number(l.unitPrice || 0), lineTotal: Number(l.quantity || 1) * Number(l.unitPrice || 0) }));
  const linesTotal = cleanLines.reduce((sum, l) => sum + l.lineTotal, 0);

  const load = React.useCallback(async () => {
    if (!selectedCompany) return setProposals([]);
    try { setProposals(await getProposals(selectedCompany.id)); }
    catch (error: any) { toast({ variant: 'destructive', title: t('proposalsPage.toastLoadFailed'), description: error?.message }); }
  }, [selectedCompany, toast, t]);

  React.useEffect(() => { load(); }, [load]);

  const resetForm = () => { setForm({ opportunityId: '', title: '', validUntil: '', notes: '' }); setLines([emptyLine()]); setEditing(null); };

  const openEdit = (p: CrmProposal) => {
    setEditing(p);
    setForm({
      opportunityId: p.opportunityId, title: p.title,
      validUntil: p.validUntil ? new Date(p.validUntil).toISOString().slice(0, 10) : '', notes: p.notes ?? '',
    });
    setLines(p.items.length ? p.items.map((i) => ({ description: i.description, quantity: String(i.quantity), unitPrice: String(i.unitPrice) })) : [emptyLine()]);
    setDialogOpen(true);
  };

  /** Runs a row action, reloading on success and saying what went wrong otherwise. */
  const act = async (fn: () => Promise<unknown>, failed: string) => {
    try { await fn(); await load(); }
    catch (error: any) { toast({ variant: 'destructive', title: failed, description: error?.message }); }
  };

  const submit = async () => {
    if (!selectedCompany || !form.opportunityId || !form.title.trim() || cleanLines.length === 0) return;
    setSubmitting(true);
    try {
      const data = {
        title: form.title.trim(),
        validUntil: form.validUntil ? new Date(form.validUntil) : undefined,
        items: cleanLines,
        notes: form.notes.trim() || undefined,
      };
      if (editing) await updateProposal(editing.id, { ...data, validUntil: data.validUntil ?? null, notes: form.notes.trim() });
      else await createProposal(selectedCompany.id, { opportunityId: form.opportunityId, ...data });
      resetForm();
      setDialogOpen(false);
      await load();
      toast({ title: editing ? tr('Proposal updated', 'تم تحديث العرض') : t('proposalsPage.toastCreated') });
    } catch (error: any) {
      toast({ variant: 'destructive', title: editing ? tr('Could not update the proposal', 'تعذر تحديث العرض') : t('proposalsPage.toastCreateFailed'), description: error?.message });
    } finally { setSubmitting(false); }
  };

  if (!selectedCompany) return (
    <SectionPageShell title={t('proposalsPage.title')} description={t('proposalsPage.shortDescription')}>
      <SectionEmptyState title={t('crm.chooseCompany')} description={t('proposalsPage.chooseCompanyDesc')} />
    </SectionPageShell>
  );

  const total = proposals.reduce((s, p) => s + (p.totalAmount ?? 0), 0);
  const byStatus = (s: string) => proposals.filter((p) => p.status === s).length;

  return (
    <SectionPageShell
      title={t('proposalsPage.title')}
      description={t('proposalsPage.description')}
    >
      {/* Stats strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={FileText} label={t('proposalsPage.statTotal')} value={proposals.length} />
        <StatCard icon={Clock} label={t('proposalsPage.statDrafts')} value={byStatus('Draft')} color="text-muted-foreground" />
        <StatCard icon={Send} label={t('proposalsPage.statSent')} value={byStatus('Sent')} color="text-blue-600 dark:text-blue-400" />
        <StatCard icon={TrendingUp} label={t('proposalsPage.statTotalValue')} value={amount(total)} color="text-green-600 dark:text-green-400" />
      </div>

      {/* Toolbar */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{(proposals.length !== 1 ? t('proposalsPage.countPlural') : t('proposalsPage.countSingular')).replace('{count}', String(proposals.length))}</p>
        <Button onClick={() => { resetForm(); setDialogOpen(true); }} data-tutorial="proposals-create">
          <Plus className="me-2 h-4 w-4" /> {t('proposalsPage.newProposal')}
        </Button>
      </div>

      {/* Table */}
      <div className="rounded-xl border overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="">
              <TableHead>{t('proposalsPage.colProposal')}</TableHead>
              <TableHead>{t('proposalsPage.colClient')}</TableHead>
              <TableHead>{t('proposalsPage.colValidUntil')}</TableHead>
              <TableHead>{t('proposalsPage.colTotal')}</TableHead>
              <TableHead>{t('common.status')}</TableHead>
              <TableHead className="text-right">{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && [...Array(3)].map((_, i) => (
              <TableRow key={i}><TableCell colSpan={6}><Skeleton className="h-8 w-full" /></TableCell></TableRow>
            ))}
            {!loading && proposals.map((item) => (
              <TableRow key={item.id} className="hover:bg-muted/30 transition-colors">
                <TableCell>
                  <div className="font-semibold text-sm">{item.proposalNumber}</div>
                  <div className="text-xs text-muted-foreground">{item.title}</div>
                </TableCell>
                <TableCell className="text-sm">{contactName(item.contactId)}</TableCell>
                <TableCell className="text-sm">
                  {item.validUntil ? (
                    <span className="flex items-center gap-1 text-muted-foreground">
                      <Calendar className="h-3.5 w-3.5" />
                      {new Date(item.validUntil).toLocaleDateString()}
                    </span>
                  ) : '-'}
                </TableCell>
                <TableCell className="font-medium text-sm">{amount(item.totalAmount)}</TableCell>
                <TableCell><ColorBadge status={item.status} map={proposalStatusColor} label={proposalStatusLabel(item.status)} /></TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1">
                    {item.status === 'Draft' && (
                      <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                        aria-label={tr('Edit draft', 'تعديل المسودة')} title={tr('Edit draft', 'تعديل المسودة')} onClick={() => openEdit(item)}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    {item.status === 'Draft' && (
                      <Button size="sm" variant="outline" className="h-7 gap-1 text-xs"
                        onClick={() => act(() => updateProposalStatus(item.id, 'Sent'), tr('Could not send', 'تعذر الإرسال'))}>
                        <Send className="h-3 w-3" /> {t('proposalsPage.actionSend')}
                      </Button>
                    )}
                    {item.status === 'Sent' && (
                      <Button size="sm" className="h-7 gap-1 text-xs bg-green-600 hover:bg-green-700 text-white"
                        onClick={() => act(() => updateProposalStatus(item.id, 'Accepted'), tr('Could not accept', 'تعذر القبول'))}>
                        <CheckCircle2 className="h-3 w-3" /> {t('proposalsPage.actionAccept')}
                      </Button>
                    )}
                    {item.status === 'Sent' && (
                      <Button size="sm" variant="outline" className="h-7 gap-1 text-xs text-red-600 dark:text-red-400 border-red-200 dark:border-red-500/30 hover:bg-red-50 dark:hover:bg-red-500/10"
                        onClick={() => act(() => updateProposalStatus(item.id, 'Declined'), tr('Could not decline', 'تعذر الرفض'))}>
                        <XCircle className="h-3 w-3" /> {t('proposalsPage.actionDecline')}
                      </Button>
                    )}
                    {item.status !== 'Expired' && (
                      <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                        aria-label={tr('Delete', 'حذف')}
                        onClick={async () => {
                          if (!(await confirm({
                            title: tr(`Delete ${item.proposalNumber}?`, `حذف ${item.proposalNumber}؟`),
                            description: tr('This cannot be undone.', 'لا يمكن التراجع عن هذا.'),
                            confirmText: tr('Delete', 'حذف'), cancelText: tr('Cancel', 'إلغاء'), destructive: true,
                          }))) return;
                          await act(() => deleteProposal(item.id), tr('Could not delete', 'تعذر الحذف'));
                        }}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {!loading && proposals.length === 0 && (
              <TableRow><TableCell colSpan={6} className="h-32 text-center text-muted-foreground">
                {t('proposalsPage.emptyState')}
              </TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {/* Create dialog */}
      <Dialog open={dialogOpen} onOpenChange={(v) => { if (!v) resetForm(); setDialogOpen(v); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-primary" /> {editing ? tr(`Edit ${editing.proposalNumber}`, `تعديل ${editing.proposalNumber}`) : t('proposalsPage.newProposal')}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>{t('proposalsPage.fieldOpportunity')} <span className="text-destructive">*</span></Label>
              <Select disabled={Boolean(editing)} value={form.opportunityId} onValueChange={(v) => setForm((p) => ({ ...p, opportunityId: v }))}>
                <SelectTrigger><SelectValue placeholder={t('proposalsPage.fieldSelectOpportunity')} /></SelectTrigger>
                <SelectContent>
                  {opportunities.filter((o) => o.id === form.opportunityId || !['Won', 'Lost', 'Cancelled'].includes(o.stage)).map((o) => (
                    <SelectItem key={o.id} value={o.id}>{o.title}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{t('proposalsPage.fieldTitle')} <span className="text-destructive">*</span></Label>
              <Input placeholder={t('proposalsPage.fieldTitlePh')} value={form.title} onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t('proposalsPage.fieldValidUntil')}</Label>
                <Input type="date" value={form.validUntil} onChange={(e) => setForm((p) => ({ ...p, validUntil: e.target.value }))} />
              </div>
            </div>
            <div className="rounded-lg border bg-muted/30 p-3 space-y-3">
              <p className="text-xs font-medium text-muted-foreground">{t('proposalsPage.lineItem')}</p>
              {lines.map((line, i) => (
                <div key={i} className="grid grid-cols-[minmax(0,1fr)_72px_96px_36px] items-end gap-2">
                  <div className="space-y-1.5">
                    {i === 0 && <Label>{t('proposalsPage.fieldDescription')} <span className="text-destructive">*</span></Label>}
                    <Input placeholder={t('proposalsPage.fieldDescriptionPh')} value={line.description} onChange={(e) => setLine(i, { description: e.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    {i === 0 && <Label>{t('proposalsPage.fieldQuantity')}</Label>}
                    <Input type="number" min="1" placeholder="1" value={line.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    {i === 0 && <Label>{t('proposalsPage.fieldUnitPrice')}</Label>}
                    <Input type="number" min="0" placeholder="0.00" value={line.unitPrice} onChange={(e) => setLine(i, { unitPrice: e.target.value })} />
                  </div>
                  <Button type="button" variant="ghost" size="icon" className="h-9 w-9" disabled={lines.length === 1}
                    aria-label={tr('Remove line', 'إزالة السطر')} onClick={() => setLines((p) => p.filter((_, j) => j !== i))}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <div className="flex items-center justify-between">
                <Button type="button" variant="outline" size="sm" onClick={() => setLines((p) => [...p, emptyLine()])}>
                  <Plus className="me-1.5 h-3.5 w-3.5" />{tr('Add line', 'إضافة سطر')}
                </Button>
                {linesTotal > 0 && <p className="text-sm font-medium tabular-nums">{t('proposalsPage.totalLabel')} {amount(linesTotal)}</p>}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>{t('proposalsPage.fieldNotes')}</Label>
              <Textarea placeholder={t('proposalsPage.fieldNotesPh')} value={form.notes} onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))} rows={2} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { resetForm(); setDialogOpen(false); }}>{t('common.cancel')}</Button>
            <Button onClick={submit} disabled={submitting || !form.opportunityId || !form.title.trim() || cleanLines.length === 0}>
              {submitting ? t('proposalsPage.creating') : editing ? tr('Save changes', 'حفظ التغييرات') : t('proposalsPage.createProposal')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SectionPageShell>
  );
}

// ─── Campaigns Page ───────────────────────────────────────────────────────────

/**
 * A campaign of a whole-group list, opened (or created) in its own company:
 * the workspace renders only its windows, inside that company.
 */
interface CampaignHost {
  /** The campaign whose window opens (a row of the group list). */
  campaign?: CrmCampaign;
  /** The new-campaign window, opened by CreateInGroup. */
  createOpen?: boolean;
  onCreateOpenChange?: (open: boolean) => void;
  /** The company the windows work in, named in the form. */
  forCompanyId?: string;
  onClose?: () => void;
  /** Something changed: the group list reloads. */
  onChanged: () => void;
}

/** The page frame, or nothing around the windows of a hosted workspace. */
function CampaignsShell({ hosted, children, ...shell }: React.ComponentProps<typeof SectionPageShell> & { hosted: boolean }) {
  return hosted ? <>{children}</> : <SectionPageShell {...shell}>{children}</SectionPageShell>;
}

export function CampaignsPage() {
  return <CampaignsWorkspace />;
}

function CampaignsWorkspace({ host }: { host?: CampaignHost }) {
  const { selectedCompany, contacts, opportunities, contactName: ownContactName } = useCrmBaseData();
  const hosted = Boolean(host);
  const hostRef = React.useRef(host);
  hostRef.current = host;
  const hostCreates = Boolean(host?.onCreateOpenChange);
  // A group shown whole: one list of every company's campaigns, each in its
  // own currency; opening or creating one works inside its company.
  const { inTree: groupWhole, read, ids: scopeIds, key: scopeKey } = useAcross();
  const inTree = groupWhole && !hosted;
  const skipOff = useModuleSkip();
  const access = useCompanyAccess();
  const currencyOf = useCurrencyOf();
  const ownCanInvoice = usePermissions().can('campaigns.invoice');
  /** Companies whose campaign money this person handles (a group shown whole). */
  const invoiceKey = inTree ? scopeIds.filter((id) => access.accessOf(id).can('campaigns.invoice')).join(',') : '';
  const canManageFinance = inTree ? invoiceKey !== '' : ownCanInvoice;
  const canManagePortal = useCanManagePortal();
  const { amount, money, amountIn } = useCompanyCurrency();
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);
  const [groupContacts, setGroupContacts] = React.useState<Record<string, string>>({});
  // Influencers show their photo and rate card in the pickers, and come first.
  const influencerPhotos = useInfluencerPhotos(selectedCompany?.id);
  const personOptions = React.useMemo(() => {
    const isInfluencer = (c: Contact) => Boolean(c.roles?.includes('Influencer') || c.influencerHandle || c.influencerAccounts?.length);
    return [...contacts]
      .sort((a, b) => Number(isInfluencer(b)) - Number(isInfluencer(a)))
      .map((c) => ({
        value: c.id,
        label: c.name,
        keywords: [c.influencerHandle, ...(c.influencerAccounts ?? []).map((a) => a.handle), c.phone].filter(Boolean).join(' '),
        icon: isInfluencer(c) ? <InfluencerAvatar contactId={c.id} name={c.name} photoAt={influencerPhotos?.[c.id] ?? null} size="xs" /> : undefined,
        hint: c.rateCardAmount != null ? money(c.rateCardAmount) : undefined,
      }));
  }, [contacts, influencerPhotos, money]);
  const rateOf = (contactId: string) => contacts.find((c) => c.id === contactId)?.rateCardAmount;
  const [openRow, setOpenRow] = React.useState<CrmCampaign | null>(null);
  const loadTicket = React.useRef(0);
  const contactName = React.useCallback(
    (id?: string) => (inTree ? (id ? groupContacts[id] ?? id : '-') : ownContactName(id)),
    [inTree, groupContacts, ownContactName],
  );
  /** A campaign's money: in its own company's currency when the group is shown whole. */
  const rowAmount = (value: number, companyId: string) => (inTree ? amountIn(value, currencyOf(companyId)) : amount(value));
  const rowMoneyText = (value: number, companyId: string) => (inTree ? formatCurrency(value, currencyOf(companyId)) : amount(value));
  const { toast } = useToast();
  const { t, language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const campaignStatusLabel = (s: string) => t(`campaignsPage.status${s.replace(/\s/g, '')}`, s);
  const [campaigns, setCampaigns] = React.useState<CrmCampaign[]>([]);
  const [selectedCampaign, setSelectedCampaign] = React.useState<CrmCampaign | null>(host?.campaign ?? null);
  const [deliverables, setDeliverables] = React.useState<CampaignDeliverable[]>([]);
  const [assignments, setAssignments] = React.useState<CampaignAssignment[]>([]);
  const [expenses, setExpenses] = React.useState<CampaignExpense[]>([]);
  const [ownDialogOpen, setOwnDialogOpen] = React.useState(false);
  // The new-campaign window of a group page is opened by CreateInGroup.
  const dialogOpen = hostCreates ? Boolean(host?.createOpen) : ownDialogOpen;
  const setDialogOpen = (open: boolean) => (hostCreates ? hostRef.current?.onCreateOpenChange?.(open) : setOwnDialogOpen(open));
  const [submitting, setSubmitting] = React.useState(false);
  const [campaignForm, setCampaignForm] = React.useState({
    name: '', contactId: '', opportunityId: '', startDate: '', endDate: '', budget: '', clientDiscount: '',
  });
  const [editingCampaignId, setEditingCampaignId] = React.useState<string | null>(null);
  const resetCampaignForm = () => {
    setCampaignForm({ name: '', contactId: '', opportunityId: '', startDate: '', endDate: '', budget: '', clientDiscount: '' });
    setEditingCampaignId(null);
  };
  const openEditCampaign = (c: CrmCampaign) => {
    setEditingCampaignId(c.id);
    setCampaignForm({
      name: c.name || '',
      contactId: c.contactId || '',
      opportunityId: c.opportunityId || '',
      startDate: c.startDate ? new Date(c.startDate).toISOString().slice(0, 10) : '',
      endDate: c.endDate ? new Date(c.endDate).toISOString().slice(0, 10) : '',
      budget: c.budget != null ? String(c.budget) : '',
      clientDiscount: c.clientDiscount ? String(c.clientDiscount) : '',
    });
    setDialogOpen(true);
  };
  const [deliverableForm, setDeliverableForm] = React.useState({ title: '', platform: '', dueDate: '', price: '', cost: '', vendorContactId: '', fulfillment: 'Internal' as 'Internal' | 'External', replacesName: '', status: 'Planned' as CampaignDeliverableStatus, discount: '', discountType: 'amount' as 'amount' | 'percent', noCost: false });
  const [addingDeliverable, setAddingDeliverable] = React.useState(false);
  const [deliverableDialogOpen, setDeliverableDialogOpen] = React.useState(false);
  /** The deliverable the dialog is editing; null = adding a new one. */
  const [editingDeliverable, setEditingDeliverable] = React.useState<CampaignDeliverable | null>(null);
  const [billingDeliverableId, setBillingDeliverableId] = React.useState<string | null>(null);
  const emptyDeliverableForm = { title: '', platform: '', dueDate: '', price: '', cost: '', vendorContactId: '', fulfillment: 'Internal' as 'Internal' | 'External', replacesName: '', status: 'Planned' as CampaignDeliverableStatus, discount: '', discountType: 'amount' as 'amount' | 'percent', noCost: false };
  const openAddDeliverable = () => {
    setEditingDeliverable(null);
    setDeliverableForm(emptyDeliverableForm);
    setDeliverableDialogOpen(true);
  };
  const openEditDeliverable = (item: CampaignDeliverable) => {
    setEditingDeliverable(item);
    setDeliverableForm({
      title: item.title || '',
      platform: item.platform || '',
      dueDate: item.dueDate ? new Date(item.dueDate).toISOString().slice(0, 10) : '',
      price: item.price != null ? String(item.price) : '',
      cost: item.cost != null ? String(item.cost) : '',
      vendorContactId: item.vendorContactId || '',
      fulfillment: item.fulfillment === 'External' ? 'External' : 'Internal',
      replacesName: item.replacesName || '',
      status: item.status,
      discount: item.discount ? String(item.discount) : '',
      discountType: item.discountType === 'percent' ? 'percent' : 'amount',
      noCost: Boolean(item.noCost),
    });
    setDeliverableDialogOpen(true);
  };
  const [assignmentDialogOpen, setAssignmentDialogOpen] = React.useState(false);
  const [expenseDialogOpen, setExpenseDialogOpen] = React.useState(false);
  const confirm = useConfirm();
  const [generatingInvoice, setGeneratingInvoice] = React.useState(false);
  const [generatingVendorBills, setGeneratingVendorBills] = React.useState(false);
  const [syncingInvoice, setSyncingInvoice] = React.useState(false);
  const [assignmentForm, setAssignmentForm] = React.useState({ contactId: '', role: 'Influencer' as ContactRoleType, agreedRate: '' });
  const [expenseForm, setExpenseForm] = React.useState({ description: '', amount: '', expenseDate: '', billable: false });

  const [campaignsLoading, setCampaignsLoading] = React.useState(false);
  const [campaignSearch, setCampaignSearch] = React.useState('');
  const [campaignStatusFilter, setCampaignStatusFilter] = React.useState<string>('all');
  const [campaignClientFilter, setCampaignClientFilter] = React.useState<string>('all');
  const [campaignYearFilter, setCampaignYearFilter] = React.useState<string>('all');
  const [campaignIssueFilter, setCampaignIssueFilter] = React.useState<string>('all');
  const [campaignHealth, setCampaignHealth] = React.useState<Record<string, CampaignHealth>>({});

  // Money + open issues per campaign; only for people who handle campaign money.
  const loadCampaignHealth = React.useCallback(async () => {
    // A hosted workspace shows one campaign's window: the list's health is the group page's.
    if (hosted) return;
    if (!selectedCompany || !canManageFinance) { setCampaignHealth({}); return; }
    try {
      if (inTree) {
        const allowed = new Set(invoiceKey.split(','));
        const { rows } = await read((id) => getCampaignHealth(id), firstReason(skipOff('campaigns'), (id) => (allowed.has(id) ? null : 'forbidden' as const)));
        setCampaignHealth(Object.fromEntries(rows.map((r) => [r.campaignId, r])));
        return;
      }
      const rows = await getCampaignHealth(selectedCompany.id);
      setCampaignHealth(Object.fromEntries(rows.map((r) => [r.campaignId, r])));
    } catch {
      setCampaignHealth({});
    }
  }, [hosted, selectedCompany, canManageFinance, inTree, invoiceKey, read, skipOff]);
  const loadCampaigns = React.useCallback(async () => {
    // Hosted: the list lives on the group page, which reloads it.
    if (hosted) { hostRef.current?.onChanged(); return; }
    if (!selectedCompany) { setCampaigns([]); return; }
    setCampaignsLoading(true);
    // Only the newest load lands: an answer for an earlier scope is dropped.
    const ticket = ++loadTicket.current;
    try {
      if (inTree) {
        const { rows, missing: refused } = await read((id) => getCampaigns(id), skipOff('campaigns'));
        if (ticket !== loadTicket.current) return;
        setCampaigns(rows);
        setMissing(refused);
      } else {
        const data = await getCampaigns(selectedCompany.id);
        if (ticket !== loadTicket.current) return;
        setCampaigns(data);
      }
      void loadCampaignHealth();
    } catch (error: any) {
      if (ticket !== loadTicket.current) return;
      toast({ variant: 'destructive', title: t('campaignsPage.toastLoadFailed'), description: error?.message });
    } finally {
      if (ticket === loadTicket.current) setCampaignsLoading(false);
    }
  }, [hosted, selectedCompany, toast, loadCampaignHealth, inTree, read, skipOff]);

  // Client names for a group's list: every company's contacts.
  React.useEffect(() => {
    if (!inTree) return;
    let active = true;
    void read((id) => getContacts(id), skipOff('campaigns')).then(({ rows }) => {
      if (active) setGroupContacts(Object.fromEntries(rows.map((c) => [c.id, c.name])));
    }).catch(() => { /* names fall back to ids */ });
    return () => { active = false; };
  }, [inTree, scopeKey, read, skipOff]);

  const loadExecution = React.useCallback(async (id: string) => {
    const [d, a, e] = await Promise.allSettled([
      getCampaignDeliverables(id),
      getCampaignAssignments(id),
      getCampaignExpenses(id),
    ]);
    if (d.status === 'fulfilled') setDeliverables(d.value);
    if (a.status === 'fulfilled') setAssignments(a.value);
    if (e.status === 'fulfilled') setExpenses(e.value);
  }, []);

  React.useEffect(() => { if (!hosted) loadCampaigns(); }, [hosted, loadCampaigns]);

  // Deep link from elsewhere in the system (e.g. an unbilled deliverable in
  // Finance) — open the campaign that was linked to instead of dropping the
  // user on an unselected list.
  const requestedCampaignId = React.useRef<string | null>(null);
  if (requestedCampaignId.current === null && typeof window !== 'undefined') {
    requestedCampaignId.current = new URLSearchParams(window.location.search).get('campaign') || '';
  }
  React.useEffect(() => {
    const wanted = requestedCampaignId.current;
    if (!wanted || selectedCampaign || openRow || hosted) return;
    const match = campaigns.find((c) => c.id === wanted);
    if (!match) return;
    // Open it once. Keeping the id would reopen the campaign every time the
    // user closes it, trapping them on it (only Back got out).
    requestedCampaignId.current = '';
    if (inTree) setOpenRow(match); else setSelectedCampaign(match);
    const url = new URL(window.location.href);
    url.searchParams.delete('campaign');
    window.history.replaceState(window.history.state, '', url.toString());
  }, [campaigns, selectedCampaign, openRow, hosted, inTree]);

  // A deliverable edit/bill changes the campaign's money and issues.
  React.useEffect(() => { if (deliverables.length) void loadCampaignHealth(); }, [deliverables, loadCampaignHealth]);

  React.useEffect(() => {
    if (selectedCampaign) loadExecution(selectedCampaign.id);
    else { setDeliverables([]); setAssignments([]); setExpenses([]); }
  }, [selectedCampaign, loadExecution]);

  const submitCampaign = async () => {
    if (!selectedCompany || !campaignForm.name.trim()) return;
    setSubmitting(true);
    const payload = {
      name: campaignForm.name.trim(),
      contactId: campaignForm.contactId || undefined,
      opportunityId: campaignForm.opportunityId || undefined,
      startDate: campaignForm.startDate ? new Date(campaignForm.startDate) : undefined,
      endDate: campaignForm.endDate ? new Date(campaignForm.endDate) : undefined,
      budget: campaignForm.budget ? Number(campaignForm.budget) : undefined,
      // Sent as 0 when emptied so an edit really removes it.
      clientDiscount: campaignForm.clientDiscount ? Number(campaignForm.clientDiscount) : 0,
    };
    try {
      if (editingCampaignId) {
        const updated = await updateCampaign(editingCampaignId, payload);
        setSelectedCampaign((prev) => (prev && prev.id === editingCampaignId ? updated : prev));
        toast({ title: t('campaignsPage.toastUpdated', 'Campaign updated') });
      } else {
        await createCampaign(selectedCompany.id, {
          ...payload,
          // A new campaign starts as an offer to the client; "Won" makes it planned.
          status: 'Proposal',
          visibility: 'Public',
        });
        toast({ title: t('campaignsPage.toastCreated') });
      }
      resetCampaignForm();
      setDialogOpen(false);
      await loadCampaigns();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: editingCampaignId
          ? t('campaignsPage.toastUpdateFailed', 'Could not update campaign')
          : t('campaignsPage.toastCreateFailed'),
        description: error?.message,
      });
    } finally { setSubmitting(false); }
  };

  const [lostTarget, setLostTarget] = React.useState<CrmCampaign | null>(null);
  const [lostReason, setLostReason] = React.useState('');
  const [deciding, setDeciding] = React.useState(false);
  const decideCampaign = async (campaign: CrmCampaign, outcome: 'won' | 'lost' | 'reopen', reason?: string) => {
    setDeciding(true);
    try {
      const updated = await setCampaignOutcome(campaign.id, outcome, reason);
      setSelectedCampaign((prev) => (prev && prev.id === updated.id ? updated : prev));
      toast({
        title: outcome === 'won'
          ? tr('Marked as won', 'تم تسجيلها مكتسبة')
          : outcome === 'lost' ? tr('Marked as not won', 'تم تسجيلها غير مكتسبة') : tr('Offer reopened', 'أعيد فتح العرض'),
      });
      setLostTarget(null);
      setLostReason('');
      await loadCampaigns();
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not save', 'تعذر الحفظ'), description: error?.message });
    } finally { setDeciding(false); }
  };

  const [lockingInvoice, setLockingInvoice] = React.useState(false);
  const toggleInvoiceLock = async () => {
    if (!selectedCompany || !selectedCampaign) return;
    const locked = !selectedCampaign.invoiceLocked;
    if (!locked && !(await confirm({
      title: tr('Unfix the client invoice?', 'إلغاء تثبيت فاتورة العميل؟'),
      description: tr(
        'Sync can then rewrite a draft invoice or suggest a credit note, and profit is counted from the deliverables again.',
        'بعدها تستطيع المزامنة إعادة كتابة الفاتورة المسودة أو اقتراح إشعار دائن، ويعود الربح محسوباً من المخرجات.',
      ),
      confirmText: tr('Unfix', 'إلغاء التثبيت'),
      cancelText: t('common.cancel'),
    }))) return;
    setLockingInvoice(true);
    try {
      const updated = await setCampaignInvoiceLock(selectedCompany.id, selectedCampaign.id, locked);
      setSelectedCampaign((prev) => (prev && prev.id === updated.id ? updated : prev));
      await Promise.all([loadCampaigns(), loadCampaignHealth()]);
      toast({
        title: locked ? tr('Client invoice fixed', 'تم تثبيت فاتورة العميل') : tr('Client invoice unfixed', 'أُلغي تثبيت فاتورة العميل'),
      });
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not change the invoice', 'تعذر تغيير الفاتورة'), description: error?.message });
    } finally {
      setLockingInvoice(false);
    }
  };

  const handleSyncInvoice = async () => {
    if (!selectedCompany || !selectedCampaign) return;
    setSyncingInvoice(true);
    try {
      let result = await syncCampaignInvoice(selectedCompany.id, selectedCampaign.id, false);
      if (result.status === 'needs_confirmation') {
        const ok = await confirm({
          title: t('campaignsPage.syncConfirmTitle', 'Invoice already issued'),
          description: result.message || '',
          confirmText: t('common.confirm', 'Confirm'),
          cancelText: t('common.cancel'),
        });
        if (!ok) return;
        result = await syncCampaignInvoice(selectedCompany.id, selectedCampaign.id, true);
      }
      const descByStatus: Record<string, string> = {
        resynced: t('campaignsPage.syncResynced', 'The draft invoice was updated to match the campaign.'),
        up_to_date: t('campaignsPage.syncUpToDate', 'The invoice already matches the campaign.'),
        supplemented: t('campaignsPage.syncSupplemented', 'A supplementary invoice was created for the added scope.'),
        credited: t('campaignsPage.syncCredited', 'A credit note was issued for the reduced scope.'),
        credit_held: t('campaignsPage.syncCreditHeld', 'A credit note for the reduced scope was sent for approval; it is recorded once approved.'),
      };
      await loadCampaigns();
      await loadExecution(selectedCampaign.id);
      toast({ title: t('campaignsPage.syncDone', 'Invoice synced'), description: descByStatus[result.status] });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: t('campaignsPage.syncFailed', 'Could not sync invoice'),
        description: error?.message,
      });
    } finally {
      setSyncingInvoice(false);
    }
  };

  if (!selectedCompany) return hosted ? null : (
    <SectionPageShell title={t('campaignsPage.title')} description={t('campaignsPage.shortDescription')}>
      <SectionEmptyState title={t('crm.chooseCompany')} description={t('campaignsPage.chooseCompanyDesc')} />
    </SectionPageShell>
  );

  const campaignYear = (c: CrmCampaign) => {
    const d = c.startDate ?? c.endDate ?? c.createdAt;
    return d ? String(new Date(d).getFullYear()) : '';
  };
  const campaignClientOptions = Array.from(new Set(campaigns.map((c) => c.contactId).filter(Boolean) as string[]))
    .map((id) => ({ id, name: contactName(id) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const campaignYearOptions = Array.from(new Set(campaigns.map(campaignYear).filter(Boolean))).sort().reverse();
  const campaignStatusOptions = Array.from(new Set(campaigns.map((c) => c.status)));
  const searchWords = campaignSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filteredCampaigns = campaigns.filter((c) => {
    if (campaignStatusFilter !== 'all' && c.status !== campaignStatusFilter) return false;
    if (campaignClientFilter !== 'all' && c.contactId !== campaignClientFilter) return false;
    if (campaignYearFilter !== 'all' && campaignYear(c) !== campaignYearFilter) return false;
    if (campaignIssueFilter !== 'all') {
      const issues = campaignHealth[c.id]?.issues ?? [];
      if (campaignIssueFilter === 'any' ? issues.length === 0 : !issues.includes(campaignIssueFilter as CampaignIssue)) return false;
    }
    if (searchWords.length) {
      const hay = `${c.name} ${c.contactId ? contactName(c.contactId) : ''} ${c.notes ?? ''}`.toLowerCase();
      if (!searchWords.every((w) => hay.includes(w))) return false;
    }
    return true;
  }).sort((a, b) => {
    // Live work first, then offers waiting for the client, then finished; newest dates first in each.
    const rank = (CAMPAIGN_ORDER[a.status] ?? 9) - (CAMPAIGN_ORDER[b.status] ?? 9);
    if (rank) return rank;
    const when = (c: CrmCampaign) => new Date((c.startDate || c.endDate || (c as { createdAt?: Date }).createdAt || 0) as Date).getTime() || 0;
    return when(b) - when(a);
  });
  const campaignFiltersOn = Boolean(searchWords.length) || campaignStatusFilter !== 'all' || campaignClientFilter !== 'all' || campaignYearFilter !== 'all' || campaignIssueFilter !== 'all';
  const clearCampaignFilters = () => {
    setCampaignSearch(''); setCampaignStatusFilter('all'); setCampaignClientFilter('all'); setCampaignYearFilter('all'); setCampaignIssueFilter('all');
  };
  const showCampaignMoney = canManageFinance && Object.keys(campaignHealth).length > 0;
  // A fixed invoice is the campaign's income, so that is what the budget is held against.
  const campaignIssueLabel = (issue: CampaignIssue, h?: CampaignHealth, fixed = false) => {
    switch (issue) {
      case 'noDeliverables': return tr('No deliverables', 'بدون مخرجات');
      case 'missingCost': return tr(`${h?.missingCost ?? ''} missing cost`.trim(), `تكلفة ناقصة ${h?.missingCost ?? ''}`.trim());
      case 'unbilled': return tr(`${h?.unbilled ?? ''} not billed`.trim(), `غير مفوتر ${h?.unbilled ?? ''}`.trim());
      case 'noInvoice': return tr('No client invoice', 'بدون فاتورة عميل');
      case 'loss': return tr('Cost above price', 'تكلفة أعلى من السعر');
      case 'budgetGap': return fixed ? tr('Budget ≠ invoice', 'الميزانية ≠ الفاتورة') : tr('Budget ≠ deliverables', 'الميزانية ≠ المخرجات');
    }
  };
  const campaignIssueHint = (issue: CampaignIssue, fixed = false) => {
    switch (issue) {
      case 'noDeliverables': return tr('Add the deliverables so it can be invoiced and billed.', 'أضف المخرجات لتتم فوترتها.');
      case 'missingCost': return tr('External deliverables without a vendor cost: the vendor is never billed.', 'مخرجات خارجية بدون تكلفة مورد: لن تصدر فاتورة المورد.');
      case 'unbilled': return tr('Vendor cost with no vendor bill yet.', 'تكلفة مورد بدون فاتورة مورد بعد.');
      case 'noInvoice': return tr('Deliverables have client prices but no invoice was generated.', 'للمخرجات أسعار عميل لكن لم تُنشأ فاتورة.');
      case 'loss': return tr('A deliverable costs more than the client pays for it.', 'مخرج تكلفته أعلى مما يدفعه العميل.');
      case 'budgetGap': return fixed
        ? tr('Campaign budget differs from the fixed client invoice (before VAT).', 'ميزانية الحملة تختلف عن فاتورة العميل المثبتة (قبل الضريبة).')
        : tr('Campaign budget differs from the sum of client prices less the client discount.', 'ميزانية الحملة تختلف عن مجموع أسعار العميل بعد الخصم.');
    }
  };
  const ALL_CAMPAIGN_ISSUES: CampaignIssue[] = ['missingCost', 'unbilled', 'noInvoice', 'loss', 'budgetGap', 'noDeliverables'];
  const campaignsNeedingAttention = campaigns.filter((c) => (campaignHealth[c.id]?.issues.length ?? 0) > 0).length;
  const active = campaigns.filter((c) => c.status === 'Active').length;
  const planned = campaigns.filter((c) => c.status === 'Planned').length;
  const totalBudget = campaigns.reduce((s, c) => s + (c.budget ?? 0), 0);
  const invoiceableDeliverables = deliverables.filter((item) => (item.price ?? 0) > 0);
  const payableDeliverables = deliverables.filter((item) => item.fulfillment === 'External' && (item.cost ?? 0) > 0 && item.vendorContactId && !item.vendorBillId);
  const missingPayableSetup = deliverables.filter((item) => item.fulfillment === 'External' && (item.cost ?? 0) > 0 && !item.vendorContactId && !item.vendorBillId).length;
  const missingCost = deliverables.filter((item) => item.fulfillment === 'External' && !((item.cost ?? 0) > 0) && !item.vendorBillId);
  const allVendorCostsBilled = deliverables.some((item) => item.vendorBillId)
    && missingPayableSetup === 0 && missingCost.length === 0;
  const internalCost = deliverables.filter((item) => item.fulfillment !== 'External').reduce((s, item) => s + (item.cost ?? 0), 0);
  const invoiceDisabledReason = selectedCampaign?.status === 'Lost'
    ? tr('This campaign was not won. Reopen the offer to bill it.', 'هذه الحملة غير مكتسبة. أعد فتح العرض لتصدر فاتورتها.')
    : !selectedCampaign?.contactId
    ? t('campaignsPage.invoiceDisabledNoClient')
    : invoiceableDeliverables.length === 0
      ? t('campaignsPage.invoiceDisabledNoDeliverables')
      : '';
  // Nothing left to bill: say why. "All billed" is not a problem, so it is
  // only the button's hint, not the amber warning.
  const vendorBillsDisabledReason = payableDeliverables.length === 0
    ? missingPayableSetup > 0
      ? t('campaignsPage.vendorBillsDisabledMissingVendor')
      : missingCost.length > 0
        ? tr(
          `${missingCost.map((d) => d.title).join(', ')}: no Vendor Cost yet. Edit the deliverable to add it, then bill it.`,
          `${missingCost.map((d) => d.title).join('، ')}: لا توجد تكلفة مورد بعد. عدّل المُخرَج لإضافتها ثم أصدر فاتورته.`,
        )
        : allVendorCostsBilled
          ? ''
          : t('campaignsPage.vendorBillsDisabledNoPayable')
    : '';
  const vendorBillsButtonHint = vendorBillsDisabledReason
    || (payableDeliverables.length === 0 && allVendorCostsBilled
      ? tr('Every vendor cost on this campaign is already billed.', 'كل تكاليف الموردين في هذه الحملة مفوترة.')
      : t('campaignsPage.vendorBillsTitleHint'));
  const billOneDeliverable = async (item: CampaignDeliverable) => {
    if (!selectedCompany || !selectedCampaign) return;
    setBillingDeliverableId(item.id);
    try {
      const bills = await generateCampaignVendorBills(selectedCompany.id, selectedCampaign.id, item.id);
      await loadExecution(selectedCampaign.id);
      if (bills.length === 0) {
        toast({ title: t('campaignsPage.toastBillsNone'), description: t('campaignsPage.toastBillsNoneDesc') });
      } else {
        toast({ title: t('campaignsPage.toastBillGenerated').replace('{count}', '1'), description: t('campaignsPage.toastBillsGeneratedDesc') });
      }
    } catch (error: any) {
      toast({ variant: 'destructive', title: t('campaignsPage.toastBillsFailed'), description: error?.message });
    } finally {
      setBillingDeliverableId(null);
    }
  };

  const openedId = (inTree ? openRow : selectedCampaign)?.id;

  return (
    <CampaignsShell hosted={hosted} title={t('campaignsPage.title')} description={t('campaignsPage.description')} actions={<GamesLink />}>
      {!hosted && (<>
      <MissingCompanies missing={missing} />
      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={Megaphone} label={t('campaignsPage.statTotal')} value={campaigns.length} />
        <StatCard icon={TrendingUp} label={t('campaignsPage.statActive')} value={active} color="text-green-600 dark:text-green-400" />
        <StatCard icon={Clock} label={t('campaignsPage.statPlanned')} value={planned} color="text-purple-600 dark:text-purple-400" />
        <StatCard icon={DollarSign} label={t('campaignsPage.statBudget')} color="text-blue-600 dark:text-blue-400"
          value={inTree
            ? <CurrencyTotals totals={sumByCurrency(campaigns, (c) => currencyOf(c.companyId), (c) => c.budget ?? 0, currencyOf(scopeIds[0] ?? ''))} />
            : amount(totalBudget)} />
      </div>

      {/* Toolbar */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={campaignSearch}
              onChange={(e) => setCampaignSearch(e.target.value)}
              placeholder={tr('Search campaign or client…', 'ابحث باسم الحملة أو العميل…')}
              aria-label={tr('Search campaigns', 'بحث في الحملات')}
              className="ps-9"
            />
          </div>
          <Select value={campaignStatusFilter} onValueChange={setCampaignStatusFilter}>
            <SelectTrigger className="w-[150px]" aria-label={tr('Status', 'الحالة')}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tr('All statuses', 'كل الحالات')}</SelectItem>
              {campaignStatusOptions.map((st) => <SelectItem key={st} value={st}>{campaignStatusLabel(st)}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={campaignClientFilter} onValueChange={setCampaignClientFilter}>
            <SelectTrigger className="w-[190px]" aria-label={tr('Client', 'العميل')}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tr('All clients', 'كل العملاء')}</SelectItem>
              {campaignClientOptions.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}
            </SelectContent>
          </Select>
          {campaignYearOptions.length > 1 && (
            <Select value={campaignYearFilter} onValueChange={setCampaignYearFilter}>
              <SelectTrigger className="w-[120px]" aria-label={tr('Year', 'السنة')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{tr('All years', 'كل السنوات')}</SelectItem>
                {campaignYearOptions.map((y) => <SelectItem key={y} value={y}>{y}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          {showCampaignMoney && (
            <Select value={campaignIssueFilter} onValueChange={setCampaignIssueFilter}>
              <SelectTrigger className="w-[190px]" aria-label={tr('Needs attention', 'تحتاج انتباه')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{tr('All campaigns', 'كل الحملات')}</SelectItem>
                <SelectItem value="any">{tr(`Needs attention (${campaignsNeedingAttention})`, `تحتاج انتباه (${campaignsNeedingAttention})`)}</SelectItem>
                {ALL_CAMPAIGN_ISSUES.map((issue) => {
                  const n = campaigns.filter((c) => campaignHealth[c.id]?.issues.includes(issue)).length;
                  return n ? <SelectItem key={issue} value={issue}>{`${campaignIssueLabel(issue)} (${n})`}</SelectItem> : null;
                })}
              </SelectContent>
            </Select>
          )}
          {campaignFiltersOn && (
            <Button variant="ghost" size="sm" onClick={clearCampaignFilters} className="gap-1 text-muted-foreground">
              <X className="h-3.5 w-3.5" /> {tr('Clear', 'مسح')}
            </Button>
          )}
        </div>
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            {campaignFiltersOn
              ? tr(`${filteredCampaigns.length} of ${campaigns.length} campaigns`, `${filteredCampaigns.length} من ${campaigns.length} حملة`)
              : (campaigns.length !== 1 ? t('campaignsPage.countPlural') : t('campaignsPage.countSingular')).replace('{count}', String(campaigns.length))}
          </p>
          <CreateInGroup
            permission="campaigns.create"
            label={t('campaignsPage.newCampaign')}
            outside={(
              <Button onClick={() => setDialogOpen(true)} data-tutorial="campaigns-create">
                <Plus className="me-2 h-4 w-4" /> {t('campaignsPage.newCampaign')}
              </Button>
            )}
          >
            {({ open, onOpenChange, companyId }) => (
              <CampaignsWorkspace host={{ createOpen: open, onCreateOpenChange: onOpenChange, forCompanyId: companyId, onChanged: () => void loadCampaigns() }} />
            )}
          </CreateInGroup>
        </div>
      </div>

      {/* Campaign table */}
      <div className="rounded-xl border overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="">
              <TableHead>{t('campaignsPage.colCampaign')}</TableHead>
              <TableHead>{t('campaignsPage.colClient')}</TableHead>
              <TableHead>{t('campaignsPage.colDates')}</TableHead>
              <TableHead>{t('campaignsPage.colBudget')}</TableHead>
              {showCampaignMoney && <TableHead>{tr('Profit', 'الربح')}</TableHead>}
              <TableHead>{t('common.status')}</TableHead>
              {showCampaignMoney && <TableHead>{tr('Needs attention', 'تحتاج انتباه')}</TableHead>}
              <TableHead className="text-right">{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {campaignsLoading && [...Array(3)].map((_, i) => (
              <TableRow key={i}><TableCell colSpan={showCampaignMoney ? 8 : 6}><Skeleton className="h-8 w-full" /></TableCell></TableRow>
            ))}
            {!campaignsLoading && filteredCampaigns.map((item) => (
              <TableRow
                key={item.id}
                className={`hover:bg-muted/30 transition-colors cursor-pointer ${openedId === item.id ? 'bg-primary/5 border-l-2 border-l-primary' : ''}`}
                onClick={() => (inTree
                  ? setOpenRow(openRow?.id === item.id ? null : item)
                  : setSelectedCampaign(selectedCampaign?.id === item.id ? null : item))}
              >
                <TableCell>
                  <div className="font-semibold text-sm">{item.name}</div>
                  {item.opportunityId && <div className="text-xs text-muted-foreground">{t('campaignsPage.linkedToOpp')}</div>}
                  <CompanyLabel companyId={item.companyId} />
                </TableCell>
                <TableCell className="text-sm">{contactName(item.contactId)}</TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  {item.startDate ? new Date(item.startDate).toLocaleDateString() : '—'}
                  {item.endDate ? ` → ${new Date(item.endDate).toLocaleDateString()}` : ''}
                </TableCell>
                <TableCell className="text-sm font-medium">{item.budget ? rowAmount(item.budget, item.companyId) : '—'}</TableCell>
                {showCampaignMoney && (() => {
                  const h = campaignHealth[item.id];
                  if (!h || (!h.revenue && !h.cost && !h.expenses)) return <TableCell className="text-sm text-muted-foreground">—</TableCell>;
                  return (
                    <TableCell
                      className={`text-sm font-medium tabular-nums ${h.profit < 0 ? 'text-red-600 dark:text-red-400' : ''}`}
                      title={tr(
                        `Client ${rowMoneyText(h.revenue, item.companyId)} − cost ${rowMoneyText(h.cost, item.companyId)} − expenses ${rowMoneyText(h.expenses, item.companyId)}`,
                        `العميل ${rowMoneyText(h.revenue, item.companyId)} − التكلفة ${rowMoneyText(h.cost, item.companyId)} − المصروفات ${rowMoneyText(h.expenses, item.companyId)}`,
                      )}
                    >
                      {rowAmount(h.profit, item.companyId)}
                    </TableCell>
                  );
                })()}
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <ColorBadge status={item.status} map={campaignStatusColor} label={campaignStatusLabel(item.status)} />
                </TableCell>
                {showCampaignMoney && (
                  <TableCell>
                    <div className="flex max-w-[260px] flex-wrap gap-1">
                      {(campaignHealth[item.id]?.issues ?? []).map((issue) => (
                        <span
                          key={issue}
                          title={campaignIssueHint(issue, item.invoiceLocked)}
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${issue === 'loss' ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300' : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300'}`}
                        >
                          {campaignIssueLabel(issue, campaignHealth[item.id], item.invoiceLocked)}
                        </span>
                      ))}
                    </div>
                  </TableCell>
                )}
                <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                  <div className="flex justify-end gap-1">
                    {(item.status === 'Active' || item.status === 'Completed') && (
                      <Button size="sm" variant="ghost" className="h-7 px-1.5 text-xs text-muted-foreground gap-1"
                        title={t('campaignsPage.actionBack')}
                        onClick={async (e) => { e.stopPropagation(); await updateCampaign(item.id, { status: item.status === 'Completed' ? 'Active' : 'Planned' }); await loadCampaigns(); }}>
                        <ChevronLeft className="h-3 w-3" />
                        {campaignStatusLabel(item.status === 'Completed' ? 'Active' : 'Planned')}
                      </Button>
                    )}
                    {item.status === 'Proposal' && (
                      <>
                        <Button size="sm" className="h-7 gap-1 text-xs bg-green-600 hover:bg-green-700 text-white" disabled={deciding}
                          title={tr('The client approved the offer', 'العميل وافق على العرض')}
                          onClick={(e) => { e.stopPropagation(); void decideCampaign(item, 'won'); }}>
                          <CheckCircle2 className="h-3 w-3" /> {tr('Won', 'مكتسبة')}
                        </Button>
                        <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" disabled={deciding}
                          title={tr('The client did not take the offer', 'العميل لم يوافق على العرض')}
                          onClick={(e) => { e.stopPropagation(); setLostReason(''); setLostTarget(item); }}>
                          <XCircle className="h-3 w-3" /> {tr('Not won', 'غير مكتسبة')}
                        </Button>
                      </>
                    )}
                    {item.status === 'Lost' && (
                      <Button size="sm" variant="ghost" className="h-7 gap-1 px-1.5 text-xs text-muted-foreground" disabled={deciding}
                        onClick={(e) => { e.stopPropagation(); void decideCampaign(item, 'reopen'); }}>
                        <Undo2 className="h-3 w-3" /> {tr('Reopen offer', 'إعادة فتح العرض')}
                      </Button>
                    )}
                    {item.status === 'Planned' && (
                      <Button size="sm" className="h-7 text-xs bg-green-600 hover:bg-green-700 text-white"
                        onClick={async (e) => { e.stopPropagation(); await updateCampaign(item.id, { status: 'Active' }); await loadCampaigns(); }}>
                        {t('campaignsPage.actionStart')}
                      </Button>
                    )}
                    {item.status === 'Active' && (
                      <Button size="sm" variant="outline" className="h-7 text-xs"
                        onClick={async (e) => { e.stopPropagation(); await updateCampaign(item.id, { status: 'Completed' }); await loadCampaigns(); }}>
                        {t('campaignsPage.actionComplete')}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (!(await confirm({ title: t('campaignsPage.deleteCampaignTitle'), description: t('campaignsPage.deleteCampaignDesc').replace('{name}', item.name), confirmText: t('common.delete'), cancelText: t('common.cancel'), destructive: true }))) return;
                        await deleteCampaign(item.id); setSelectedCampaign(null); setOpenRow(null); await loadCampaigns();
                      }}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {!campaignsLoading && campaigns.length === 0 && (
              <TableRow><TableCell colSpan={showCampaignMoney ? 8 : 6} className="h-32 text-center text-muted-foreground">
                {t('campaignsPage.emptyState')}
              </TableCell></TableRow>
            )}
            {!campaignsLoading && campaigns.length > 0 && filteredCampaigns.length === 0 && (
              <TableRow><TableCell colSpan={showCampaignMoney ? 8 : 6} className="h-32 text-center text-muted-foreground">
                {tr('No campaign matches these filters.', 'لا توجد حملة تطابق هذه الفلاتر.')}{' '}
                <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={clearCampaignFilters}>{tr('Clear filters', 'مسح الفلاتر')}</button>
              </TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {/* A group's campaign opens in its own company. */}
      {inTree && openRow && (
        <InCompany key={openRow.id} companyId={openRow.companyId}>
          <CampaignsWorkspace host={{ campaign: openRow, forCompanyId: openRow.companyId, onClose: () => setOpenRow(null), onChanged: () => void loadCampaigns() }} />
        </InCompany>
      )}
      </>)}

      {/* Not won: ask why, so the team learns from it */}
      <Dialog open={!!lostTarget} onOpenChange={(v) => { if (!v) setLostTarget(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{tr('Mark as not won', 'تسجيل الحملة غير مكتسبة')}</DialogTitle>
            <DialogDescription>
              {tr('The client did not take this offer. It stays in the list as not won, earns nothing, and can be reopened later.',
                'العميل لم يوافق على هذا العرض. تبقى الحملة في القائمة غير مكتسبة، بدون إيراد، وتقدر تعيد فتحها لاحقاً.')}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label htmlFor="campaign-lost-reason" className="text-xs text-muted-foreground">{tr('Why? (optional)', 'السبب (اختياري)')}</Label>
            <Textarea id="campaign-lost-reason" rows={3} value={lostReason} onChange={(e) => setLostReason(e.target.value)}
              placeholder={tr('Price, timing, went with another agency...', 'السعر، التوقيت، اختاروا وكالة ثانية...')} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLostTarget(null)}>{t('common.cancel')}</Button>
            <Button disabled={deciding} onClick={() => lostTarget && void decideCampaign(lostTarget, 'lost', lostReason)}>
              {tr('Mark as not won', 'تسجيلها غير مكتسبة')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Campaign detail dialog */}
      <Dialog open={!!selectedCampaign} onOpenChange={(v) => { if (!v) { setSelectedCampaign(null); hostRef.current?.onClose?.(); } }}>
        <DialogContent className="max-w-4xl gap-0 overflow-y-auto p-0 max-h-[90vh]">
        {selectedCampaign && (
        <div className="overflow-hidden rounded-xl bg-card">
          <div className="flex flex-col items-start gap-2 border-b bg-muted/40 px-5 py-3 pe-12 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <DialogTitle className="font-semibold">{selectedCampaign.name}</DialogTitle>
              <p className="text-xs text-muted-foreground mt-0.5">{t('campaignsPage.execution')}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canManageFinance && (selectedCampaign.invoiceId ? (
                <>
                  <Badge variant="outline" className="gap-1 text-xs text-green-700 dark:text-green-300 border-green-300 dark:border-green-500/30 bg-green-50 dark:bg-green-500/10">
                    <Receipt className="h-3 w-3" /> {t('campaignsPage.invoiceGenerated')}
                  </Badge>
                  <Button
                    size="sm"
                    variant={selectedCampaign.invoiceLocked ? 'secondary' : 'outline'}
                    className="h-7 gap-1 text-xs"
                    disabled={lockingInvoice}
                    aria-pressed={Boolean(selectedCampaign.invoiceLocked)}
                    title={selectedCampaign.invoiceLocked
                      ? tr('The client invoice is fixed. Click to let it follow the deliverables again.', 'فاتورة العميل مثبتة. اضغط لتتبع المخرجات من جديد.')
                      : tr('Keep the client invoice as it is, whatever changes in the deliverables', 'إبقاء فاتورة العميل كما هي مهما تغيرت المخرجات')}
                    onClick={toggleInvoiceLock}
                  >
                    {selectedCampaign.invoiceLocked
                      ? <><Lock className="h-3 w-3" /> {tr('Invoice fixed', 'الفاتورة مثبتة')}</>
                      : <><LockOpen className="h-3 w-3" /> {tr('Fix invoice', 'تثبيت الفاتورة')}</>}
                  </Button>
                  {!selectedCampaign.invoiceLocked && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1 text-xs"
                    disabled={syncingInvoice}
                    title={t('campaignsPage.syncInvoiceHint', 'Reconcile the invoice with the current deliverables')}
                    onClick={handleSyncInvoice}
                  >
                    <RefreshCw className="h-3 w-3" /> {t('campaignsPage.syncInvoice', 'Sync invoice')}
                  </Button>
                  )}
                </>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs gap-1"
                  disabled={generatingInvoice || Boolean(invoiceDisabledReason)}
                  title={invoiceDisabledReason || t('campaignsPage.invoiceTitleHint')}
                  onClick={async () => {
                    if (!selectedCompany) return;
                    setGeneratingInvoice(true);
                    try {
                      const invoice = await generateCampaignInvoice(selectedCompany.id, selectedCampaign.id);
                      await loadCampaigns();
                      setSelectedCampaign((prev) => prev ? { ...prev, invoiceId: invoice?.id ?? prev.invoiceId } : prev);
                      toast({ title: t('campaignsPage.toastInvoiceGenerated'), description: t('campaignsPage.toastInvoiceGeneratedDesc') });
                    } catch (error: any) {
                      toast({ variant: 'destructive', title: t('campaignsPage.toastInvoiceFailed'), description: error?.message });
                    } finally {
                      setGeneratingInvoice(false);
                    }
                  }}
                >
                  <Receipt className="h-3 w-3" /> {t('campaignsPage.generateInvoice')}
                </Button>
              ))}
              {canManageFinance && (
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs gap-1"
                disabled={generatingVendorBills || payableDeliverables.length === 0}
                title={vendorBillsButtonHint}
                onClick={async () => {
                  if (!selectedCompany) return;
                  setGeneratingVendorBills(true);
                  try {
                    const bills = await generateCampaignVendorBills(selectedCompany.id, selectedCampaign.id);
                    await loadExecution(selectedCampaign.id);
                    if (bills.length === 0) {
                      toast({ title: t('campaignsPage.toastBillsNone'), description: t('campaignsPage.toastBillsNoneDesc') });
                    } else {
                      toast({ title: (bills.length > 1 ? t('campaignsPage.toastBillsGenerated') : t('campaignsPage.toastBillGenerated')).replace('{count}', String(bills.length)), description: t('campaignsPage.toastBillsGeneratedDesc') });
                    }
                  } catch (error: any) {
                    toast({ variant: 'destructive', title: t('campaignsPage.toastBillsFailed'), description: error?.message });
                  } finally {
                    setGeneratingVendorBills(false);
                  }
                }}
              >
                <BadgeDollarSign className="h-3 w-3" /> {t('campaignsPage.generateVendorBills')}
              </Button>
              )}
              <Button asChild size="sm" variant="outline" className="h-7 gap-1 text-xs"
                title={tr('The influencer list and total to send the client before the campaign starts', 'قائمة المشاهير والإجمالي لإرسالها للعميل قبل بدء الحملة')}>
                <a href={`/crm/campaigns/${encodeURIComponent(selectedCampaign.id)}/proposal`} target="_blank" rel="noopener noreferrer">
                  <FileText className="h-3 w-3" /> {tr('Proposal', 'المقترح')}
                </a>
              </Button>
              {canManageFinance && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 text-xs"
                  onClick={() => openEditCampaign(selectedCampaign)}
                >
                  <Pencil className="h-3 w-3" /> {t('campaignsPage.edit', 'Edit')}
                </Button>
              )}
            </div>
          </div>
          {selectedCampaign.status === 'Proposal' && (
            <div className="flex flex-col gap-2 border-b bg-sky-50/70 px-5 py-3 text-sm dark:bg-sky-500/10 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sky-900 dark:text-sky-200">
                {tr('Offer sent: waiting for the client. Mark it won when they approve, so you can invoice it.', 'عرض مقدّم: بانتظار رد العميل. سجّلها مكتسبة لما يوافق عشان تصدر الفاتورة.')}
              </p>
              <div className="flex shrink-0 gap-2">
                <Button size="sm" className="h-7 gap-1 text-xs bg-green-600 hover:bg-green-700 text-white" disabled={deciding}
                  onClick={() => void decideCampaign(selectedCampaign, 'won')}>
                  <CheckCircle2 className="h-3 w-3" /> {tr('Won', 'مكتسبة')}
                </Button>
                <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" disabled={deciding}
                  onClick={() => { setLostReason(''); setLostTarget(selectedCampaign); }}>
                  <XCircle className="h-3 w-3" /> {tr('Not won', 'غير مكتسبة')}
                </Button>
              </div>
            </div>
          )}
          {selectedCampaign.status === 'Lost' && (
            <div className="flex flex-col gap-2 border-b bg-stone-100/80 px-5 py-3 text-sm dark:bg-stone-500/10 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-stone-700 dark:text-stone-300">
                <p className="font-medium">
                  {tr('Not won', 'غير مكتسبة')}
                  {selectedCampaign.lostAt ? ` · ${selectedCampaign.lostAt.toLocaleDateString(language === 'ar' ? 'ar-OM' : 'en-GB')}` : ''}
                </p>
                {selectedCampaign.lostReason && <p className="text-xs">{tr('Reason', 'السبب')}: {selectedCampaign.lostReason}</p>}
              </div>
              <Button size="sm" variant="outline" className="h-7 shrink-0 gap-1 text-xs" disabled={deciding}
                onClick={() => void decideCampaign(selectedCampaign, 'reopen')}>
                <Undo2 className="h-3 w-3" /> {tr('Reopen offer', 'إعادة فتح العرض')}
              </Button>
            </div>
          )}
          {canManageFinance && (
            <div className="border-b bg-background px-5 py-3">
              <div className="grid gap-2 text-xs text-muted-foreground md:grid-cols-3">
                <div className="rounded-lg border bg-muted/20 px-3 py-2">
                  <span className="font-medium text-foreground">{invoiceableDeliverables.length}</span> {invoiceableDeliverables.length === 1 ? t('campaignsPage.invoiceableLabelOne') : t('campaignsPage.invoiceableLabelMany')}
                  <div>{t('campaignsPage.invoiceableSub')}</div>
                </div>
                <div className="rounded-lg border bg-muted/20 px-3 py-2">
                  <span className="font-medium text-foreground">{payableDeliverables.length}</span> {payableDeliverables.length === 1 ? t('campaignsPage.payableLabelOne') : t('campaignsPage.payableLabelMany')}
                  <div>{t('campaignsPage.payableSub')}</div>
                  {internalCost > 0 && (
                    <div className="mt-1 text-[11px]">+ {amount(internalCost)} {t('campaignsPage.internalCostNote')}</div>
                  )}
                </div>
                <div className="rounded-lg border bg-muted/20 px-3 py-2">
                  <span className="font-medium text-foreground">{t('campaignsPage.draftFinance')}</span> {t('campaignsPage.draftFinanceLabel')}
                  <div>{t('campaignsPage.draftFinanceSub')}</div>
                </div>
              </div>
              {(invoiceDisabledReason || vendorBillsDisabledReason) && (
                <div className="mt-2 flex items-start gap-2 rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <div>
                    {invoiceDisabledReason && <div>{t('campaignsPage.invoicePrefix')} {invoiceDisabledReason}</div>}
                    {vendorBillsDisabledReason && <div>{t('campaignsPage.vendorBillsPrefix')} {vendorBillsDisabledReason}</div>}
                  </div>
                </div>
              )}
            </div>
          )}
          <Tabs defaultValue="deliverables" className="p-5">
            <TabsList className="mb-4">
              <TabsTrigger value="deliverables" className="gap-1.5">
                <ClipboardList className="h-3.5 w-3.5" /> {t('campaignsPage.tabDeliverables')}
                {deliverables.length > 0 && <span className="ml-1 rounded-full bg-primary/10 text-primary px-1.5 py-0.5 text-[10px]">{deliverables.length}</span>}
              </TabsTrigger>
              <TabsTrigger value="assignments" className="gap-1.5">
                <Users className="h-3.5 w-3.5" /> {t('campaignsPage.tabAssignments')}
                {assignments.length > 0 && <span className="ml-1 rounded-full bg-primary/10 text-primary px-1.5 py-0.5 text-[10px]">{assignments.length}</span>}
              </TabsTrigger>
              <TabsTrigger value="expenses" className="gap-1.5">
                <DollarSign className="h-3.5 w-3.5" /> {t('campaignsPage.tabExpenses')}
                {expenses.length > 0 && <span className="ml-1 rounded-full bg-primary/10 text-primary px-1.5 py-0.5 text-[10px]">{expenses.length}</span>}
              </TabsTrigger>
              <TabsTrigger value="schedule" className="gap-1.5">
                <Calendar className="h-3.5 w-3.5" /> {tr('Schedule', 'الجدول')}
              </TabsTrigger>
              <TabsTrigger value="agreements" className="gap-1.5">
                <FileText className="h-3.5 w-3.5" /> {tr('Agreements', 'الاتفاقيات')}
              </TabsTrigger>
              {canManagePortal && (
                <TabsTrigger value="portal" className="gap-1.5">
                  <Users className="h-3.5 w-3.5" /> {t('campaignsPage.tabPortal', 'Portal')}
                </TabsTrigger>
              )}
            </TabsList>

            {/* Deliverables */}
            <TabsContent value="deliverables">
              <div className="space-y-3">
                <div className="flex justify-end">
                  <Button size="sm" onClick={openAddDeliverable}>
                    <Plus className="me-1.5 h-3.5 w-3.5" /> {t('campaignsPage.addDeliverable')}
                  </Button>
                </div>
                <div className="h-[50vh] space-y-2 overflow-y-auto pe-1">
                  {deliverables.length === 0 && <p className="text-sm text-muted-foreground py-4 text-center">{t('campaignsPage.noDeliverables')}</p>}
                  {deliverables.map((item) => (
                    <div key={item.id} className="rounded-lg border bg-card p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-medium">{item.title}</p>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {item.platform || t('campaignsPage.noPlatform')}
                            {item.dueDate && ` · ${t('campaignsPage.dueLabel')} ${new Date(item.dueDate).toLocaleDateString()}`}
                            {item.price != null && item.price > 0 && ` · ${t('campaignsPage.clientLabel')}: ${money(item.price)}`}
                            {item.price != null && item.price > 0 && Number(item.discount) > 0 && ` (${tr('after discount', 'بعد الخصم')} ${money(deliverableNet(item.price, item.discount, item.discountType))})`}
                            {item.cost != null && item.cost > 0 && ` · ${t('campaignsPage.costLabel')}: ${money(item.cost)}`}
                            {item.fulfillment === 'External'
                              ? (item.vendorContactId ? ` · ${t('campaignsPage.vendorLabel')}: ${contactName(item.vendorContactId)}` : '')
                              : ` · ${t('campaignsPage.fulfillmentInternalShort')}`}
                          </p>
                          {item.replacesName && (
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {tr('Replaces', 'بديل عن')} <bdi className="font-medium text-foreground">{item.replacesName}</bdi>
                            </p>
                          )}
                          {item.fulfillment === 'External' && !item.vendorBillId && !((item.cost ?? 0) > 0) && (
                            <p className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                              {tr('No vendor cost yet. Edit to add it.', 'لا توجد تكلفة مورد بعد. عدّل لإضافتها.')}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {item.vendorBillId && (
                            <a href={`/finance?tab=payables&bill=${encodeURIComponent(item.vendorBillId)}`} title={tr('Open this vendor bill', 'فتح فاتورة المورد')}>
                              <Badge variant="outline" className="gap-1 text-[10px] h-5 text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-500/30 bg-blue-50 dark:bg-blue-500/10 hover:bg-blue-100 dark:hover:bg-blue-500/20">
                                <BadgeDollarSign className="h-2.5 w-2.5" /> {t('campaignsPage.billBadge')}
                              </Badge>
                            </a>
                          )}
                          {canManageFinance && !item.vendorBillId && item.fulfillment === 'External' && item.vendorContactId && (item.cost ?? 0) > 0 && (
                            <Button size="sm" variant="outline" className="h-6 gap-1 text-xs"
                              disabled={billingDeliverableId === item.id}
                              title={tr(`Create a vendor bill for ${contactName(item.vendorContactId)}`, `إنشاء فاتورة مورد لـ ${contactName(item.vendorContactId)}`)}
                              onClick={() => billOneDeliverable(item)}>
                              <BadgeDollarSign className="h-3 w-3" /> {tr('Create bill', 'إنشاء فاتورة')}
                            </Button>
                          )}
                          {item.status !== 'Published' ? (
                            <Button size="sm" variant="outline" className="h-6 text-xs"
                              onClick={async () => { await updateCampaignDeliverable(item.id, { status: 'Published', publishedAt: new Date() }); await loadExecution(selectedCampaign.id); }}>
                              {t('campaignsPage.actionPublish')}
                            </Button>
                          ) : (
                            <Button size="sm" variant="outline" className="h-6 gap-1 text-xs"
                              title={tr('Not published after all: back to Planned', 'لم يُنشر فعلاً: يرجع إلى مخطط')}
                              onClick={async () => { await updateCampaignDeliverable(item.id, { status: 'Planned' }); await loadExecution(selectedCampaign.id); }}>
                              <Undo2 className="h-3 w-3" /> {tr('Undo publish', 'تراجع عن النشر')}
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" className="h-6 w-6 p-0 text-muted-foreground hover:text-foreground"
                            aria-label={tr('Edit deliverable', 'تعديل المُخرَج')} title={tr('Edit', 'تعديل')}
                            onClick={() => openEditDeliverable(item)}>
                            <Pencil className="h-3 w-3" />
                          </Button>
                          <Button size="sm" variant="ghost" className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive"
                            onClick={async () => {
                              if (!(await confirm({ title: t('campaignsPage.deleteDeliverableTitle'), description: t('campaignsPage.deleteDeliverableDesc'), confirmText: t('common.delete'), cancelText: t('common.cancel'), destructive: true }))) return;
                              await deleteCampaignDeliverable(item.id); await loadExecution(selectedCampaign.id);
                            }}>
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>
                      <div className="mt-2">
                        <ColorBadge status={item.status} map={deliverableStatusColor} label={campaignStatusLabel(item.status)} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </TabsContent>

            {/* Assignments */}
            <TabsContent value="assignments">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">{t('campaignsPage.assignmentsPlanningHint')}</p>
                  <Button size="sm" onClick={() => setAssignmentDialogOpen(true)}>
                    <Plus className="me-1.5 h-3.5 w-3.5" /> {t('campaignsPage.addAssignment')}
                  </Button>
                </div>
                <div className="h-[50vh] space-y-2 overflow-y-auto pe-1">
                  {assignments.length === 0 && <p className="text-sm text-muted-foreground py-4 text-center">{t('campaignsPage.noAssignments')}</p>}
                  {assignments.map((item) => (
                    <div key={item.id} className="rounded-lg border bg-card p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-medium">{contactName(item.contactId)}</p>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {item.role}{item.agreedRate ? ` · ${money(item.agreedRate)}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {item.status !== 'Completed' && (
                            <Button size="sm" variant="outline" className="h-6 text-xs"
                              onClick={async () => { await updateCampaignAssignment(item.id, { status: 'Completed' }); await loadExecution(selectedCampaign.id); }}>
                              {t('campaignsPage.actionDone')}
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive"
                            onClick={async () => {
                              if (!(await confirm({ title: t('campaignsPage.deleteAssignmentTitle'), description: t('campaignsPage.deleteAssignmentDesc'), confirmText: t('common.delete'), cancelText: t('common.cancel'), destructive: true }))) return;
                              await deleteCampaignAssignment(item.id); await loadExecution(selectedCampaign.id);
                            }}>
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>
                      <div className="mt-2">
                        <ColorBadge status={item.status} map={assignmentStatusColor} label={campaignStatusLabel(item.status)} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </TabsContent>

            {/* Expenses */}
            <TabsContent value="expenses">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  {expenses.length > 0 ? (
                    <div className="text-sm">
                      <span className="text-muted-foreground">{t('campaignsPage.totalExpenses')} </span>
                      <span className="font-semibold">{amount(expenses.reduce((s, e) => s + e.amount, 0))}</span>
                    </div>
                  ) : <span />}
                  <Button size="sm" onClick={() => setExpenseDialogOpen(true)}>
                    <Plus className="me-1.5 h-3.5 w-3.5" /> {t('campaignsPage.addExpense')}
                  </Button>
                </div>
                <div className="h-[50vh] space-y-2 overflow-y-auto pe-1">
                  {expenses.length === 0 && <p className="text-sm text-muted-foreground py-4 text-center">{t('campaignsPage.noExpenses')}</p>}
                  {expenses.map((item) => (
                    <div key={item.id} className="rounded-lg border bg-card p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-medium">{item.description}</p>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {amount(item.amount)}{item.billable ? ` · ${t('campaignsPage.billable')}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {item.status !== 'Approved' && (
                            <Button size="sm" variant="outline" className="h-6 text-xs"
                              onClick={async () => { await updateCampaignExpense(item.id, { status: 'Approved' }); await loadExecution(selectedCampaign.id); }}>
                              {t('campaignsPage.actionApprove')}
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive"
                            onClick={async () => {
                              if (!(await confirm({ title: t('campaignsPage.deleteExpenseTitle'), description: t('campaignsPage.deleteExpenseDesc'), confirmText: t('common.delete'), cancelText: t('common.cancel'), destructive: true }))) return;
                              await deleteCampaignExpense(item.id); await loadExecution(selectedCampaign.id);
                            }}>
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>
                      <div className="mt-2">
                        <ColorBadge status={item.status} map={campaignExpenseStatusColor} label={campaignStatusLabel(item.status)} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </TabsContent>
            <TabsContent value="schedule">
              <CampaignScheduleTab campaignName={selectedCampaign.name} deliverables={deliverables} contacts={contacts}
                photos={influencerPhotos} canEdit onChanged={() => loadExecution(selectedCampaign.id)} />
            </TabsContent>
            <TabsContent value="agreements">
              <CampaignAgreementsTab companyId={selectedCampaign.companyId} campaignId={selectedCampaign.id} canEdit />
            </TabsContent>
            {canManagePortal && selectedCompany && (
              <TabsContent value="portal">
                <CampaignPortalTab companyId={selectedCompany.id} campaignId={selectedCampaign.id} deliverables={deliverables} onDeliverablesChanged={() => void loadExecution(selectedCampaign.id)} />
              </TabsContent>
            )}
          </Tabs>
        </div>
        )}
        </DialogContent>
      </Dialog>

      {/* Create campaign dialog */}
      <Dialog open={dialogOpen} onOpenChange={(v) => { if (!v) resetCampaignForm(); setDialogOpen(v); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Megaphone className="h-5 w-5 text-primary" />{' '}
              {editingCampaignId ? t('campaignsPage.editCampaign', 'Edit Campaign') : t('campaignsPage.newCampaign')}
            </DialogTitle>
            <ForCompanyLine companyId={host?.forCompanyId} />
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>{t('campaignsPage.fieldName')} <span className="text-destructive">*</span></Label>
              <Input placeholder={t('campaignsPage.fieldNamePh')} value={campaignForm.name} onChange={(e) => setCampaignForm((p) => ({ ...p, name: e.target.value }))} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t('campaignsPage.fieldClient')}</Label>
                <Combobox
                  options={contacts.map((c) => ({ value: c.id, label: c.name }))}
                  value={campaignForm.contactId}
                  onValueChange={(v) => setCampaignForm((p) => ({ ...p, contactId: v }))}
                  placeholder={t('campaignsPage.selectPlaceholder')}
                  searchPlaceholder={t('campaignsPage.selectPlaceholder')}
                  clearLabel="—"
                />
              </div>
              <div className="space-y-1.5">
                <Label>{t('campaignsPage.fieldOpportunity')}</Label>
                <Combobox
                  options={opportunities.map((o) => ({ value: o.id, label: o.title }))}
                  value={campaignForm.opportunityId}
                  onValueChange={(v) => setCampaignForm((p) => ({ ...p, opportunityId: v }))}
                  placeholder={t('campaignsPage.selectPlaceholder')}
                  searchPlaceholder={t('campaignsPage.selectPlaceholder')}
                  clearLabel="—"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t('campaignsPage.fieldStartDate')}</Label>
                <Input type="date" value={campaignForm.startDate} onChange={(e) => setCampaignForm((p) => ({ ...p, startDate: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>{t('campaignsPage.fieldEndDate')}</Label>
                <Input type="date" value={campaignForm.endDate} onChange={(e) => setCampaignForm((p) => ({ ...p, endDate: e.target.value }))} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>{t('campaignsPage.fieldBudget')}</Label>
              <Input type="number" placeholder="0.00" value={campaignForm.budget} onChange={(e) => setCampaignForm((p) => ({ ...p, budget: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="campaign-client-discount">{tr('Client discount (optional)', 'خصم العميل (اختياري)')}</Label>
              <Input id="campaign-client-discount" type="number" min="0" step="0.001" placeholder="0.00" value={campaignForm.clientDiscount}
                onChange={(e) => setCampaignForm((p) => ({ ...p, clientDiscount: e.target.value }))} />
              <p className="text-[11px] text-muted-foreground">
                {tr('One discount on the whole client total, not on any one person. The invoice shows the total before discount, the discount, and the total after it.', 'خصم واحد على إجمالي العميل كله، مو على شخص معين. الفاتورة تعرض الإجمالي قبل الخصم، ثم الخصم، ثم الإجمالي بعده.')}
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { resetCampaignForm(); setDialogOpen(false); }}>{t('common.cancel')}</Button>
            <Button onClick={submitCampaign} disabled={submitting || !campaignForm.name.trim()}>
              {submitting
                ? t('campaignsPage.creating')
                : editingCampaignId
                  ? t('campaignsPage.saveChanges', 'Save Changes')
                  : t('campaignsPage.createCampaign')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add deliverable dialog */}
      <Dialog open={deliverableDialogOpen} onOpenChange={(open) => { setDeliverableDialogOpen(open); if (!open) setEditingDeliverable(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ClipboardList className="h-5 w-5 text-primary" /> {editingDeliverable ? tr('Edit deliverable', 'تعديل المُخرَج') : t('campaignsPage.addDeliverable')}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            {editingDeliverable?.vendorBillId && (
              <p className="rounded-md border border-blue-200 dark:border-blue-500/30 bg-blue-50 dark:bg-blue-500/10 px-3 py-2 text-xs text-blue-800 dark:text-blue-300">
                {tr(
                  'This deliverable has a vendor bill. A draft bill updates with the new cost and vendor; an approved or paid bill keeps them locked.',
                  'لهذا المُخرَج فاتورة مورد. الفاتورة المسودة تتحدث بالتكلفة والمورد الجديدين؛ والمعتمدة أو المدفوعة تبقيهما مقفلين.',
                )}
              </p>
            )}
            <div className="space-y-1.5">
              <Label>{tr('Deliverable', 'المُخرَج')} <span className="text-destructive">*</span></Label>
              <Input placeholder={t('campaignsPage.deliverableTitlePh')} value={deliverableForm.title} onChange={(e) => setDeliverableForm((p) => ({ ...p, title: e.target.value }))} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">{tr('Platform', 'المنصة')}</Label>
                <Select value={deliverableForm.platform || '__none__'} onValueChange={(v) => setDeliverableForm((p) => ({ ...p, platform: v === '__none__' ? '' : v }))}>
                  <SelectTrigger><SelectValue placeholder={t('campaignsPage.deliverablePlatformPh')} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">—</SelectItem>
                    {CAMPAIGN_PLATFORMS.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">{tr('Due date', 'تاريخ التسليم')}</Label>
                <Input type="date" value={deliverableForm.dueDate} onChange={(e) => setDeliverableForm((p) => ({ ...p, dueDate: e.target.value }))} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">{t('campaignsPage.deliverablePriceLabel')}</Label>
                <Input type="number" min="0" step="0.01" placeholder="0.00" value={deliverableForm.price} onChange={(e) => setDeliverableForm((p) => ({ ...p, price: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">{t('campaignsPage.deliverableCostLabel')}</Label>
                <Input type="number" min="0" step="0.01" placeholder="0.00" disabled={deliverableForm.noCost} value={deliverableForm.noCost ? '' : deliverableForm.cost} onChange={(e) => setDeliverableForm((p) => ({ ...p, cost: e.target.value }))} />
                {/* Free from the influencer (or our own work) while the client still pays: not a missing cost. */}
                <label className="flex items-center gap-1.5 pt-1 text-xs text-muted-foreground">
                  <Checkbox checked={deliverableForm.noCost} onCheckedChange={(v) => setDeliverableForm((p) => ({ ...p, noCost: v === true, cost: v === true ? '' : p.cost }))} />
                  {tr('No cost to us (free)', 'بدون تكلفة علينا (مجاني)')}
                </label>
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="deliverable-discount" className="text-xs text-muted-foreground">{tr('Client discount (optional)', 'خصم للعميل (اختياري)')}</Label>
              <div className="flex gap-2">
                <Input id="deliverable-discount" type="number" min="0" step="0.001" placeholder="0" value={deliverableForm.discount}
                  onChange={(e) => setDeliverableForm((p) => ({ ...p, discount: e.target.value }))} />
                <Select value={deliverableForm.discountType} onValueChange={(v: 'amount' | 'percent') => setDeliverableForm((p) => ({ ...p, discountType: v }))}>
                  <SelectTrigger className="w-28" aria-label={tr('Discount type', 'نوع الخصم')}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="amount">{tr('Amount', 'مبلغ')}</SelectItem>
                    <SelectItem value="percent">%</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {Number(deliverableForm.price) > 0 && Number(deliverableForm.discount) > 0 && (
                <p className="text-[11px] text-muted-foreground">
                  {tr('Client pays', 'يدفع العميل')}: {money(deliverableNet(Number(deliverableForm.price), Number(deliverableForm.discount), deliverableForm.discountType))}
                </p>
              )}
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">{t('campaignsPage.fulfilledByLabel')}</Label>
              <Select value={deliverableForm.fulfillment} onValueChange={(v: 'Internal' | 'External') => setDeliverableForm((p) => ({ ...p, fulfillment: v, vendorContactId: v === 'Internal' ? '' : p.vendorContactId }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Internal">{t('campaignsPage.fulfillmentInternal')}</SelectItem>
                  <SelectItem value="External">{t('campaignsPage.fulfillmentExternal')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {deliverableForm.fulfillment === 'External' && (
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">{t('campaignsPage.deliverableVendorPh')}</Label>
                <Combobox
                  options={personOptions}
                  value={deliverableForm.vendorContactId}
                  onValueChange={(v) => setDeliverableForm((p) => {
                    // Their rate card fills the prices still empty; both stay editable.
                    const rate = rateOf(v);
                    if (rate == null) return { ...p, vendorContactId: v };
                    return { ...p, vendorContactId: v, cost: p.cost || String(rate), price: p.price || String(rate) };
                  })}
                  placeholder={t('campaignsPage.deliverableVendorPh')}
                  searchPlaceholder={t('campaignsPage.deliverableVendorPh')}
                />
              </div>
            )}
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">{tr('Status', 'الحالة')}</Label>
              <Select value={deliverableForm.status} onValueChange={(v: CampaignDeliverableStatus) => setDeliverableForm((p) => ({ ...p, status: v }))}>
                <SelectTrigger aria-label={tr('Status', 'الحالة')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {campaignDeliverableStatuses.map((s) => (
                    <SelectItem key={s} value={s}>{campaignStatusLabel(s)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="deliverable-replaces" className="text-xs text-muted-foreground">{tr('Replaces (optional)', 'بديل عن (اختياري)')}</Label>
              <Input id="deliverable-replaces" maxLength={120} value={deliverableForm.replacesName}
                placeholder={tr('Name on the client invoice', 'الاسم الموجود في فاتورة العميل')}
                onChange={(e) => setDeliverableForm((p) => ({ ...p, replacesName: e.target.value }))} />
              <p className="text-[11px] text-muted-foreground">
                {tr('For your team only. With no client price, it is not added to the client invoice.', 'لفريقكم فقط. وبدون سعر عميل لا يُضاف إلى فاتورة العميل.')}
              </p>
            </div>
            {selectedCampaign?.invoiceLocked && (
              <p className="rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                {tr('The client invoice is fixed: nothing here changes it.', 'فاتورة العميل مثبتة: لا شيء هنا يغيرها.')}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeliverableDialogOpen(false)}>{t('common.cancel')}</Button>
            <Button disabled={addingDeliverable || !deliverableForm.title.trim() || (deliverableForm.fulfillment === 'External' && !deliverableForm.vendorContactId)} onClick={async () => {
              if (!selectedCampaign || !deliverableForm.title.trim()) return;
              if (deliverableForm.fulfillment === 'External' && !deliverableForm.vendorContactId) {
                toast({ variant: 'destructive', title: t('campaignsPage.vendorRequiredTitle'), description: t('campaignsPage.vendorRequiredDesc') });
                return;
              }
              if (deliverableForm.fulfillment === 'External' && !deliverableForm.noCost && !(Number(deliverableForm.cost) > 0)) {
                const ok = await confirm({
                  title: tr('No vendor cost?', 'بدون تكلفة مورد؟'),
                  description: tr(
                    'This deliverable is done by an outside vendor but has no Vendor Cost, so no vendor bill can be made for it. Save without a cost?',
                    'هذا المُخرَج ينفذه مورد خارجي لكن بدون تكلفة مورد، فلن تصدر له فاتورة مورد. حفظ بدون تكلفة؟',
                  ),
                  confirmText: tr('Save without cost', 'حفظ بدون تكلفة'),
                  cancelText: tr('Add the cost', 'إضافة التكلفة'),
                });
                if (!ok) return;
              }
              setAddingDeliverable(true);
              try {
                const fields = {
                  title: deliverableForm.title.trim(),
                  platform: deliverableForm.platform || undefined,
                  dueDate: deliverableForm.dueDate ? new Date(deliverableForm.dueDate) : undefined,
                  price: deliverableForm.price ? Number(deliverableForm.price) : undefined,
                  cost: deliverableForm.cost ? Number(deliverableForm.cost) : undefined,
                  fulfillment: deliverableForm.fulfillment,
                  vendorContactId: deliverableForm.fulfillment === 'External' ? (deliverableForm.vendorContactId || undefined) : undefined,
                  replacesName: deliverableForm.replacesName.trim() || undefined,
                  status: deliverableForm.status,
                  discount: Number(deliverableForm.discount) > 0 ? Number(deliverableForm.discount) : undefined,
                  discountType: deliverableForm.discountType,
                  noCost: deliverableForm.noCost,
                };
                if (editingDeliverable) {
                  // Emptied number fields are sent as 0 so they really clear.
                  await updateCampaignDeliverable(editingDeliverable.id, {
                    ...fields,
                    platform: fields.platform ?? '',
                    replacesName: fields.replacesName ?? '',
                    discount: fields.discount ?? 0,
                    price: fields.price ?? 0,
                    cost: fields.cost ?? 0,
                  });
                } else {
                  await createCampaignDeliverable(selectedCampaign.id, fields);
                }
                setDeliverableForm(emptyDeliverableForm);
                setEditingDeliverable(null);
                setDeliverableDialogOpen(false);
                await loadExecution(selectedCampaign.id);
              } catch (error: any) {
                toast({ variant: 'destructive', title: editingDeliverable ? tr('Could not save the deliverable', 'تعذر حفظ المُخرَج') : t('campaignsPage.toastCreateFailed'), description: error?.message });
              } finally {
                setAddingDeliverable(false);
              }
            }}>
              {editingDeliverable ? t('common.save', 'Save') : <><Plus className="me-1.5 h-3.5 w-3.5" /> {t('campaignsPage.add')}</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add assignment dialog */}
      <Dialog open={assignmentDialogOpen} onOpenChange={setAssignmentDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-primary" /> {t('campaignsPage.addAssignment')}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label>{t('campaignsPage.selectContact')} <span className="text-destructive">*</span></Label>
              <Combobox
                options={personOptions}
                value={assignmentForm.contactId}
                onValueChange={(v) => setAssignmentForm((p) => {
                  const rate = rateOf(v);
                  return { ...p, contactId: v, agreedRate: p.agreedRate || (rate != null ? String(rate) : '') };
                })}
                placeholder={t('campaignsPage.selectContact')}
                searchPlaceholder={t('campaignsPage.selectContact')}
              />
            </div>
            <Select value={assignmentForm.role} onValueChange={(v: ContactRoleType) => setAssignmentForm((p) => ({ ...p, role: v }))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="Influencer">{t('campaignsPage.roleInfluencer')}</SelectItem>
                <SelectItem value="Vendor">{t('campaignsPage.roleVendor')}</SelectItem>
                <SelectItem value="Partner">{t('campaignsPage.rolePartner')}</SelectItem>
              </SelectContent>
            </Select>
            <Input type="number" placeholder={t('campaignsPage.agreedRatePh')} value={assignmentForm.agreedRate} onChange={(e) => setAssignmentForm((p) => ({ ...p, agreedRate: e.target.value }))} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAssignmentDialogOpen(false)}>{t('common.cancel')}</Button>
            <Button disabled={!assignmentForm.contactId} onClick={async () => {
              if (!selectedCampaign || !assignmentForm.contactId) return;
              await createCampaignAssignment(selectedCampaign.id, {
                contactId: assignmentForm.contactId,
                role: assignmentForm.role,
                agreedRate: assignmentForm.agreedRate ? Number(assignmentForm.agreedRate) : undefined,
                status: 'Confirmed',
              });
              setAssignmentForm({ contactId: '', role: 'Influencer', agreedRate: '' });
              setAssignmentDialogOpen(false);
              await loadExecution(selectedCampaign.id);
            }}>
              <Plus className="me-1.5 h-3.5 w-3.5" /> {t('campaignsPage.assign')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add expense dialog */}
      <Dialog open={expenseDialogOpen} onOpenChange={setExpenseDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <DollarSign className="h-5 w-5 text-primary" /> {t('campaignsPage.addExpense')}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label>{t('campaignsPage.expenseDescPh')} <span className="text-destructive">*</span></Label>
              <Input placeholder={t('campaignsPage.expenseDescPh')} value={expenseForm.description} onChange={(e) => setExpenseForm((p) => ({ ...p, description: e.target.value }))} />
            </div>
            <Input type="number" placeholder={t('campaignsPage.expenseAmountPh')} value={expenseForm.amount} onChange={(e) => setExpenseForm((p) => ({ ...p, amount: e.target.value }))} />
            <Input type="date" value={expenseForm.expenseDate} onChange={(e) => setExpenseForm((p) => ({ ...p, expenseDate: e.target.value }))} />
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input type="checkbox" checked={expenseForm.billable} className="rounded" onChange={(e) => setExpenseForm((p) => ({ ...p, billable: e.target.checked }))} />
              <span className="text-muted-foreground">{t('campaignsPage.billableLabel')}</span>
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setExpenseDialogOpen(false)}>{t('common.cancel')}</Button>
            <Button disabled={!expenseForm.description.trim()} onClick={async () => {
              if (!selectedCampaign || !expenseForm.description.trim()) return;
              await createCampaignExpense(selectedCampaign.id, {
                description: expenseForm.description.trim(),
                amount: Number(expenseForm.amount || 0),
                expenseDate: expenseForm.expenseDate ? new Date(expenseForm.expenseDate) : undefined,
                billable: expenseForm.billable,
                status: 'Submitted',
              });
              setExpenseForm({ description: '', amount: '', expenseDate: '', billable: false });
              setExpenseDialogOpen(false);
              await loadExecution(selectedCampaign.id);
            }}>
              <Plus className="me-1.5 h-3.5 w-3.5" /> {t('campaignsPage.addExpense')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </CampaignsShell>
  );
}

// ─── Vendor Requests Page ─────────────────────────────────────────────────────

/**
 * The new vendor/influencer request window. It writes to the company open
 * (inside a group page, the company CreateInGroup chose: `forCompanyId`).
 */
function NewVendorRequestDialog({ open, onOpenChange, onCreated, forCompanyId }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void | Promise<void>;
  forCompanyId?: string;
}) {
  const { selectedCompany } = useCompany();
  const { toast } = useToast();
  const { t } = useI18n();
  const [submitting, setSubmitting] = React.useState(false);
  const [form, setForm] = React.useState({
    name: '', role: 'Influencer' as 'Influencer' | 'Vendor', requestType: '',
    platform: '', handle: '', dueDate: '', cost: '', details: '',
  });
  const resetForm = () => setForm({ name: '', role: 'Influencer', requestType: '', platform: '', handle: '', dueDate: '', cost: '', details: '' });

  const submit = async () => {
    if (!selectedCompany || !form.name.trim()) return;
    setSubmitting(true);
    try {
      await createVendorRequest(selectedCompany.id, {
        name: form.name.trim(),
        role: form.role,
        requestType: form.requestType || undefined,
        platform: form.platform || undefined,
        handle: form.handle || undefined,
        dueDate: form.dueDate ? new Date(form.dueDate) : undefined,
        cost: form.cost ? Number(form.cost) : undefined,
        details: form.details || undefined,
      });
      resetForm();
      onOpenChange(false);
      await onCreated();
      toast({ title: t('vendorRequestsPage.toastSubmitted') });
    } catch (error: any) {
      toast({ variant: 'destructive', title: t('vendorRequestsPage.toastSubmitFailed'), description: error?.message });
    } finally { setSubmitting(false); }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) resetForm(); onOpenChange(v); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserRoundSearch className="h-5 w-5 text-primary" /> {t('vendorRequestsPage.dialogNewTitle')}
          </DialogTitle>
          <ForCompanyLine companyId={forCompanyId} />
        </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t('vendorRequestsPage.fieldName')} <span className="text-destructive">*</span></Label>
                <Input placeholder={t('vendorRequestsPage.fieldNamePh')} value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>{t('vendorRequestsPage.fieldRole')}</Label>
                <Select value={form.role} onValueChange={(v: 'Influencer' | 'Vendor') => setForm((p) => ({ ...p, role: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Influencer">{t('vendorRequestsPage.roleInfluencer')}</SelectItem>
                    <SelectItem value="Vendor">{t('vendorRequestsPage.roleVendor')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t('vendorRequestsPage.fieldPlatform')}</Label>
                <Select value={form.platform || '__none__'} onValueChange={(v) => setForm((p) => ({ ...p, platform: v === '__none__' ? '' : v }))}>
                  <SelectTrigger><SelectValue placeholder={t('vendorRequestsPage.fieldPlatformPh')} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">—</SelectItem>
                    {CAMPAIGN_PLATFORMS.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{t('vendorRequestsPage.fieldHandle')}</Label>
                <Input placeholder={t('vendorRequestsPage.fieldHandlePh')} value={form.handle} onChange={(e) => setForm((p) => ({ ...p, handle: e.target.value }))} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t('vendorRequestsPage.fieldType')}</Label>
                <Input placeholder={t('vendorRequestsPage.fieldTypePh')} value={form.requestType} onChange={(e) => setForm((p) => ({ ...p, requestType: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>{t('vendorRequestsPage.fieldEstCost')}</Label>
                <Input type="number" placeholder="0.00" value={form.cost} onChange={(e) => setForm((p) => ({ ...p, cost: e.target.value }))} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>{t('vendorRequestsPage.fieldDueDate')}</Label>
              <Input type="date" value={form.dueDate} onChange={(e) => setForm((p) => ({ ...p, dueDate: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>{t('vendorRequestsPage.fieldDetails')}</Label>
              <Textarea placeholder={t('vendorRequestsPage.fieldDetailsPh')} value={form.details} onChange={(e) => setForm((p) => ({ ...p, details: e.target.value }))} rows={3} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { resetForm(); onOpenChange(false); }}>{t('common.cancel')}</Button>
            <Button onClick={submit} disabled={submitting || !form.name.trim()}>
              {submitting ? t('vendorRequestsPage.submitting') : t('vendorRequestsPage.submitRequest')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
  );
}

export function VendorRequestsPage() {
  const { selectedCompany, loading } = useCrmBaseData();
  const { amount, amountIn } = useCompanyCurrency();
  const { toast } = useToast();
  const { t } = useI18n();
  const vendorStatusLabel = (s: string) => t(`vendorRequestsPage.status${s.replace(/\s/g, '')}`, s);
  // A group shown whole: every company's requests in one list, each cost in its company's currency.
  const { inTree, read } = useAcross();
  const skipOff = useModuleSkip();
  const currencyOf = useCurrencyOf();
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);
  const loadTicket = React.useRef(0);
  const [requests, setRequests] = React.useState<VendorRequest[]>([]);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [rejectDialogItem, setRejectDialogItem] = React.useState<VendorRequest | null>(null);
  const [rejectNote, setRejectNote] = React.useState('');

  const load = React.useCallback(async () => {
    if (!selectedCompany) return setRequests([]);
    // Only the newest load lands: an answer for an earlier scope is dropped.
    const ticket = ++loadTicket.current;
    try {
      if (inTree) {
        const { rows, missing: refused } = await read((id) => getVendorRequests(id), skipOff('crm'));
        if (ticket !== loadTicket.current) return;
        setRequests([...rows].sort((x, y) => new Date(y.createdAt ?? 0).getTime() - new Date(x.createdAt ?? 0).getTime()));
        setMissing(refused);
        return;
      }
      const data = await getVendorRequests(selectedCompany.id);
      if (ticket !== loadTicket.current) return;
      setRequests(data);
      setMissing([]);
    }
    catch (error: any) { if (ticket === loadTicket.current) toast({ variant: 'destructive', title: t('vendorRequestsPage.toastLoadFailed'), description: error?.message }); }
  }, [selectedCompany, toast, t, inTree, read, skipOff]);

  React.useEffect(() => { load(); }, [load]);

  const handleReject = async () => {
    if (!rejectDialogItem) return;
    await updateVendorRequestStatus(rejectDialogItem.id, 'Rejected', rejectNote || undefined);
    setRejectDialogItem(null);
    setRejectNote('');
    await load();
  };

  if (!selectedCompany) return (
    <SectionPageShell title={t('vendorRequestsPage.title')} description={t('vendorRequestsPage.shortDescription')}>
      <SectionEmptyState title={t('crm.chooseCompany')} description={t('vendorRequestsPage.chooseCompanyDesc')} />
    </SectionPageShell>
  );

  const pending = requests.filter((r) => ['New', 'Under Review'].includes(r.status)).length;
  const approved = requests.filter((r) => r.status === 'Approved').length;
  const rejected = requests.filter((r) => r.status === 'Rejected').length;

  return (
    <SectionPageShell title={t('vendorRequestsPage.title')} description={t('vendorRequestsPage.description')}>
      <MissingCompanies missing={missing} />
      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatCard icon={AlertCircle} label={t('vendorRequestsPage.statPending')} value={pending} color={pending > 0 ? 'text-yellow-600 dark:text-yellow-400' : 'text-foreground'} />
        <StatCard icon={CheckCircle2} label={t('vendorRequestsPage.statApproved')} value={approved} color="text-green-600 dark:text-green-400" />
        <StatCard icon={XCircle} label={t('vendorRequestsPage.statRejected')} value={rejected} color="text-red-600 dark:text-red-400" />
      </div>

      {/* Toolbar */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{(requests.length !== 1 ? t('vendorRequestsPage.countPlural') : t('vendorRequestsPage.countSingular')).replace('{count}', String(requests.length))}</p>
        <CreateInGroup
          permission="crm.create"
          label={t('vendorRequestsPage.newRequest')}
          outside={(
            <Button onClick={() => setDialogOpen(true)} data-tutorial="vendor-requests-create">
              <Plus className="me-2 h-4 w-4" /> {t('vendorRequestsPage.newRequest')}
            </Button>
          )}
        >
          {({ open, onOpenChange, companyId }) => (
            <NewVendorRequestDialog open={open} onOpenChange={onOpenChange} onCreated={load} forCompanyId={companyId} />
          )}
        </CreateInGroup>
      </div>

      {/* Table */}
      <div className="rounded-xl border overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="">
              <TableHead>{t('vendorRequestsPage.colRequest')}</TableHead>
              <TableHead>{t('vendorRequestsPage.colType')}</TableHead>
              <TableHead>{t('vendorRequestsPage.colPlatformHandle')}</TableHead>
              <TableHead>{t('vendorRequestsPage.colDue')}</TableHead>
              <TableHead>{t('vendorRequestsPage.colEstCost')}</TableHead>
              <TableHead>{t('common.status')}</TableHead>
              <TableHead className="text-right">{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && [...Array(3)].map((_, i) => (
              <TableRow key={i}><TableCell colSpan={7}><Skeleton className="h-8 w-full" /></TableCell></TableRow>
            ))}
            {!loading && requests.map((item) => (
              <TableRow key={item.id} className="hover:bg-muted/30 transition-colors">
                <TableCell>
                  <div className="font-semibold text-sm">{item.name}</div>
                  <CompanyLabel companyId={item.companyId} />
                  <div className="text-xs text-muted-foreground">
                    {item.role}{item.requestedByName ? ` · ${t('vendorRequestsPage.requestedBy').replace('{name}', item.requestedByName)}` : ''}
                  </div>
                </TableCell>
                <TableCell className="text-sm">{item.requestType || '—'}</TableCell>
                <TableCell className="text-sm">
                  {item.platform && <span className="font-medium">{item.platform}</span>}
                  {item.handle && <span className="text-muted-foreground"> @{item.handle}</span>}
                  {!item.platform && !item.handle && '—'}
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  {item.dueDate ? new Date(item.dueDate).toLocaleDateString() : '—'}
                </TableCell>
                <TableCell className="text-sm font-medium">{item.cost ? (inTree ? amountIn(item.cost, currencyOf(item.companyId)) : amount(item.cost)) : '—'}</TableCell>
                <TableCell><ColorBadge status={item.status} map={vendorStatusColor} label={vendorStatusLabel(item.status)} /></TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1">
                    {['New', 'Under Review'].includes(item.status) && (
                      <>
                        <Button size="sm" className="h-7 gap-1 text-xs bg-green-600 hover:bg-green-700 text-white"
                          onClick={async () => { await updateVendorRequestStatus(item.id, 'Approved'); await load(); }}>
                          <CheckCircle2 className="h-3 w-3" /> {t('vendorRequestsPage.actionApprove')}
                        </Button>
                        <Button size="sm" variant="outline" className="h-7 gap-1 text-xs text-red-600 dark:text-red-400 border-red-200 dark:border-red-500/30 hover:bg-red-50 dark:hover:bg-red-500/10"
                          onClick={() => { setRejectDialogItem(item); setRejectNote(''); }}>
                          <XCircle className="h-3 w-3" /> {t('vendorRequestsPage.actionReject')}
                        </Button>
                      </>
                    )}
                    {item.status !== 'Archived' && (
                      <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                        onClick={async () => { await deleteVendorRequest(item.id); await load(); }}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {!loading && requests.length === 0 && (
              <TableRow><TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                {t('vendorRequestsPage.emptyState')}
              </TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {/* Create dialog */}
      <NewVendorRequestDialog open={dialogOpen} onOpenChange={setDialogOpen} onCreated={load} />

      {/* Reject with reason dialog */}
      <Dialog open={!!rejectDialogItem} onOpenChange={(v) => { if (!v) { setRejectDialogItem(null); setRejectNote(''); } }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-600 dark:text-red-400">
              <XCircle className="h-5 w-5" /> {t('vendorRequestsPage.rejectTitle')}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-sm text-muted-foreground">
              {t('vendorRequestsPage.rejectingFor')} <span className="font-medium text-foreground">{rejectDialogItem?.name}</span>.
            </p>
            <div className="space-y-1.5">
              <Label>{t('vendorRequestsPage.rejectReasonLabel')}</Label>
              <Textarea placeholder={t('vendorRequestsPage.rejectReasonPh')} value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} rows={3} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setRejectDialogItem(null); setRejectNote(''); }}>{t('common.cancel')}</Button>
            <Button variant="destructive" onClick={handleReject}>{t('vendorRequestsPage.confirmRejection')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SectionPageShell>
  );
}

// ─── Commissions Page ─────────────────────────────────────────────────────────

export function CommissionsPage() {
  const { selectedCompany, loading } = useCrmBaseData();
  const { amount } = useCompanyCurrency();
  const { toast } = useToast();
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const [commissions, setCommissions] = React.useState<Commission[]>([]);

  const load = React.useCallback(async () => {
    if (!selectedCompany) return setCommissions([]);
    try { setCommissions(await getCommissions(selectedCompany.id)); }
    catch (error: any) { toast({ variant: 'destructive', title: tr('Could not load commissions', 'تعذّر تحميل العمولات'), description: error?.message }); }
  }, [selectedCompany, toast]); // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(() => { load(); }, [load]);

  if (!selectedCompany) return (
    <SectionPageShell title={tr('Commissions', 'العمولات')} description={tr('Review and pay team commissions.', 'مراجعة وصرف عمولات الفريق.')}>
      <SectionEmptyState title={tr('Choose a company', 'اختر شركة')} description={tr('Commissions are company-specific.', 'العمولات خاصة بكل شركة.')} />
    </SectionPageShell>
  );

  const draftTotal = commissions.filter((c) => c.status === 'Draft').reduce((s, c) => s + c.amount, 0);
  const approvedTotal = commissions.filter((c) => c.status === 'Approved').reduce((s, c) => s + c.amount, 0);
  const paidTotal = commissions.filter((c) => c.status === 'Paid').reduce((s, c) => s + c.amount, 0);

  return (
    <SectionPageShell title={tr('Commissions', 'العمولات')} description={tr('Approve and pay commissions generated from won opportunities.', 'اعتماد وصرف العمولات الناتجة عن الفرص المكسوبة.')}>
      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatCard icon={BadgeDollarSign} label={tr('Draft', 'مسودة')} value={amount(draftTotal)} sub={`${commissions.filter((c) => c.status === 'Draft').length} ${tr('entries', 'إدخالات')}`} color="text-muted-foreground" />
        <StatCard icon={CheckCircle2} label={tr('Approved', 'معتمدة')} value={amount(approvedTotal)} sub={`${commissions.filter((c) => c.status === 'Approved').length} ${tr('entries', 'إدخالات')}`} color="text-blue-600 dark:text-blue-400" />
        <StatCard icon={TrendingUp} label={tr('Paid Out', 'المصروفة')} value={amount(paidTotal)} sub={`${commissions.filter((c) => c.status === 'Paid').length} ${tr('entries', 'إدخالات')}`} color="text-green-600 dark:text-green-400" />
      </div>

      {/* Table */}
      <div className="rounded-xl border overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="">
              <TableHead>{tr('Service', 'الخدمة')}</TableHead>
              <TableHead>{tr('Team Member', 'عضو الفريق')}</TableHead>
              <TableHead>{tr('Basis', 'الأساس')}</TableHead>
              <TableHead>{tr('Commission', 'العمولة')}</TableHead>
              <TableHead>{tr('Status', 'الحالة')}</TableHead>
              <TableHead className="text-right">{tr('Actions', 'الإجراءات')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && [...Array(3)].map((_, i) => (
              <TableRow key={i}><TableCell colSpan={6}><Skeleton className="h-8 w-full" /></TableCell></TableRow>
            ))}
            {!loading && commissions.map((item) => (
              <TableRow key={item.id} className="hover:bg-muted/30 transition-colors">
                <TableCell className="font-medium text-sm">{item.serviceType}</TableCell>
                <TableCell className="text-sm">{item.userName || '—'}</TableCell>
                <TableCell className="text-sm text-muted-foreground">{amount(item.basisAmount)}</TableCell>
                <TableCell className="font-semibold text-sm">{amount(item.amount)}</TableCell>
                <TableCell><ColorBadge status={item.status} map={commissionStatusColor} label={item.status === 'Draft' ? tr('Draft', 'مسودة') : item.status === 'Approved' ? tr('Approved', 'معتمدة') : item.status === 'Paid' ? tr('Paid', 'مدفوعة') : item.status} /></TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1">
                    {item.status === 'Draft' && (
                      <Button size="sm" variant="outline" className="h-7 gap-1 text-xs"
                        onClick={async () => { await updateCommissionStatus(item.id, 'Approved'); await load(); }}>
                        <CheckCircle2 className="h-3 w-3" /> {tr('Approve', 'اعتماد')}
                      </Button>
                    )}
                    {item.status === 'Approved' && (
                      <Button size="sm" className="h-7 gap-1 text-xs bg-green-600 hover:bg-green-700 text-white"
                        onClick={async () => { await updateCommissionStatus(item.id, 'Paid'); await load(); }}>
                        <BadgeDollarSign className="h-3 w-3" /> {tr('Mark Paid', 'تحديد كمصروفة')}
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {!loading && commissions.length === 0 && (
              <TableRow><TableCell colSpan={6} className="h-32 text-center text-muted-foreground">
                {tr('No commissions yet. Commissions are generated from won opportunities.', 'لا توجد عمولات بعد. تُنشأ العمولات من الفرص المكسوبة.')}
              </TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </SectionPageShell>
  );
}

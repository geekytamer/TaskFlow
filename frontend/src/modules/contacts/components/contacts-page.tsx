'use client';

import { displayName } from '@/lib/display-name';
import { useCompanyScope } from '@/context/company-scope-context';
import { fanOut, type MissingCompany } from '@/lib/fan-out';
import { bookCount, bookOwnerOf, oncePerContact, sharesGroupBook } from '@/lib/contact-book';
import { BookDuplicates } from './book-duplicates';
import { LinkMenuItems, LinkedCompanies, useFolded } from '@/modules/groups/components/linked-records';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import { CreateTargetSelect, useCreateTarget } from '@/modules/groups/components/company-picker';
import * as React from 'react';
import { LinkSuggestions } from '@/modules/groups/components/link-suggestions';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useCompany } from '@/context/company-context';
import { useI18n } from '@/context/i18n-context';
import { usePermissions } from '@/context/permissions-context';
import { HiddenValue } from '@/components/hidden-value';
import { useToast } from '@/hooks/use-toast';
import { SectionEmptyState } from '@/modules/operations/components/section-empty-state';
import { SectionPageShell } from '@/modules/operations/components/section-page-shell';
import { CsvImportExport } from '@/components/ui/csv-import-export';
import { CustomFieldsForm } from '@/components/ui/custom-fields-form';
import { getCustomFieldDefinitions, type CustomFieldDefinition } from '@/services/customFieldService';
import {
  createContact,
  getContacts,
  updateContact,
  deleteContact,
  addContactRole,
  removeContactRole,
  influencerPlatforms,
  type Contact,
  type ContactRoleType,
  type InfluencerAccount,
} from '@/services/contactService';

const makeId = () =>
  (typeof crypto !== 'undefined' && 'randomUUID' in crypto)
    ? crypto.randomUUID()
    : `acct-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
import {
  patchContactCrm,
  getContactActivities,
  leadStatuses,
  leadSources,
  contactPriorities,
  type LeadStatus,
  type LeadSource,
  type ContactPriority,
  type CrmActivity,
} from '@/services/crmService';
import { getUsersByCompany } from '@/services/userService';
import type { User as UserType } from '@/modules/users/types';
import { LogActivityDialog } from '@/modules/crm/components/log-activity-dialog';
import { ActivityFeed } from '@/modules/crm/components/activity-feed';
import { Building2, User, Plus, Search, MoreHorizontal, Pencil, Trash2, Phone, CalendarClock, Lock, Globe, Eye } from 'lucide-react';
import Link from 'next/link';
import {
  ALL_ROLES,
  ROLE_COLORS,
  ContactFormFields,
  emptyContactForm as emptyForm,
  contactToForm,
  buildContactPayload,
  type ContactForm,
} from './contact-form-fields';
import { useLiveRefresh } from '@/lib/live';
import { contactInUse, describeBlockers } from '../lib/contact-in-use';
import { findDuplicates, isFollowupLate, matchesContactSearch, matchesQuickFilter, type QuickFilter } from '../lib/contact-list';
import { dayText, quickLinks, sinceText } from '../lib/contact-finance';
import { Checkbox } from '@/components/ui/checkbox';
import { MessageCircle, Users as UsersIcon, X as XIcon, AlertTriangle } from 'lucide-react';

const LEAD_STATUS_COLORS: Record<LeadStatus, string> = {
  New: 'bg-sky-100 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300',
  Qualified: 'bg-indigo-100 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
  'Follow-up': 'bg-orange-100 dark:bg-orange-500/15 text-orange-700 dark:text-orange-300',
  Proposal: 'bg-yellow-100 dark:bg-yellow-500/15 text-yellow-700 dark:text-yellow-300',
  Won: 'bg-green-100 dark:bg-green-500/15 text-green-700 dark:text-green-300',
  Lost: 'bg-red-100 dark:bg-red-500/15 text-red-700 dark:text-red-300',
  Archived: 'bg-muted text-muted-foreground',
};

const PRIORITY_COLORS: Record<ContactPriority, string> = {
  High: 'text-red-600 dark:text-red-400',
  Medium: 'text-orange-500',
  Low: 'text-muted-foreground/70',
};


export function ContactsPage() {
  const { selectedCompany, currentUser, companies } = useCompany();
  const { t, language } = useI18n();
  // Rate cards are a sensitive field: no input without edit, "Hidden" without view.
  const { can, field } = usePermissions();
  const rateCards = field('rate_cards');
  const { toast } = useToast();
  const [contacts, setContacts] = React.useState<Contact[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [search, setSearch] = React.useState('');
  const [roleFilter, setRoleFilter] = React.useState<ContactRoleType | 'All'>('All');
  const [quickFilter, setQuickFilter] = React.useState<QuickFilter>('all');
  // Select many, then assign an owner to all of them.
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [bulkOwner, setBulkOwner] = React.useState('');
  const [bulkSaving, setBulkSaving] = React.useState(false);
  // Contacts that look like the one being added: shown before it is created.
  const [duplicates, setDuplicates] = React.useState<ReturnType<typeof findDuplicates>>([]);

  // Create / Edit / Delete
  const [openCreate, setOpenCreate] = React.useState(false);
  const [createForm, setCreateForm] = React.useState<ContactForm>(emptyForm());
  const [customFieldDefs, setCustomFieldDefs] = React.useState<CustomFieldDefinition[]>([]);
  const [createCustomValues, setCreateCustomValues] = React.useState<Record<string, unknown>>({});
  const [saving, setSaving] = React.useState(false);
  const [editingContact, setEditingContact] = React.useState<Contact | null>(null);
  const [editForm, setEditForm] = React.useState<ContactForm>(emptyForm());
  const [deletingContact, setDeletingContact] = React.useState<Contact | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  // A group shown whole lists every company's contacts; a new one goes to the chosen company.
  const { companyIds } = useCompanyScope();
  const scopeKey = companyIds.join(',');
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);
  const createTarget = useCreateTarget('contacts.create');
  // A group's companies share one contact book: a new contact goes to the book, nobody picks a company.
  const oneBook = bookCount(companies, createTarget.choices) <= 1;
  const sameBook = (a: string, b: string) => bookOwnerOf(companies, a) === bookOwnerOf(companies, b);
  // A contact kept by a group's book is every company's already: nothing to copy or link.
  const inGroupBook = (companyId: string) => sharesGroupBook(companies, companyId);
  const bookAskIn = createTarget.choices[0] ?? selectedCompany?.id ?? '';

  // People to own a contact, per company: an owner comes from the contact's own company.
  const [usersByCompany, setUsersByCompany] = React.useState<Record<string, UserType[]>>({});
  React.useEffect(() => {
    if (!scopeKey) return;
    let active = true;
    Promise.all(scopeKey.split(',').map(async (id) => [id, await getUsersByCompany(id).catch(() => [] as UserType[])] as const))
      .then((pairs) => { if (active) setUsersByCompany(Object.fromEntries(pairs)); });
    return () => { active = false; };
  }, [scopeKey]);

  // CRM panel (side sheet)
  const [crmContact, setCrmContact] = React.useState<Contact | null>(null);
  const [crmActivities, setCrmActivities] = React.useState<CrmActivity[]>([]);
  const [crmLoading, setCrmLoading] = React.useState(false);
  const [logActivityOpen, setLogActivityOpen] = React.useState(false);
  const [crmForm, setCrmForm] = React.useState({
    leadStatus: '', leadSource: '', priority: '', ownerUserId: '', nextFollowupDate: '', nextFollowupNote: '',
    // influencer fields
    influencerPlatform: '', influencerHandle: '', influencerNiche: '',
    followerCount: '', engagementRate: '', rateCardAmount: '', location: '', availabilityStatus: '',
    visibility: 'Public' as 'Public' | 'Private',
  });
  const [accounts, setAccounts] = React.useState<InfluencerAccount[]>([]);
  const addAccount = () => setAccounts(prev => [...prev, { id: makeId(), platform: 'Instagram' }]);
  const updateAccount = (id: string, patch: Partial<InfluencerAccount>) =>
    setAccounts(prev => prev.map(a => a.id === id ? { ...a, ...patch } : a));
  const removeAccount = (id: string) => setAccounts(prev => prev.filter(a => a.id !== id));

  React.useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!scopeKey) { setContacts([]); setLoading(false); return; }
      setLoading(true);
      try {
        const data = await fanOut(scopeKey.split(','), (id) => getContacts(id));
        // Every company of a group's book answers with the same contacts: each once.
        if (!cancelled) { setContacts(oncePerContact(data.rows)); setMissing(data.missing); }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [scopeKey]);

  const reloadContacts = React.useCallback(async () => {
    if (!scopeKey) return;
    const data = await fanOut(scopeKey.split(','), (id) => getContacts(id));
    setContacts(oncePerContact(data.rows));
    setMissing(data.missing);
  }, [scopeKey]);

  // Colleagues' changes show up without reloading.
  useLiveRefresh(['contacts', 'clients', 'suppliers', 'influencers', 'opportunities'], () => reloadContacts().catch(() => undefined));

  React.useEffect(() => {
    // The fields of the company a new contact goes to.
    if (!createTarget.target) { setCustomFieldDefs([]); return; }
    let cancelled = false;
    getCustomFieldDefinitions(createTarget.target, 'contact')
      .then((defs) => { if (!cancelled) setCustomFieldDefs(defs); })
      .catch(() => { if (!cancelled) setCustomFieldDefs([]); });
    return () => { cancelled = true; };
  }, [createTarget.target]);

  // Management changes: the contact itself (PUT), its roles, its influencer profile, logged activities.
  const canManage = can('contacts.manage');
  const canEditInfluencer = (c: Contact) => canManage && ((c.roles ?? []) as ContactRoleType[]).includes('Influencer');

  const openCrmPanel = async (c: Contact) => {
    setCrmContact(c);
    setCrmForm({
      leadStatus: c.leadStatus ?? '',
      leadSource: c.leadSource ?? '',
      priority: c.priority ?? '',
      nextFollowupDate: c.nextFollowupDate ? c.nextFollowupDate.toISOString().split('T')[0] : '',
      nextFollowupNote: c.nextFollowupNote ?? '',
      ownerUserId: c.ownerUserId ?? '',
      visibility: c.visibility ?? 'Public',
      influencerPlatform: c.influencerPlatform ?? '',
      influencerHandle: c.influencerHandle ?? '',
      influencerNiche: c.influencerNiche ?? '',
      followerCount: c.followerCount?.toString() ?? '',
      engagementRate: c.engagementRate?.toString() ?? '',
      rateCardAmount: c.rateCardAmount?.toString() ?? '',
      location: c.location ?? '',
      availabilityStatus: c.availabilityStatus ?? '',
    });
    setAccounts(c.influencerAccounts ?? []);
    setCrmActivities([]);
    // The activity history is for management; others simply see none.
    if (!canManage) return;
    setCrmLoading(true);
    try {
      setCrmActivities(await getContactActivities(c.id, 30));
    } catch {
      setCrmActivities([]);
    } finally {
      setCrmLoading(false);
    }
  };

  const saveCrm = async () => {
    if (!crmContact) return;
    setSaving(true);
    try {
      // CRM fields: anyone who may edit the contact. An emptied field is sent as null to clear it.
      let updated = await patchContactCrm(crmContact.id, {
        leadStatus: (crmForm.leadStatus || null) as LeadStatus | null,
        leadSource: (crmForm.leadSource || null) as LeadSource | null,
        priority: (crmForm.priority || null) as ContactPriority | null,
        ownerUserId: crmForm.ownerUserId || null,
        ownerName: crmForm.ownerUserId
          ? ((usersByCompany[crmContact.companyId] ?? []).find(u => u.id === crmForm.ownerUserId)?.name ?? null)
          : null,
        nextFollowupDate: crmForm.nextFollowupDate ? new Date(crmForm.nextFollowupDate) : null,
        nextFollowupNote: crmForm.nextFollowupNote.trim() || null,
        visibility: crmForm.visibility,
      });
      // The influencer profile is a management change (PUT): sent only by those allowed,
      // so an employee's save no longer half-succeeds with an error.
      if (canEditInfluencer(crmContact)) {
        updated = await updateContact(crmContact.id, {
          influencerPlatform: crmForm.influencerPlatform || null,
          influencerHandle: crmForm.influencerHandle.trim() || null,
          influencerNiche: crmForm.influencerNiche.trim() || null,
          followerCount: crmForm.followerCount ? Number(crmForm.followerCount) : null,
          engagementRate: crmForm.engagementRate ? Number(crmForm.engagementRate) : null,
          ...(rateCards.edit ? { rateCardAmount: crmForm.rateCardAmount ? Number(crmForm.rateCardAmount) : null } : {}),
          location: crmForm.location.trim() || null,
          availabilityStatus: crmForm.availabilityStatus || null,
          influencerAccounts: accounts,
        });
      }
      setContacts(prev => prev.map(c => c.id === updated.id ? { ...c, ...updated } : c));
      setCrmContact(prev => (prev ? { ...prev, ...updated } : prev));
      toast({ title: t('contacts.updated') });
    } catch (error: any) {
      toast({
        title: t('common.error'),
        description: error?.status === 403
          ? (language === 'ar' ? 'لا تملك صلاحية تعديل هذه الجهة.' : 'You may not change this contact.')
          : undefined,
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  const filtered = React.useMemo(() => {
    let result = contacts;
    if (roleFilter !== 'All') result = result.filter(c => (c.roles as ContactRoleType[])?.includes(roleFilter as ContactRoleType));
    if (quickFilter !== 'all') result = result.filter(c => matchesQuickFilter(quickFilter, c, currentUser?.id));
    if (search.trim()) {
      // Both names, email, contact person, and any part of the phone (أحمد finds احمد; 9123 finds +968 9123 4567).
      result = result.filter(c => matchesContactSearch(search, c));
    }
    return result;
  }, [contacts, roleFilter, quickFilter, search, currentUser?.id]);
  // The same contact in several group companies is one row, led by the first one shown.
  const folded = useFolded(filtered);

  const quickCounts = React.useMemo(() => ({
    all: contacts.length,
    mine: contacts.filter(c => matchesQuickFilter('mine', c, currentUser?.id)).length,
    late: contacts.filter(c => matchesQuickFilter('late', c, currentUser?.id)).length,
    quiet: contacts.filter(c => matchesQuickFilter('quiet', c, currentUser?.id)).length,
  }), [contacts, currentUser?.id]);

  // Selection only holds contacts still on screen.
  React.useEffect(() => {
    setSelected(prev => {
      const visible = new Set(filtered.map(c => c.id));
      const next = new Set([...prev].filter(id => visible.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [filtered]);
  const toggleSelected = (id: string) => setSelected(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const selectedContacts = filtered.filter(c => selected.has(c.id));
  const selectedCompanies = [...new Set(selectedContacts.map(c => c.companyId))];

  const assignOwner = async () => {
    if (!bulkOwner || selectedContacts.length === 0 || selectedCompanies.length !== 1) return;
    const owner = (usersByCompany[selectedCompanies[0]] ?? []).find(u => u.id === bulkOwner);
    setBulkSaving(true);
    let done = 0;
    for (const c of selectedContacts) {
      try {
        await patchContactCrm(c.id, { ownerUserId: bulkOwner, ownerName: owner?.name ?? null });
        done += 1;
      } catch { /* counted below */ }
    }
    setBulkSaving(false);
    await reloadContacts().catch(() => undefined);
    setSelected(new Set());
    setBulkOwner('');
    const failed = selectedContacts.length - done;
    toast({
      title: language === 'ar' ? `تم تعيين ${displayName(owner, language)} مسؤولاً عن ${done} جهة` : `${displayName(owner, language)} now owns ${done} contact(s)`,
      description: failed ? (language === 'ar' ? `تعذّر تعديل ${failed}.` : `${failed} could not be changed.`) : undefined,
      variant: failed ? 'destructive' : undefined,
    });
  };

  const roleCounts = React.useMemo(() => {
    const counts: Record<string, number> = { All: contacts.length };
    ALL_ROLES.forEach(r => { counts[r] = contacts.filter(c => (c.roles as ContactRoleType[])?.includes(r)).length; });
    return counts;
  }, [contacts]);

  const handleCreate = async (allowDuplicate = false) => {
    if (!createTarget.target || !createForm.name.trim()) return;
    // Same phone, email or name already in this book: say so before adding a second one.
    if (!allowDuplicate) {
      const found = findDuplicates(createForm, contacts.filter(c => sameBook(c.companyId, createTarget.target)));
      if (found.length) { setDuplicates(found); return; }
    }
    setDuplicates([]);
    setSaving(true);
    try {
      const { roles: _roles, customFields: _custom, ...base } = buildContactPayload(createForm);
      const contact = await createContact({
        companyId: createTarget.target,
        ...base,
        name: base.name ?? createForm.name.trim(),
        legalName: createForm.legalName.trim() || undefined,
        contactPerson: createForm.contactPerson.trim() || undefined,
        email: createForm.email.trim() || undefined,
        phone: createForm.phone.trim() || undefined,
        address: createForm.address.trim() || undefined,
        taxNumber: createForm.taxNumber.trim() || undefined,
        notes: createForm.notes.trim() || undefined,
        roles: createForm.roles.length > 0 ? createForm.roles : undefined,
        customFields: Object.keys(createCustomValues).length > 0 ? createCustomValues : undefined,
      });
      setContacts(prev => [...prev, contact].sort((a, b) => a.name.localeCompare(b.name)));
      setOpenCreate(false);
      setDuplicates([]);
      setCreateForm(emptyForm());
      setCreateCustomValues({});
      toast({ title: t('contacts.created') });
    } catch (error: any) {
      toast({ title: error?.message || t('common.error'), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const handleUpdate = async () => {
    if (!editingContact || !editForm.name.trim()) return;
    setSaving(true);
    try {
      // Kind and both names from the shared form; roles go through their own routes below.
      const { roles: _roles, customFields: _custom, ...base } = buildContactPayload(editForm);
      let updated = await updateContact(editingContact.id, {
        ...base,
        // An emptied field is sent as null: the server clears it.
        legalName: editForm.legalName.trim() || null,
        contactPerson: editForm.contactPerson.trim() || null,
        email: editForm.email.trim() || null,
        phone: editForm.phone.trim() || null,
        address: editForm.address.trim() || null,
        taxNumber: editForm.taxNumber.trim() || null,
        notes: editForm.notes.trim() || null,
      });
      // Roles are managed via dedicated endpoints, not updateContact — sync the
      // diff so toggling Client/Lead/etc. on or off actually persists.
      const original = editingContact.roles ?? [];
      const next = editForm.roles ?? [];
      for (const role of next.filter(r => !original.includes(r))) {
        updated = await addContactRole(editingContact.id, role);
      }
      for (const role of original.filter(r => !next.includes(r))) {
        updated = await removeContactRole(editingContact.id, role);
      }
      setContacts(prev => prev.map(c => c.id === updated.id ? updated : c));
      setEditingContact(null);
      toast({ title: t('contacts.updated') });
    } catch {
      toast({ title: t('common.error'), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deletingContact) return;
    setDeleting(true);
    try {
      await deleteContact(deletingContact.id);
      setContacts(prev => prev.filter(c => c.id !== deletingContact.id));
      setDeletingContact(null);
      toast({ title: t('contacts.deleted') });
    } catch (error) {
      const blockers = contactInUse(error);
      toast({
        title: blockers
          ? (language === 'ar' ? 'لا يمكن حذف هذه الجهة' : 'This contact cannot be deleted')
          : t('common.error'),
        description: blockers ? describeBlockers(blockers, language) : undefined,
        variant: 'destructive',
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <SectionPageShell
      title={t('nav.contacts')}
      description={t('contacts.subtitle')}
      actions={
        <div className="flex flex-wrap items-center gap-2">
        {oneBook && inGroupBook(bookAskIn)
          ? <BookDuplicates companyId={bookAskIn} />
          : <LinkSuggestions kind="contact" onLinked={() => void reloadContacts()} />}
        {selectedCompany && !createTarget.inTree ? (
          <CsvImportExport
            exportPath={`/companies/${selectedCompany.id}/contacts/export`}
            exportFilename="contacts.csv"
            importPath={can('contacts.manage') ? `/companies/${selectedCompany.id}/contacts/import` : undefined}
            onImported={reloadContacts}
          />
        ) : null}
        {!oneBook && <CreateTargetSelect {...createTarget} />}
        {createTarget.target && <Dialog open={openCreate} onOpenChange={(o) => { setOpenCreate(o); if (!o) setDuplicates([]); }}>
          <DialogTrigger asChild>
            <Button size="sm" data-tutorial="contacts-create"><Plus className="h-4 w-4 me-1" />{t('contacts.create')}</Button>
          </DialogTrigger>
          <DialogContent className="max-w-lg">
            <DialogHeader><DialogTitle>{t('contacts.createTitle')}</DialogTitle></DialogHeader>
            <ContactFormFields form={createForm} setForm={setCreateForm} />
            {customFieldDefs.length > 0 && (
              <div className="space-y-2 border-t pt-3">
                <CustomFieldsForm
                  definitions={customFieldDefs}
                  values={createCustomValues}
                  onChange={setCreateCustomValues}
                />
              </div>
            )}
            {duplicates.length > 0 && (
              <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-500/40 dark:bg-amber-500/10" role="alert">
                <p className="flex items-center gap-1.5 font-medium text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4" />
                  {language === 'ar' ? 'يبدو أن هذه الجهة موجودة مسبقاً:' : 'This contact may already exist:'}
                </p>
                <ul className="space-y-1">
                  {duplicates.slice(0, 5).map(({ contact: d, reasons }) => (
                    <li key={d.id} className="flex items-center justify-between gap-2">
                      <span>
                        {d.name}
                        <span className="text-xs text-muted-foreground"> · {reasons.map(r => language === 'ar'
                          ? { phone: 'نفس الهاتف', email: 'نفس الإيميل', name: 'نفس الاسم' }[r]
                          : { phone: 'same phone', email: 'same email', name: 'same name' }[r]).join('، ')}</span>
                      </span>
                      <Link href={`/contacts/${d.id}`} className="shrink-0 text-xs text-primary hover:underline">
                        {language === 'ar' ? 'فتح الموجود' : 'Open it'}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpenCreate(false)}>{t('common.cancel')}</Button>
              {duplicates.length > 0 ? (
                <Button variant="secondary" onClick={() => handleCreate(true)} disabled={saving}>
                  {language === 'ar' ? 'إضافة رغم ذلك' : 'Add anyway'}
                </Button>
              ) : (
                <Button onClick={() => handleCreate()} disabled={saving || !createForm.name.trim()}>{t('common.save')}</Button>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>}
        </div>
      }
    >
      <MissingCompanies missing={missing} />
      {/* Search + role filter */}
      <div className="flex flex-col gap-3 mb-4 sm:flex-row sm:items-center">
        <div className="relative flex-1 max-w-sm" data-tutorial="contacts-search">
          <Search className="absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="ps-8" placeholder={language === 'ar' ? 'ابحث بالاسم أو الإيميل أو رقم الهاتف…' : 'Search by name, email or phone…'} value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-2">
          {(['All', ...ALL_ROLES] as const).map(r => (
            <button key={r} onClick={() => setRoleFilter(r)}
              className={`px-3 py-1 rounded-full text-xs font-medium border transition-all ${
                roleFilter === r
                  ? 'bg-primary text-primary-foreground border-transparent'
                  : 'bg-transparent border-muted-foreground/30 text-muted-foreground hover:border-muted-foreground'
              }`}
            >
              {r === 'All' ? t('contacts.allContacts') : t(`contacts.role${r}`)} ({roleCounts[r] ?? 0})
            </button>
          ))}
        </div>
      </div>

      {/* Quick filters */}
      <div className="mb-4 flex flex-wrap gap-2">
        {(['all', 'mine', 'late', 'quiet'] as const).map(f => (
          <button key={f} type="button" onClick={() => setQuickFilter(f)}
            className={`rounded-md border px-3 py-1 text-xs font-medium transition-colors ${
              quickFilter === f ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-foreground'
            } ${f === 'late' && quickCounts.late > 0 && quickFilter !== f ? 'text-red-600 dark:text-red-400' : ''}`}
          >
            {language === 'ar'
              ? { all: 'الكل', mine: 'جهاتي', late: 'متابعات متأخرة', quiet: 'بلا تواصل منذ شهر' }[f]
              : { all: 'Everyone', mine: 'Mine', late: 'Late follow-ups', quiet: 'No contact for a month' }[f]} ({quickCounts[f]})
          </button>
        ))}
      </div>

      {/* Select many: assign an owner */}
      {selectedContacts.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2 text-sm">
          <span className="font-medium">{language === 'ar' ? `تم تحديد ${selectedContacts.length}` : `${selectedContacts.length} selected`}</span>
          {selectedCompanies.length === 1 ? (
            <>
              <UsersIcon className="h-4 w-4 text-muted-foreground" />
              <Select value={bulkOwner || '__none__'} onValueChange={v => setBulkOwner(v === '__none__' ? '' : v)}>
                <SelectTrigger className="h-8 w-48"><SelectValue placeholder={language === 'ar' ? 'اختر المسؤول' : 'Choose an owner'} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">{language === 'ar' ? 'اختر المسؤول' : 'Choose an owner'}</SelectItem>
                  {(usersByCompany[selectedCompanies[0]] ?? []).map(u => <SelectItem key={u.id} value={u.id}>{displayName(u, language)}</SelectItem>)}
                </SelectContent>
              </Select>
              <Button size="sm" className="h-8" onClick={assignOwner} disabled={!bulkOwner || bulkSaving}>
                {language === 'ar' ? 'تعيين' : 'Assign'}
              </Button>
            </>
          ) : (
            <span className="text-xs text-muted-foreground">{language === 'ar' ? 'اختر جهات من شركة واحدة لتعيين مسؤول.' : 'Pick contacts from one company to assign an owner.'}</span>
          )}
          <Button size="sm" variant="ghost" className="h-8 gap-1" onClick={() => setSelected(new Set())}>
            <XIcon className="h-3.5 w-3.5" />{language === 'ar' ? 'إلغاء التحديد' : 'Clear'}
          </Button>
        </div>
      )}

      {loading ? (
        <div className="space-y-2">{[...Array(5)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
      ) : filtered.length === 0 ? (
        <div data-tutorial="contacts-empty"><SectionEmptyState title={t('contacts.emptyTitle')} description={t('contacts.emptyDescription')} /></div>
      ) : (
        <Table data-tutorial="contacts-table">
          <TableHeader>
            <TableRow>
              {canManage && (
                <TableHead className="w-8">
                  <Checkbox
                    aria-label={language === 'ar' ? 'تحديد الكل' : 'Select all'}
                    checked={filtered.length > 0 && filtered.every(c => selected.has(c.id))}
                    onCheckedChange={(v) => setSelected(v ? new Set(filtered.map(c => c.id)) : new Set())}
                  />
                </TableHead>
              )}
              <TableHead>{t('contacts.name')}</TableHead>
              <TableHead>{language === 'ar' ? 'الهاتف' : 'Phone'}</TableHead>
              {/* Contact person and email give way on medium screens; the contact page has them. */}
              <TableHead className="hidden xl:table-cell">{t('contacts.contactPerson')}</TableHead>
              <TableHead className="hidden xl:table-cell">{t('contacts.email')}</TableHead>
              <TableHead>{t('crm.leadStatus')}</TableHead>
              <TableHead>{t('crm.nextFollowup')}</TableHead>
              <TableHead>{t('contacts.roles')}</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {folded.map(({ lead: c, companyIds: linkedIn, ...fold }) => (
              <TableRow key={c.id} data-tutorial="contact-row" data-state={selected.has(c.id) ? 'selected' : undefined} className="cursor-pointer hover:bg-muted/40" onClick={() => openCrmPanel(c)}>
                {canManage && (
                  <TableCell className="w-8" onClick={e => e.stopPropagation()}>
                    <Checkbox aria-label={displayName(c, language)} checked={selected.has(c.id)} onCheckedChange={() => toggleSelected(c.id)} />
                  </TableCell>
                )}
                <TableCell className="font-medium">
                  <div className="flex items-center gap-2">
                    {c.kind === 'Organization' ? <Building2 className="h-4 w-4 text-muted-foreground shrink-0" /> : <User className="h-4 w-4 text-muted-foreground shrink-0" />}
                    {/* The name opens the contact's page; the rest of the row opens the quick side panel. */}
                    <span>
                      <Link href={`/contacts/${c.id}`} onClick={e => e.stopPropagation()} className="hover:text-primary hover:underline">
                        <bdi>{displayName(c, language)}</bdi>
                      </Link>
                      <LinkedCompanies companyIds={linkedIn} />
                    </span>
                    {c.visibility === 'Private' && <Lock className="h-3 w-3 text-red-400 shrink-0" />}
                    {(c as any).priority && (
                      <span className={`text-xs font-bold ${PRIORITY_COLORS[(c as any).priority as ContactPriority]}`}>
                        {(c as any).priority === 'High' ? '↑' : (c as any).priority === 'Low' ? '↓' : '–'}
                      </span>
                    )}
                  </div>
                </TableCell>
                <TableCell onClick={e => e.stopPropagation()}>
                  {c.phone ? (
                    <div className="flex items-center gap-1.5 whitespace-nowrap">
                      <a href={quickLinks(c).call ?? undefined} dir="ltr" className="hover:underline">{c.phone}</a>
                      {quickLinks(c).whatsapp && (
                        <a href={quickLinks(c).whatsapp!} target="_blank" rel="noreferrer" title={language === 'ar' ? 'واتساب' : 'WhatsApp'}
                          className="inline-flex h-6 w-6 items-center justify-center rounded text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/10">
                          <MessageCircle className="h-4 w-4" />
                        </a>
                      )}
                    </div>
                  ) : '—'}
                </TableCell>
                <TableCell className="hidden xl:table-cell">{c.contactPerson ?? '—'}</TableCell>
                <TableCell className="hidden xl:table-cell">{c.email ?? '—'}</TableCell>
                <TableCell>
                  {(c as any).leadStatus ? (
                    <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${LEAD_STATUS_COLORS[(c as any).leadStatus as LeadStatus]}`}>
                      {t(`crm.status${(c as any).leadStatus.replace('-', '')}`)}
                    </span>
                  ) : '—'}
                </TableCell>
                <TableCell>
                  {c.nextFollowupDate ? (
                    <div className={`flex items-center gap-1 text-xs ${isFollowupLate(c) ? 'font-medium text-red-600 dark:text-red-400' : 'text-amber-700 dark:text-amber-300'}`}>
                      <CalendarClock className="h-3 w-3" />
                      {dayText(c.nextFollowupDate)}
                    </div>
                  ) : '—'}
                  {c.ownerName && <div className="text-xs text-muted-foreground mt-0.5">{displayName((usersByCompany[c.companyId] ?? []).find((u) => u.id === c.ownerUserId), language) || c.ownerName}</div>}
                  {c.lastActivityAt !== undefined && (
                    <div className="text-[11px] text-muted-foreground">
                      {language === 'ar' ? 'آخر تواصل: ' : 'Last contact: '}{sinceText(c.lastActivityAt, language) ?? (language === 'ar' ? 'لا يوجد' : 'never')}
                    </div>
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    {((c.roles ?? []) as ContactRoleType[]).map(r => (
                      <span key={r} className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${ROLE_COLORS[r]}`}>
                        {t(`contacts.role${r}`)}
                      </span>
                    ))}
                  </div>
                </TableCell>
                <TableCell onClick={e => e.stopPropagation()}>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-8 w-8">
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem asChild>
                        <Link href={`/contacts/${c.id}`} className="flex items-center">
                          <Eye className="h-4 w-4 me-2" />{t('contact360.openDetail')}
                        </Link>
                      </DropdownMenuItem>
                      {canManage && (
                        <DropdownMenuItem onClick={() => { setEditingContact(c); setEditForm(contactToForm(c)); }}>
                          <Pencil className="h-4 w-4 me-2" />{t('common.edit')}
                        </DropdownMenuItem>
                      )}
                      {can('contacts.delete') && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDeletingContact(c)}>
                            <Trash2 className="h-4 w-4 me-2" />{t('common.delete')}
                          </DropdownMenuItem>
                        </>
                      )}
                      <LinkMenuItems folded={{ lead: c, companyIds: linkedIn, ...fold }} kind="contact" sourceId={(x) => x.id} createKey="contacts.create" editKey="contacts.manage" onChanged={() => void reloadContacts()} shareable={c.visibility !== 'Private' && !inGroupBook(c.companyId)} />
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {/* Edit dialog */}
      <Dialog open={!!editingContact} onOpenChange={open => { if (!open) setEditingContact(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{t('contacts.editTitle')}</DialogTitle></DialogHeader>
          <ContactFormFields form={editForm} setForm={setEditForm} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingContact(null)}>{t('common.cancel')}</Button>
            <Button onClick={handleUpdate} disabled={saving || !editForm.name.trim()}>{t('common.save')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete dialog */}
      <Dialog open={!!deletingContact} onOpenChange={open => { if (!open) setDeletingContact(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>{t('contacts.deleteTitle')}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            {t('contacts.deleteDescription').replace('{name}', deletingContact?.name ?? '')}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletingContact(null)}>{t('common.cancel')}</Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deleting}>{t('common.delete')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* CRM Side Panel */}
      <Sheet open={!!crmContact} onOpenChange={open => { if (!open) setCrmContact(null); }}>
        <SheetContent className="w-full sm:max-w-xl overflow-y-auto">
          {crmContact && (
            <>
              <SheetHeader className="mb-4">
                <SheetTitle className="flex items-center gap-2">
                  {crmContact.kind === 'Organization' ? <Building2 className="h-5 w-5" /> : <User className="h-5 w-5" />}
                  {crmContact.name}
                </SheetTitle>
                <div className="flex flex-wrap gap-1 mt-1">
                  {((crmContact.roles ?? []) as ContactRoleType[]).map(r => (
                    <span key={r} className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${ROLE_COLORS[r]}`}>
                      {t(`contacts.role${r}`)}
                    </span>
                  ))}
                </div>
              </SheetHeader>

              {/* CRM fields */}
              <div className="border rounded-lg p-4 mb-4 space-y-3">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t('crm.crmPanel')}</p>
                <div className="grid grid-cols-2 gap-3">
                  <div data-tutorial="crm-lead-status">
                    <Label className="text-xs">{t('crm.leadStatus')}</Label>
                    <Select value={crmForm.leadStatus || '__none__'} onValueChange={v => setCrmForm(f => ({ ...f, leadStatus: v === '__none__' ? '' : v }))}>
                      <SelectTrigger className="h-8 text-sm"><SelectValue placeholder="—" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">—</SelectItem>
                        {leadStatuses.map(s => <SelectItem key={s} value={s}>{t(`crm.status${s.replace('-', '')}`)}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-xs">{t('crm.priority')}</Label>
                    <Select value={crmForm.priority || '__none__'} onValueChange={v => setCrmForm(f => ({ ...f, priority: v === '__none__' ? '' : v }))}>
                      <SelectTrigger className="h-8 text-sm"><SelectValue placeholder="—" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">—</SelectItem>
                        {contactPriorities.map(p => <SelectItem key={p} value={p}>{t(`crm.priority${p}`)}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div data-tutorial="crm-source">
                    <Label className="text-xs">{t('crm.leadSource')}</Label>
                    <Select value={crmForm.leadSource || '__none__'} onValueChange={v => setCrmForm(f => ({ ...f, leadSource: v === '__none__' ? '' : v }))}>
                      <SelectTrigger className="h-8 text-sm"><SelectValue placeholder="—" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">—</SelectItem>
                        {leadSources.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div data-tutorial="crm-owner">
                    <Label className="text-xs">{t('crm.owner')}</Label>
                    <Select value={crmForm.ownerUserId || '__none__'} onValueChange={v => setCrmForm(f => ({ ...f, ownerUserId: v === '__none__' ? '' : v }))}>
                      <SelectTrigger className="h-8 text-sm"><SelectValue placeholder="—" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">—</SelectItem>
                        {(usersByCompany[crmContact?.companyId ?? ''] ?? []).map(u => <SelectItem key={u.id} value={u.id}>{displayName(u, language)}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div data-tutorial="crm-followup">
                    <Label className="text-xs">{t('crm.nextFollowup')}</Label>
                    <Input type="date" className="h-8 text-sm" value={crmForm.nextFollowupDate}
                      onChange={e => setCrmForm(f => ({ ...f, nextFollowupDate: e.target.value }))} />
                  </div>
                  <div className="col-span-2" data-tutorial="crm-visibility">
                    <Label className="text-xs">{t('crm.visibility')}</Label>
                    <div className="flex gap-2 mt-1">
                      {(['Public', 'Private'] as const).map(v => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setCrmForm(f => ({ ...f, visibility: v }))}
                          className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border transition-all ${
                            crmForm.visibility === v
                              ? v === 'Private'
                                ? 'bg-red-100 dark:bg-red-500/15 text-red-700 dark:text-red-300 border-red-300 dark:border-red-500/30'
                                : 'bg-green-100 dark:bg-green-500/15 text-green-700 dark:text-green-300 border-green-300 dark:border-green-500/30'
                              : 'bg-transparent border-muted-foreground/30 text-muted-foreground hover:border-muted-foreground'
                          }`}
                        >
                          {v === 'Private' ? <Lock className="h-3 w-3" /> : <Globe className="h-3 w-3" />}
                          {t(`crm.visibility${v}`)}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div>
                  <Label className="text-xs">{t('crm.followupNote')}</Label>
                  <Input className="h-8 text-sm" value={crmForm.nextFollowupNote}
                    onChange={e => setCrmForm(f => ({ ...f, nextFollowupNote: e.target.value }))}
                    placeholder={t('crm.nextActionPlaceholder')} />
                </div>
              </div>

              {/* Influencer profile section */}
              {((crmContact.roles ?? []) as ContactRoleType[]).includes('Influencer') && (
                <fieldset disabled={!canEditInfluencer(crmContact)} className="border rounded-lg p-4 mb-4 space-y-3 disabled:opacity-80">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t('crm.influencerProfile')}</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label className="text-xs">{t('crm.platform')}</Label>
                      <Select value={crmForm.influencerPlatform || '__none__'} onValueChange={v => setCrmForm(f => ({ ...f, influencerPlatform: v === '__none__' ? '' : v }))}>
                        <SelectTrigger className="h-8 text-sm"><SelectValue placeholder="—" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">—</SelectItem>
                          {['Instagram', 'TikTok', 'YouTube', 'LinkedIn', 'Snapchat', 'Twitter/X', 'Other'].map(p => (
                            <SelectItem key={p} value={p}>{p}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="text-xs">{t('crm.handle')}</Label>
                      <Input className="h-8 text-sm" value={crmForm.influencerHandle}
                        onChange={e => setCrmForm(f => ({ ...f, influencerHandle: e.target.value }))}
                        placeholder="@username" />
                    </div>
                    <div>
                      <Label className="text-xs">{t('crm.niche')}</Label>
                      <Input className="h-8 text-sm" value={crmForm.influencerNiche}
                        onChange={e => setCrmForm(f => ({ ...f, influencerNiche: e.target.value }))}
                        placeholder={language === 'ar' ? 'جمال، تقنية، نمط حياة…' : 'Beauty, Tech, Lifestyle…'} />
                    </div>
                    <div>
                      <Label className="text-xs">{t('crm.availability')}</Label>
                      <Select value={crmForm.availabilityStatus || '__none__'} onValueChange={v => setCrmForm(f => ({ ...f, availabilityStatus: v === '__none__' ? '' : v }))}>
                        <SelectTrigger className="h-8 text-sm"><SelectValue placeholder="—" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">—</SelectItem>
                          {['Available', 'Partially Available', 'Unavailable'].map(a => (
                            <SelectItem key={a} value={a}>{a}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="text-xs">{t('crm.followerCount')}</Label>
                      <Input type="number" className="h-8 text-sm" value={crmForm.followerCount}
                        onChange={e => setCrmForm(f => ({ ...f, followerCount: e.target.value }))}
                        placeholder="0" />
                    </div>
                    <div>
                      <Label className="text-xs">{t('crm.engagementRate')} (%)</Label>
                      <Input type="number" step="0.1" className="h-8 text-sm" value={crmForm.engagementRate}
                        onChange={e => setCrmForm(f => ({ ...f, engagementRate: e.target.value }))}
                        placeholder="0.0" />
                    </div>
                    <div>
                      <Label className="text-xs">{t('crm.rateCard')}</Label>
                      {rateCards.edit ? (
                        <Input type="number" className="h-8 text-sm" value={crmForm.rateCardAmount}
                          onChange={e => setCrmForm(f => ({ ...f, rateCardAmount: e.target.value }))}
                          placeholder="0" />
                      ) : (
                        <div className="flex h-8 items-center text-sm">
                          {rateCards.view ? (crmForm.rateCardAmount || '—') : <HiddenValue />}
                        </div>
                      )}
                    </div>
                    <div>
                      <Label className="text-xs">{t('crm.location')}</Label>
                      <Input className="h-8 text-sm" value={crmForm.location}
                        onChange={e => setCrmForm(f => ({ ...f, location: e.target.value }))}
                        placeholder={language === 'ar' ? 'المدينة، الدولة' : 'City, Country'} />
                    </div>
                  </div>

                  {/* Per-platform social accounts */}
                  <div className="space-y-3 pt-2">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t('crm.accountsTitle')}</p>
                      <Button type="button" size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={addAccount}>
                        <Plus className="h-3 w-3" /> {t('crm.addAccount')}
                      </Button>
                    </div>
                    {accounts.length === 0 && (
                      <p className="text-xs text-muted-foreground">{t('crm.noAccounts')}</p>
                    )}
                    {accounts.map((acc) => (
                      <div key={acc.id} className="rounded-lg border bg-muted/20 p-3 space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <Label className="text-[11px] text-muted-foreground">{t('crm.platform')}</Label>
                            <Select value={acc.platform} onValueChange={(v) => updateAccount(acc.id, { platform: v as InfluencerAccount['platform'] })}>
                              <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                {influencerPlatforms.map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}
                              </SelectContent>
                            </Select>
                          </div>
                          <div>
                            <Label className="text-[11px] text-muted-foreground">{t('crm.handle')}</Label>
                            <Input className="h-8 text-sm" value={acc.handle ?? ''} placeholder="@username"
                              onChange={(e) => updateAccount(acc.id, { handle: e.target.value })} />
                          </div>
                        </div>
                        <div>
                          <Label className="text-[11px] text-muted-foreground">{t('crm.accountUrl')}</Label>
                          <Input className="h-8 text-sm" value={acc.url ?? ''} placeholder="https://…"
                            onChange={(e) => updateAccount(acc.id, { url: e.target.value })} />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <Label className="text-[11px] text-muted-foreground">{t('crm.followers')}</Label>
                            <Input type="number" className="h-8 text-sm" value={acc.followers ?? ''} placeholder="0"
                              onChange={(e) => updateAccount(acc.id, { followers: e.target.value ? Number(e.target.value) : undefined })} />
                          </div>
                          <div>
                            <Label className="text-[11px] text-muted-foreground">{t('crm.avgViews')}</Label>
                            <Input type="number" className="h-8 text-sm" value={acc.avgViews ?? ''} placeholder="0"
                              onChange={(e) => updateAccount(acc.id, { avgViews: e.target.value ? Number(e.target.value) : undefined })} />
                          </div>
                          <div>
                            <Label className="text-[11px] text-muted-foreground">{t('crm.engagementRate')} (%)</Label>
                            <Input type="number" step="0.1" className="h-8 text-sm" value={acc.engagementRate ?? ''} placeholder="0.0"
                              onChange={(e) => updateAccount(acc.id, { engagementRate: e.target.value ? Number(e.target.value) : undefined })} />
                          </div>
                          <div>
                            <Label className="text-[11px] text-muted-foreground">{t('crm.estimatedAvg')}</Label>
                            <Input type="number" className="h-8 text-sm" value={acc.estimatedAvg ?? ''} placeholder="0"
                              onChange={(e) => updateAccount(acc.id, { estimatedAvg: e.target.value ? Number(e.target.value) : undefined })} />
                          </div>
                        </div>
                        <div className="flex justify-end">
                          <Button type="button" size="sm" variant="ghost" className="h-7 text-xs text-muted-foreground hover:text-destructive gap-1"
                            onClick={() => removeAccount(acc.id)}>
                            <Trash2 className="h-3 w-3" /> {t('common.delete')}
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </fieldset>
              )}

              <div className="border rounded-lg p-4 mb-4 space-y-3">
                <div className="flex justify-end gap-2">
                  {canManage && (
                    <Button size="sm" variant="outline" className="h-7 text-xs gap-1" data-tutorial="crm-log-activity"
                      onClick={() => { setLogActivityOpen(true); }}>
                      <Phone className="h-3 w-3" />{t('crm.logActivity')}
                    </Button>
                  )}
                  <Button size="sm" className="h-7 text-xs" onClick={saveCrm} disabled={saving}>
                    {t('common.save')}
                  </Button>
                </div>
              </div>

              {/* Activity feed */}
              <div>
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">
                  {t('crm.logActivityTitle')}
                </p>
                <ActivityFeed activities={crmActivities} loading={crmLoading} />
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      <LogActivityDialog
        open={logActivityOpen}
        onOpenChange={setLogActivityOpen}
        contactId={crmContact?.id ?? ''}
        contactName={crmContact?.name}
        onLogged={async () => {
          if (crmContact) {
            const activities = await getContactActivities(crmContact.id, 30);
            setCrmActivities(activities);
          }
        }}
      />
    </SectionPageShell>
  );
}

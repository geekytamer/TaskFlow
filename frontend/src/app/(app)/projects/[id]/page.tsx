'use client';

import * as React from 'react';
import { useParams, useRouter } from 'next/navigation';
import { addProjectMember, deleteProject, getProjectById, removeProjectMember, updateProject } from '@/services/projectService';
import type { Project } from '@/lib/types';
import { useCompany } from '@/context/company-context';
import { useI18n } from '@/context/i18n-context';
import { ProjectTaskViews } from '@/modules/projects/components/project-task-views';
import { CreateTaskSheet } from '@/modules/projects/components/create-task-sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { Globe, Lock, Trash2, UserPlus, UserMinus, Pencil } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { AskAboutThis } from '@/modules/assistant/components/ask-about-this';
import { getCompanyPeople, type PersonSummary } from '@/services/userService';
import { getClients, getInvoices } from '@/services/financeService';
import { getTasks } from '@/services/projectService';
import { DATA_CHANGED_EVENT } from '@/lib/api-client';
import { LIVE_EVENT } from '@/lib/live';
import type { Client, Invoice, ProjectVisibility, Task } from '@/lib/types';
import { format } from 'date-fns';
import { canViewProject, useCanManageProjects, useSeesAllProjects } from '@/modules/projects/lib/access';
import { usePermissions } from '@/context/permissions-context';
import { RecordSupportPanel } from '@/modules/shared/components/record-support-panel';
import { inCompanyCurrency, useCompanyCurrency } from '@/lib/currency';
import { ProjectPlanFields, emptyProjectPlan, projectPlanFrom, projectPlanPayload } from '@/modules/projects/components/project-plan-fields';
import { ProjectOverview } from '@/modules/projects/components/project-overview';
import { PROJECT_PRIORITY_STYLE, PROJECT_STATUS_STYLE, projectIsLate, projectPriorityName, projectStatusName } from '@/modules/projects/lib/project-meta';
import { ProjectActions } from '@/modules/projects/components/project-actions';
import { getCurrentLocale } from '@/lib/locale';
import { BilingualNameFields, namesOf, namesPayload, type BilingualNames } from '@/components/bilingual-name-fields';
import { displayName } from '@/lib/display-name';
import { InRecordCompany } from '@/modules/groups/components/in-record-company';

/** In a group: the project opens in its own company (its people, clients, rules). */
export default function ProjectDetailsRoute() {
  const id = useParams().id as string;
  return (
    <InRecordCompany resolve={() => getProjectById(id).then((p) => p?.companyId ?? null)}>
      <ProjectDetailsPage id={id} />
    </InRecordCompany>
  );
}

function ProjectDetailsPage({ id }: { id: string }) {
  const router = useRouter();

  const { selectedCompany, currentUser, refreshProjects } = useCompany();
  const seesAllProjects = useSeesAllProjects();
  const isManager = useCanManageProjects();
  // What this page may load follows the permission each request needs.
  const { can, ready: permissionsReady } = usePermissions();
  const canLoadClients = can('contacts.view_details');
  const canLoadInvoices = can('invoices.view');
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const [project, setProject] = React.useState<Project | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const [users, setUsers] = React.useState<PersonSummary[]>([]);
  const [clients, setClients] = React.useState<Client[]>([]);
  const [tasks, setTasks] = React.useState<Task[]>([]);
  const [invoices, setInvoices] = React.useState<Invoice[]>([]);
  const [editNames, setEditNames] = React.useState<BilingualNames>(namesOf(null));
  const [editDescription, setEditDescription] = React.useState('');
  const [editVisibility, setEditVisibility] = React.useState<ProjectVisibility>('Public');
  const [editClient, setEditClient] = React.useState<string | undefined>();
  const [editPlan, setEditPlan] = React.useState(emptyProjectPlan);
  const [selectedMemberToAdd, setSelectedMemberToAdd] = React.useState<string | undefined>();
  const [editOpen, setEditOpen] = React.useState(false);
  const [financeOpen, setFinanceOpen] = React.useState(false);
  const { toast } = useToast();
  const { amount, amountIn } = useCompanyCurrency();

  React.useEffect(() => {
    async function fetchData() {
      // Visibility is decided by the permissions (seesAllProjects): deciding
      // before they arrive would bounce a manager off a private project.
      if (!id || !selectedCompany || !currentUser || !permissionsReady) return;
      
      setLoading(true);
      const projectData = await getProjectById(id);
      
      if (!projectData || projectData.companyId !== selectedCompany.id) {
        // Project doesn't exist or doesn't belong to the selected company
        router.push('/projects');
        return;
      }

      const canView = canViewProject(projectData, currentUser.id, seesAllProjects);

      if (!canView) {
        // User doesn't have permission to view this private project
        router.push('/projects');
        return;
      }
      
      setProject(projectData);
      setEditNames(namesOf(projectData));
      setEditDescription(projectData.description || '');
      setEditVisibility(projectData.visibility);
      setEditClient(projectData.clientId);
      setEditPlan(projectPlanFrom(projectData));

      const [companyUsers, clientData, taskData, invoiceData] = await Promise.all([
        // Optional extras fail soft: a refused list must not leave the project blank.
        getCompanyPeople(selectedCompany.id).catch(() => []),
        canLoadClients ? getClients(selectedCompany.id).catch(() => []) : Promise.resolve([]),
        getTasks(),
        canLoadInvoices ? getInvoices(selectedCompany.id).catch(() => []) : Promise.resolve([]),
      ]);
      setUsers(companyUsers);
      setClients(clientData);
      setTasks(taskData.filter((task) => task.companyId === selectedCompany.id));
      setInvoices(invoiceData);
      setLoading(false);
    }

    fetchData();
  }, [id, selectedCompany, router, currentUser, seesAllProjects, canLoadClients, canLoadInvoices, permissionsReady]);

  // A task added, edited or logged anywhere on this page shows up without a reload.
  React.useEffect(() => {
    if (!id || !selectedCompany) return;
    const companyId = selectedCompany.id;
    let settle: number | undefined;
    const refresh = () => {
      window.clearTimeout(settle);
      settle = window.setTimeout(async () => {
        const [projectData, taskData] = await Promise.all([getProjectById(id), getTasks()]).catch(() => [null, null] as const);
        if (projectData && projectData.companyId === companyId) setProject(projectData);
        if (taskData) setTasks(taskData.filter((task) => task.companyId === companyId));
      }, 300);
    };
    // ...and so does a colleague's, through the live stream.
    const onLive = (e: Event) => {
      const detail = (e as CustomEvent<{ topics: string[]; all?: boolean }>).detail;
      if (detail?.all || detail?.topics.some((t) => t === 'tasks' || t === 'projects' || t === 'time-entries' || t === 'comments')) refresh();
    };
    window.addEventListener(DATA_CHANGED_EVENT, refresh);
    window.addEventListener(LIVE_EVENT, onLive);
    return () => {
      window.clearTimeout(settle);
      window.removeEventListener(DATA_CHANGED_EVENT, refresh);
      window.removeEventListener(LIVE_EVENT, onLive);
    };
  }, [id, selectedCompany]);

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-4 w-3/4" />
      </div>
    );
  }

  if (!project) {
    // This case handles when the project is not found or user is redirected.
    return null;
  }

  const handleSave = async () => {
    if (!project) return;
    setSaving(true);
    try {
      const updated = await updateProject(project.id, {
        ...namesPayload(editNames, language),
        description: editDescription,
        visibility: editVisibility,
        clientId: editClient && editClient !== 'none' ? editClient : undefined,
        ...projectPlanPayload(editPlan),
      });
      setProject(updated);
      toast({ title: tr('Project updated', 'تم تحديث المشروع') });
      setEditOpen(false);
    } catch {
      toast({ variant: 'destructive', title: tr('Update failed', 'فشل التحديث'), description: tr('Could not update project.', 'تعذر تحديث المشروع.') });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!project) return;
    if (!confirm(tr('Delete this project and its tasks?', 'حذف هذا المشروع ومهامه؟'))) return;
    setDeleting(true);
    try {
      await deleteProject(project.id);
      toast({ title: tr('Project deleted', 'تم حذف المشروع') });
      router.push('/projects');
    } catch {
      toast({ variant: 'destructive', title: tr('Delete failed', 'فشل الحذف'), description: tr('Could not delete project.', 'تعذر حذف المشروع.') });
    } finally {
      setDeleting(false);
    }
  };

  const handleAddMember = async () => {
    if (!project || !selectedMemberToAdd) return;
    try {
      const updated = await addProjectMember(project.id, selectedMemberToAdd);
      setProject(updated);
      setSelectedMemberToAdd(undefined);
      toast({ title: tr('Member added', 'تمت إضافة العضو') });
    } catch {
      toast({ variant: 'destructive', title: tr('Failed', 'فشل'), description: tr('Could not add member.', 'تعذر إضافة العضو.') });
    }
  };

  const handleRemoveMember = async (userId: string) => {
    if (!project) return;
    try {
      const updated = await removeProjectMember(project.id, userId);
      setProject(updated);
      toast({ title: tr('Member removed', 'تمت إزالة العضو') });
    } catch {
      toast({ variant: 'destructive', title: tr('Failed', 'فشل'), description: tr('Could not remove member.', 'تعذر إزالة العضو.') });
    }
  };

  const projectMembers = (project?.memberIds || []).map((id) => users.find((u) => u.id === id)).filter(Boolean) as PersonSummary[];
  const availableMembers = users.filter((u) => !(project?.memberIds || []).includes(u.id));
  const clientName = clients.find((client) => client.id === project.clientId)?.name;
  const projectTasks = tasks.filter((task) => task.projectId === project.id);
  const projectTaskIds = new Set(projectTasks.map((task) => task.id));
  const readyToBillTasks = projectTasks.filter(
    (task) => task.status === 'Done' && (task.invoiceAmount || 0) > 0 && !task.generatedInvoiceId,
  );
  const billedTasks = projectTasks.filter((task) => Boolean(task.generatedInvoiceId));
  const projectInvoices = invoices.filter((invoice) =>
    invoice.lineItems.some((item) => item.taskId && projectTaskIds.has(item.taskId)),
  );
  const billedAmount = projectInvoices.reduce((sum, invoice) => sum + inCompanyCurrency(invoice.total, invoice.exchangeRate), 0);
  const collectedAmount = projectInvoices.reduce((sum, invoice) => sum + inCompanyCurrency(invoice.paidAmount, invoice.exchangeRate), 0);
  const outstandingAmount = projectInvoices.reduce(
    (sum, invoice) => sum + inCompanyCurrency(invoice.outstandingAmount, invoice.exchangeRate),
    0,
  );
  const readyToBillAmount = readyToBillTasks.reduce(
    (sum, task) => sum + (task.invoiceAmount || 0),
    0,
  );

  return (
    <div className="flex h-full flex-col gap-6">

      {/* ── Header ─────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 basis-[320px]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="text-3xl font-bold font-headline"><bdi>{displayName(project, language)}</bdi></h1>
            <AskAboutThis subject={{ kind: 'project', id: project.id, title: displayName(project, language) }} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 [&>*]:whitespace-nowrap">
            <Badge variant="outline" className={PROJECT_STATUS_STYLE[project.status ?? 'Active']}>{projectStatusName(project.status, language)}</Badge>
            {projectIsLate(project) && <Badge variant="destructive">{tr('Late', 'متأخر')}</Badge>}
            <Badge variant="outline" className={PROJECT_PRIORITY_STYLE[project.priority ?? 'Medium']}>
              {tr('Priority', 'الأولوية')}: {projectPriorityName(project.priority, language)}
            </Badge>
            {project.postponedFrom && (
              <Badge variant="outline" className="border-sky-300 text-sky-700 dark:border-sky-500/40 dark:text-sky-300">
                {tr('Moved from', 'مرحّل من')} {new Date(project.postponedFrom).toLocaleDateString(getCurrentLocale(), { day: 'numeric', month: 'long' })}
              </Badge>
            )}
            <Badge variant={project.visibility === 'Private' ? 'secondary' : 'outline'}>
              {project.visibility === 'Private' ? <Lock className="me-1 h-3 w-3" /> : <Globe className="me-1 h-3 w-3" />}
              {project.visibility === 'Private' ? tr('Private', 'خاص') : tr('Public', 'عام')}
            </Badge>
          </div>
          {project.description && <p className="mt-1 text-muted-foreground">{project.description}</p>}
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{projectTasks.length} {tr('tasks', 'مهمة')}</span>
            {clientName && <><span>•</span><span>{clientName}</span></>}
            {projectMembers.length > 0 && (
              <><span>•</span><span>{projectMembers.length} {tr(projectMembers.length !== 1 ? 'members' : 'member', 'عضو')}</span></>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          {isManager && (
            <ProjectActions
              project={project}
              openTasks={projectTasks.filter((t) => t.status !== 'Done').length}
              onChanged={(p) => {
                setProject(p);
                setEditPlan(projectPlanFrom(p));
                // The project list and everyone's task lists follow the new status.
                refreshProjects();
              }}
            />
          )}
          {isManager && (
            <Sheet open={editOpen} onOpenChange={setEditOpen}>
              <SheetTrigger asChild>
                <Button variant="outline" size="sm">
                  <Pencil className="h-4 w-4 me-1" /> {tr('Edit', 'تعديل')}
                </Button>
              </SheetTrigger>
              <SheetContent className="flex w-full max-w-xl flex-col">
                <SheetHeader>
                  <SheetTitle>{tr('Edit Project', 'تعديل المشروع')}</SheetTitle>
                  <SheetDescription>{tr('Update details, visibility, client, and members.', 'تحديث التفاصيل والظهور والعميل والأعضاء.')}</SheetDescription>
                </SheetHeader>
                <div className="-me-6 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto py-4 pe-6">
                  <BilingualNameFields value={editNames} onChange={setEditNames} companyId={project.companyId} kind="term" idPrefix="project-edit-name" />
                  <div className="space-y-2">
                    <Label>{tr('Description', 'الوصف')}</Label>
                    <Textarea value={editDescription} onChange={(e) => setEditDescription(e.target.value)} placeholder={tr('Description', 'الوصف')} />
                  </div>
                  <ProjectPlanFields value={editPlan} onChange={setEditPlan} />
                  <div className="space-y-2">
                    <Label>{tr('Visibility', 'الظهور')}</Label>
                    <Select value={editVisibility} onValueChange={(v) => setEditVisibility(v as ProjectVisibility)}>
                      <SelectTrigger><SelectValue placeholder={tr('Visibility', 'الظهور')} /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Public">{tr('Public', 'عام')}</SelectItem>
                        <SelectItem value="Private">{tr('Private', 'خاص')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>{tr('Client', 'العميل')}</Label>
                    <Select value={editClient ?? 'none'} onValueChange={(v) => setEditClient(v)}>
                      <SelectTrigger><SelectValue placeholder={tr('Client (optional)', 'العميل (اختياري)')} /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">{tr('No client', 'بدون عميل')}</SelectItem>
                        {clients.map((client) => (
                          <SelectItem key={client.id} value={client.id}>{client.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <Label className="text-base font-semibold">{tr('Members', 'الأعضاء')}</Label>
                      <div className="flex gap-2">
                        <Select value={selectedMemberToAdd} onValueChange={(v) => setSelectedMemberToAdd(v)}>
                          <SelectTrigger className="w-[180px]"><SelectValue placeholder={tr('Invite member', 'دعوة عضو')} /></SelectTrigger>
                          <SelectContent>
                            {availableMembers.map((user) => (
                              <SelectItem key={user.id} value={user.id}>{displayName(user, language)}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button variant="outline" onClick={handleAddMember} disabled={!selectedMemberToAdd}>
                          <UserPlus className="h-4 w-4 me-1" /> {tr('Add', 'إضافة')}
                        </Button>
                      </div>
                    </div>
                    <div className="space-y-2">
                      {projectMembers.length === 0 && <p className="text-sm text-muted-foreground">{tr('No members yet.', 'لا يوجد أعضاء بعد.')}</p>}
                      {projectMembers.map((user) => (
                        <div key={user.id} className="flex items-center justify-between rounded border px-3 py-2 bg-card">
                          <div className="flex items-center gap-2">
                            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: project.color || '#999' }} />
                            <span>{displayName(user, language)}</span>
                          </div>
                          <Button variant="ghost" size="sm" onClick={() => handleRemoveMember(user.id)}>
                            <UserMinus className="h-4 w-4" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
                <SheetFooter className="flex shrink-0 justify-between gap-2 border-t pt-4">
                  <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
                    <Trash2 className="h-4 w-4 me-1" /> {tr('Delete Project', 'حذف المشروع')}
                  </Button>
                  <Button onClick={handleSave} disabled={saving}>{tr('Save Changes', 'حفظ التغييرات')}</Button>
                </SheetFooter>
              </SheetContent>
            </Sheet>
          )}
          <CreateTaskSheet lockedProjectId={project.id} />
        </div>
      </div>

      {/* ── Plan: progress, stages, budget ──────────────────────────────── */}
      <ProjectOverview project={project} canManage={isManager} />

      {/* ── Tasks — PRIMARY CONTENT ────────────────────────────────────── */}
      <ProjectTaskViews project={project} />

      {/* ── Finance summary ────────────────────────────────────────────── */}
      <div className="rounded-xl border bg-card overflow-hidden">
        <button
          className="w-full flex items-center justify-between px-5 py-4 text-left hover:bg-muted/30 transition-colors"
          onClick={() => setFinanceOpen((v) => !v)}
        >
          <div className="flex items-center gap-4">
            <span className="font-semibold">{tr('Finance Summary', 'الملخص المالي')}</span>
            <div className="flex items-center gap-3 text-sm">
              {readyToBillTasks.length > 0 && (
                <span className="rounded-full bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30 px-2 py-0.5 text-xs font-medium">
                  {readyToBillTasks.length} {tr('ready to bill', 'جاهزة للفوترة')}
                </span>
              )}
              <span className="text-muted-foreground">{tr('Billed', 'مفوتر')}: <span className="font-medium text-foreground">{amount(billedAmount)}</span></span>
              <span className="text-muted-foreground">{tr('Collected', 'محصّل')}: <span className="font-medium text-emerald-600 dark:text-emerald-400">{amount(collectedAmount)}</span></span>
              {outstandingAmount > 0 && (
                <span className="text-muted-foreground">{tr('Outstanding', 'مستحق')}: <span className="font-medium text-amber-600 dark:text-amber-400">{amount(outstandingAmount)}</span></span>
              )}
            </div>
          </div>
          <span className="text-muted-foreground text-xs">{financeOpen ? tr('▲ Hide', '▲ إخفاء') : tr('▼ Show', '▼ عرض')}</span>
        </button>

        {financeOpen && (
          <div className="border-t">
            {/* Stat cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 divide-x border-b">
              {[
                { label: tr('Ready to Bill', 'جاهزة للفوترة'), value: readyToBillTasks.length, sub: amount(readyToBillAmount), color: '' },
                { label: tr('Invoiced Tasks', 'المهام المفوترة'), value: billedTasks.length, sub: amount(billedAmount), color: '' },
                { label: tr('Collected', 'محصّل'), value: amount(collectedAmount), sub: null, color: 'text-emerald-600 dark:text-emerald-400' },
                { label: tr('Outstanding', 'مستحق'), value: amount(outstandingAmount), sub: null, color: 'text-amber-600 dark:text-amber-400' },
              ].map(({ label, value, sub, color }) => (
                <div key={label} className="px-5 py-4">
                  <p className="text-xs text-muted-foreground">{label}</p>
                  <p className={`mt-1 text-xl font-bold ${color}`}>{value}</p>
                  {sub && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
                </div>
              ))}
            </div>
            {/* Invoice table */}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tr('Invoice', 'فاتورة')}</TableHead>
                  <TableHead>{tr('Issue Date', 'تاريخ الإصدار')}</TableHead>
                  <TableHead>{tr('Status', 'الحالة')}</TableHead>
                  <TableHead className="text-end">{tr('Total', 'الإجمالي')}</TableHead>
                  <TableHead className="text-end">{tr('Paid', 'مدفوع')}</TableHead>
                  <TableHead className="text-end">{tr('Outstanding', 'مستحق')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {projectInvoices.map((invoice) => (
                  <TableRow key={invoice.id}>
                    <TableCell className="font-medium">{invoice.invoiceNumber}</TableCell>
                    <TableCell>{format(invoice.issueDate, 'MMM d, yyyy')}</TableCell>
                    <TableCell><Badge variant="outline">{invoice.status}</Badge></TableCell>
                    <TableCell className="text-end">{amountIn(invoice.total, invoice.currency)}</TableCell>
                    <TableCell className="text-end">{amount(invoice.paidAmount || 0)}</TableCell>
                    <TableCell className="text-end">{amount(invoice.outstandingAmount || 0)}</TableCell>
                  </TableRow>
                ))}
                {projectInvoices.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="h-16 text-center text-sm text-muted-foreground">
                      {tr('No invoices linked to this project yet.', 'لا توجد فواتير مرتبطة بهذا المشروع بعد.')}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      {/* ── Attachments & Timeline ─────────────────────────────────────── */}
      {selectedCompany && (
        <RecordSupportPanel
          companyId={selectedCompany.id}
          entityType="project"
          entityId={project.id}
          title={tr('Project Attachments & Timeline', 'مرفقات المشروع والجدول الزمني')}
        />
      )}
    </div>
  );
}

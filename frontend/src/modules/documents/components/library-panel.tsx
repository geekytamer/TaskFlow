'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { format } from 'date-fns';
import {
  Crown, Download, File, FileImage, FilePlus2, FileSpreadsheet, FileText, FolderInput, Library, Lock, MoreHorizontal, Search, Settings2, Trash2, Upload, X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useCompany } from '@/context/company-context';
import { useI18n } from '@/context/i18n-context';
import { usePermissions } from '@/context/permissions-context';
import { useToast } from '@/hooks/use-toast';
import { useCompanyScope } from '@/context/company-scope-context';
import { fanOut, type MissingCompany } from '@/lib/fan-out';
import { CompanyLabel } from '@/modules/groups/components/company-cell';
import { displayName } from '@/lib/display-name';
import { CreateTargetSelect, useCreateChoices, useCreateTarget } from '@/modules/groups/components/company-picker';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import { useModuleSkip } from '@/modules/groups/hooks/use-module-skip';
import { mergeLibrary } from '@/modules/documents/lib/merge-library';
import { downloadDocumentPdf } from '@/services/documentService';
import {
  deleteRecordAttachment, downloadRecordAttachment, readFileAsDataUrl, viewRecordAttachment,
} from '@/services/financeService';
import {
  getLibrary, moveToSection, updateLibraryFile, uploadToLibrary, type Grant, type LibraryFilters, type LibraryItem, type LibraryPage, type LibrarySection,
} from '@/services/libraryService';
import { openSection, readFilters, writeFilters } from '@/modules/documents/lib/library-filters';

import { FileAccessDialog, GrantList, OwnersDialog, SectionDialog } from './library-access';
import { SectionRail } from './section-rail';
import { badPaperDates, changedPaper, NO_PAPER, paperFields, PaperInputs, type PaperForm } from './paper-inputs';

const EMPTY: LibraryPage = {
  items: [], truncated: false, folders: [], total: 0, uploaders: [], sections: [],
  library: { hasOwner: false, isOwner: false, canNameOwners: false, canAddSection: false },
};
const MAX_BYTES = 20 * 1024 * 1024;

/** Where a file came from, as the filter offers it. */
const SOURCES: Array<{ value: string; en: string; ar: string }> = [
  { value: 'company', en: 'Uploaded to the library', ar: 'مرفوع للمكتبة' },
  { value: 'document', en: 'Created documents', ar: 'مستندات منشأة' },
  { value: 'task', en: 'Tasks', ar: 'المهام' },
  { value: 'project', en: 'Projects', ar: 'المشاريع' },
  { value: 'contact', en: 'Contacts', ar: 'جهات الاتصال' },
  { value: 'client', en: 'Clients', ar: 'العملاء' },
  { value: 'supplier', en: 'Suppliers', ar: 'الموردون' },
  { value: 'opportunity', en: 'Opportunities', ar: 'الفرص' },
  { value: 'quotation', en: 'Quotations', ar: 'عروض الأسعار' },
  { value: 'sales_order', en: 'Sales orders', ar: 'أوامر البيع' },
  { value: 'invoice', en: 'Invoices', ar: 'الفواتير' },
  { value: 'vendor_bill', en: 'Supplier bills', ar: 'فواتير الموردين' },
  { value: 'purchase_order', en: 'Purchase orders', ar: 'أوامر الشراء' },
  { value: 'inventory_item', en: 'Items', ar: 'الأصناف' },
  { value: 'employee', en: 'Employees', ar: 'الموظفون' },
  { value: 'campaign', en: 'Campaigns', ar: 'الحملات' },
];

const sizeLabel = (bytes?: number) => {
  if (bytes === undefined) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const FileIcon = ({ item }: { item: LibraryItem }) => {
  const type = item.mimeType ?? '';
  const name = item.name.toLowerCase();
  const className = 'h-4 w-4 shrink-0 text-muted-foreground';
  if (type.startsWith('image/')) return <FileImage className={className} aria-hidden />;
  if (type.includes('sheet') || type.includes('excel') || /\.(xlsx?|csv)$/.test(name)) return <FileSpreadsheet className={className} aria-hidden />;
  if (type === 'application/pdf' || type.includes('word') || /\.(pdf|docx?)$/.test(name)) return <FileText className={className} aria-hidden />;
  return <File className={className} aria-hidden />;
};

export function LibraryPanel({ onNewDocument }: { onNewDocument?: () => void } = {}) {
  const { selectedCompany } = useCompany();
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const confirm = useConfirm();
  const { can } = usePermissions();
  const { inTree, companyIds } = useCompanyScope();
  // On a whole group every row asks its own company.
  const create = useCreateTarget('documents.create');
  // Without documents.view the library is only the files on the person's tasks and projects (server rule).
  const viewIn = useCreateChoices(inTree ? 'documents.view' : '');
  const full = inTree ? viewIn.length > 0 : can('documents.view');
  const sources = full ? SOURCES : SOURCES.filter((s) => s.value === 'task' || s.value === 'project');
  const skipOff = useModuleSkip();
  const skip = React.useMemo(() => skipOff('documents'), [skipOff]);
  const scopeKey = inTree ? companyIds.join(',') : selectedCompany?.id ?? '';
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);

  // The open section and the filters are in the address; only the search box has its own copy while typing.
  const router = useRouter();
  const params = useSearchParams();
  const address = params.toString();
  const filters = React.useMemo(() => readFilters(new URLSearchParams(address)), [address]);
  const change = React.useCallback((next: LibraryFilters) => {
    const to = writeFilters(window.location.search, next);
    router.replace(to ? `?${to}` : window.location.pathname, { scroll: false });
  }, [router]);
  const query = filters.q ?? '';
  const [q, setQ] = React.useState(query);
  const [page, setPage] = React.useState<LibraryPage>(EMPTY);
  const { items, folders, truncated, sections, uploaders, library } = page;
  const [loading, setLoading] = React.useState(true);
  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [moving, setMoving] = React.useState<LibraryItem | null>(null);
  const [sharing, setSharing] = React.useState<LibraryItem | null>(null);
  /** The section being set up; 'new' for another one. */
  const [settingUp, setSettingUp] = React.useState<LibrarySection | 'new' | null>(null);
  /** The company picked in the upload window, on a whole group. */
  const [target, setTarget] = React.useState('');
  const [ownersOpen, setOwnersOpen] = React.useState(false);
  /** Companies answering for themselves on a whole group: who may add a section or name owners there. */
  const [rights, setRights] = React.useState<Array<{ companyId: string; page: LibraryPage }>>([]);
  const requestRef = React.useRef(0);

  // Search as you type, without a request per key.
  React.useEffect(() => {
    if (q === query) return undefined;
    const timer = setTimeout(() => change({ q }), 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const load = React.useCallback(async () => {
    if (!scopeKey) return;
    const request = ++requestRef.current;
    setLoading(true);
    try {
      let pages: Array<{ companyId: string; page: LibraryPage }>;
      let left: MissingCompany[] = [];
      if (inTree) {
        const answer = await fanOut(scopeKey.split(','), async (id) => [{ companyId: id, page: await getLibrary(id, filters) }], { skip });
        pages = answer.rows;
        left = answer.missing;
      } else {
        pages = [{ companyId: scopeKey, page: await getLibrary(scopeKey, filters) }];
      }
      if (request !== requestRef.current) return;
      // One company keeps the server's own ranking; several are merged.
      setPage(inTree ? mergeLibrary(pages, query) : pages[0].page);
      setRights(pages);
      setMissing(left);
    } catch (error: any) {
      if (request !== requestRef.current) return;
      setPage(EMPTY);
      setMissing([]);
      toast({ variant: 'destructive', title: tr('Library could not be loaded', 'تعذّر تحميل المكتبة'), description: error?.message });
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey, inTree, filters, skip, toast]);

  React.useEffect(() => { load(); }, [load]);

  const open = async (item: LibraryItem) => {
    try {
      if (item.kind === 'document') await downloadDocumentPdf(item.id, item.name);
      else if (item.hasContent) await viewRecordAttachment(item.id);
      else if (item.url) window.open(item.url, '_blank', 'noopener,noreferrer');
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not open the file', 'تعذّر فتح الملف'), description: error?.message });
    }
  };

  const download = async (item: LibraryItem) => {
    try {
      if (item.kind === 'document') await downloadDocumentPdf(item.id, item.name);
      else await downloadRecordAttachment(item.id, item.name);
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not download the file', 'تعذّر تنزيل الملف'), description: error?.message });
    }
  };

  const remove = async (item: LibraryItem) => {
    const ok = await confirm({
      title: tr('Delete this file?', 'حذف هذا الملف؟'),
      description: item.recordLabel
        ? tr(`It is also removed from ${item.recordLabel}.`, `سيُحذف أيضاً من ${item.recordLabel}.`)
        : undefined,
      confirmText: tr('Delete', 'حذف'),
    });
    if (!ok) return;
    try {
      await deleteRecordAttachment(item.id);
      load();
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not delete the file', 'تعذّر حذف الملف'), description: error?.message });
    }
  };

  const sourceLabel = (item: LibraryItem) => {
    if (item.kind === 'document') return tr('Created document', 'مستند منشأ');
    const found = SOURCES.find((s) => s.value === item.entityType);
    if (item.entityType === 'company') return tr('Library', 'المكتبة');
    return found ? tr(found.en, found.ar) : item.entityType;
  };

  const recordLink = (item: LibraryItem) => item.recordLabel && (item.route ? (
    <Link href={item.route} className="text-sm hover:underline"><bdi>{item.recordLabel}</bdi></Link>
  ) : (
    <span className="text-sm"><bdi>{item.recordLabel}</bdi></span>
  ));

  const current = sections.find((s) => s.id === filters.section);
  const nameOf = (s: LibrarySection) => displayName({ name: s.name, nameAr: s.nameAr, nameEn: s.name }, language);
  const filtered = Boolean(query || filters.source || filters.folder || filters.uploader || filters.from || filters.to);
  const clear = () => { setQ(''); change({ ...openSection(filters.section), q: undefined }); };
  const companiesWhere = (ok: (p: LibraryPage) => boolean) => rights.filter((r) => ok(r.page)).map((r) => r.companyId);
  // Uploading: to the one company open, or on a group to the one chosen among those that take this person's files.
  const addable = companiesWhere((p) => p.sections.some((s) => s.canAdd && (!filters.section || s.id === filters.section)));
  const uploadTo = inTree ? [target, create.target].find((id) => addable.includes(id)) ?? addable[0] : selectedCompany?.id;
  const canUpload = Boolean(uploadTo) && addable.includes(uploadTo!);
  const sectionsOf = (companyId: string | undefined) => rights.find((r) => r.companyId === companyId)?.page.sections ?? [];
  const companyOf = (item: LibraryItem | null) => item?.companyId ?? (inTree ? undefined : selectedCompany?.id);
  const ownerCompanies = companiesWhere((p) => p.library.canNameOwners);
  const settingCompanies = settingUp === 'new'
    ? companiesWhere((p) => p.library.canAddSection)
    : settingUp ? (inTree ? settingUp.configureIn ?? [] : [selectedCompany?.id ?? '']) : [];

  return (
    <div className="flex flex-col gap-4 md:flex-row">
      <SectionRail
        sections={sections}
        active={filters.section}
        onOpen={(id) => change(openSection(id))}
        onAdd={library.canAddSection ? () => setSettingUp('new') : undefined}
      />
      <div className="min-w-0 flex-1 space-y-3">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <bdi>{current ? nameOf(current) : tr('All files', 'كل الملفات')}</bdi>
          {current?.isPrivate && <Lock className="h-4 w-4 text-muted-foreground" aria-hidden />}
        </h2>
        <div className="flex flex-wrap gap-1">
          {ownerCompanies.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setOwnersOpen(true)}>
              <Crown className="me-2 h-4 w-4" aria-hidden />{tr('Library owners', 'مالكو المكتبة')}
            </Button>
          )}
          {current?.canConfigure && (
            <Button variant="ghost" size="sm" onClick={() => setSettingUp(current)}>
              <Settings2 className="me-2 h-4 w-4" aria-hidden />{tr('Section access', 'صلاحيات القسم')}
            </Button>
          )}
          {onNewDocument && !current?.isPrivate && (
            <Button size="sm" variant="outline" onClick={onNewDocument}>
              <FilePlus2 className="me-2 h-4 w-4" aria-hidden />
              {tr('New document', 'مستند جديد')}
            </Button>
          )}
          {canUpload && (
            <Button size="sm" onClick={() => setUploadOpen(true)}>
              <Upload className="me-2 h-4 w-4" aria-hidden />
              {tr('Upload', 'رفع ملف')}
            </Button>
          )}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end">
        <div className="relative col-span-2 min-w-[14rem] flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder={tr('Search by name, client, folder or words inside the file', 'ابحث بالاسم أو العميل أو المجلد أو كلمات داخل الملف')}
            className="px-9"
            aria-label={tr('Search the library', 'البحث في المكتبة')}
            dir="auto"
          />
        </div>
        <Select value={filters.source ?? 'all'} onValueChange={(v) => change({ source: v === 'all' ? undefined : v })}>
          <SelectTrigger className="sm:w-48" aria-label={tr('From', 'المصدر')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{tr('From anywhere', 'من كل مكان')}</SelectItem>
            {sources.map((s) => <SelectItem key={s.value} value={s.value}>{tr(s.en, s.ar)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filters.folder ?? 'all'} onValueChange={(v) => change({ folder: v === 'all' ? undefined : v })}>
          <SelectTrigger className="sm:w-44" aria-label={tr('Folder', 'المجلد')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{tr('All folders', 'كل المجلدات')}</SelectItem>
            {folders.map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filters.uploader ?? 'all'} onValueChange={(v) => change({ uploader: v === 'all' ? undefined : v })}>
          <SelectTrigger className="sm:w-44" aria-label={tr('Added by', 'أضافه')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{tr('Added by anyone', 'أضافه أي شخص')}</SelectItem>
            {uploaders.map((u) => <SelectItem key={u.id} value={u.id}><bdi>{u.name}</bdi></SelectItem>)}
          </SelectContent>
        </Select>
        <div className="col-span-2 flex items-center gap-1">
          <Input type="date" className="min-w-0 sm:w-40" value={filters.from ?? ''} max={filters.to} onChange={(e) => change({ from: e.target.value })} aria-label={tr('Added from', 'أضيف من تاريخ')} title={tr('Added from', 'أضيف من تاريخ')} />
          <span className="text-muted-foreground" aria-hidden>–</span>
          <Input type="date" className="min-w-0 sm:w-40" value={filters.to ?? ''} min={filters.from} onChange={(e) => change({ to: e.target.value })} aria-label={tr('Added until', 'أضيف حتى تاريخ')} title={tr('Added until', 'أضيف حتى تاريخ')} />
        </div>
        {filtered && (
          <Button variant="ghost" onClick={clear}><X className="me-2 h-4 w-4" aria-hidden />{tr('Clear', 'مسح')}</Button>
        )}
      </div>

      <MissingCompanies missing={missing} />
      {truncated && (
        <p className="text-xs text-muted-foreground">
          {inTree
            ? tr('Showing the newest files. Search or filter to find older ones.', 'تظهر أحدث الملفات. ابحث أو استخدم الفلاتر للوصول للأقدم.')
            : tr('Showing the newest 500 files. Search or filter to find older ones.', 'تظهر أحدث ٥٠٠ ملف. ابحث أو استخدم الفلاتر للوصول للأقدم.')}
        </p>
      )}

      {loading && !items.length ? (
        <Skeleton className="h-48 w-full rounded-lg" />
      ) : !items.length ? (
        <div className="rounded-lg border border-dashed p-8 text-center">
          <Library className="mx-auto mb-2 h-8 w-8 text-muted-foreground" aria-hidden />
          <p className="font-medium">
            {filtered ? tr('No files match', 'لا توجد ملفات مطابقة') : filters.section ? tr('Nothing in this section yet', 'لا ملفات في هذا القسم بعد') : tr('The library is empty', 'المكتبة فارغة')}
          </p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            {filtered
              ? tr('Try another word or clear the filters.', 'جرّب كلمة أخرى أو امسح الفلاتر.')
              : filters.section === 'private'
                ? library.hasOwner
                  ? tr('Files you upload here are seen only by the people you name and the library owner.', 'الملفات التي ترفعها هنا يراها من تختارهم ومالك المكتبة فقط.')
                  : tr('A library owner has to be named before anyone adds private files.', 'يجب تعيين مالك للمكتبة قبل إضافة ملفات خاصة.')
              : full
                ? tr(
                  'Files attached to tasks, clients, invoices and projects show up here, along with documents you create. Upload company papers straight to the library.',
                  'الملفات المرفقة على المهام والعملاء والفواتير والمشاريع تظهر هنا، مع المستندات اللي تنشئها. ارفع أوراق الشركة مباشرة للمكتبة.',
                )
                : tr(
                  'Files attached to your tasks and projects show up here.',
                  'الملفات المرفقة على مهامك ومشاريعك تظهر هنا.',
                )}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tr('Name', 'الاسم')}</TableHead>
                <TableHead className="max-md:hidden">{tr('From', 'المصدر')}</TableHead>
                <TableHead className="max-md:hidden">{tr('Folder', 'المجلد')}</TableHead>
                <TableHead className="max-md:hidden">{tr('Added', 'أضيف')}</TableHead>
                <TableHead className="text-end">{tr('Actions', 'الإجراءات')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={`${item.kind}-${item.id}`}>
                  <TableCell>
                    <button
                      type="button"
                      onClick={() => open(item)}
                      className="flex max-w-[12rem] items-center sm:max-w-[22rem] gap-2 text-start font-medium hover:underline"
                    >
                      <FileIcon item={item} />
                      <bdi className="truncate">{item.name}</bdi>
                      {item.isPrivate && <Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label={tr('Private', 'خاص')} />}
                    </button>
                    {item.sizeBytes !== undefined && <span className="ms-6 text-xs tabular-nums text-muted-foreground" dir="ltr">{sizeLabel(item.sizeBytes)}</span>}
                    {item.companyId && <CompanyLabel companyId={item.companyId} />}
                    <div className="text-xs text-muted-foreground md:hidden">
                      <span dir="ltr">{format(item.createdAt, 'd MMM yyyy')}</span> <bdi>{item.uploadedByName}</bdi>
                    </div>
                    {item.recordLabel && <div className="md:hidden">{recordLink(item)}</div>}
                    {item.snippet && (
                      <p className="mt-1 max-w-[28rem] text-xs leading-relaxed text-muted-foreground" dir="auto">{item.snippet}</p>
                    )}
                  </TableCell>
                  <TableCell className="max-md:hidden">
                    <div className="text-xs text-muted-foreground">{sourceLabel(item)}</div>
                    {recordLink(item)}
                  </TableCell>
                  <TableCell className="max-md:hidden">{item.folder ? <Badge variant="secondary"><bdi>{item.folder}</bdi></Badge> : null}</TableCell>
                  <TableCell className="text-sm text-muted-foreground max-md:hidden">
                    <div className="whitespace-nowrap">{format(item.createdAt, 'd MMM yyyy')}</div>
                    <bdi className="text-xs">{item.uploadedByName ?? ''}</bdi>
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      {(item.kind === 'document' || item.hasContent) && (
                        <Button size="icon" variant="ghost" onClick={() => download(item)} aria-label={tr('Download', 'تنزيل')} title={tr('Download', 'تنزيل')}>
                          <Download className="h-4 w-4" aria-hidden />
                        </Button>
                      )}
                      {(item.can.edit || item.can.manage) && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button size="icon" variant="ghost" aria-label={tr('More', 'المزيد')}><MoreHorizontal className="h-4 w-4" aria-hidden /></Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {item.can.edit && (
                              <DropdownMenuItem onSelect={() => setMoving(item)}><FolderInput className="me-2 h-4 w-4" aria-hidden />{tr('Rename or move', 'إعادة التسمية أو النقل')}</DropdownMenuItem>
                            )}
                            {item.can.manage && (
                              <DropdownMenuItem onSelect={() => setSharing(item)}><Lock className="me-2 h-4 w-4" aria-hidden />{tr('Who can open it', 'من يستطيع فتحه')}</DropdownMenuItem>
                            )}
                            {item.can.manage && item.kind === 'attachment' && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem className="text-destructive" onSelect={() => remove(item)}><Trash2 className="me-2 h-4 w-4" aria-hidden />{tr('Delete', 'حذف')}</DropdownMenuItem>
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

      {uploadTo && (
        <UploadDialog
          open={uploadOpen}
          onOpenChange={setUploadOpen}
          companyId={uploadTo}
          target={<CreateTargetSelect choices={addable} target={uploadTo} setTarget={(id) => { setTarget(id); create.setTarget(id); }} />}
          sections={sectionsOf(uploadTo).filter((s) => s.canAdd)}
          defaultSection={filters.section}
          folders={folders}
          defaultFolder={filters.folder ?? ''}
          onUploaded={load}
        />
      )}
      <MoveDialog item={moving} sections={sectionsOf(companyOf(moving)).filter((s) => s.id !== 'private' && (s.canAdd || s.id === moving?.sectionId))} folders={folders} onClose={() => setMoving(null)} onSaved={load} />
      <FileAccessDialog item={sharing} companyId={companyOf(sharing)} onClose={() => setSharing(null)} onSaved={load} />
      <SectionDialog
        open={settingUp !== null}
        section={settingUp === 'new' ? null : settingUp}
        companyIds={settingCompanies}
        hasOwner={library.hasOwner}
        onClose={() => setSettingUp(null)}
        onSaved={(next) => { if (next !== undefined) change(openSection(next ?? undefined)); load(); }}
      />
      <OwnersDialog open={ownersOpen} companyIds={ownerCompanies} onClose={() => setOwnersOpen(false)} onSaved={load} />
      </div>
    </div>
  );
}

function UploadDialog({
  open, onOpenChange, companyId, target, sections, defaultSection, folders, defaultFolder, onUploaded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
  /** On a whole group: which company the file goes to. */
  target?: React.ReactNode;
  /** The sections this person may add to there. */
  sections: LibrarySection[];
  defaultSection?: string;
  folders: string[];
  defaultFolder: string;
  onUploaded: () => void;
}) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const [files, setFiles] = React.useState<File[]>([]);
  const [folder, setFolder] = React.useState(defaultFolder);
  const [picked, setPicked] = React.useState('');
  const [people, setPeople] = React.useState<Grant[]>([]);
  // Another company may not have the section that was chosen.
  const section = sections.find((s) => s.id === (picked || defaultSection))?.id ?? sections.find((s) => s.id === 'work')?.id ?? sections[0]?.id ?? '';
  const isPrivate = section === 'private';
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (open) { setFiles([]); setFolder(defaultFolder); setPicked(''); setPeople([]); }
  }, [open, defaultFolder]);

  // Another company has its own sections and people.
  React.useEffect(() => { setPicked(''); setPeople([]); }, [companyId]);

  const tooBig = files.filter((f) => f.size > MAX_BYTES);

  const submit = async () => {
    if (!files.length || tooBig.length) return;
    setSaving(true);
    try {
      for (const file of files) {
        await uploadToLibrary(companyId, {
          fileName: file.name,
          mimeType: file.type || undefined,
          sizeBytes: file.size,
          contentBase64: await readFileAsDataUrl(file),
          folder: folder.trim() || undefined,
          sectionId: section || undefined,
          people: isPrivate ? people.map((p) => ({ userId: p.value, level: p.level })) : undefined,
        });
      }
      toast({ title: files.length === 1 ? tr('File uploaded', 'تم رفع الملف') : tr(`${files.length} files uploaded`, `تم رفع ${files.length} ملفات`) });
      onOpenChange(false);
      onUploaded();
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Upload failed', 'فشل الرفع'), description: error?.message });
      onUploaded();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr('Upload to the library', 'رفع ملف للمكتبة')}</DialogTitle>
          <DialogDescription>
            {tr('Company papers, contracts, profiles — anything the team needs to find later. Up to 20 MB per file.', 'أوراق الشركة، العقود، البروفايلات — أي شيء يحتاجه الفريق لاحقاً. حتى ٢٠ ميغا للملف.')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {target}
          <div className="space-y-1">
            <Label htmlFor="library-files">{tr('Files', 'الملفات')}</Label>
            <Input id="library-files" type="file" multiple onChange={(event) => setFiles(Array.from(event.target.files ?? []))} />
            {tooBig.length > 0 && (
              <p className="text-xs text-destructive">
                {tr('Over 20 MB: ', 'أكبر من ٢٠ ميغا: ')}<bdi>{tooBig.map((f) => f.name).join('، ')}</bdi>
              </p>
            )}
          </div>
          {sections.length > 0 && (
            <div className="space-y-1">
              <Label htmlFor="library-section">{tr('Section', 'القسم')}</Label>
              <Select value={section} onValueChange={setPicked}>
                <SelectTrigger id="library-section"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {sections.map((s) => <SelectItem key={s.id} value={s.id}><bdi>{displayName({ name: s.name, nameAr: s.nameAr, nameEn: s.name }, language)}</bdi></SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          {isPrivate && (
            <div className="space-y-2">
              <Label>{tr('Who can open it', 'من يستطيع فتحه')}</Label>
              <GrantList companyId={companyId} grants={people} onChange={setPeople} peopleOnly />
              <p className="text-sm text-muted-foreground">{tr('You and the library owner can open it too. System admins cannot.', 'أنت ومالك المكتبة تستطيعان فتحه أيضاً. مدير النظام لا يستطيع.')}</p>
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="library-folder">{tr('Folder (optional)', 'المجلد (اختياري)')}</Label>
            <Input id="library-folder" list="library-folders" value={folder} onChange={(event) => setFolder(event.target.value)} placeholder={tr('e.g. Contracts', 'مثلاً: عقود')} dir="auto" maxLength={80} />
            <datalist id="library-folders">{folders.map((f) => <option key={f} value={f} />)}</datalist>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{tr('Cancel', 'إلغاء')}</Button>
          <Button onClick={submit} disabled={saving || !files.length || tooBig.length > 0}>
            {saving ? tr('Uploading…', 'جارٍ الرفع…') : tr('Upload', 'رفع')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MoveDialog({
  item, sections, folders, onClose, onSaved,
}: {
  item: LibraryItem | null;
  /** Where it can go. A file made private by itself stays private wherever it is kept. */
  sections: LibrarySection[];
  folders: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const [name, setName] = React.useState('');
  const [folder, setFolder] = React.useState('');
  const [paper, setPaper] = React.useState<PaperForm>(NO_PAPER);
  const [section, setSection] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  // Only a company's own file can be one of its papers.
  const canBePaper = item?.entityType === 'company';
  const bad = canBePaper && paper.paperType !== '' && badPaperDates(paper);

  React.useEffect(() => {
    if (!item) return;
    setName(item.name);
    setSection(item.sectionId);
    setFolder(item.folder ?? '');
    setPaper({ paperType: item.paperType ?? '', paperNumber: item.paperNumber ?? '', issuedOn: item.issuedOn ?? '', expiresOn: item.expiresOn ?? '' });
  }, [item]);

  const save = async () => {
    if (!item || !name.trim() || bad) return;
    setSaving(true);
    try {
      if (section !== item.sectionId) await moveToSection(item, section);
      if (item.kind === 'attachment') await updateLibraryFile(item.id, {
        // Only what changed here, so a colleague's newer edit of the rest stays.
        ...(name.trim() !== item.name ? { fileName: name.trim() } : {}),
        ...(folder.trim() !== (item.folder ?? '') ? { folder: folder.trim() } : {}),
        ...(canBePaper ? changedPaper(item, paperFields(paper)) : {}),
      });
      onClose();
      onSaved();
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not save', 'تعذّر الحفظ'), description: error?.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(item)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr('Rename or move', 'إعادة التسمية أو النقل')}</DialogTitle>
          <DialogDescription>{tr('Leave the folder empty to take the file out of its folder.', 'اترك المجلد فارغاً لإخراج الملف من مجلده.')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {sections.length > 0 && item?.sectionId !== 'private' && (
            <div className="space-y-1">
              <Label htmlFor="library-move-section">{tr('Section', 'القسم')}</Label>
              <Select value={section} onValueChange={setSection}>
                <SelectTrigger id="library-move-section"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {sections.map((s) => <SelectItem key={s.id} value={s.id}><bdi>{displayName({ name: s.name, nameAr: s.nameAr, nameEn: s.name }, language)}</bdi></SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          {item?.kind === 'attachment' && <>
          <div className="space-y-1">
            <Label htmlFor="library-name">{tr('File name', 'اسم الملف')}</Label>
            <Input id="library-name" value={name} onChange={(event) => setName(event.target.value)} dir="auto" maxLength={200} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="library-move-folder">{tr('Folder', 'المجلد')}</Label>
            <Input id="library-move-folder" list="library-move-folders" value={folder} onChange={(event) => setFolder(event.target.value)} dir="auto" maxLength={80} />
            <datalist id="library-move-folders">{folders.map((f) => <option key={f} value={f} />)}</datalist>
          </div>
          {canBePaper && <PaperInputs value={paper} onChange={setPaper} withType />}
          </>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{tr('Cancel', 'إلغاء')}</Button>
          <Button onClick={save} disabled={saving || !name.trim() || bad}>{saving ? tr('Saving…', 'جارٍ الحفظ…') : tr('Save', 'حفظ')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

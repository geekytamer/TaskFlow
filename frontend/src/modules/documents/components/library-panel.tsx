'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { format } from 'date-fns';
import {
  CheckCircle2, Crown, Download, File, FileImage, FilePlus2, FileSignature, FileSpreadsheet, FileText, FolderInput, Library, Lock, MessageSquareWarning,
  FolderUp, Images, Landmark, List, MoreHorizontal, Search, Send, Settings2, Trash2, Upload, Wand2, X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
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
import { mergeLibrary, ownSectionId } from '@/modules/documents/lib/merge-library';
import { downloadDocumentPdf } from '@/services/documentService';
import { deleteRecordAttachment, downloadRecordAttachment } from '@/services/financeService';
import {
  fetchFile, getFileText, getLibrary, getLibrarySuggestions, markOpened, setReview, setStarred,
  type LibraryFilters, type LibraryItem, type LibraryPage, type LibrarySection, type ReviewStatus,
} from '@/services/libraryService';
import { isFiltered, openMine, openSection, readFilters, writeFilters } from '@/modules/documents/lib/library-filters';

import { PAPER_TYPES } from '../lib/papers';
import { layoutsFor, readLayout, saveLayout, type LibraryLayout } from '../lib/library-layout';
import { FileAccessDialog, OwnersDialog, SectionDialog } from './library-access';
import { REVIEWS, StateBadge, TERMS } from './library-badges';
import { BulkUploadDialog, SortSuggestionsDialog } from './library-bulk';
import { ChangesDialog, ContractDialog, MoveDialog, UploadDialog } from './library-dialogs';
import { FilterDates, FilterName, FilterSelect } from './library-filter';
import { FolderBar, MoveManyDialog, RenameFolderDialog } from './library-folders';
import { DesignGallery, PaperCards, StarButton } from './library-gallery';
import { AgreementList, InvoiceList, InvoiceMatches } from './library-invoices';
import { LibraryPreview, type PreviewTarget } from './library-preview';
import { SectionRail } from './section-rail';

const EMPTY: LibraryPage = {
  items: [], truncated: false, folders: [], total: 0, uploaders: [], sections: [], parties: [], clients: [], campaigns: [],
  library: { hasOwner: false, isOwner: false, canNameOwners: false, canAddSection: false },
};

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
  { value: 'expense', en: 'Expenses', ar: 'المصروفات' },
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
  const [bulkOpen, setBulkOpen] = React.useState(false);
  const [sortOpen, setSortOpen] = React.useState(false);
  /** Files waiting to be placed (the sort window's list), once known. */
  const [waiting, setWaiting] = React.useState<number | null>(null);
  /** Asked again after files move or arrive. */
  const [sortTick, setSortTick] = React.useState(0);
  /** Files picked in the list, to move together. */
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [movingMany, setMovingMany] = React.useState<LibraryItem[]>([]);
  const [renaming, setRenaming] = React.useState<string | null>(null);
  const [moving, setMoving] = React.useState<LibraryItem | null>(null);
  const [detailing, setDetailing] = React.useState<LibraryItem | null>(null);
  const [changing, setChanging] = React.useState<LibraryItem | null>(null);
  /** What is open in the preview: one of the files, or a paper from the invoices list. */
  const [opened, setOpened] = React.useState<LibraryItem | null>(null);
  const [shown, setShown] = React.useState<PreviewTarget | null>(null);
  // How the open section shows its files, as last chosen there on this device.
  const [layout, setLayout] = React.useState<LibraryLayout>('list');
  React.useEffect(() => { setLayout(readLayout(filters.section, window.localStorage)); }, [filters.section]);
  const chooseLayout = (next: LibraryLayout) => { setLayout(next); saveLayout(filters.section, next, window.localStorage); };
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
        // A section a company made is one shelf with the same-named ones of the others: each brings its share.
        const opened = filters.section ? pages.flatMap((p) => p.page.sections).find((s) => s.id === filters.section) : undefined;
        if (opened && !opened.builtIn) {
          pages = await Promise.all(pages.map(async (p) => {
            const own = ownSectionId(p.page.sections, opened, opened.id);
            if (!own || own === opened.id) return p;
            try {
              const mine = await getLibrary(p.companyId, { ...filters, section: own });
              return { companyId: p.companyId, page: { ...mine, items: mine.items.map((i) => ({ ...i, sectionId: opened.id })) } };
            } catch {
              return p;
            }
          }));
        }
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
  // A new list, a new choice.
  React.useEffect(() => { setPicked(new Set()); }, [page]);
  /** After something moved or arrived: the list and what waits to be sorted. */
  const reload = React.useCallback(() => { void load(); setSortTick((t) => t + 1); }, [load]);

  const open = (item: LibraryItem) => {
    // For their own recently opened list; nothing is lost if it isn't written.
    void markOpened(item).catch(() => undefined);
    if (item.kind === 'attachment' && !item.hasContent) {
      if (item.url) window.open(item.url, '_blank', 'noopener,noreferrer');
      return;
    }
    setOpened(item);
  };

  /** Changes the file on the screen at once; the list is asked again only if that failed. */
  const patch = (item: LibraryItem, change: Partial<LibraryItem>) => {
    const same = (i: LibraryItem) => i.kind === item.kind && i.id === item.id;
    setPage((p) => ({ ...p, items: p.items.map((i) => (same(i) ? { ...i, ...change } : i)) }));
    setOpened((o) => (o && same(o) ? { ...o, ...change } : o));
  };
  const star = async (item: LibraryItem) => {
    patch(item, { starred: !item.starred });
    try {
      await setStarred(item, !item.starred);
    } catch (error: any) {
      patch(item, { starred: item.starred });
      toast({ variant: 'destructive', title: tr('Could not save', 'تعذّر الحفظ'), description: error?.message });
    }
  };
  const review = async (item: LibraryItem, status: ReviewStatus) => {
    try {
      patch(item, { review: await setReview(item, status) });
      toast({ title: status === 'approved' ? tr('Approved', 'تم الاعتماد') : tr('Sent for approval', 'أُرسل للموافقة') });
      // The open list may be of one status only.
      if (filters.review) load();
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not save', 'تعذّر الحفظ'), description: error?.message });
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
  const filtered = isFiltered(filters);
  const clear = () => { setQ(''); change({ ...openSection(filters.section), mine: filters.mine, view: filters.view, q: undefined }); };
  // Invoices and Contracts hold records besides files: their own list, for whoever has any there.
  const hasRecords = (current?.records ?? 0) > 0;
  const showInvoices = current?.id === 'invoices' && hasRecords && filters.view !== 'files';
  const showAgreements = current?.id === 'contracts' && hasRecords && filters.view === 'agreements';
  const showFiles = !showInvoices && !showAgreements;
  const title = current ? nameOf(current)
    : filters.mine === 'starred' ? tr('Starred', 'المفضلة') : filters.mine === 'recent' ? tr('Recently opened', 'آخر ما فتحت') : tr('All files', 'كل الملفات');
  const lists = current?.id === 'invoices' ? [{ view: undefined, label: tr('Invoices', 'الفواتير') }, { view: 'files', label: tr('Files', 'الملفات') }]
    : current?.id === 'contracts' ? [{ view: undefined, label: tr('Contract files', 'ملفات العقود') }, { view: 'agreements', label: tr('Influencer agreements', 'اتفاقيات المؤثرين') }] : [];
  const inDesign = (item: LibraryItem) => item.sectionId === 'design' && item.review !== undefined;
  const maySend = (item: LibraryItem) => inDesign(item) && item.can.edit && (item.review!.status === 'draft' || item.review!.status === 'changes');
  const mayDecide = (item: LibraryItem) => inDesign(item) && item.can.manage && item.review!.status === 'waiting';
  const companiesWhere = (ok: (p: LibraryPage) => boolean) => rights.filter((r) => ok(r.page)).map((r) => r.companyId);
  // Uploading: to the one company open, or on a group to the one chosen among those that take this person's files.
  const addable = companiesWhere((p) => p.sections.some((s) => s.canAdd && (!filters.section || s.id === filters.section)));
  const uploadTo = inTree ? [target, create.target].find((id) => addable.includes(id)) ?? addable[0] : selectedCompany?.id;
  const canUpload = Boolean(uploadTo) && addable.includes(uploadTo!);
  React.useEffect(() => {
    if (!canUpload || !uploadTo) { setWaiting(null); return undefined; }
    let gone = false;
    getLibrarySuggestions(uploadTo).then((r) => { if (!gone) setWaiting(r.items.length); }).catch(() => { if (!gone) setWaiting(null); });
    return () => { gone = true; };
  }, [canUpload, uploadTo, sortTick]);
  const keyOf = (item: LibraryItem) => `${item.kind}-${item.id}`;
  const movable = items.filter((i) => i.can.edit);
  const pickedItems = items.filter((i) => picked.has(keyOf(i)));
  const togglePick = (item: LibraryItem) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(keyOf(item))) next.delete(keyOf(item)); else next.add(keyOf(item));
    return next;
  });
  /** Companies a folder is renamed in: the one open, or on a group each one listed. */
  const folderCompanies = inTree ? rights.map((r) => r.companyId) : selectedCompany?.id ? [selectedCompany.id] : [];
  const sectionsOf = (companyId: string | undefined) => rights.find((r) => r.companyId === companyId)?.page.sections ?? [];
  const companyOf = (item: LibraryItem | null) => item?.companyId ?? (inTree ? undefined : selectedCompany?.id);
  const ownerCompanies = companiesWhere((p) => p.library.canNameOwners);
  const settingCompanies = settingUp === 'new'
    ? companiesWhere((p) => p.library.canAddSection)
    : settingUp ? (inTree ? settingUp.configureIn ?? [] : [selectedCompany?.id ?? '']) : [];

  const clearButton = filtered && <Button variant="ghost" onClick={clear}><X className="me-2 h-4 w-4" aria-hidden />{tr('Clear', 'مسح')}</Button>;

  const searchBox = (hint: string) => (
    <div className="relative col-span-2 min-w-[14rem] flex-1">
      <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input value={q} onChange={(event) => setQ(event.target.value)} placeholder={hint} className="px-9" aria-label={tr('Search the library', 'البحث في المكتبة')} dir="auto" />
    </div>
  );

  /** Each section is filtered by what its files have. */
  const fileFilters = () => {
    const byPerson = (all: string) => <FilterName value={filters.uploader} onChange={(v) => change({ uploader: v })} options={uploaders.map((u) => ({ value: u.id, label: u.name }))} all={all} />;
    const term = <FilterSelect value={filters.term} onChange={(v) => change({ term: v })} options={TERMS} all={tr('Any date', 'كل التواريخ')} label={tr('Validity', 'السريان')} />;
    const pick = (rows: Array<{ id: string; name: string }>) => rows.map((r) => ({ value: r.id, label: r.name }));
    if (filters.mine) return null;
    if (filters.section === 'design') return (
      <>
        <FilterSelect value={filters.review} onChange={(v) => change({ review: v })} options={REVIEWS} all={tr('Any status', 'كل الحالات')} label={tr('Status', 'الحالة')} />
        {page.clients.length > 0 && <FilterName value={filters.client} onChange={(v) => change({ client: v })} options={pick(page.clients)} all={tr('Any client', 'كل العملاء')} />}
        {page.campaigns.length > 0 && <FilterName value={filters.campaign} onChange={(v) => change({ campaign: v })} options={pick(page.campaigns)} all={tr('Any campaign', 'كل الحملات')} />}
        {byPerson(tr('Any designer', 'كل المصممين'))}
      </>
    );
    if (filters.section === 'contracts') return (
      <>
        {term}
        <FilterName value={filters.party} onChange={(v) => change({ party: v })} options={page.parties.map((p) => ({ value: p, label: p }))} all={tr('With anyone', 'كل الأطراف')} />
      </>
    );
    if (filters.section === 'papers') return (
      <>
        <FilterSelect value={filters.paperType} onChange={(v) => change({ paperType: v })} options={[...PAPER_TYPES]} all={tr('Any paper', 'كل الأوراق')} label={tr('Paper', 'الورقة')} />
        {term}
      </>
    );
    return (
      <>
        <FilterSelect value={filters.source} onChange={(v) => change({ source: v })} options={sources} all={tr('From anywhere', 'من كل مكان')} label={tr('From', 'المصدر')} />
        <FilterName value={filters.folder} onChange={(v) => change({ folder: v })} options={folders.map((f) => ({ value: f, label: f }))} all={tr('All folders', 'كل المجلدات')} />
        {byPerson(tr('Added by anyone', 'أضافه أي شخص'))}
        <FilterDates filters={filters} change={change} from={tr('Added from', 'أضيف من تاريخ')} until={tr('Added until', 'أضيف حتى تاريخ')} />
      </>
    );
  };

  const menu = (item: LibraryItem) => {
    const mayDownload = item.kind === 'document' || item.hasContent;
    if (!mayDownload && !item.can.edit && !item.can.manage) return null;
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={tr(`More for ${item.name}`, `المزيد: ${item.name}`)}><MoreHorizontal className="h-4 w-4" aria-hidden /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {maySend(item) && <DropdownMenuItem onSelect={() => review(item, 'waiting')}><Send className="me-2 h-4 w-4" aria-hidden />{tr('Send for approval', 'إرسال للموافقة')}</DropdownMenuItem>}
          {mayDecide(item) && (
            <>
              <DropdownMenuItem onSelect={() => review(item, 'approved')}><CheckCircle2 className="me-2 h-4 w-4" aria-hidden />{tr('Approve', 'اعتماد')}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setChanging(item)}><MessageSquareWarning className="me-2 h-4 w-4" aria-hidden />{tr('Ask for changes', 'طلب تعديل')}</DropdownMenuItem>
            </>
          )}
          {mayDownload && <DropdownMenuItem onSelect={() => download(item)}><Download className="me-2 h-4 w-4" aria-hidden />{tr('Download', 'تنزيل')}</DropdownMenuItem>}
          {item.can.edit && item.sectionId === 'contracts' && (
            <DropdownMenuItem onSelect={() => setDetailing(item)}><FileSignature className="me-2 h-4 w-4" aria-hidden />{tr('Contract details', 'تفاصيل العقد')}</DropdownMenuItem>
          )}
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
    );
  };

  const previewOf = (item: LibraryItem): PreviewTarget => ({
    key: `${item.kind}:${item.id}`, name: item.name, mimeType: item.kind === 'document' ? 'application/pdf' : item.mimeType,
    load: () => fetchFile(item.kind === 'document' ? `/documents/${item.id}/pdf` : `/record-attachments/${item.id}/content`),
    text: async () => (await getFileText(item)).text,
    download: () => { void download(item); },
    star: { on: item.starred, toggle: () => { void star(item); } },
    note: (
      <>
        {inDesign(item) && <StateBadge of={REVIEWS} value={item.review?.status} />}
        {(item.sectionId === 'contracts' || item.sectionId === 'papers') && <StateBadge of={TERMS} value={item.term} />}
        <span><bdi>{item.uploadedByName}</bdi> <span dir="ltr">{format(item.createdAt, 'd MMM yyyy')}</span></span>
        {recordLink(item)}
        {inDesign(item) && item.review?.note && <bdi className="basis-full text-foreground">{item.review.byName}: {item.review.note}</bdi>}
      </>
    ),
    actions: (
      <>
        {maySend(item) && <Button size="sm" onClick={() => review(item, 'waiting')}><Send className="me-2 h-4 w-4" aria-hidden />{tr('Send for approval', 'إرسال للموافقة')}</Button>}
        {mayDecide(item) && (
          <>
            <Button size="sm" onClick={() => review(item, 'approved')}><CheckCircle2 className="me-2 h-4 w-4" aria-hidden />{tr('Approve', 'اعتماد')}</Button>
            <Button size="sm" variant="outline" onClick={() => { setOpened(null); setChanging(item); }}>{tr('Ask for changes', 'طلب تعديل')}</Button>
          </>
        )}
      </>
    ),
  });
  const asContracts = filters.section === 'contracts';

  return (
    <div className="flex flex-col gap-4 md:flex-row">
      <SectionRail
        sections={sections}
        active={filters.section}
        mine={filters.mine}
        onOpen={(id) => change(openSection(id))}
        onMine={(mine) => change(openMine(mine))}
        onAdd={library.canAddSection ? () => setSettingUp('new') : undefined}
      />
      <div className="min-w-0 flex-1 space-y-3">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <bdi>{title}</bdi>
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
          {canUpload && !showInvoices && !showAgreements && !current?.isPrivate && (
            <Button size="sm" variant="outline" onClick={() => setSortOpen(true)}>
              <Wand2 className="me-2 h-4 w-4" aria-hidden />
              {tr('Sort files', 'ترتيب الملفات')}
              {waiting ? <Badge className="ms-2 h-5 px-1.5 tabular-nums" aria-label={tr(`${waiting} waiting`, `${waiting} بانتظار الترتيب`)}>{waiting.toLocaleString(language === 'ar' ? 'ar-OM' : 'en')}</Badge> : null}
            </Button>
          )}
          {canUpload && !showInvoices && !showAgreements && !current?.isPrivate && (
            <Button size="sm" variant="outline" onClick={() => setBulkOpen(true)}>
              <FolderUp className="me-2 h-4 w-4" aria-hidden />
              {tr('Upload a folder', 'رفع مجلد')}
            </Button>
          )}
          {canUpload && !showInvoices && !showAgreements && (
            <Button size="sm" onClick={() => setUploadOpen(true)}>
              <Upload className="me-2 h-4 w-4" aria-hidden />
              {tr('Upload', 'رفع ملف')}
            </Button>
          )}
        </div>
      </div>
      {hasRecords && lists.length > 0 && (
        <div className="inline-flex rounded-md border p-0.5" role="group" aria-label={tr('Show', 'عرض')}>
          {lists.map((l) => (
            <Button key={l.label} size="sm" variant={filters.view === l.view ? 'secondary' : 'ghost'} aria-pressed={filters.view === l.view}
              onClick={() => change({ ...openSection(filters.section), view: l.view })}>{l.label}</Button>
          ))}
        </div>
      )}
      {showInvoices && <InvoiceList scopeKey={scopeKey} filters={filters} change={change} search={searchBox(tr('Search by number, client or supplier', 'ابحث بالرقم أو العميل أو المورد'))} clear={clearButton} onPreview={setShown} />}
      {showAgreements && <AgreementList scopeKey={scopeKey} q={query} search={searchBox(tr('Search by influencer or campaign', 'ابحث بالمؤثر أو الحملة'))} />}
      {showFiles && <>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end">
        {searchBox(filters.section ? tr('Search by name or words inside', 'ابحث بالاسم أو المحتوى') : tr('Search by name, client, folder or words inside the file', 'ابحث بالاسم أو العميل أو المجلد أو كلمات داخل الملف'))}
        {fileFilters()}
        {clearButton}
        <div role="group" aria-label={tr('Show files as', 'طريقة العرض')} className="col-span-2 flex h-10 items-center gap-1 rounded-md border p-1 sm:ms-auto">
          {layoutsFor(filters.section).map((l) => {
            const Icon = l === 'list' ? List : l === 'pictures' ? Images : Landmark;
            const label = l === 'list' ? tr('List', 'قائمة') : l === 'pictures' ? tr('Pictures', 'صور') : tr('Cards', 'بطاقات');
            return (
              <Button key={l} size="sm" variant={layout === l ? 'secondary' : 'ghost'} aria-pressed={layout === l} className="h-8 flex-1 px-2.5 sm:flex-none" onClick={() => chooseLayout(l)}>
                <Icon className="me-1.5 h-4 w-4" aria-hidden />{label}
              </Button>
            );
          })}
        </div>
      </div>
      {!filters.mine && (
        <FolderBar
          folders={folders}
          counts={page.folderCounts}
          current={filters.folder}
          onOpen={(path) => change({ ...filters, folder: path })}
          onRename={full && canUpload ? setRenaming : undefined}
        />
      )}
      {pickedItems.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/50 px-3 py-2 text-sm" role="status">
          <span>{tr(`${pickedItems.length} picked`, `${pickedItems.length.toLocaleString(language === 'ar' ? 'ar-OM' : 'en')} محدد`)}</span>
          <Button size="sm" onClick={() => setMovingMany(pickedItems)}>
            <FolderInput className="me-2 h-4 w-4" aria-hidden />{tr('Move to a section or folder', 'نقل إلى قسم أو مجلد')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>{tr('Clear', 'إلغاء التحديد')}</Button>
        </div>
      )}
      {!filters.section && !filters.mine && query && <InvoiceMatches scopeKey={scopeKey} q={query} onOpen={() => change(openSection('invoices'))} />}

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
            {filtered ? tr('No files match', 'لا توجد ملفات مطابقة') : filters.mine === 'starred' ? tr('No starred files yet', 'لا ملفات في المفضلة بعد') : filters.mine === 'recent' ? tr('Nothing opened yet', 'لم تفتح ملفات بعد') : filters.section ? tr('Nothing in this section yet', 'لا ملفات في هذا القسم بعد') : tr('The library is empty', 'المكتبة فارغة')}
          </p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            {filtered
              ? tr('Try another word or clear the filters.', 'جرّب كلمة أخرى أو امسح الفلاتر.')
              : filters.mine === 'starred' ? tr('Press the star on a file to find it here.', 'اضغط النجمة على أي ملف ليظهر هنا.')
              : filters.mine === 'recent' ? tr('Files you open show up here, seen only by you.', 'الملفات التي تفتحها تظهر هنا، ولا يراها غيرك.')
              : filters.section === 'contracts' ? tr('Upload a contract with its end date to be reminded before it ends.', 'ارفع العقد مع تاريخ نهايته ليصلك تذكير قبل انتهائه.')
              : filters.section === 'design' ? tr('Upload designs here to review and approve them in one place.', 'ارفع التصاميم هنا لمراجعتها واعتمادها في مكان واحد.')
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
      ) : layout === 'pictures' ? <DesignGallery items={items} onOpen={open} onStar={star} menu={menu} />
        : layout === 'cards' ? <PaperCards items={items} onOpen={open} onStar={star} menu={menu} /> : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8 pe-0">
                  {movable.length > 0 && (
                    <Checkbox
                      checked={movable.every((i) => picked.has(keyOf(i))) ? true : picked.size > 0 ? 'indeterminate' : false}
                      onCheckedChange={(v) => setPicked(v === true ? new Set(movable.map(keyOf)) : new Set())}
                      aria-label={tr('Pick all', 'تحديد الكل')}
                    />
                  )}
                </TableHead>
                <TableHead>{tr('Name', 'الاسم')}</TableHead>
                <TableHead className="max-md:hidden">{asContracts ? tr('With', 'الطرف') : tr('From', 'المصدر')}</TableHead>
                <TableHead className={asContracts ? 'max-sm:hidden' : 'max-md:hidden'}>{asContracts ? tr('Ends', 'النهاية') : tr('Folder', 'المجلد')}</TableHead>
                <TableHead className="max-md:hidden">{tr('Added', 'أضيف')}</TableHead>
                <TableHead className="text-end">{tr('Actions', 'الإجراءات')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={`${item.kind}-${item.id}`} data-state={picked.has(keyOf(item)) ? 'selected' : undefined}>
                  <TableCell className="w-8 pe-0">
                    {item.can.edit && <Checkbox checked={picked.has(keyOf(item))} onCheckedChange={() => togglePick(item)} aria-label={tr(`Pick ${item.name}`, `تحديد ${item.name}`)} />}
                  </TableCell>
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
                    {asContracts ? (
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs md:hidden">
                        <bdi>{item.contract?.party}</bdi>
                        <span className="sm:hidden"><StateBadge of={TERMS} value={item.term} /></span>
                        {item.contract?.endsOn && <bdi dir="ltr" className="tabular-nums sm:hidden">{item.contract.endsOn}</bdi>}
                      </div>
                    ) : item.recordLabel && <div className="md:hidden">{recordLink(item)}</div>}
                    {item.snippet && (
                      <p className="mt-1 max-w-[28rem] text-xs leading-relaxed text-muted-foreground" dir="auto">{item.snippet}</p>
                    )}
                  </TableCell>
                  <TableCell className="max-md:hidden">
                    {asContracts ? <bdi className="text-sm">{item.contract?.party}</bdi> : (
                      <>
                        <div className="text-xs text-muted-foreground">{sourceLabel(item)}</div>
                        {recordLink(item)}
                      </>
                    )}
                  </TableCell>
                  {asContracts ? (
                    <TableCell className="max-sm:hidden">
                      <StateBadge of={TERMS} value={item.term} />
                      {item.contract?.endsOn && <div className="mt-1 text-xs tabular-nums text-muted-foreground"><bdi dir="ltr">{item.contract.endsOn}</bdi></div>}
                    </TableCell>
                  ) : <TableCell className="max-md:hidden">{item.folder ? <Badge variant="secondary"><bdi>{item.folder}</bdi></Badge> : null}</TableCell>}
                  <TableCell className="text-sm text-muted-foreground max-md:hidden">
                    <div className="whitespace-nowrap">{format(item.createdAt, 'd MMM yyyy')}</div>
                    <bdi className="text-xs">{item.uploadedByName ?? ''}</bdi>
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end">
                      <StarButton item={item} onStar={star} className="h-8 w-8" />
                      {menu(item)}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      </>}

      {uploadTo && (
        <UploadDialog
          open={uploadOpen}
          onOpenChange={setUploadOpen}
          companyId={uploadTo}
          target={<CreateTargetSelect choices={addable} target={uploadTo} setTarget={(id) => { setTarget(id); create.setTarget(id); }} />}
          sections={sectionsOf(uploadTo).filter((s) => s.canAdd)}
          defaultSection={inTree && filters.section ? ownSectionId(sectionsOf(uploadTo), current, filters.section) : filters.section}
          folders={folders}
          defaultFolder={filters.folder ?? ''}
          onUploaded={reload}
        />
      )}
      {uploadTo && (
        <BulkUploadDialog
          open={bulkOpen}
          onOpenChange={setBulkOpen}
          companyId={uploadTo}
          target={<CreateTargetSelect choices={addable} target={uploadTo} setTarget={(id) => { setTarget(id); create.setTarget(id); }} />}
          sections={sectionsOf(uploadTo).filter((s) => s.canAdd)}
          onUploaded={reload}
        />
      )}
      {uploadTo && (
        <SortSuggestionsDialog open={sortOpen} onClose={() => setSortOpen(false)} companyId={uploadTo} sections={sectionsOf(uploadTo)} onMoved={reload} />
      )}
      <MoveManyDialog
        items={movingMany}
        sections={sections.filter((s) => s.canAdd && !s.isPrivate && s.id !== 'private')}
        folders={folders}
        ownSection={(item, id) => (inTree ? ownSectionId(sectionsOf(companyOf(item)), sections.find((s) => s.id === id), id) ?? id : id)}
        onClose={() => setMovingMany([])}
        onMoved={reload}
      />
      <RenameFolderDialog
        path={renaming}
        companyIds={folderCompanies}
        onClose={() => setRenaming(null)}
        onRenamed={(to) => { if (to === filters.folder) reload(); else { change({ ...filters, folder: to }); setSortTick((t) => t + 1); } }}
      />
      <MoveDialog item={moving} sections={sectionsOf(companyOf(moving)).filter((s) => s.id !== 'private' && (s.canAdd || s.id === moving?.sectionId))} folders={folders} onClose={() => setMoving(null)} onSaved={reload} />
      <ContractDialog item={detailing} onClose={() => setDetailing(null)} onSaved={load} />
      <ChangesDialog item={changing} onClose={() => setChanging(null)} onSaved={load} />
      <LibraryPreview target={opened ? previewOf(opened) : shown} onClose={() => { setOpened(null); setShown(null); }} />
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

'use client';

/** Every company's legal papers in one grid: open one, see what is missing or expiring, send several. */
import * as React from 'react';
import { Download, Pencil, Plus, Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useCompany } from '@/context/company-context';
import { useCompanyScope } from '@/context/company-scope-context';
import { useI18n } from '@/context/i18n-context';
import { usePermissions } from '@/context/permissions-context';
import { useToast } from '@/hooks/use-toast';
import { fanOut, type MissingCompany } from '@/lib/fan-out';
import { makeZip } from '@/lib/zip';
import { useCreateChoices } from '@/modules/groups/components/company-picker';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import { useModuleSkip } from '@/modules/groups/hooks/use-module-skip';
import { deleteRecordAttachment, fetchAttachmentBlob, readFileAsDataUrl, viewRecordAttachment } from '@/services/financeService';
import { getPapers, updateLibraryFile, uploadToLibrary } from '@/services/libraryService';
import { badPaperDates, NO_PAPER, paperFields, PaperInputs, type PaperForm } from './paper-inputs';
import { cellsOf, matchesPaper, PAPER_TYPES, paperState, type Paper } from '../lib/papers';

const MAX_BYTES = 20 * 1024 * 1024;

export function PapersPanel() {
  const { selectedCompany, companies } = useCompany();
  // A company that keeps its own work still shows its papers with its group.
  const { inTree, companyIdsWithSeparate: companyIds, companyName } = useCompanyScope();
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const { can } = usePermissions();
  const skipOff = useModuleSkip();
  const skip = React.useMemo(() => skipOff('documents'), [skipOff]);
  // Its separate companies' papers show here too, so they can be added and fixed here as well.
  const creatable = new Set(useCreateChoices(inTree ? 'documents.create' : '', true));
  const editable = new Set(useCreateChoices(inTree ? 'documents.edit' : '', true));
  const deletable = new Set(useCreateChoices(inTree ? 'documents.delete' : '', true));
  // A group with no register of its own has no papers: they belong to its companies.
  const umbrella = (id: string) => Boolean(companies.find((c) => c.id === id)?.isUmbrella);
  const mayAdd = (id: string) => !umbrella(id) && (inTree ? creatable.has(id) : can('documents.create'));
  const mayEdit = (id: string) => (inTree ? editable.has(id) : can('documents.edit'));
  const mayDelete = (id: string) => (inTree ? deletable.has(id) : can('documents.delete'));
  const scopeKey = inTree ? companyIds.join(',') : selectedCompany?.id ?? '';

  const [papers, setPapers] = React.useState<Paper[] | null>(null);
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);
  const [q, setQ] = React.useState('');
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [adding, setAdding] = React.useState<{ companyId: string; type: string } | null>(null);
  const [editing, setEditing] = React.useState<Paper | null>(null);
  const [zipping, setZipping] = React.useState(false);
  const request = React.useRef(0);

  const load = React.useCallback(async () => {
    const ticket = ++request.current;
    const { rows, missing: left } = await fanOut(scopeKey.split(',').filter(Boolean), getPapers, { skip });
    if (ticket !== request.current) return;
    setPapers(rows);
    setMissing(left);
  }, [scopeKey, skip]);
  React.useEffect(() => { setPapers(null); setPicked(new Set()); void load(); }, [load]);

  const view = async (p: Paper) => {
    try { await viewRecordAttachment(p.id); }
    catch (e: any) { toast({ variant: 'destructive', title: tr('Could not open the file', 'تعذّر فتح الملف'), description: e?.message }); }
  };

  if (!papers) return <Skeleton className="h-48 w-full rounded-lg" />;
  const shown = new Set(missing.map((m) => m.companyId));
  const ids = scopeKey.split(',').filter((id) => id && !shown.has(id));
  const cells = cellsOf(papers);
  const hits = q.trim() ? papers.filter((p) => matchesPaper(p, companyName(p.companyId), q)) : [];
  const chosen = papers.filter((p) => picked.has(p.id));
  const now = new Date();
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });

  const stateBadge = (p: Paper) => {
    const s = paperState(p.expiresOn, now);
    if (s === 'expired') return <Badge variant="destructive">{tr('Expired', 'منتهية')}</Badge>;
    if (s === 'soon') return <Badge variant="outline" className="whitespace-nowrap border-amber-500 text-amber-700 dark:text-amber-400">{tr('Until', 'حتى')}&nbsp;<bdi dir="ltr">{p.expiresOn}</bdi></Badge>;
    return p.expiresOn ? <span className="text-xs text-muted-foreground">{p.expiresOn}</span> : null;
  };

  const paperRow = (p: Paper) => (
    <div key={p.id} className="flex items-center gap-2">
      {p.hasContent && <Checkbox checked={picked.has(p.id)} onCheckedChange={() => toggle(p.id)} aria-label={tr(`Select ${p.fileName}`, `تحديد ${p.fileName}`)} />}
      <button type="button" onClick={() => view(p)} className="min-w-0 text-start hover:underline">
        <bdi className="block max-w-[12rem] truncate">{p.paperNumber || p.fileName}</bdi>
        {stateBadge(p)}
      </button>
      {(mayEdit(p.companyId) || mayDelete(p.companyId)) && (
        <Button size="icon" variant="ghost" className="h-6 w-6 shrink-0" onClick={() => setEditing(p)}
          aria-label={tr(`Edit or delete ${p.paperNumber || p.fileName}`, `تعديل أو حذف ${p.paperNumber || p.fileName}`)}>
          <Pencil className="h-3 w-3" aria-hidden />
        </Button>
      )}
    </div>
  );

  const downloadChosen = async () => {
    setZipping(true);
    try {
      const files = await Promise.all(chosen.map(async (p) => ({
        name: `${companyName(p.companyId)} - ${p.fileName}`,
        data: new Uint8Array(await (await fetchAttachmentBlob(p.id, true)).arrayBuffer()),
      })));
      const url = URL.createObjectURL(new Blob([makeZip(files) as BlobPart], { type: 'application/zip' }));
      const a = document.createElement('a');
      a.href = url; a.download = 'company-papers.zip';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e: any) {
      toast({ variant: 'destructive', title: tr('Could not download the files', 'تعذّر تنزيل الملفات'), description: e?.message });
    } finally { setZipping(false); }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[14rem] flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} className="ps-9" dir="auto"
            placeholder={tr('e.g. Smart tax certificate', 'مثلاً: سجل البوابة')} aria-label={tr('Find a paper', 'ابحث عن ورقة')} />
        </div>
        <Button variant="outline" disabled={!chosen.length || zipping} onClick={downloadChosen}>
          <Download className="me-2 h-4 w-4" aria-hidden />
          {zipping ? tr('Preparing…', 'جارٍ التجهيز…') : tr(`Download selected (${chosen.length})`, `تنزيل المحدد (${chosen.length})`)}
        </Button>
      </div>
      <MissingCompanies missing={missing} />
      {q.trim() ? (
        hits.length === 0
          ? <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">{tr('No papers match', 'لا توجد أوراق مطابقة')}</p>
          : <ul className="divide-y rounded-lg border">{hits.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-2">
              {paperRow(p)}
              <span className="text-end text-sm text-muted-foreground">{companyName(p.companyId)} · {(() => { const t = PAPER_TYPES.find((x) => x.value === p.paperType); return t ? tr(t.en, t.ar) : p.paperType; })()}</span>
            </li>
          ))}</ul>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader><TableRow>
              <TableHead>{tr('Company', 'الشركة')}</TableHead>
              {PAPER_TYPES.map((t) => <TableHead key={t.value} className="min-w-[9rem]">{tr(t.en, t.ar)}</TableHead>)}
            </TableRow></TableHeader>
            <TableBody>
              {ids.map((id) => (
                <TableRow key={id}>
                  <TableHead scope="row" className="text-foreground"><bdi>{companyName(id)}</bdi></TableHead>
                  {PAPER_TYPES.map((t) => {
                    const list = cells.get(`${id}:${t.value}`) ?? [];
                    const [latest, ...older] = list;
                    return (
                      <TableCell key={t.value} className="align-top">
                        {t.value === 'other' ? list.map(paperRow) : latest ? paperRow(latest) : <span className="text-xs text-muted-foreground">{tr('Missing', 'ناقص')}</span>}
                        {t.value !== 'other' && older.length > 0 && (
                          <details className="mt-1 text-xs text-muted-foreground">
                            <summary className="cursor-pointer">{tr(`Older (${older.length})`, `الأقدم (${older.length})`)}</summary>
                            {older.map(paperRow)}
                          </details>
                        )}
                        {mayAdd(id) && (
                          <Button size="sm" variant="ghost" className="mt-1 h-7 px-2" onClick={() => setAdding({ companyId: id, type: t.value })}
                            aria-label={tr(`Add ${t.en} for ${companyName(id)}`, `إضافة ${t.ar} لـ ${companyName(id)}`)}>
                            <Plus className="h-3.5 w-3.5" aria-hidden />
                          </Button>
                        )}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <AddPaperDialog target={adding} onClose={() => setAdding(null)} onSaved={load} />
      <EditPaperDialog paper={editing} canEdit={editing ? mayEdit(editing.companyId) : false} canDelete={editing ? mayDelete(editing.companyId) : false}
        onClose={() => setEditing(null)} onSaved={load} />
    </div>
  );
}

function AddPaperDialog({ target, onClose, onSaved }: { target: { companyId: string; type: string } | null; onClose: () => void; onSaved: () => void }) {
  const { companyName } = useCompanyScope();
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const [file, setFile] = React.useState<File | null>(null);
  const [form, setForm] = React.useState<PaperForm>(NO_PAPER);
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => { if (target) { setFile(null); setForm(NO_PAPER); } }, [target]);
  const type = PAPER_TYPES.find((t) => t.value === target?.type);
  const tooBig = !!file && file.size > MAX_BYTES;
  const badDates = badPaperDates(form);

  const save = async () => {
    if (!target || !file || tooBig || badDates) return;
    setSaving(true);
    try {
      await uploadToLibrary(target.companyId, {
        fileName: file.name, mimeType: file.type || undefined, sizeBytes: file.size, contentBase64: await readFileAsDataUrl(file),
        ...paperFields({ ...form, paperType: target.type }),
      });
      onClose(); onSaved();
    } catch (e: any) {
      toast({ variant: 'destructive', title: tr('Upload failed', 'فشل الرفع'), description: e?.message });
    } finally { setSaving(false); }
  };

  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{target && type ? `${tr(type.en, type.ar)} — ${companyName(target.companyId)}` : ''}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1"><Label htmlFor="paper-file">{tr('File', 'الملف')}</Label><Input id="paper-file" type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            {tooBig && <p className="text-xs text-destructive">{tr('Over 20 MB', 'أكبر من ٢٠ ميغا')}</p>}</div>
          <PaperInputs value={form} onChange={setForm} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{tr('Cancel', 'إلغاء')}</Button>
          <Button onClick={save} disabled={saving || !file || tooBig || badDates}>{saving ? tr('Uploading…', 'جارٍ الرفع…') : tr('Save', 'حفظ')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Fix a paper's details (type, number, dates) or delete one uploaded by mistake. */
function EditPaperDialog({ paper, canEdit, canDelete, onClose, onSaved }: {
  paper: Paper | null; canEdit: boolean; canDelete: boolean; onClose: () => void; onSaved: () => void;
}) {
  const { companyName } = useCompanyScope();
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const [form, setForm] = React.useState<PaperForm>(NO_PAPER);
  const [busy, setBusy] = React.useState(false);
  const [confirming, setConfirming] = React.useState(false);
  React.useEffect(() => {
    if (paper) {
      setForm({ paperType: paper.paperType, paperNumber: paper.paperNumber ?? '', issuedOn: paper.issuedOn ?? '', expiresOn: paper.expiresOn ?? '' });
      setConfirming(false);
    }
  }, [paper]);
  const badDates = badPaperDates(form);

  const run = async (work: () => Promise<void>, failed: [string, string]) => {
    setBusy(true);
    try { await work(); onClose(); onSaved(); }
    catch (e: any) { toast({ variant: 'destructive', title: tr(...failed), description: e?.message }); }
    finally { setBusy(false); }
  };
  const save = () => paper && run(() => updateLibraryFile(paper.id, paperFields(form)), ['Could not save', 'تعذّر الحفظ']);
  const remove = () => paper && run(() => deleteRecordAttachment(paper.id), ['Could not delete', 'تعذّر الحذف']);

  return (
    <Dialog open={Boolean(paper)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{paper ? `${paper.fileName} — ${companyName(paper.companyId)}` : ''}</DialogTitle></DialogHeader>
        {canEdit
          ? <PaperInputs value={form} onChange={setForm} withType />
          : <p className="text-sm text-muted-foreground">{tr('You can delete this paper but not change it.', 'تقدر تحذف هذه الورقة لكن ما تقدر تعدّلها.')}</p>}
        {confirming && (
          <p className="rounded-md border border-destructive/50 p-2 text-sm text-destructive">
            {tr('Delete this file for good? This cannot be undone.', 'حذف هذا الملف نهائياً؟ لا يمكن التراجع عن الحذف.')}
          </p>
        )}
        <DialogFooter className="gap-2 sm:justify-between">
          {canDelete ? (
            <Button variant="destructive" disabled={busy} onClick={() => (confirming ? remove() : setConfirming(true))}>
              {confirming ? tr('Yes, delete', 'نعم، احذف') : tr('Delete', 'حذف')}
            </Button>
          ) : <span />}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>{tr('Cancel', 'إلغاء')}</Button>
            {canEdit && <Button onClick={save} disabled={busy || badDates}>{tr('Save', 'حفظ')}</Button>}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

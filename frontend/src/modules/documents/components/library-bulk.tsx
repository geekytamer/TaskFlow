'use client';

/** Sending a whole folder to the library, and sorting files nobody placed yet (spec 2026-12-13). */
import * as React from 'react';
import { FolderUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { displayName } from '@/lib/display-name';
import { readFileAsDataUrl } from '@/services/financeService';
import {
  getLibrarySuggestions, moveToSection, splitAccess, uploadToLibrary, type Grant, type LibrarySection, type SortSuggestion,
} from '@/services/libraryService';
import { fromDrop, fromInput, planUpload, type PickedFile, type PlannedFile } from '../lib/bulk-files';
import { sortReason } from '../lib/library-folders';
import { makeThumb } from '../lib/thumb';
import { GrantList } from './library-access';

type FileState = 'waiting' | 'done' | 'skipped' | 'failed';
const AUTO = 'auto';

export function BulkUploadDialog({
  open, onOpenChange, companyId, target, sections, onUploaded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
  /** On a whole group: which company the files go to. */
  target?: React.ReactNode;
  /** Sections this person may add to there. */
  sections: LibrarySection[];
  onUploaded: () => void;
}) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const n = (v: number) => v.toLocaleString(language === 'ar' ? 'ar-OM' : 'en');
  const { toast } = useToast();
  // Private sections other than "Private" itself keep their own people; "Private" asks who sees these files.
  const open_ = sections.filter((s) => !s.isPrivate || s.id === 'private');
  const [plan, setPlan] = React.useState<PlannedFile[]>([]);
  const [state, setState] = React.useState<FileState[]>([]);
  /** For a copy: the file already in the library it matches. */
  const [copyOf, setCopyOf] = React.useState<Record<number, string>>({});
  const [section, setSection] = React.useState(AUTO);
  const [who, setWho] = React.useState<Grant[]>([]);
  const isPrivate = section === 'private';
  const [running, setRunning] = React.useState(false);
  const [over, setOver] = React.useState(false);
  const stop = React.useRef(false);
  const folderInput = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (open) { setPlan([]); setState([]); setSection(AUTO); setWho([]); stop.current = false; }
  }, [open]);
  // The dialog's content mounts after it opens: the folder picker's attributes (not in React's types) are set as the input appears.
  const folderPicker = React.useCallback((el: HTMLInputElement | null) => {
    folderInput.current = el;
    el?.setAttribute('webkitdirectory', '');
    el?.setAttribute('directory', '');
  }, []);

  const take = (picked: PickedFile[]) => {
    const next = planUpload(picked);
    setPlan(next);
    setState(next.map(() => 'waiting'));
    setCopyOf({});
  };

  const sendable = plan.filter((p) => !p.tooBig);
  const count = (s: FileState) => state.filter((x, i) => x === s && !plan[i]?.tooBig).length;
  const finished = count('done') + count('skipped') + count('failed');
  const folders = new Set(sendable.map((p) => p.folder ?? '')).size;

  const run = async () => {
    setRunning(true);
    stop.current = false;
    const next = [...state];
    for (let i = 0; i < plan.length; i += 1) {
      if (stop.current) break;
      const p = plan[i];
      if (p.tooBig || next[i] === 'done' || next[i] === 'skipped') continue;
      try {
        const sent = await uploadToLibrary(companyId, {
          fileName: p.name,
          mimeType: p.file.type || undefined,
          sizeBytes: p.file.size,
          contentBase64: await readFileAsDataUrl(p.file),
          folder: p.folder,
          sectionId: section,
          ...(isPrivate ? splitAccess(who) : {}),
          thumbBase64: await makeThumb(p.file),
          skipSame: true,
        });
        next[i] = sent?.skipped ? 'skipped' : 'done';
        if (sent?.skipped && sent.fileName) {
          const where = sent.folder ? `${sent.folder} / ${sent.fileName}` : sent.fileName;
          setCopyOf((prev) => ({ ...prev, [i]: where }));
        }
      } catch {
        next[i] = 'failed';
      }
      setState([...next]);
    }
    setRunning(false);
    onUploaded();
    const failed = next.filter((s, i) => s === 'failed' && !plan[i].tooBig).length;
    if (!stop.current) {
      toast(failed
        ? { variant: 'destructive', title: tr(`${failed} files did not go up`, `${n(failed)} ملفات لم تُرفع`), description: tr('Press Send again to retry them; the rest are not sent twice.', 'اضغط «رفع» مرة ثانية لإعادتها، والباقي لا يتكرر.') }
        : { title: tr('Folder uploaded', 'تم رفع المجلد') });
    }
  };

  const statusText = (s: FileState, big: boolean) => (big ? tr('Over 20 MB', 'أكبر من ٢٠ ميغا')
    : s === 'done' ? tr('Uploaded', 'رُفع') : s === 'skipped' ? tr('Copy: already in the library', 'مكرر: موجود من قبل') : s === 'failed' ? tr('Failed', 'فشل') : '');

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!running) onOpenChange(v); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{tr('Upload a whole folder', 'رفع مجلد كامل')}</DialogTitle>
          <DialogDescription>
            {tr('Every file inside goes up, with the folders inside it kept as library folders, each file in the section it belongs to. A file already in the library — even under another name or in another folder — is not added again, so if the connection drops, just send the folder again.',
              'كل الملفات داخله تُرفع، والمجلدات التي بداخله تبقى مجلدات في المكتبة، وكل ملف يذهب لقسمه. الملف الموجود في المكتبة من قبل لا يتكرر حتى لو كان باسم آخر أو في مجلد آخر، فإذا انقطع الاتصال أرسل المجلد مرة ثانية.')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {target}
          <div
            className={`flex flex-col items-center gap-2 rounded-md border-2 border-dashed p-6 text-center text-sm ${over ? 'border-primary bg-muted' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={async (e) => {
              e.preventDefault();
              setOver(false);
              if (running) return;
              take(await fromDrop(e.dataTransfer.items));
            }}
          >
            <FolderUp className="h-6 w-6 text-muted-foreground" aria-hidden />
            <p>{tr('Drag a folder here, or', 'اسحب مجلداً وأفلته هنا، أو')}</p>
            <Button type="button" variant="outline" size="sm" disabled={running} onClick={() => folderInput.current?.click()}>
              {tr('Choose a folder', 'اختر مجلداً')}
            </Button>
            <input ref={folderPicker} type="file" multiple hidden onChange={(e) => { if (e.target.files) take(fromInput(e.target.files)); e.target.value = ''; }} />
          </div>
          {plan.length > 0 && (
            <>
              <p className="text-sm">
                {tr(`${sendable.length} files in ${folders} folders`, `${n(sendable.length)} ملف في ${n(folders)} مجلد`)}
                {plan.length > sendable.length && <span className="text-destructive"> — {tr(`${plan.length - sendable.length} over 20 MB will not go up`, `${n(plan.length - sendable.length)} أكبر من ٢٠ ميغا لن تُرفع`)}</span>}
              </p>
              <div className="space-y-1">
                <Label htmlFor="bulk-section">{tr('Section', 'القسم')}</Label>
                <Select value={section} onValueChange={setSection} disabled={running}>
                  <SelectTrigger id="bulk-section"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={AUTO}>{tr('Automatic: by each file\'s name and folder', 'تلقائي: حسب اسم كل ملف ومجلده')}</SelectItem>
                    {open_.map((s) => <SelectItem key={s.id} value={s.id}><bdi>{displayName({ name: s.name, nameAr: s.nameAr, nameEn: s.name }, language)}</bdi></SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              {isPrivate && (
                <div className="space-y-2">
                  <Label>{tr('Who can open these files', 'من يستطيع فتح هذه الملفات')}</Label>
                  <GrantList companyId={companyId} grants={who} onChange={setWho} />
                  <p className="text-sm text-muted-foreground">{tr('People by name, or everyone in a role, team or department. You and the library owner can open them too; system admins cannot.', 'أشخاص بالاسم، أو كل من في منصب أو فريق أو قسم. أنت ومالك المكتبة تستطيعان فتحها أيضاً، ومدير النظام لا يستطيع.')}</p>
                </div>
              )}
              {(running || finished > 0) && (
                <div className="space-y-1">
                  <Progress value={sendable.length ? (finished / sendable.length) * 100 : 0} />
                  <p className="text-xs text-muted-foreground">
                    {tr(`${finished} of ${sendable.length}`, `${n(finished)} من ${n(sendable.length)}`)}
                    {count('skipped') > 0 && ` · ${tr(`${count('skipped')} copies left out`, `${n(count('skipped'))} مكرر لم يُرفع`)}`}
                    {count('failed') > 0 && <span className="text-destructive"> · {tr(`${count('failed')} failed`, `${n(count('failed'))} فشل`)}</span>}
                  </p>
                </div>
              )}
              <ul className="max-h-64 overflow-y-auto rounded-md border text-sm">
                {plan.map((p, i) => (
                  <li key={`${p.folder}/${p.name}/${i}`} className="flex items-center justify-between gap-2 border-b px-2 py-1 last:border-0">
                    <span className="min-w-0 truncate"><bdi>{p.folder ? `${p.folder} / ` : ''}{p.name}</bdi></span>
                    <span className={`shrink-0 text-end text-xs ${p.tooBig || state[i] === 'failed' ? 'text-destructive' : 'text-muted-foreground'}`}>
                      {statusText(state[i], p.tooBig)}
                      {copyOf[i] && <span className="block max-w-56 truncate">{tr('as ', 'باسم ')}<bdi>{copyOf[i]}</bdi></span>}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <DialogFooter>
          {running
            ? <Button variant="outline" onClick={() => { stop.current = true; }}>{tr('Stop', 'إيقاف')}</Button>
            : <Button variant="outline" onClick={() => onOpenChange(false)}>{tr('Close', 'إغلاق')}</Button>}
          <Button onClick={run} disabled={running || !sendable.length || finished === sendable.length}>
            {running ? tr('Uploading…', 'جارٍ الرفع…') : tr('Upload', 'رفع')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Files nobody placed yet, and the section each looks like it belongs to: accept all, or some. */
export function SortSuggestionsDialog({
  open, onClose, companyId, sections, onMoved,
}: {
  open: boolean;
  onClose: () => void;
  companyId: string;
  sections: LibrarySection[];
  onMoved: () => void;
}) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const n = (v: number) => v.toLocaleString(language === 'ar' ? 'ar-OM' : 'en');
  const { toast } = useToast();
  const [items, setItems] = React.useState<SortSuggestion[] | null>(null);
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  /** Where each file goes when the person picks another section than the one suggested. */
  const [chosen, setChosen] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const targets = sections.filter((s) => !s.isPrivate && s.id !== 'private' && s.canAdd);

  React.useEffect(() => {
    if (!open) return undefined;
    let gone = false;
    setItems(null);
    setChosen({});
    getLibrarySuggestions(companyId)
      .then((r) => { if (!gone) { setItems(r.items); setPicked(new Set(r.items.map((i) => i.id))); } })
      .catch(() => { if (!gone) setItems([]); });
    return () => { gone = true; };
  }, [open, companyId]);

  const name = (id: string) => {
    const s = sections.find((x) => x.id === id);
    return s ? displayName({ name: s.name, nameAr: s.nameAr, nameEn: s.name }, language) : id;
  };
  const toggle = (id: string) => setPicked((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  const accept = async () => {
    if (!items) return;
    setSaving(true);
    let moved = 0;
    let failed = 0;
    for (const item of items.filter((i) => picked.has(i.id))) {
      try { await moveToSection(item, chosen[item.id] ?? item.to); moved += 1; } catch { failed += 1; }
    }
    setSaving(false);
    onMoved();
    toast(failed
      ? { variant: 'destructive', title: tr(`${moved} moved, ${failed} could not be`, `نُقل ${n(moved)}، وتعذّر نقل ${n(failed)}`) }
      : { title: tr(`${moved} files sorted`, `تم ترتيب ${n(moved)} ملف`) });
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && !saving) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{tr('Sort files into sections', 'ترتيب الملفات في الأقسام')}</DialogTitle>
          <DialogDescription>
            {tr('Files nobody has placed yet, and the section their name, the words inside them, or where you keep the rest of their folder points to. Change the section of any file before moving. Private files are never moved.',
              'ملفات لم يضعها أحد في قسم بعد، والقسم الذي يدل عليه اسمها أو كلامها أو المكان الذي وضعتَ فيه باقي ملفات مجلدها. يمكنك تغيير قسم أي ملف قبل النقل. الملفات الخاصة لا تُنقل أبداً.')}
          </DialogDescription>
        </DialogHeader>
        {items === null ? (
          <p className="text-sm text-muted-foreground">{tr('Looking…', 'جارٍ البحث…')}</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{tr('Nothing to sort: every file is where it looks like it belongs.', 'لا شيء للترتيب: كل ملف في مكانه.')}</p>
        ) : (
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={picked.size === items.length} onCheckedChange={(v) => setPicked(v ? new Set(items.map((i) => i.id)) : new Set())} />
              {tr(`All (${items.length})`, `الكل (${n(items.length)})`)}
            </label>
            <ul className="max-h-80 overflow-y-auto rounded-md border text-sm">
              {items.map((i) => (
                <li key={i.id} className="flex items-center gap-2 border-b px-2 py-1.5 last:border-0">
                  <Checkbox checked={picked.has(i.id)} onCheckedChange={() => toggle(i.id)} aria-label={i.fileName} />
                  <span className="min-w-0 flex-1">
                    <bdi className="block truncate">{i.folder ? `${i.folder} / ` : ''}{i.fileName}</bdi>
                    <span className="block truncate text-xs text-muted-foreground">
                      {tr('Now in', 'الآن في')} <bdi>{name(i.from)}</bdi>{' · '}{sortReason(i.because, tr)}
                    </span>
                  </span>
                  <Select value={chosen[i.id] ?? i.to} onValueChange={(v) => { setChosen((prev) => ({ ...prev, [i.id]: v })); setPicked((prev) => new Set(prev).add(i.id)); }}>
                    <SelectTrigger className="h-8 w-36 shrink-0 text-xs" aria-label={tr(`Section for ${i.fileName}`, `قسم ${i.fileName}`)}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {(targets.some((s) => s.id === i.to) ? targets : [...targets, ...sections.filter((s) => s.id === i.to)]).map((s) => (
                        <SelectItem key={s.id} value={s.id}><bdi>{name(s.id)}</bdi></SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </li>
              ))}
            </ul>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>{tr('Close', 'إغلاق')}</Button>
          <Button onClick={accept} disabled={saving || !items?.length || picked.size === 0}>
            {saving ? tr('Moving…', 'جارٍ النقل…') : tr(`Move ${picked.size}`, `نقل ${n(picked.size)}`)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

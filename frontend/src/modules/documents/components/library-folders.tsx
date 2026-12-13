'use client';
/** Folders as places in the library, and moving many files at once (spec 2026-12-13). */
import * as React from 'react';
import { ChevronLeft, ChevronRight, Folder, FolderOpen, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { displayName } from '@/lib/display-name';
import {
  moveToSection, renameFolder, updateLibraryFile, type LibraryItem, type LibrarySection,
} from '@/services/libraryService';
import { childFolders, folderSteps } from '../lib/library-folders';

/** Where the open folder sits, the folders inside it, and renaming it. */
export function FolderBar({
  folders, counts, current, onOpen, onRename,
}: {
  folders: string[];
  counts?: Record<string, number>;
  current?: string;
  onOpen: (path: string | undefined) => void;
  /** Absent when the person may not rename. */
  onRename?: (path: string) => void;
}) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const n = (v: number) => v.toLocaleString(language === 'ar' ? 'ar-OM' : 'en');
  const inside = childFolders(folders, counts, current);
  const steps = current ? folderSteps(current) : [];
  const Arrow = language === 'ar' ? ChevronLeft : ChevronRight;
  if (!current && !inside.length) return null;
  return (
    <div className="space-y-2">
      {current && (
        <nav className="flex flex-wrap items-center gap-1 text-sm" aria-label={tr('Folder', 'المجلد')}>
          <Button variant="link" size="sm" className="h-auto px-1" onClick={() => onOpen(undefined)}>{tr('All folders', 'كل المجلدات')}</Button>
          {steps.map((s, i) => (
            <React.Fragment key={s.path}>
              <Arrow className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
              {i === steps.length - 1
                ? <span className="px-1 font-medium" aria-current="page"><bdi>{s.name}</bdi></span>
                : <Button variant="link" size="sm" className="h-auto px-1" onClick={() => onOpen(s.path)}><bdi>{s.name}</bdi></Button>}
            </React.Fragment>
          ))}
          {onRename && (
            <Button variant="ghost" size="sm" className="ms-1 h-7" onClick={() => onRename(current)}>
              <Pencil className="me-1.5 h-3.5 w-3.5" aria-hidden />{tr('Rename folder', 'تغيير اسم المجلد')}
            </Button>
          )}
        </nav>
      )}
      {inside.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {inside.map((f) => (
            <button
              key={f.path}
              type="button"
              onClick={() => onOpen(f.path)}
              className="flex min-w-[9rem] max-w-[16rem] items-center gap-2 rounded-md border bg-card px-3 py-2 text-start text-sm hover:bg-muted"
            >
              <Folder className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              <bdi className="min-w-0 flex-1 truncate font-medium">{f.name}</bdi>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{n(f.count)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** A new name for a folder, in every company open here. */
export function RenameFolderDialog({
  path, companyIds, onClose, onRenamed,
}: {
  path: string | null;
  companyIds: string[];
  onClose: () => void;
  onRenamed: (to: string | undefined) => void;
}) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const n = (v: number) => v.toLocaleString(language === 'ar' ? 'ar-OM' : 'en');
  const { toast } = useToast();
  const [name, setName] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const steps = path ? folderSteps(path) : [];
  const parent = steps.length > 1 ? steps[steps.length - 2].path : '';
  React.useEffect(() => { if (path) setName(steps.at(-1)?.name ?? ''); }, [path]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!path || !name.trim()) return;
    // The name replaces the last step only: "A / B" renamed "C" is "A / C".
    const to = [parent, name.trim().replace(/\//g, '-')].filter(Boolean).join(' / ');
    setSaving(true);
    let moved = 0;
    let left = 0;
    try {
      for (const id of companyIds) {
        const r = await renameFolder(id, path, to);
        moved += r.moved;
        left += r.left;
      }
      toast(left
        ? { variant: 'destructive', title: tr(`${moved} files renamed; ${left} you may not change kept the old name`, `غُيّر اسم ${n(moved)} ملف، وبقي ${n(left)} بالاسم القديم لأنك لا تملك تعديلها`) }
        : { title: tr('Folder renamed', 'تم تغيير اسم المجلد') });
      onRenamed(moved ? to : path);
      onClose();
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not rename', 'تعذّر تغيير الاسم'), description: error?.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(path)} onOpenChange={(v) => { if (!v && !saving) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr('Rename folder', 'تغيير اسم المجلد')}</DialogTitle>
          <DialogDescription>
            {tr('Every file inside it, and in the folders inside it, moves to the new name.', 'كل الملفات التي بداخله وداخل المجلدات التي فيه تنتقل للاسم الجديد.')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label htmlFor="library-folder-name">{tr('Name', 'الاسم')}</Label>
          <Input id="library-folder-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} dir="auto"
            onKeyDown={(e) => { if (e.key === 'Enter') void save(); }} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>{tr('Cancel', 'إلغاء')}</Button>
          <Button onClick={save} disabled={saving || !name.trim()}>{saving ? tr('Saving…', 'جارٍ الحفظ…') : tr('Save', 'حفظ')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const KEEP = '__keep';
const OUT = '__out';
const NEW = '__new';

/** Several files to one section and one folder. */
export function MoveManyDialog({
  items, sections, folders, ownSection = (_item, id) => id, onClose, onMoved,
}: {
  items: LibraryItem[];
  /** Sections the person may add to. */
  sections: LibrarySection[];
  folders: string[];
  /** On a whole group: the item's company's own section for the one picked. */
  ownSection?: (item: LibraryItem, sectionId: string) => string;
  onClose: () => void;
  onMoved: () => void;
}) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const n = (v: number) => v.toLocaleString(language === 'ar' ? 'ar-OM' : 'en');
  const { toast } = useToast();
  const [section, setSection] = React.useState(KEEP);
  const [folder, setFolder] = React.useState(KEEP);
  const [newFolder, setNewFolder] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const open = items.length > 0;
  React.useEffect(() => { if (open) { setSection(KEEP); setFolder(KEEP); setNewFolder(''); } }, [open]);
  const files = items.filter((i) => i.kind === 'attachment').length;
  const folderTo = folder === NEW ? newFolder.trim().replace(/\s+/g, ' ') : folder === OUT ? '' : folder;
  const nothing = section === KEEP && (folder === KEEP || (folder === NEW && !folderTo));

  const save = async () => {
    setSaving(true);
    let moved = 0;
    let failed = 0;
    for (const item of items) {
      try {
        // Private files keep their place: who sees them is chosen file by file.
        if (section !== KEEP && section !== item.sectionId && !item.isPrivate) await moveToSection(item, ownSection(item, section));
        if (folder !== KEEP && item.kind === 'attachment' && folderTo !== (item.folder ?? '')) await updateLibraryFile(item.id, { folder: folderTo });
        moved += 1;
      } catch {
        failed += 1;
      }
    }
    setSaving(false);
    toast(failed
      ? { variant: 'destructive', title: tr(`${moved} moved, ${failed} could not be`, `نُقل ${n(moved)}، وتعذّر نقل ${n(failed)}`) }
      : { title: tr(`${moved} files moved`, `تم نقل ${n(moved)} ملف`) });
    onMoved();
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && !saving) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr(`Move ${items.length} files`, `نقل ${n(items.length)} ملف`)}</DialogTitle>
          <DialogDescription>
            {tr('Choose a section, a folder, or both. Private files stay in their place.', 'اختر قسماً أو مجلداً أو الاثنين. الملفات الخاصة تبقى في مكانها.')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="library-many-section">{tr('Section', 'القسم')}</Label>
            <Select value={section} onValueChange={setSection}>
              <SelectTrigger id="library-many-section"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={KEEP}>{tr('Keep each in its section', 'يبقى كل ملف في قسمه')}</SelectItem>
                {sections.map((s) => <SelectItem key={s.id} value={s.id}><bdi>{displayName({ name: s.name, nameAr: s.nameAr, nameEn: s.name }, language)}</bdi></SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {files > 0 && (
            <div className="space-y-1">
              <Label htmlFor="library-many-folder">{tr('Folder', 'المجلد')}</Label>
              <Select value={folder} onValueChange={setFolder}>
                <SelectTrigger id="library-many-folder"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={KEEP}>{tr('Keep each in its folder', 'يبقى كل ملف في مجلده')}</SelectItem>
                  <SelectItem value={NEW}>{tr('A new folder…', 'مجلد جديد…')}</SelectItem>
                  <SelectItem value={OUT}>{tr('Out of any folder', 'خارج أي مجلد')}</SelectItem>
                  {folders.map((f) => <SelectItem key={f} value={f}><FolderOpen className="me-1.5 inline h-3.5 w-3.5" aria-hidden /><bdi>{f}</bdi></SelectItem>)}
                </SelectContent>
              </Select>
              {folder === NEW && (
                <Input value={newFolder} onChange={(e) => setNewFolder(e.target.value)} maxLength={80} dir="auto"
                  placeholder={tr('Folder name', 'اسم المجلد')} aria-label={tr('New folder name', 'اسم المجلد الجديد')} />
              )}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>{tr('Cancel', 'إلغاء')}</Button>
          <Button onClick={save} disabled={saving || nothing}>{saving ? tr('Moving…', 'جارٍ النقل…') : tr('Move', 'نقل')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

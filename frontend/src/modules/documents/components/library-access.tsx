'use client';

/** Who may use a library section, who may open a private file, and who the library's owners are (spec 2026-12-12). */
import * as React from 'react';
import { format } from 'date-fns';
import { Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useCompanyScope } from '@/context/company-scope-context';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { allNames, displayName } from '@/lib/display-name';
import { cn } from '@/lib/utils';
import {
  createSection, deleteSection, getFileAccess, getLibraryOwners, getLibrarySubjects, getSectionAccess, setFileAccess, setLibraryOwners, setSectionAccess, splitAccess, updateSection,
  type AccessLevel, type FileAccess, type Grant, type GrantKind, type LibraryItem, type LibraryOwners, type LibrarySection, type LibrarySubjects,
} from '@/services/libraryService';
import { SECTION_ICONS } from './section-rail';

const useTr = () => {
  const { language } = useI18n();
  return { language, tr: (en: string, ar: string) => (language === 'ar' ? ar : en) };
};

const ROLE_AR: Record<string, string> = { Admin: 'مدير النظام', Manager: 'مدير', Accountant: 'محاسب', Employee: 'موظف' };

/** The names to choose from in one company; null while they load. */
function useSubjects(companyId: string | undefined) {
  const [subjects, setSubjects] = React.useState<LibrarySubjects | null>(null);
  React.useEffect(() => {
    let live = true;
    setSubjects(null);
    if (companyId) {
      getLibrarySubjects(companyId)
        .then((s) => { if (live) setSubjects(s); })
        .catch(() => { if (live) setSubjects({ people: [], teams: [], departments: [], roles: [] }); });
    }
    return () => { live = false; };
  }, [companyId]);
  return subjects;
}

/** A list of who has access, each with a level. `peopleOnly`: private things are given by name. */
export function GrantList({ companyId, grants, onChange, peopleOnly = false }: {
  companyId: string | undefined;
  grants: Grant[];
  onChange: (grants: Grant[]) => void;
  peopleOnly?: boolean;
}) {
  const { language, tr } = useTr();
  const subjects = useSubjects(companyId);
  const kindLabel: Record<GrantKind, string> = { user: tr('Person', 'شخص'), team: tr('Team', 'فريق'), department: tr('Department', 'قسم'), role: tr('Role', 'دور') };
  const options = React.useMemo(() => {
    if (!subjects) return [];
    const people = subjects.people.map((p) => ({ value: `user:${p.id}`, label: displayName(p, language), keywords: allNames(p) }));
    if (peopleOnly) return people;
    const word = (en: string, ar: string) => (language === 'ar' ? ar : en);
    return [
      ...people,
      ...subjects.teams.map((t) => ({ value: `team:${t.id}`, label: `${word('Team', 'فريق')}: ${t.name}` })),
      ...subjects.departments.map((d) => ({ value: `department:${d.id}`, label: `${word('Department', 'قسم')}: ${d.name}` })),
      ...subjects.roles.map((r) => ({ value: `role:${r}`, label: `${word('Role', 'دور')}: ${language === 'ar' ? ROLE_AR[r] ?? r : r}`, keywords: r })),
    ];
  }, [subjects, peopleOnly, language]);
  const keyOf = (g: Grant) => `${g.kind}:${g.value}`;
  const labelOf = (g: Grant) => options.find((o) => o.value === keyOf(g))?.label ?? g.name ?? (subjects ? tr('No longer here', 'لم يعد موجوداً') : '…');
  const left = options.filter((o) => !grants.some((g) => keyOf(g) === o.value));
  return (
    <div className="space-y-2">
      <Combobox
        options={left}
        value=""
        onValueChange={(value) => {
          const at = value.indexOf(':');
          if (at > 0) onChange([...grants, { kind: value.slice(0, at) as GrantKind, value: value.slice(at + 1), level: 'view' }]);
        }}
        placeholder={peopleOnly ? tr('Add a person', 'أضف شخصاً') : tr('Add a person, team, department or role', 'أضف شخصاً أو فريقاً أو قسماً أو دوراً')}
        searchPlaceholder={tr('Search…', 'ابحث…')}
        emptyText={tr('No results', 'لا نتائج')}
        disabled={!subjects}
        className="w-full"
      />
      {grants.length > 0 && (
        <ul className="max-h-64 divide-y overflow-y-auto rounded-md border">
          {grants.map((g) => (
            <li key={keyOf(g)} className="flex items-center gap-2 px-3 py-2">
              <div className="min-w-0 flex-1">
                <bdi className="block truncate text-sm">{labelOf(g)}</bdi>
                {!peopleOnly && <span className="text-xs text-muted-foreground">{kindLabel[g.kind]}</span>}
              </div>
              <Select value={g.level} onValueChange={(level) => onChange(grants.map((x) => (x === g ? { ...x, level: level as AccessLevel } : x)))}>
                <SelectTrigger className="h-9 w-36" aria-label={tr('What they can do', 'ماذا يستطيع')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="view">{tr('Can view', 'يشاهد')}</SelectItem>
                  <SelectItem value="edit">{tr('Can edit', 'يضيف ويعدّل')}</SelectItem>
                  <SelectItem value="manage">{tr('Manages', 'يدير')}</SelectItem>
                </SelectContent>
              </Select>
              <Button size="icon" variant="ghost" className="h-9 w-9" onClick={() => onChange(grants.filter((x) => x !== g))} aria-label={tr('Remove', 'إزالة')}>
                <X className="h-4 w-4" aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Which company a section's list or the owners belong to, when a whole group is open. */
function CompanySelect({ ids, value, onChange }: { ids: string[]; value: string; onChange: (id: string) => void }) {
  const { tr } = useTr();
  const { companyName } = useCompanyScope();
  if (ids.length < 2) return null;
  return (
    <div className="space-y-1">
      <Label>{tr('Company', 'الشركة')}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label={tr('Company', 'الشركة')}><SelectValue /></SelectTrigger>
        <SelectContent>{ids.map((id) => <SelectItem key={id} value={id}>{companyName(id)}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
}

const ACTIONS: Record<string, [string, string]> = {
  open: ['opened it', 'فتحه'], read: ['read its text', 'قرأ نصه'], download: ['downloaded it', 'نزّله'], edit: ['changed it', 'عدّله'], add: ['added it', 'أضافه'],
  move: ['moved it', 'نقله'], change_access: ['changed who can open it', 'غيّر من يفتحه'], make_private: ['made it private', 'جعله خاصاً'], make_shared: ['made it shared', 'ألغى خصوصيته'],
};

export function FileAccessDialog({ item, companyId, onClose, onSaved }: {
  item: LibraryItem | null;
  companyId: string | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { language, tr } = useTr();
  const { toast } = useToast();
  const [access, setAccess] = React.useState<FileAccess | null>(null);
  const [isPrivate, setIsPrivate] = React.useState(false);
  const [people, setPeople] = React.useState<Grant[]>([]);
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => {
    if (!item) return undefined;
    let live = true;
    setAccess(null);
    getFileAccess(item).then((a) => {
      if (!live) return;
      setAccess(a);
      setIsPrivate(a.isPrivate);
      setPeople([
        ...a.people.map((p) => ({ kind: 'user' as const, value: p.userId, level: p.level, name: p.name })),
        ...(a.grants ?? []),
      ]);
    }).catch((error: any) => {
      if (!live) return;
      toast({ variant: 'destructive', title: tr('Could not load who can open it', 'تعذّر تحميل من يستطيع فتحه'), description: error?.message });
      onClose();
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item]);

  const save = async () => {
    if (!item) return;
    setSaving(true);
    try {
      await setFileAccess(item, isPrivate ? { isPrivate, ...splitAccess(people) } : { isPrivate, people: [] });
      onClose();
      onSaved();
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not save', 'تعذّر الحفظ'), description: error?.message });
    } finally {
      setSaving(false);
    }
  };
  const noOwner = access !== null && access.owners.length === 0;

  return (
    <Dialog open={Boolean(item)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr('Who can open this file', 'من يستطيع فتح هذا الملف')}</DialogTitle>
          <DialogDescription><bdi>{item?.name}</bdi></DialogDescription>
        </DialogHeader>
        {!access ? <Skeleton className="h-32 w-full" /> : (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <Label htmlFor="file-private">{tr('Private file', 'ملف خاص')}</Label>
                <p className="text-sm text-muted-foreground">
                  {noOwner
                    ? tr('Name a library owner first. A private file always has one behind it.', 'حدّد مالك المكتبة أولاً، فالملف الخاص له مالك دائماً.')
                    : tr('Only those below (people, or everyone in a role, team or department) and the library owner see it. System admins do not.', 'يراه من تختارهم أدناه فقط (أشخاص، أو كل من في منصب أو فريق أو قسم) ومالك المكتبة. مدير النظام لا يراه.')}
                </p>
              </div>
              <Switch id="file-private" checked={isPrivate} onCheckedChange={setIsPrivate} disabled={noOwner && !isPrivate} />
            </div>
            {isPrivate && <GrantList companyId={companyId} grants={people} onChange={setPeople} />}
            {!isPrivate && access.inPrivateSection && (
              <p className="text-sm text-muted-foreground">{tr('It is in a private section, so that section’s people can open it.', 'الملف في قسم خاص، فيفتحه أعضاء ذلك القسم.')}</p>
            )}
            {isPrivate && access.owners.length > 0 && (
              <p className="text-sm text-muted-foreground">
                {tr('Library owner: ', 'مالك المكتبة: ')}<bdi>{access.owners.map((o) => o.name).join(language === 'ar' ? '، ' : ', ')}</bdi>
              </p>
            )}
            {access.log.length > 0 && (
              <div className="space-y-1">
                <h3 className="text-sm font-medium">{tr('Activity', 'السجل')}</h3>
                <ul className="max-h-40 space-y-1 overflow-y-auto text-sm text-muted-foreground">
                  {access.log.map((l, i) => (
                    <li key={i} className="flex justify-between gap-3">
                      <span><bdi>{l.userName}</bdi> {ACTIONS[l.action] ? tr(...ACTIONS[l.action]) : l.action}</span>
                      <span className="whitespace-nowrap tabular-nums" dir="ltr">{format(new Date(l.at), 'd/M/yyyy HH:mm')}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{tr('Cancel', 'إلغاء')}</Button>
          <Button onClick={save} disabled={saving || !access}>{saving ? tr('Saving…', 'جارٍ الحفظ…') : tr('Save', 'حفظ')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A section's name and icon, and who uses it. `section` null: a new one. */
export function SectionDialog({ open, section, companyIds, hasOwner, onClose, onSaved }: {
  open: boolean;
  section: LibrarySection | null;
  /** Where it can be made, or changed. */
  companyIds: string[];
  hasOwner: boolean;
  onClose: () => void;
  /** With the section to show next: the new one's id, or null after deleting. */
  onSaved: (next?: string | null) => void;
}) {
  const { language, tr } = useTr();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [companyId, setCompanyId] = React.useState('');
  const [nameAr, setNameAr] = React.useState('');
  const [name, setName] = React.useState('');
  const [icon, setIcon] = React.useState('folder');
  const [isPrivate, setIsPrivate] = React.useState(false);
  const [grants, setGrants] = React.useState<Grant[] | null>(null);
  const [saving, setSaving] = React.useState(false);
  const firstCompany = companyIds[0] ?? '';

  React.useEffect(() => {
    if (!open) return;
    setCompanyId(firstCompany);
    setName(section?.name ?? '');
    setNameAr(section?.nameAr ?? '');
    setIcon(section?.icon ?? 'folder');
    setIsPrivate(section?.isPrivate ?? false);
    if (!section) setGrants([]);
  }, [open, section, firstCompany]);

  const sectionId = section?.id;
  React.useEffect(() => {
    if (!open || !sectionId || !companyId) return undefined;
    let live = true;
    setGrants(null);
    getSectionAccess(companyId, sectionId).then((a) => { if (live) setGrants(a.grants); }).catch((error: any) => {
      if (live) toast({ variant: 'destructive', title: tr('Could not load who uses it', 'تعذّر تحميل من يستخدمه'), description: error?.message });
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, sectionId, companyId]);

  const named = !section || !section.builtIn;
  const title = name.trim() || nameAr.trim();
  const save = async () => {
    if (!grants || (named && !title)) return;
    setSaving(true);
    try {
      const input = { name: title, nameAr: nameAr.trim() || undefined, icon };
      if (section) {
        if (!section.builtIn) await updateSection(section.id, input);
        await setSectionAccess(companyId, section.id, grants);
        onSaved();
      } else {
        const made = await createSection(companyId, { ...input, isPrivate });
        // A private section starts with whoever makes it; the list adds to that.
        if (grants.length) {
          const first = isPrivate ? (await getSectionAccess(companyId, made.id)).grants : [];
          await setSectionAccess(companyId, made.id, [...grants, ...first.filter((f) => !grants.some((g) => g.kind === f.kind && g.value === f.value))]);
        }
        onSaved(made.id);
      }
      onClose();
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not save', 'تعذّر الحفظ'), description: error?.message });
    } finally {
      setSaving(false);
    }
  };
  const remove = async () => {
    if (!section || !(await confirm({ title: tr('Delete this section?', 'حذف هذا القسم؟'), confirmText: tr('Delete', 'حذف') }))) return;
    try {
      await deleteSection(section.id);
      onClose();
      onSaved(null);
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not delete the section', 'تعذّر حذف القسم'), description: error?.message });
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{section ? <>{tr('Section access: ', 'صلاحيات القسم: ')}<bdi>{displayName({ name: section.name, nameAr: section.nameAr, nameEn: section.name }, language)}</bdi></> : tr('New section', 'قسم جديد')}</DialogTitle>
          <DialogDescription>
            {isPrivate
              ? tr('Only the people named here and the library owner see this section.', 'يرى هذا القسم الأشخاص المذكورون هنا ومالك المكتبة فقط.')
              : tr('With nobody on the list, the usual permissions apply. Add names and only they, admins and the library owner see it.', 'إذا كانت القائمة فارغة تعمل الصلاحيات المعتادة. إذا أضفت أسماء فلا يراه إلا هم ومدير النظام ومالك المكتبة.')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <CompanySelect ids={companyIds} value={companyId} onChange={setCompanyId} />
          {named && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="section-ar">{tr('Arabic name', 'الاسم بالعربية')}</Label>
                  <Input id="section-ar" value={nameAr} onChange={(e) => setNameAr(e.target.value)} dir="rtl" maxLength={60} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="section-en">{tr('English name', 'الاسم بالإنجليزية')}</Label>
                  <Input id="section-en" value={name} onChange={(e) => setName(e.target.value)} dir="ltr" maxLength={60} />
                </div>
              </div>
              <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={tr('Icon', 'الأيقونة')}>
                {Object.entries(SECTION_ICONS).filter(([key]) => key !== 'lock').map(([key, Icon]) => (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={icon === key}
                    aria-label={key}
                    onClick={() => setIcon(key)}
                    className={cn('flex h-10 w-10 items-center justify-center rounded-md border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', icon === key ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:bg-muted')}
                  >
                    <Icon className="h-4 w-4" aria-hidden />
                  </button>
                ))}
              </div>
            </>
          )}
          {!section && (
            <div className="flex items-start justify-between gap-4">
              <div>
                <Label htmlFor="section-private">{tr('Private section', 'قسم خاص')}</Label>
                <p className="text-sm text-muted-foreground">
                  {hasOwner ? tr('System admins do not see it. This cannot be changed later.', 'لا يراه مدير النظام. لا يمكن تغيير هذا لاحقاً.') : tr('Name a library owner first.', 'حدّد مالك المكتبة أولاً.')}
                </p>
              </div>
              <Switch
                id="section-private"
                checked={isPrivate}
                disabled={!hasOwner}
                onCheckedChange={(on) => { setIsPrivate(on); if (on) setGrants((list) => (list ?? []).filter((g) => g.kind === 'user')); }}
              />
            </div>
          )}
          <div className="space-y-2">
            <Label>{tr('Who uses it', 'من يستخدمه')}</Label>
            {grants ? <GrantList companyId={companyId} grants={grants} onChange={setGrants} peopleOnly={isPrivate} /> : <Skeleton className="h-16 w-full" />}
          </div>
        </div>
        <DialogFooter className="gap-2">
          {section && !section.builtIn && (
            <Button variant="ghost" className="text-destructive sm:me-auto" onClick={remove}><Trash2 className="me-2 h-4 w-4" aria-hidden />{tr('Delete section', 'حذف القسم')}</Button>
          )}
          <Button variant="outline" onClick={onClose}>{tr('Cancel', 'إلغاء')}</Button>
          <Button onClick={save} disabled={saving || !grants || (named && !title)}>{saving ? tr('Saving…', 'جارٍ الحفظ…') : tr('Save', 'حفظ')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function OwnersDialog({ open, companyIds, onClose, onSaved }: { open: boolean; companyIds: string[]; onClose: () => void; onSaved: () => void }) {
  const { language, tr } = useTr();
  const { toast } = useToast();
  const [companyId, setCompanyId] = React.useState('');
  const [data, setData] = React.useState<LibraryOwners | null>(null);
  const [owners, setOwners] = React.useState<Array<{ userId: string; name: string }>>([]);
  const [saving, setSaving] = React.useState(false);
  const subjects = useSubjects(open ? companyId : undefined);
  const firstCompany = companyIds[0] ?? '';
  React.useEffect(() => { if (open) setCompanyId(firstCompany); }, [open, firstCompany]);
  React.useEffect(() => {
    if (!open || !companyId) return undefined;
    let live = true;
    setData(null);
    getLibraryOwners(companyId).then((d) => { if (live) { setData(d); setOwners(d.owners); } }).catch((error: any) => {
      if (live) toast({ variant: 'destructive', title: tr('Could not load the owners', 'تعذّر تحميل المالكين'), description: error?.message });
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, companyId]);
  const save = async () => {
    setSaving(true);
    try {
      await setLibraryOwners(companyId, owners.map((o) => o.userId));
      onClose();
      onSaved();
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not save', 'تعذّر الحفظ'), description: error?.message });
    } finally {
      setSaving(false);
    }
  };
  const join = language === 'ar' ? '، ' : ', ';
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr('Library owners', 'مالكو المكتبة')}</DialogTitle>
          <DialogDescription>
            {tr('An owner opens every private file. Once named, only an owner can change this list.', 'المالك يفتح كل ملف خاص. وبعد تعيينه لا يغيّر هذه القائمة إلا مالك.')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <CompanySelect ids={companyIds} value={companyId} onChange={setCompanyId} />
          {!data ? <Skeleton className="h-20 w-full" /> : (
            <>
              {data.canChange && (
                <Combobox
                  options={(subjects?.people ?? []).filter((p) => !owners.some((o) => o.userId === p.id)).map((p) => ({ value: p.id, label: displayName(p, language), keywords: allNames(p) }))}
                  value=""
                  onValueChange={(id) => { const p = subjects?.people.find((x) => x.id === id); if (p) setOwners([...owners, { userId: id, name: displayName(p, language) }]); }}
                  placeholder={tr('Add an owner', 'أضف مالكاً')}
                  searchPlaceholder={tr('Search…', 'ابحث…')}
                  emptyText={tr('No results', 'لا نتائج')}
                  disabled={!subjects}
                  className="w-full"
                />
              )}
              {owners.length > 0 && (
                <ul className="divide-y rounded-md border">
                  {owners.map((o) => (
                    <li key={o.userId} className="flex min-h-11 items-center justify-between gap-2 px-3">
                      <bdi className="truncate text-sm">{o.name}</bdi>
                      {data.canChange && owners.length > 1 && (
                        <Button size="icon" variant="ghost" className="h-9 w-9" onClick={() => setOwners(owners.filter((x) => x !== o))} aria-label={tr('Remove', 'إزالة')}><X className="h-4 w-4" aria-hidden /></Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {data.fromGroup.length > 0 && (
                <p className="text-sm text-muted-foreground">{tr('From the group: ', 'من المجموعة: ')}<bdi>{data.fromGroup.map((o) => o.name).join(join)}</bdi></p>
              )}
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{tr('Cancel', 'إلغاء')}</Button>
          {data?.canChange && <Button onClick={save} disabled={saving || !owners.length}>{saving ? tr('Saving…', 'جارٍ الحفظ…') : tr('Save', 'حفظ')}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

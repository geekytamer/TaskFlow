'use client';

/**
 * Adding a company to a group from the group's own page (super admin): bring
 * in a company that stands on its own, or create a new one straight into the
 * group. "Keeps its own work" goes with the move in one step, so group staff
 * never get a seat in a separate company.
 */
import * as React from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useCompany } from '@/context/company-context';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { joinableCompanies } from '@/lib/company-tree';
import { cn } from '@/lib/utils';
import { createCompany, setCompanyParent } from '@/services/companyService';

type Mode = 'existing' | 'new';

export function GroupAddCompany({ groupId, groupName }: { groupId: string; groupName: string }) {
  const { companies, currentUser, refreshCompanies } = useCompany();
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const [open, setOpen] = React.useState(false);
  const [mode, setMode] = React.useState<Mode>('existing');
  const [picked, setPicked] = React.useState('');
  const [name, setName] = React.useState('');
  const [separate, setSeparate] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  const joinable = React.useMemo(() => joinableCompanies(companies, groupId), [companies, groupId]);
  const nameOf = (id: string) => companies.find((c) => c.id === id)?.name ?? id;

  React.useEffect(() => {
    if (open) {
      setMode(joinable.length ? 'existing' : 'new');
      setPicked(''); setName(''); setSeparate(false);
    }
  }, [open, joinable.length]);

  if (!currentUser?.isSuperAdmin) return null;

  const ready = mode === 'existing' ? Boolean(picked) : name.trim().length >= 2;

  const save = async () => {
    if (!ready) return;
    setSaving(true);
    try {
      // A new company starts on its own at the top, then moves in: nobody gets a seat in between.
      const id = mode === 'existing' ? picked : (await createCompany({ name: name.trim() })).id;
      await setCompanyParent(id, groupId, separate);
      toast({ title: tr(`${mode === 'existing' ? nameOf(id) : name.trim()} is now in ${groupName}`, `${mode === 'existing' ? nameOf(id) : name.trim()} صارت ضمن ${groupName}`) });
      setOpen(false);
      await refreshCompanies();
      // The group's figures and pages are read per tree: start them again with the new one.
      window.location.reload();
    } catch (e: any) {
      toast({ variant: 'destructive', title: tr('Could not add the company', 'تعذّرت إضافة الشركة'), description: e?.message });
    } finally {
      setSaving(false);
    }
  };

  const tab = (value: Mode, en: string, ar: string) => (
    <button
      type="button"
      onClick={() => setMode(value)}
      aria-pressed={mode === value}
      className={cn('flex-1 rounded-md px-3 py-1.5 text-sm', mode === value ? 'bg-background shadow-sm font-medium' : 'text-muted-foreground hover:text-foreground')}
    >
      {tr(en, ar)}
    </button>
  );

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Plus className="me-1.5 h-4 w-4" aria-hidden />
        {tr('Add company', 'إضافة شركة')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{tr(`Add a company to ${groupName}`, `إضافة شركة إلى ${groupName}`)}</DialogTitle>
            <DialogDescription>
              {tr('Bring in a company you already have, or create a new one inside the group.', 'أدخل شركة موجودة عندك، أو أنشئ شركة جديدة داخل المجموعة.')}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex gap-1 rounded-lg bg-muted p-1">
              {tab('existing', 'A company I have', 'شركة موجودة')}
              {tab('new', 'A new company', 'شركة جديدة')}
            </div>
            {mode === 'existing' ? (
              joinable.length ? (
                <div className="space-y-1">
                  <Label htmlFor="group-add-pick">{tr('Company', 'الشركة')}</Label>
                  <Select value={picked} onValueChange={setPicked}>
                    <SelectTrigger id="group-add-pick"><SelectValue placeholder={tr('Choose a company…', 'اختر شركة…')} /></SelectTrigger>
                    <SelectContent>
                      {joinable.map((id) => <SelectItem key={id} value={id}>{nameOf(id)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {tr('Every company you have is already in a group. Create a new one instead.', 'كل شركاتك داخل مجموعات. أنشئ شركة جديدة بدلاً من ذلك.')}
                </p>
              )
            ) : (
              <div className="space-y-1">
                <Label htmlFor="group-add-name">{tr('Company name', 'اسم الشركة')}</Label>
                <Input id="group-add-name" value={name} onChange={(e) => setName(e.target.value)} dir="auto" />
                <p className="text-xs text-muted-foreground">{tr('Its papers, logo and other details can be filled in afterwards.', 'أوراقها وشعارها وباقي بياناتها تكملها بعدين.')}</p>
              </div>
            )}
            <div className="flex items-start justify-between gap-4 rounded-md border p-3">
              <div className="space-y-1">
                <Label htmlFor="group-add-separate">{tr('Keeps its own work', 'شركة منفصلة في المجموعة')}</Label>
                <p className="text-xs text-muted-foreground">
                  {separate
                    ? tr(
                        'Its tasks, finance, quotations and contacts stay its own, and group staff don\'t work in it. Papers, HR and dealings between companies are shared.',
                        'مهامها وماليتها وعروض أسعارها وجهات اتصالها تبقى خاصة بها، وموظفو المجموعة لا يعملون فيها. الأوراق والموارد البشرية والتعامل بين الشركات مشتركة.',
                      )
                    : tr(
                        'It shares the group\'s work: group staff work in it and its figures count in the group totals.',
                        'تشارك المجموعة شغلها: موظفو المجموعة يعملون فيها وأرقامها تدخل في مجاميع المجموعة.',
                      )}
                </p>
              </div>
              <Switch id="group-add-separate" checked={separate} onCheckedChange={setSeparate} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>{tr('Cancel', 'إلغاء')}</Button>
            <Button onClick={save} disabled={!ready || saving}>{saving ? tr('Adding…', 'جارٍ الإضافة…') : tr('Add to the group', 'إضافة للمجموعة')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

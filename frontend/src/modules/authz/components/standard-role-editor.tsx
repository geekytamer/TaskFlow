'use client';

/**
 * The platform owner changes a standard role in place. The form opens on what
 * the role holds in the selected company; saving asks where the change goes
 * (this company, or every company) and says how many people it reaches.
 */
import * as React from 'react';
import { Loader2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useToast } from '@/hooks/use-toast';
import { getStandardRole, saveStandardRole, type Catalogue, type StandardRole, type StandardRoleContent } from '@/services/authzService';
import { draftFrom, editorReducer, initialEditor, isDirty, toInput } from '../lib/role-draft';
import { RoleForm } from './role-form';
import { SaveBar } from './role-editor';
import { ErrorState, InlineError, ListSkeleton, countLabel, errorText, roleLabel, useLeaveGuard, useTr } from './shared';

export function StandardRoleEditor({ companyId, companyName, roleKey, catalogue, currency, groupScope, onSaved }: {
  companyId: string;
  companyName: string;
  roleKey: string;
  catalogue: Catalogue;
  currency: string;
  groupScope: boolean;
  onSaved: () => void;
}) {
  const { tr, lang } = useTr();
  const { toast } = useToast();
  const [role, setRole] = React.useState<StandardRole | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [nonce, setNonce] = React.useState(0);
  const [state, dispatch] = React.useReducer(editorReducer, undefined, () => initialEditor());
  const [asking, setAsking] = React.useState(false);
  const [everywhere, setEverywhere] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const fieldKeys = React.useMemo(() => catalogue.fields.map((f) => f.key), [catalogue]);
  const draftOf = React.useCallback((content: StandardRoleContent) => draftFrom({ name: roleKey, ...content }, fieldKeys), [fieldKeys, roleKey]);

  React.useEffect(() => {
    let active = true;
    setError(null);
    getStandardRole(companyId, roleKey)
      .then((r) => {
        if (!active) return;
        setRole(r);
        dispatch({ type: 'load', draft: draftOf(r.company) });
      })
      .catch((e: unknown) => { if (active) setError(errorText(e, tr('Could not load this role.', 'تعذّر تحميل هذا الدور.'))); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, roleKey, draftOf, nonce]);

  const dirty = isDirty(state);
  useLeaveGuard(dirty);

  if (error) return <ErrorState message={error} onRetry={() => setNonce((n) => n + 1)} />;
  if (!role) return <ListSkeleton rows={6} />;

  const name = roleLabel(role, lang);
  const original = draftOf(role.original);
  const isOriginal = JSON.stringify(toInput(state.draft)) === JSON.stringify(toInput(original));
  const missing = role.keeps.filter((key) => !(key in state.draft.grants));

  const ask = () => {
    if (missing.length) {
      setSaveError(tr('An Admin always manages the people and roles of their company: keep those permissions.', 'مدير النظام يدير دائمًا أشخاص شركته وأدوارهم: أبقِ هذه الصلاحيات له.'));
      return;
    }
    setSaveError(null);
    setEverywhere(false);
    setAsking(true);
  };

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const { grants, fields } = toInput(state.draft);
      const saved = await saveStandardRole(companyId, roleKey, { everywhere, grants, fields });
      setRole(saved);
      dispatch({ type: 'saved', draft: draftOf(saved.company) });
      setAsking(false);
      toast({ title: everywhere ? tr('Role changed in every company', 'تغيّر الدور في كل الشركات') : tr(`Role changed in ${companyName}`, `تغيّر الدور في ${companyName}`) });
      onSaved();
    } catch (e) {
      setSaveError(errorText(e, tr('The role could not be saved.', 'تعذّر حفظ الدور.')));
    } finally {
      setSaving(false);
    }
  };

  const where = {
    original: tr('This is the original version.', 'هذه هي النسخة الأصلية.'),
    all: tr('This is the version you set for every company.', 'هذه النسخة التي وضعتها لكل الشركات.'),
    company: tr(`${companyName} has its own version of this role.`, `لدى ${companyName} نسختها الخاصة من هذا الدور.`),
  }[role.company.source];

  return (
    <>
      <div className="mb-6 flex flex-col gap-3 rounded-lg border bg-muted/40 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
        <p className="text-muted-foreground">
          {where} {tr('When you save, you choose where the change goes.', 'عند الحفظ تختار أين يسري التغيير.')}
        </p>
        {!isOriginal && (
          <Button variant="outline" size="sm" className="shrink-0 gap-1.5" onClick={() => dispatch({ type: 'fill', grants: original.grants, fields: original.fields })}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            {tr('Back to the original', 'إرجاع إلى الأصل')}
          </Button>
        )}
      </div>
      <RoleForm catalogue={catalogue} state={state} dispatch={dispatch} readOnly={false} currency={currency} me={null} groupScope={groupScope} hideNames />
      <SaveBar dirty={dirty} saving={saving} error={asking ? null : saveError} onSave={ask} onReset={() => { dispatch({ type: 'reset' }); setSaveError(null); }} />

      <Dialog open={asking} onOpenChange={(open) => { if (!saving) setAsking(open); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{tr(`Where does the change to "${name}" go?`, `أين يسري تغيير «${name}»؟`)}</DialogTitle>
            <DialogDescription>{tr('Everyone who has the role follows it at once.', 'يسري فورًا على كل من يحمل هذا الدور.')}</DialogDescription>
          </DialogHeader>
          <RadioGroup value={everywhere ? 'all' : 'one'} onValueChange={(v) => setEverywhere(v === 'all')} className="gap-2" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
            <Label htmlFor="std-one" className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 font-normal has-[[data-state=checked]]:border-primary">
              <RadioGroupItem id="std-one" value="one" className="mt-0.5" />
              <span>
                <span className="block font-medium">{tr(`${companyName} only`, `${companyName} فقط`)}</span>
                <span className="text-xs text-muted-foreground">{tr('Affects ', 'يتأثر ')}{countLabel(role.company.people, 'people', lang)}</span>
              </span>
            </Label>
            <Label htmlFor="std-all" className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 font-normal has-[[data-state=checked]]:border-primary">
              <RadioGroupItem id="std-all" value="all" className="mt-0.5" />
              <span>
                <span className="block font-medium">{tr('Every company', 'كل الشركات')}</span>
                <span className="text-xs text-muted-foreground">
                  {tr('Affects ', 'يتأثر ')}{countLabel(role.all.people, 'people', lang)}
                  {role.all.keepOwn > 0 && tr(` · companies with their own version stay as they are: ${role.all.keepOwn}`, ` · شركات لها نسختها الخاصة تبقى كما هي: ${role.all.keepOwn}`)}
                </span>
              </span>
            </Label>
          </RadioGroup>
          <InlineError message={saveError} />
          <DialogFooter className="gap-2">
            <Button variant="ghost" onClick={() => setAsking(false)} disabled={saving}>{tr('Cancel', 'إلغاء')}</Button>
            <Button onClick={() => void save()} disabled={saving} className="gap-1.5">
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {tr('Save change', 'حفظ التغيير')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

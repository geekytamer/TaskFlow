'use client';

/**
 * Settings → People → one person → personal permissions: what they may do
 * beyond their role (or with no role at all), in this company only, with an
 * optional last day. The same form as a role, without a name.
 */
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useCompany } from '@/context/company-context';
import { useI18n } from '@/context/i18n-context';
import { usePermissions } from '@/context/permissions-context';
import { useToast } from '@/hooks/use-toast';
import { useCompanyCurrency } from '@/lib/currency';
import { getPerson, setPersonPersonal, type PersonDetail } from '@/services/authzService';
import { draftFrom, editorReducer, initialEditor, isDirty, toInput } from '../lib/role-draft';
import { RoleForm } from './role-form';
import { SaveBar } from './role-editor';
import { AccessHeader, EngineNotice, ErrorState, ListSkeleton, errorText, useCatalogue, useLeaveGuard, useMe, useTr } from './shared';

const NOTHING = { name: '', grants: [], fields: [] };

export function PersonalPage({ userId }: { userId: string }) {
  const { tr } = useTr();
  const { isRtl } = useI18n();
  const router = useRouter();
  const { toast } = useToast();
  const { selectedCompany } = useCompany();
  const companyId = selectedCompany?.id ?? null;
  const { holdingGroupId } = usePermissions();
  const { currencyCode } = useCompanyCurrency();
  const me = useMe();
  const { catalogue, error: catalogueError, retry } = useCatalogue();
  const fieldKeys = React.useMemo(() => catalogue?.fields.map((f) => f.key) ?? [], [catalogue]);

  const [person, setPerson] = React.useState<PersonDetail | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [nonce, setNonce] = React.useState(0);
  const [state, dispatch] = React.useReducer(editorReducer, undefined, () => initialEditor());
  const [endsAt, setEndsAt] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!companyId || !catalogue) return;
    let active = true;
    setError(null);
    getPerson(companyId, userId)
      .then((p) => {
        if (!active) return;
        setPerson(p);
        setEndsAt(p.personal?.endsAt ?? '');
        dispatch({ type: 'load', draft: draftFrom({ ...NOTHING, ...(p.personal ?? {}) }, fieldKeys) });
      })
      .catch((e: unknown) => { if (active) setError(errorText(e, tr('Could not load this person.', 'تعذّر تحميل هذا الشخص.'))); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, userId, catalogue, nonce]);

  const dirty = isDirty(state) || endsAt !== (person?.personal?.endsAt ?? '');
  useLeaveGuard(dirty && !saving);
  const personHref = `/settings/people/${encodeURIComponent(userId)}`;

  const save = async (nothing = false) => {
    if (!companyId || !person) return;
    setSaving(true);
    setSaveError(null);
    const { grants, fields } = toInput(state.draft);
    try {
      await setPersonPersonal(companyId, userId, nothing ? { grants: [], fields: [], endsAt: null } : { grants, fields, endsAt: endsAt || null });
      toast({ title: nothing ? tr('Personal permissions taken away', 'تم سحب الصلاحيات الخاصة') : tr('Personal permissions saved', 'تم حفظ الصلاحيات الخاصة') });
      router.push(personHref);
    } catch (e) {
      setSaveError(errorText(e, tr('Could not save.', 'تعذّر الحفظ.')));
      setSaving(false);
    }
  };

  const Back = isRtl ? ArrowRight : ArrowLeft;
  const name = person?.name ?? person?.email ?? '';
  return (
    <div className="mx-auto w-full max-w-4xl">
      <Link href={personHref} className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <Back className="h-4 w-4" aria-hidden="true" />
        {name || tr('Person', 'الشخص')}
      </Link>
      <AccessHeader
        title={name ? tr(`Personal permissions: ${name}`, `صلاحيات خاصة: ${name}`) : tr('Personal permissions', 'صلاحيات خاصة')}
        description={tr(
          `In ${selectedCompany?.name ?? 'this company'} only, on top of their role. Nothing their role gives is taken away.`,
          `في ${selectedCompany?.name ?? 'هذه الشركة'} فقط، فوق دوره. لا يُنتزع شيء مما يعطيه الدور.`,
        )}
        actions={person?.personal ? (
          <Button variant="outline" onClick={() => void save(true)} disabled={saving}>{tr('Take them all away', 'سحبها كلها')}</Button>
        ) : undefined}
      />
      <EngineNotice />
      {(catalogueError || error) && <ErrorState message={catalogueError ?? error ?? ''} onRetry={() => { retry(); setNonce((n) => n + 1); }} />}
      {!person && !catalogueError && !error && <ListSkeleton rows={6} />}
      {person?.readOnly && (
        <p className="rounded-lg border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          {tr('This person comes through the group. The group\'s administrators set what they may do.', 'يصل هذا الشخص عبر المجموعة. يحدد مسؤولو المجموعة ما يمكنه فعله.')}
        </p>
      )}
      {person && !person.readOnly && catalogue && (
        <>
          <div className="mb-8 space-y-1.5">
            <Label htmlFor="personal-ends">{tr('Last day (optional)', 'آخر يوم (اختياري)')}</Label>
            <Input id="personal-ends" type="date" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} className="w-full sm:w-56" aria-describedby="personal-ends-help" />
            <p id="personal-ends-help" className="text-xs text-muted-foreground">
              {tr('They stop by themselves after this day. Leave it empty for no end.', 'تتوقف وحدها بعد هذا اليوم. اتركه فارغًا لتبقى دائمًا.')}
            </p>
          </div>
          <RoleForm catalogue={catalogue} state={state} dispatch={dispatch} readOnly={false} currency={currencyCode} me={me} groupScope={Boolean(holdingGroupId)} hideNames />
          <SaveBar
            dirty={dirty}
            saving={saving}
            error={saveError}
            onSave={() => void save()}
            saveLabel={tr('Save permissions', 'حفظ الصلاحيات')}
            onReset={() => { dispatch({ type: 'reset' }); setEndsAt(person.personal?.endsAt ?? ''); setSaveError(null); }}
          />
        </>
      )}
    </div>
  );
}

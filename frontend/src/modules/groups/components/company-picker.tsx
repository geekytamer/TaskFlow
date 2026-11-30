'use client';

/**
 * Where a new record goes when a whole group is open: the companies in view
 * where the person may create it. The default is the one company the filter
 * shows, else the group company itself.
 */
import * as React from 'react';
import { useCompany } from '@/context/company-context';
import { useCompanyScope } from '@/context/company-scope-context';
import { useI18n } from '@/context/i18n-context';
import { ApiError, DATA_CHANGED_EVENT, getStoredToken, type DataChangedDetail } from '@/lib/api-client';
import { AUTHZ_TOPICS, isAuthzChange } from '@/lib/authz-change';
import { LIVE_EVENT, type LiveDetail } from '@/lib/live';
import { fetchMyPermissions } from '@/services/permissionService';
import { buildAccess } from '@/lib/permissions';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { InCompany } from './in-company';

/** One answer per company for a few seconds: a page asks about several permissions at once. */
const FEED_MS = 10_000;
const feeds = new Map<string, { at: number; feed: ReturnType<typeof fetchMyPermissions> }>();
const permissionFeed = (companyId: string) => {
  const key = `${getStoredToken() ?? ''}:${companyId}`;
  const held = feeds.get(key);
  if (held && Date.now() - held.at < FEED_MS) return held.feed;
  const feed = fetchMyPermissions(companyId);
  feeds.set(key, { at: Date.now(), feed });
  feed.catch(() => feeds.delete(key));
  return feed;
};

/** Waits before asking again about companies whose answer could not be loaded. */
const RETRY_MS = [2_000, 5_000, 15_000];

/**
 * Companies in view where `permission` is granted (checked per company), group
 * company first. Asked once for the whole tree, so narrowing or widening the
 * filter answers at once. A company that could not be asked is asked again; a
 * refusal is not. Fresh after a change that can move permissions.
 */
export function usePermittedCompanies(permission: string): { ids: string[]; loading: boolean } {
  const { companyIds, treeCompanyIds } = useCompanyScope();
  const { companies } = useCompany();
  const offIn = React.useCallback((id: string) => companies.find((c) => c.id === id)?.disabledModules ?? [], [companies]);
  const key = treeCompanyIds.join(',');
  const asked = permission ? `${permission}:${key}` : '';
  const [answer, setAnswer] = React.useState<{ asked: string; ids: string[] }>({ asked: '', ids: [] });
  const [attempt, setAttempt] = React.useState(0);
  const failures = React.useRef(0);

  React.useEffect(() => {
    let active = true;
    let timer: number | undefined;
    if (!asked) { setAnswer({ asked: '', ids: [] }); return () => { active = false; }; }
    Promise.all(key.split(',').filter(Boolean).map(async (id) => {
      try {
        // Read the way the permissions context reads it, so the answer matches the dialog's own gate.
        return { id, ok: buildAccess(await permissionFeed(id), offIn(id)).can(permission), failed: false };
      } catch (error) {
        return { id, ok: false, failed: !(error instanceof ApiError && error.status === 403) };
      }
    })).then((rows) => {
      if (!active) return;
      const failed = rows.some((r) => r.failed);
      const wait = failed ? RETRY_MS[failures.current] : undefined;
      failures.current = failed ? failures.current + 1 : 0;
      // While some could not be asked, keep what is known of them rather than close the page.
      setAnswer((prev) => ({
        asked: failed && prev.asked !== asked && wait !== undefined && !rows.some((r) => r.ok) ? prev.asked : asked,
        ids: rows.filter((r) => r.ok || (r.failed && prev.asked === asked && prev.ids.includes(r.id))).map((r) => r.id),
      }));
      if (wait !== undefined) timer = window.setTimeout(() => setAttempt((n) => n + 1), wait);
    });
    return () => { active = false; window.clearTimeout(timer); };
  }, [asked, key, permission, offIn, attempt]);

  React.useEffect(() => {
    if (!asked) return;
    let timer: number | undefined;
    const again = () => {
      feeds.clear();
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { failures.current = 0; setAttempt((n) => n + 1); }, 500);
    };
    const onChanged = (e: Event) => { if (isAuthzChange((e as CustomEvent<DataChangedDetail>).detail)) again(); };
    const onLive = (e: Event) => {
      const detail = (e as CustomEvent<LiveDetail>).detail;
      if (detail?.all || detail?.topics?.some((t) => AUTHZ_TOPICS.has(t))) again();
    };
    window.addEventListener(DATA_CHANGED_EVENT, onChanged);
    window.addEventListener(LIVE_EVENT, onLive);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(DATA_CHANGED_EVENT, onChanged);
      window.removeEventListener(LIVE_EVENT, onLive);
    };
  }, [asked]);

  const ids = answer.asked === asked ? answer.ids.filter((id) => companyIds.includes(id)) : [];
  return { ids, loading: answer.asked !== asked };
}

export const useCreateChoices = (permission: string): string[] => usePermittedCompanies(permission).ids;

/**
 * The company a page's own create form writes to. On a single company it is
 * that company; on a whole group it is chosen with `<CreateTargetSelect>`
 * among the companies where the person may create: the one company the filter
 * shows, else the last one chosen in this section, else the group company.
 */
export function useCreateTarget(permission: string) {
  const { selectedCompany } = useCompany();
  const { inTree, filter, section } = useCompanyScope();
  const choices = useCreateChoices(inTree ? permission : '');
  const memory = `taskflow_create_${selectedCompany?.id ?? ''}:${section}`;
  const [picked, setPickedState] = React.useState('');
  React.useEffect(() => {
    try { setPickedState(localStorage.getItem(memory) ?? ''); } catch { setPickedState(''); }
  }, [memory]);
  const setPicked = React.useCallback((id: string) => {
    setPickedState(id);
    try { localStorage.setItem(memory, id); } catch { /* forgets, still works */ }
  }, [memory]);
  const preferred = selectedCompany?.id ?? '';
  const only = filter.length === 1 ? filter[0] : '';
  const target = !inTree ? selectedCompany?.id ?? ''
    : choices.includes(only) ? only
    : choices.includes(picked) ? picked
    : choices.includes(preferred) ? preferred : choices[0] ?? '';
  return { inTree, choices, target, setTarget: setPicked };
}

export function CreateTargetSelect({ choices, target, setTarget }: { choices: string[]; target: string; setTarget: (id: string) => void }) {
  const { inTree, companyName } = useCompanyScope();
  const { language } = useI18n();
  if (!inTree || choices.length === 0) return null;
  // One company allowed: say where the record goes rather than offer a choice.
  if (choices.length === 1) {
    return <span className="text-sm text-muted-foreground">{(language === 'ar' ? 'إلى: ' : 'To: ') + companyName(choices[0])}</span>;
  }
  return (
    <Select value={target} onValueChange={setTarget}>
      <SelectTrigger className="h-9 w-[12rem]" aria-label={language === 'ar' ? 'الإضافة إلى' : 'Add to'}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {choices.map((id) => (
          <SelectItem key={id} value={id}>{(language === 'ar' ? 'إلى: ' : 'To: ') + companyName(id)}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * The create control for a list whose dialog finds its company by itself: on
 * a single company it renders `children` as before; on a whole group it adds
 * the company choice and renders `children` inside that company.
 */
export function CreateInCompany({ permission, children }: {
  permission: string;
  /** The create control, or a function of the company it creates in (to pass that company's own lists). */
  children: React.ReactNode | ((companyId: string) => React.ReactNode);
}) {
  const { selectedCompany } = useCompany();
  const { inTree, choices, target, setTarget } = useCreateTarget(permission);
  const render = (id: string) => (typeof children === 'function' ? children(id) : children);
  if (!inTree) return <>{render(selectedCompany?.id ?? '')}</>;
  if (!target) return null;
  return (
    <div className="flex items-center gap-2">
      <CreateTargetSelect choices={choices} target={target} setTarget={setTarget} />
      {/* Another company starts its form afresh: nothing chosen from the last one carries over. */}
      <InCompany key={target} companyId={target}>{render(target)}</InCompany>
    </div>
  );
}

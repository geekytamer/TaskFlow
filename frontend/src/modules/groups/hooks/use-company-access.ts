'use client';

/**
 * What I may do in each company of the open tree, for lists that hold several
 * companies' rows: a row is gated by its own company. Read the way the
 * permissions context reads it. A company that could not be asked is asked
 * again; a refusal is not. Fresh after a change that can move permissions.
 */
import * as React from 'react';
import { useCompany } from '@/context/company-context';
import { useCompanyScope } from '@/context/company-scope-context';
import { usePermissions } from '@/context/permissions-context';
import { subtree } from '@/lib/company-tree';
import { ApiError, DATA_CHANGED_EVENT, getStoredToken, type DataChangedDetail } from '@/lib/api-client';
import { AUTHZ_TOPICS, isAuthzChange } from '@/lib/authz-change';
import { LIVE_EVENT, type LiveDetail } from '@/lib/live';
import { buildAccess, type Access } from '@/lib/permissions';
import { fetchMyPermissions } from '@/services/permissionService';
import { mergeAnswers, unanswered, type Answer, type Known } from '../lib/tree-feeds';

/** One answer per company for a few seconds: several hooks on a page ask at once. */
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

const ask = async (id: string): Promise<Answer> => {
  try {
    return { feed: await permissionFeed(id) };
  } catch (error) {
    return error instanceof ApiError && error.status === 403 ? { refused: true } : { failed: true };
  }
};

const RETRY_MS = [2_000, 5_000, 15_000];
const NO_MODULES: string[] = [];
const NO_IDS: string[] = [];

export interface TreeAccess {
  accessOf: (companyId: string) => Access;
  /** The company has answered (its rights, or a refusal). */
  answered: (companyId: string) => boolean;
  /** Some company has not answered yet (and may still). */
  loading: boolean;
  /** Some company could not be asked, and no more tries are coming. */
  failed: boolean;
}

/** Asked for the whole tree, so narrowing or widening the filter answers at once. */
export function useTreeAccess(enabled: boolean, withSeparate = false): TreeAccess {
  const { treeCompanyIds } = useCompanyScope();
  const { companies, selectedCompany } = useCompany();
  // A page that shows the separate companies too (papers) asks about them as well.
  const ids = withSeparate && selectedCompany ? subtree(companies, selectedCompany.id) : treeCompanyIds;
  return useAccessTo(enabled ? ids : NO_IDS);
}

/** What I may do in each of these companies, whichever one is open. None = nothing is asked. */
export function useAccessTo(ids: readonly string[]): TreeAccess {
  const { companies } = useCompany();
  const key = ids.join(',');
  const [known, setKnown] = React.useState<Known>({});
  const [gaveUp, setGaveUp] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  const failures = React.useRef(0);

  React.useEffect(() => {
    if (!key) return;
    let active = true;
    let timer: number | undefined;
    const ids = key.split(',');
    void Promise.all(ids.map(async (id) => [id, await ask(id)] as const)).then((pairs) => {
      if (!active) return;
      const answers = Object.fromEntries(pairs);
      setKnown((prev) => mergeAnswers(prev, answers));
      const failed = pairs.some(([, a]) => 'failed' in a);
      const wait = failed ? RETRY_MS[failures.current] : undefined;
      failures.current = failed ? failures.current + 1 : 0;
      setGaveUp(failed && wait === undefined);
      if (wait !== undefined) timer = window.setTimeout(() => setAttempt((n) => n + 1), wait);
    });
    return () => { active = false; window.clearTimeout(timer); };
  }, [key, attempt]);

  React.useEffect(() => {
    if (!key) return;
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
  }, [key]);

  const accessOf = React.useMemo(() => {
    const built = new Map<string, Access>();
    return (id: string) => {
      let access = built.get(id);
      if (!access) {
        access = buildAccess(known[id] ?? null, companies.find((c) => c.id === id)?.disabledModules ?? NO_MODULES);
        built.set(id, access);
      }
      return access;
    };
  }, [known, companies]);
  const loading = key !== '' && !gaveUp && unanswered(known, key.split(',')).length > 0;
  const answered = React.useCallback((id: string) => id in known, [known]);
  return { accessOf, answered, loading, failed: key !== '' && gaveUp };
}

/** The same on any page: one company open answers from the permissions context, with no extra requests. */
export function useCompanyAccess(): TreeAccess {
  const { inTree } = useCompanyScope();
  const own = usePermissions();
  const tree = useTreeAccess(inTree);
  const ownOf = React.useCallback(() => own as Access, [own]);
  const ownAnswered = React.useCallback(() => own.ready, [own.ready]);
  return inTree ? tree : { accessOf: ownOf, answered: ownAnswered, loading: own.loading, failed: own.error };
}

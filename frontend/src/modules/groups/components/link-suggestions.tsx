'use client';

/**
 * "Same in several companies": records of the open group that look like one
 * client, supplier or service kept by two or more companies (same tax number,
 * phone or name), side by side, to link or to mark as not the same. Companies
 * the person can't read are named. Shown only with a group open whole.
 */
import * as React from 'react';
import { Link2, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { useCompanyScope } from '@/context/company-scope-context';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { displayName } from '@/lib/display-name';
import { getLinkSuggestions, linkRecords, type LinkKind, type LinkSuggestion } from '@/services/groupLinkService';
import { useCompanyAccess } from '../hooks/use-company-access';
import { dismissKey, visibleSuggestions } from '../lib/fold-links';

const DISMISSED = 'taskflow_link_dismissed';
const readDismissed = (): Set<string> => {
  try { return new Set(JSON.parse(localStorage.getItem(DISMISSED) ?? '[]') as string[]); } catch { return new Set(); }
};
const writeDismissed = (keys: Set<string>) => {
  try { localStorage.setItem(DISMISSED, JSON.stringify([...keys].slice(-500))); } catch { /* forgets, still works */ }
};

export function LinkSuggestions({ kind, onLinked, services }: {
  kind: LinkKind;
  onLinked: () => void;
  /** Items: only services (non-stock), for the services price list. */
  services?: boolean;
}) {
  const { inTree, companyIds } = useCompanyScope();
  const { accessOf } = useCompanyAccess();
  const { language } = useI18n();
  const { toast } = useToast();
  const ar = language === 'ar';
  const readKey = kind === 'contact' ? 'contacts.view_details' : 'sales.view';
  const mayEdit = (companyId: string) => accessOf(companyId).can(kind === 'contact' ? 'contacts.manage' : 'sales.edit');
  // Asked of a company in view the person may read; the server reads the rest of the group.
  const askIn = companyIds.find((id) => accessOf(id).can(readKey)) ?? '';
  const [open, setOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [suggestions, setSuggestions] = React.useState<LinkSuggestion[]>([]);
  const [missing, setMissing] = React.useState<string[]>([]);
  const [dismissed, setDismissed] = React.useState<Set<string>>(() => new Set());
  const [busy, setBusy] = React.useState('');

  const load = React.useCallback(async () => {
    if (!askIn) return;
    setLoading(true);
    try {
      const answer = await getLinkSuggestions(askIn, kind);
      setSuggestions(answer.suggestions.filter((s) => !services || s.records.every((r) => !r.tracksInventory)));
      setMissing(answer.missing);
    } catch {
      setSuggestions([]);
    } finally {
      setLoading(false);
    }
  }, [askIn, kind, services]);

  React.useEffect(() => { setDismissed(readDismissed()); }, []);
  React.useEffect(() => { if (open) void load(); }, [open, load]);

  if (!inTree || companyIds.length < 2 || !askIn) return null;
  const shown = visibleSuggestions(suggestions, dismissed);

  const notSame = (s: LinkSuggestion) => {
    const next = new Set(dismissed);
    next.add(dismissKey(s));
    setDismissed(next);
    writeDismissed(next);
  };

  const link = async (s: LinkSuggestion) => {
    setBusy(s.key);
    try {
      await linkRecords(kind, s.records.map((r) => r.id));
      toast({ title: ar ? 'تم الربط' : 'Linked' });
      setSuggestions((prev) => prev.filter((x) => x !== s));
      onLinked();
    } catch (error: any) {
      toast({ variant: 'destructive', title: ar ? 'تعذر الربط' : "Couldn't link", description: error?.message });
    } finally {
      setBusy('');
    }
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5"><Link2 className="h-4 w-4" aria-hidden />{ar ? 'نفسه في أكثر من شركة' : 'Same in several companies'}</Button>
      </SheetTrigger>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>{ar ? 'نفسه في أكثر من شركة' : 'Same in several companies'}</SheetTitle>
          <SheetDescription>
            {ar
              ? 'سجلات تبدو نفس الجهة أو الخدمة في شركات مختلفة (نفس الرقم الضريبي أو الهاتف أو الاسم). الربط يجعلها صفًا واحدًا، ولا يحذف أو يدمج شيئًا.'
              : 'Records that look like the same one in different companies (same tax number, phone or name). Linking shows them as one row; nothing is merged or deleted.'}
          </SheetDescription>
        </SheetHeader>
        <div className="mt-4 space-y-3">
          {missing.length > 0 && (
            <p className="rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground">
              {ar ? 'لم تُقرأ: ' : 'Not read: '}{missing.map((m, i) => <React.Fragment key={m}>{i > 0 && (ar ? '، ' : ', ')}<bdi>{m}</bdi></React.Fragment>)}
            </p>
          )}
          {loading ? <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" /> : shown.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{ar ? 'لا توجد اقتراحات.' : 'Nothing to suggest.'}</p>
          ) : shown.map((s) => {
            const mayLink = s.records.every((r) => mayEdit(r.companyId));
            return (
              <div key={s.key + dismissKey(s)} className="rounded-lg border p-3">
                <div className="grid gap-2 sm:grid-cols-2">
                  {s.records.map((r) => (
                    <div key={r.id} className="min-w-0 rounded-md bg-muted/40 p-2 text-sm">
                      <div className="text-xs text-muted-foreground"><bdi>{r.companyName}</bdi></div>
                      <div className="font-medium"><bdi>{displayName(r, language)}</bdi></div>
                      {r.taxNumber && <div className="text-xs text-muted-foreground" dir="ltr">{r.taxNumber}</div>}
                      {r.phone && <div className="text-xs text-muted-foreground" dir="ltr">{r.phone}</div>}
                    </div>
                  ))}
                </div>
                <div className="mt-2 flex flex-wrap justify-end gap-2">
                  <Button size="sm" variant="ghost" className="gap-1" onClick={() => notSame(s)}><X className="h-3.5 w-3.5" />{ar ? 'ليست نفسها' : 'Not the same'}</Button>
                  <Button size="sm" className="gap-1" disabled={!mayLink || busy === s.key} title={mayLink ? undefined : (ar ? 'تحتاج صلاحية التعديل في كل الشركات' : 'You need edit rights in every company')} onClick={() => void link(s)}>
                    <Link2 className="h-3.5 w-3.5" />{ar ? 'ربط' : 'Link'}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </SheetContent>
    </Sheet>
  );
}

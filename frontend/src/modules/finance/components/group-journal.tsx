'use client';

/** Every company's journal entries in one list; accounts and new entries stay one company's (JournalTable). */
import * as React from 'react';
import { format } from 'date-fns';
import { Undo2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useCompanyScope } from '@/context/company-scope-context';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import type { MissingCompany } from '@/lib/fan-out';
import { useLiveRefresh } from '@/lib/live';
import { CompanyLabel } from '@/modules/groups/components/company-cell';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import { useAcross, type AcrossRow } from '@/modules/groups/hooks/use-across';
import { useCompanyAccess } from '@/modules/groups/hooks/use-company-access';
import { useRowMoney } from '@/modules/groups/hooks/use-row-money';
import { getJournalEntries, getLedgerAccounts, reverseJournalEntry } from '@/services/financeService';
import { newestFirst } from '../lib/finance-rows';
import type { JournalEntry, LedgerAccount } from '../types';

const PER_COMPANY = 150;

export function GroupJournal() {
  const { key: scopeKey, read } = useAcross();
  const { accessOf } = useCompanyAccess();
  const { amount } = useRowMoney();
  const { companyIds, companyName } = useCompanyScope();
  const { t, language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const confirm = useConfirm();
  const [entries, setEntries] = React.useState<AcrossRow<JournalEntry>[] | null>(null);
  const [accounts, setAccounts] = React.useState<Map<string, LedgerAccount>>(new Map());
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);
  const [q, setQ] = React.useState('');
  const ticket = React.useRef(0);

  const load = React.useCallback(async () => {
    if (!scopeKey) return;
    const mine = ++ticket.current;
    const [entryData, accountData] = await Promise.all([read((id) => getJournalEntries(id, PER_COMPANY)), read((id) => getLedgerAccounts(id))]);
    if (mine !== ticket.current) return;
    setEntries(newestFirst(entryData.rows, (e) => e.entryDate));
    setAccounts(new Map(accountData.rows.map((a) => [a.id, a])));
    setMissing(entryData.missing);
  }, [scopeKey, read]);
  React.useEffect(() => { void load(); }, [load]);
  useLiveRefresh(['journal', 'journal-entries', 'invoices', 'payments', 'vendor-bills', 'expenses', 'payroll-runs'], () => void load());

  const reversed = React.useMemo(() => new Set((entries ?? []).filter((e) => e.sourceType === 'journal_reversal' && e.sourceId).map((e) => e.sourceId as string)), [entries]);
  if (!entries) return <Skeleton className="h-48 w-full rounded-lg" />;

  const query = q.trim().toLowerCase();
  const shown = entries.filter((e) => companyIds.includes(e.companyId) && (!query
    || [e.memo, e.sourceType, companyName(e.companyId), ...e.lines.map((l) => `${accounts.get(l.accountId)?.code ?? ''} ${accounts.get(l.accountId)?.name ?? ''}`)].some((v) => v?.toLowerCase().includes(query))));

  const reverse = async (entry: AcrossRow<JournalEntry>) => {
    const label = entry.memo?.trim() || tr('this entry', 'هذا القيد');
    const ok = await confirm({
      title: tr(`Reverse "${label}" in ${companyName(entry.companyId)}?`, `عكس "${label}" في ${companyName(entry.companyId)}؟`),
      description: tr('A mirror entry dated today swaps every debit and credit, so the two cancel out. The original stays in the journal. This can be done once.', 'يُنشأ قيد معاكس بتاريخ اليوم يبدّل كل مدين ودائن فيلغي أحدهما الآخر. يبقى القيد الأصلي في اليومية. لا يمكن ذلك إلا مرة واحدة.'),
      confirmText: tr('Reverse', 'عكس'), cancelText: tr('Cancel', 'إلغاء'),
    });
    if (!ok) return;
    try {
      await reverseJournalEntry(entry.id);
      toast({ title: tr('Entry reversed', 'تم عكس القيد') });
      await load();
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not reverse', 'تعذر العكس'), description: error?.message });
    }
  };

  return (
    <Card>
      <CardHeader className="gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>{t('journal.journalEntriesTitle')}</CardTitle>
          <p className="text-sm text-muted-foreground">{tr(`The newest ${PER_COMPANY} of each company.`, `أحدث ${PER_COMPANY} قيداً لكل شركة.`)}</p>
        </div>
        <Input value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" dir="auto" placeholder={tr('Memo, account or company', 'البيان أو الحساب أو الشركة')} aria-label={tr('Find an entry', 'ابحث عن قيد')} />
      </CardHeader>
      <CardContent className="space-y-3">
        <MissingCompanies missing={missing} />
        <div className="max-h-[70vh] overflow-auto rounded-md border">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-background"><TableRow>
              <TableHead>{t('journal.colDate')}</TableHead><TableHead>{t('journal.colSource')}</TableHead><TableHead>{t('journal.colMemo')}</TableHead><TableHead>{t('journal.colLines')}</TableHead>
              <TableHead className="text-end">{t('journal.colTotalDebit')}</TableHead><TableHead className="text-end">{t('journal.colTotalCredit')}</TableHead><TableHead className="text-end">{t('journal.colActions')}</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {shown.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell className="whitespace-nowrap">{format(entry.entryDate, 'MMM d, yyyy')}<CompanyLabel companyId={entry.companyId} /></TableCell>
                  <TableCell><Badge variant="outline">{entry.sourceType}</Badge></TableCell>
                  <TableCell className="max-w-[300px] truncate" dir="auto">{entry.memo || '—'}</TableCell>
                  <TableCell>{entry.lines.map((line) => {
                    const account = accounts.get(line.accountId);
                    return <div key={line.id} className="text-xs text-muted-foreground">{account ? `${account.code} - ${account.name}` : '—'}</div>;
                  })}</TableCell>
                  <TableCell className="text-end">{amount(entry.lines.reduce((n, l) => n + l.debit, 0), entry.companyId)}</TableCell>
                  <TableCell className="text-end">{amount(entry.lines.reduce((n, l) => n + l.credit, 0), entry.companyId)}</TableCell>
                  <TableCell className="text-end">
                    {entry.sourceType === 'manual' && (reversed.has(entry.id) ? <Badge variant="secondary">{tr('Reversed', 'معكوس')}</Badge>
                      : accessOf(entry.companyId).can('finance.post') && (
                        <Button variant="ghost" size="sm" className="h-8" onClick={() => reverse(entry)}><Undo2 className="me-1.5 h-4 w-4" />{tr('Reverse', 'عكس')}</Button>
                      ))}
                  </TableCell>
                </TableRow>
              ))}
              {shown.length === 0 && <TableRow><TableCell colSpan={7} className="h-20 text-center text-muted-foreground">{t('journal.noEntries')}</TableCell></TableRow>}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

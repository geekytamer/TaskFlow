'use client';

import * as React from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useCompanyScope } from '@/context/company-scope-context';
import { CompanyLabel } from '@/modules/groups/components/company-cell';
import { useAcross } from '@/modules/groups/hooks/use-across';
import { useCompanyAccess } from '@/modules/groups/hooks/use-company-access';
import { useModuleSkip } from '@/modules/groups/hooks/use-module-skip';
import { useRowMoney } from '@/modules/groups/hooks/use-row-money';
import { useCompany } from '@/context/company-context';
import { getTasks } from '@/services/projectService';
import { format } from 'date-fns';
import { ExternalLink, Receipt, Image as ImageIcon, Download } from 'lucide-react';
import Link from 'next/link';
import type { Task } from '@/modules/projects/types';
import { Button } from '@/components/ui/button';
import { downloadCsv } from '@/modules/finance/lib/csv';
import { useToast } from '@/hooks/use-toast';
import { useI18n } from '@/context/i18n-context';
import { displayName } from '@/lib/display-name';

export function ExpenseTable() {
  const { selectedCompany, projects, currentUser } = useCompany();
  const { ids, key: scopeKey, inTree } = useAcross();
  const { accessOf } = useCompanyAccess();
  const skipOff = useModuleSkip();
  const { companyName } = useCompanyScope();
  const [tasks, setTasks] = React.useState<Task[]>([]);
  const [loading, setLoading] = React.useState(true);
  const { toast } = useToast();
  const { t, language } = useI18n();
  const { amount, currencyOf } = useRowMoney();

  React.useEffect(() => {
    async function load() {
      if (!scopeKey) {
        setTasks([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const allTasks = await getTasks();
        setTasks(allTasks);
      } catch (error: any) {
        setTasks([]);
        toast({
          variant: 'destructive',
          title: t('expenseTable.toastUnavailableTitle'),
          description: error?.message || t('expenseTable.toastUnavailableDesc'),
        });
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [scopeKey, toast]);

  const expenses = React.useMemo(() => {
    // In a group: the companies whose finance this person sees and whose tasks are on.
    const open = new Set(inTree ? ids.filter((id) => accessOf(id).can('finance.view') && !skipOff('tasks')(id)) : ids);
    const visibleProjectIds = projects
      .filter((p) => open.has(p.companyId) && (p.visibility === 'Public' || p.memberIds?.includes(currentUser?.id || '') || accessOf(p.companyId).can('projects.view', { scope: 'company' })))
      .map((p) => p.id);
    return tasks
      .filter((t) => open.has(t.companyId) && visibleProjectIds.includes(t.projectId))
      .filter((t) => t.invoiceAmount || t.invoiceVendor || t.invoiceNumber);
  }, [tasks, ids, inTree, accessOf, skipOff, projects, currentUser]);

  if (loading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t('expenseTable.title')}</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('expenseTable.colTask')}</TableHead>
                <TableHead>{t('expenseTable.colProject')}</TableHead>
                <TableHead>{t('expenseTable.colVendor')}</TableHead>
                <TableHead>{t('expenseTable.colAmount')}</TableHead>
                <TableHead>{t('expenseTable.colDate')}</TableHead>
                <TableHead>{t('expenseTable.colAttachments')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...Array(3)].map((_, i) => (
                <TableRow key={i}>
                  <TableCell><Skeleton className="h-5 w-32" /></TableCell>
                  <TableCell><Skeleton className="h-5 w-24" /></TableCell>
                  <TableCell><Skeleton className="h-5 w-28" /></TableCell>
                  <TableCell><Skeleton className="h-5 w-16" /></TableCell>
                  <TableCell><Skeleton className="h-5 w-20" /></TableCell>
                  <TableCell><Skeleton className="h-5 w-16" /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    );
  }

  if (!selectedCompany) {
    return (
      <Card>
        <CardContent className="flex h-40 items-center justify-center text-sm text-muted-foreground">
          {t('expenseTable.selectCompany')}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="flex items-center justify-between">
        <div>
          <CardTitle>{t('expenseTable.title')}</CardTitle>
          <p className="text-sm text-muted-foreground">{t('expenseTable.subtitle')}</p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            downloadCsv(
              `expenses-${format(new Date(), 'yyyy-MM-dd')}.csv`,
              [...(inTree ? ['company'] : []), 'task', 'project', 'vendor', 'invoiceNumber', 'amount', ...(inTree ? ['currency'] : []), 'date', 'receiptUrl'],
              expenses.map((task) => {
                const project = projects.find((p) => p.id === task.projectId);
                return [
                  ...(inTree ? [companyName(task.companyId)] : []),
                  task.title,
                  project?.name || '',
                  task.invoiceVendor || '',
                  task.invoiceNumber || '',
                  task.invoiceAmount || 0,
                  ...(inTree ? [currencyOf(task.companyId) ?? ''] : []),
                  task.invoiceDate ? task.invoiceDate.toISOString() : '',
                  task.invoiceImage || '',
                ];
              }),
            )
          }
        >
          <Download className="me-2 h-4 w-4" />
          {t('expenseTable.exportCsv')}
        </Button>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('expenseTable.colTask')}</TableHead>
              <TableHead>{t('expenseTable.colProject')}</TableHead>
              <TableHead>{t('expenseTable.colVendor')}</TableHead>
              <TableHead>{t('expenseTable.colAmount')}</TableHead>
              <TableHead>{t('expenseTable.colDate')}</TableHead>
              <TableHead>{t('expenseTable.colAttachments')}</TableHead>
              <TableHead className="text-end">{t('expenseTable.colOpen')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {expenses.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center text-muted-foreground h-24">
                  {t('expenseTable.empty')}
                </TableCell>
              </TableRow>
            ) : (
              expenses.map((task) => {
                const project = projects.find((p) => p.id === task.projectId);
                return (
                  <TableRow key={task.id}>
                    <TableCell className="font-medium">{task.title}<CompanyLabel companyId={task.companyId} /></TableCell>
                    <TableCell>
                      {project ? (
                        <div className="flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: task.color || project.color }} />
                          {displayName(project, language)}
                        </div>
                      ) : (
                        '—'
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Receipt className="h-4 w-4 text-muted-foreground" />
                        <span>{task.invoiceVendor || 'N/A'}</span>
                        {task.invoiceNumber && (
                          <Badge variant="outline" className="text-xs">
                            #{task.invoiceNumber}
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>{amount(task.invoiceAmount || 0, task.companyId)}</TableCell>
                    <TableCell>{task.invoiceDate ? format(task.invoiceDate, 'MMM d, yyyy') : 'N/A'}</TableCell>
                    <TableCell>
                      {task.invoiceImage ? (
                        <a
                          href={task.invoiceImage}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-primary hover:underline"
                        >
                          <ImageIcon className="h-4 w-4" />
                          {t('expenseTable.viewBtn')}
                        </a>
                      ) : (
                        <span className="text-muted-foreground">{t('expenseTable.none')}</span>
                      )}
                    </TableCell>
                    <TableCell className="text-end">
                      <Link
                        href={`/projects/${task.projectId}`}
                        className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
                      >
                        {t('expenseTable.openTask')} <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

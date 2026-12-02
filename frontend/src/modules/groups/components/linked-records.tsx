'use client';

/**
 * The same client, supplier, service or product in several companies of a
 * group (wave 3), on a list that shows a group whole: the companies of a
 * folded row, and its row-menu entries to add it to another company or take
 * one copy out of the link. Each entry is offered only where the person's
 * rights in that company allow it; the server checks again.
 */
import * as React from 'react';
import { Link2Off, PlusCircle } from 'lucide-react';
import { useCompany } from '@/context/company-context';
import { useCompanyScope } from '@/context/company-scope-context';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { ApiError } from '@/lib/api-client';
import { issuingCompanies } from '@/lib/umbrella';
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { copyContactTo, copyItemTo, unlinkRecord, type LinkKind } from '@/services/groupLinkService';
import { useCompanyAccess } from '../hooks/use-company-access';
import { companiesToAdd, foldLinks, rowsOf, type Folded, type LinkedRow } from '../lib/fold-links';
import { useShowCompanyColumn } from './company-cell';

/** Folds a list's rows by link when a whole group is open; one company open: one entry per row, as before. */
export function useFolded<T extends LinkedRow>(rows: T[]): Folded<T>[] {
  const { inTree, treeCompanyIds } = useCompanyScope();
  return React.useMemo(
    () => (inTree ? foldLinks(rows, treeCompanyIds) : rows.map((lead) => ({ lead, copies: [], companyIds: [lead.companyId] }))),
    [rows, inTree, treeCompanyIds],
  );
}

/** The companies a folded row is kept in, as small labels (only where a list shows companies). */
export function LinkedCompanies({ companyIds, className }: { companyIds: string[]; className?: string }) {
  const { companyName } = useCompanyScope();
  const show = useShowCompanyColumn();
  if (!show) return null;
  return (
    <span className={className ?? 'mt-0.5 flex flex-wrap gap-1 text-xs font-normal text-muted-foreground'}>
      {companyIds.map((id) => (
        <span key={id} className="rounded border px-1.5 py-px"><bdi>{companyName(id)}</bdi></span>
      ))}
    </span>
  );
}

/**
 * Row-menu entries of a folded row: "Add to <company>" for each company in view
 * without a copy where the person may create one, and "Unlink <company>" for
 * each copy the person may edit. Nothing on a single company.
 */
export function LinkMenuItems<T extends LinkedRow>({ folded, kind, sourceId, createKey, editKey, onChanged, separated = true, shareable = true }: {
  folded: Folded<T>;
  kind: LinkKind;
  /** The record to copy from (a contact id for clients and suppliers). */
  sourceId: (row: T) => string;
  createKey: string;
  editKey: string;
  onChanged: () => void;
  /** Other entries come before: start with a line. */
  separated?: boolean;
  /** False for a record that never goes to other companies (a private contact): no "Add to". */
  shareable?: boolean;
}) {
  const { inTree, companyIds, companyName } = useCompanyScope();
  const { companies } = useCompany();
  const { accessOf } = useCompanyAccess();
  const { language } = useI18n();
  const { toast } = useToast();
  const ar = language === 'ar';
  if (!inTree) return null;
  const targets = !shareable ? [] : companiesToAdd(folded, issuingCompanies(companyIds, companies, createKey), (id) => accessOf(id).can(createKey));
  const linked = folded.companyIds.length > 1 ? rowsOf(folded).filter((r) => accessOf(r.companyId).can(editKey)) : [];
  if (!targets.length && !linked.length) return null;

  const failed = (error: unknown, company: string) => toast({
    variant: 'destructive',
    title: error instanceof ApiError && error.status === 403
      ? (ar ? `لا يمكنك الإضافة إلى ${company}. اطلب ذلك ممن يملك الصلاحية.` : `You can't add it to ${company}. Ask someone who can.`)
      : (ar ? 'تعذر الحفظ' : "Couldn't save"),
    description: error instanceof ApiError && error.status !== 403 ? error.message : undefined,
  });

  const add = async (companyId: string) => {
    const name = companyName(companyId);
    try {
      if (kind === 'contact') await copyContactTo(sourceId(folded.lead), companyId);
      else await copyItemTo(sourceId(folded.lead), companyId);
      toast({ title: ar ? `أضيف إلى ${name}` : `Added to ${name}` });
      onChanged();
    } catch (error) { failed(error, name); }
  };

  const unlink = async (row: T) => {
    try {
      await unlinkRecord(kind, kind === 'contact' ? sourceId(row) : row.id);
      toast({ title: ar ? `فُصل سجل ${companyName(row.companyId)}` : `${companyName(row.companyId)}'s record unlinked` });
      onChanged();
    } catch (error) { failed(error, companyName(row.companyId)); }
  };

  return (
    <>
      {separated && <DropdownMenuSeparator />}
      <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{ar ? 'شركات المجموعة' : 'Group companies'}</DropdownMenuLabel>
      {targets.map((id) => (
        <DropdownMenuItem key={`add-${id}`} onClick={() => void add(id)}>
          <PlusCircle className="h-4 w-4 me-2" />{ar ? 'إضافة إلى ' : 'Add to '}<bdi>{companyName(id)}</bdi>
        </DropdownMenuItem>
      ))}
      {linked.map((row) => (
        <DropdownMenuItem key={`unlink-${row.id}`} onClick={() => void unlink(row)}>
          <Link2Off className="h-4 w-4 me-2" />{ar ? 'فصل سجل ' : 'Unlink '}<bdi>{companyName(row.companyId)}</bdi>
        </DropdownMenuItem>
      ))}
    </>
  );
}

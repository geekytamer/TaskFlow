'use client';

/**
 * Inventory with a group open whole: one catalogue of the group's products
 * above each company's own stock. The same product in several companies is
 * one row with each company's price and stock; stock itself stays per company
 * (a legal register), in the sections below.
 */
import * as React from 'react';
import { MoreHorizontal, Package } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useCompanyScope } from '@/context/company-scope-context';
import { useI18n } from '@/context/i18n-context';
import { CurrencyAmount } from '@/lib/currency';
import { displayName } from '@/lib/display-name';
import type { MissingCompany } from '@/lib/fan-out';
import { useLiveRefresh } from '@/lib/live';
import { matchesSearch } from '@/lib/search-normalize';
import { LinkMenuItems, LinkedCompanies, useFolded } from '@/modules/groups/components/linked-records';
import { MissingCompanies } from '@/modules/groups/components/missing-companies';
import { useAcross } from '@/modules/groups/hooks/use-across';
import { useCompanyAccess } from '@/modules/groups/hooks/use-company-access';
import { useModuleSkip } from '@/modules/groups/hooks/use-module-skip';
import { useRowMoney } from '@/modules/groups/hooks/use-row-money';
import { catalogueLines } from '@/modules/groups/lib/fold-links';
import type { InventoryItem } from '@/modules/operations/types';
import { getInventoryItems } from '@/services/operationsService';

export function GroupCatalogue() {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { companyName } = useCompanyScope();
  const { read, key } = useAcross();
  const { accessOf } = useCompanyAccess();
  const skipOff = useModuleSkip();
  const { currencyOf } = useRowMoney();
  const [items, setItems] = React.useState<InventoryItem[]>([]);
  const [missing, setMissing] = React.useState<MissingCompany[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [query, setQuery] = React.useState('');

  const load = React.useCallback(async () => {
    if (!key) return;
    try {
      const answer = await read((id) => getInventoryItems(id), skipOff('inventory'));
      setItems(answer.rows.filter((i) => i.tracksInventory));
      setMissing(answer.missing);
    } finally {
      setLoading(false);
    }
  }, [key, read, skipOff]);
  React.useEffect(() => { void load(); }, [load]);
  useLiveRefresh(['inventory-items'], () => void load());

  const matching = React.useMemo(
    () => items.filter((i) => !query.trim() || matchesSearch(query, i.name, i.nameAr, i.nameEn, i.sku, i.category)),
    [items, query],
  );
  const folded = useFolded(matching);

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-3">
        <CardTitle className="flex items-center gap-2 text-base"><Package className="h-4 w-4" aria-hidden />{tr('Group products', 'منتجات المجموعة')}</CardTitle>
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tr('Search products', 'ابحث في المنتجات')} aria-label={tr('Search products', 'ابحث في المنتجات')} className="h-9 max-w-xs" dir="auto" />
      </CardHeader>
      <CardContent className="space-y-3">
        <MissingCompanies missing={missing} />
        {loading ? <Skeleton className="h-24 w-full" /> : folded.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">{tr('No products yet.', 'لا توجد منتجات بعد.')}</p>
        ) : (
          <div className="max-h-[28rem] overflow-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tr('Product', 'المنتج')}</TableHead>
                  <TableHead>{tr('Category', 'الفئة')}</TableHead>
                  <TableHead>{tr('Company · Price · On hand', 'الشركة · السعر · المتوفر')}</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {folded.map((f) => (
                  <TableRow key={f.lead.id}>
                    <TableCell className="font-medium">
                      <bdi>{displayName(f.lead, language)}</bdi>
                      <span className="block text-xs font-normal text-muted-foreground" dir="ltr">{f.lead.sku}</span>
                      <LinkedCompanies companyIds={f.companyIds} />
                    </TableCell>
                    <TableCell className="text-muted-foreground"><bdi>{f.lead.category}</bdi></TableCell>
                    <TableCell>
                      {catalogueLines(f).map((line) => {
                        const row = [f.lead, ...f.copies].find((r) => r.id === line.id)!;
                        const code = currencyOf(line.companyId);
                        // Cost only where the person may see cost prices in that company.
                        const cost = accessOf(line.companyId).field('cost_prices').view ? row.unitCost : null;
                        return (
                          <div key={line.id} className="flex flex-wrap items-baseline gap-x-2 whitespace-nowrap text-sm">
                            <span className="text-xs text-muted-foreground"><bdi>{companyName(line.companyId)}</bdi></span>
                            <span className="tabular-nums">{code && line.price !== null ? <CurrencyAmount value={line.price} currencyCode={code} /> : '—'}</span>
                            <span className="tabular-nums text-muted-foreground">· {line.onHand ?? 0} <bdi>{row.unit}</bdi></span>
                            {cost !== null && code && <span className="text-xs text-muted-foreground">({tr('cost', 'التكلفة')} <CurrencyAmount value={cost} currencyCode={code} />)</span>}
                          </div>
                        );
                      })}
                    </TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={tr('Actions', 'الإجراءات')}><MoreHorizontal className="h-4 w-4" /></Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <LinkMenuItems folded={f} kind="item" sourceId={(r) => r.id} createKey="inventory.create" editKey="inventory.manage_items" onChanged={() => void load()} separated={false} />
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

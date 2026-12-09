'use client';

/**
 * "Possible duplicates" in a group's one contact book (phase 3): contacts with
 * the same tax number or phone, often the same client kept by two companies
 * before the book. Only shown: nothing is merged or deleted here.
 */
import * as React from 'react';
import Link from 'next/link';
import { Copy, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { useCompanyScope } from '@/context/company-scope-context';
import { useI18n } from '@/context/i18n-context';
import { getBookDuplicates, type BookDuplicate } from '@/services/contactService';

export function BookDuplicates({ companyId }: { companyId: string }) {
  const { companyName } = useCompanyScope();
  const { language } = useI18n();
  const ar = language === 'ar';
  const [open, setOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [groups, setGroups] = React.useState<BookDuplicate[]>([]);

  React.useEffect(() => {
    if (!open || !companyId) return;
    let active = true;
    setLoading(true);
    getBookDuplicates(companyId)
      .then((answer) => { if (active) setGroups(answer); })
      .catch(() => { if (active) setGroups([]); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, companyId]);

  if (!companyId) return null;
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5"><Copy className="h-4 w-4" aria-hidden />{ar ? 'قد تكون مكررة' : 'Possible duplicates'}</Button>
      </SheetTrigger>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>{ar ? 'قد تكون مكررة' : 'Possible duplicates'}</SheetTitle>
          <SheetDescription>
            {ar
              ? 'جهات في دفتر المجموعة لها نفس الرقم الضريبي أو الهاتف. هذا اقتراح فقط: لا يُدمج ولا يُحذف شيء.'
              : 'Contacts in the group book with the same tax number or phone. Only a suggestion: nothing is merged or deleted.'}
          </SheetDescription>
        </SheetHeader>
        <div className="mt-4 space-y-3">
          {loading ? <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" /> : groups.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{ar ? 'لا يوجد تكرار ظاهر.' : 'No duplicates found.'}</p>
          ) : groups.map((g) => (
            <div key={g.key} className="rounded-lg border p-3">
              <div className="grid gap-2 sm:grid-cols-2">
                {g.contacts.map((c) => (
                  <Link key={c.id} href={`/contacts/${c.id}`} className="min-w-0 rounded-md bg-muted/40 p-2 text-sm hover:bg-muted">
                    <div className="font-medium"><bdi>{c.name}</bdi></div>
                    {c.originCompanyId && <div className="text-xs text-muted-foreground">{ar ? 'كانت في: ' : 'Was in: '}<bdi>{companyName(c.originCompanyId)}</bdi></div>}
                    {c.taxNumber && <div className="text-xs text-muted-foreground" dir="ltr">{c.taxNumber}</div>}
                    {c.phone && <div className="text-xs text-muted-foreground" dir="ltr">{c.phone}</div>}
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}

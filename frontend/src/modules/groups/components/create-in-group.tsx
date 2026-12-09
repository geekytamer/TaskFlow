'use client';

/**
 * Creating a legal record (an RFQ, a shipment, an opportunity...) from a page
 * that shows the whole group as one list (phase 4). There is no company choice
 * in the page header: the button opens the form, and only when the person may
 * create in more than one company does the form start by asking which one.
 * The form then works inside that company, with its own lists and rules.
 * Outside a group, `outside` (the page's usual create control) is shown as is.
 */
import * as React from 'react';
import { Building2, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useCompany } from '@/context/company-context';
import { useCompanyScope } from '@/context/company-scope-context';
import { useI18n } from '@/context/i18n-context';
import { createStart, stillAllowed } from '../lib/create-choice';
import { usePermittedCompanies } from './company-picker';
import { InCompany } from './in-company';

export interface CreateFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The company the form writes to. */
  companyId: string;
}

export function CreateInGroup({ permission, label, outside, icon, children }: {
  permission: string;
  label: string;
  /** The page's own create control, used when no group is open whole. */
  outside: React.ReactNode;
  icon?: React.ReactNode;
  /** The form, controlled-open, rendered inside the chosen company. */
  children: (props: CreateFormProps) => React.ReactNode;
}) {
  const { inTree, companyName } = useCompanyScope();
  const { language } = useI18n();
  const ar = language === 'ar';
  const { ids: choices } = usePermittedCompanies(inTree ? permission : '');
  const [asking, setAsking] = React.useState(false);
  const [chosen, setChosen] = React.useState('');
  const [formOpen, setFormOpen] = React.useState(false);
  const target = stillAllowed(choices, chosen);

  if (!inTree) return <>{outside}</>;
  if (choices.length === 0) return null;

  const begin = () => {
    const start = createStart(choices);
    if (start) { setChosen(start); setFormOpen(true); } else setAsking(true);
  };
  const pick = (id: string) => { setChosen(id); setAsking(false); setFormOpen(true); };
  const Arrow = ar ? ChevronLeft : ChevronRight;

  return (
    <>
      <Button onClick={begin}>{icon ?? <Plus className="me-2 h-4 w-4" />}{label}</Button>
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{label}</DialogTitle>
            <DialogDescription>
              {ar ? 'لأي شركة؟ يُسجَّل في دفاترها، بترقيمها وضريبتها.' : 'Which company is it for? It is recorded in that company’s books, with its numbering and tax.'}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2" role="list">
            {choices.map((id) => (
              <Button key={id} role="listitem" variant="outline" className="h-12 justify-between text-start" onClick={() => pick(id)}>
                <span className="flex min-w-0 items-center gap-2">
                  <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <bdi className="truncate">{companyName(id)}</bdi>
                </span>
                <Arrow className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      {target && (
        <InCompany key={target} companyId={target}>
          {children({ open: formOpen, onOpenChange: setFormOpen, companyId: target })}
        </InCompany>
      )}
    </>
  );
}

/**
 * A line inside a create form saying which company the record goes to. Pass
 * the `companyId` CreateInGroup gives (a group open whole); without one, nothing.
 */
export function ForCompanyLine({ companyId }: { companyId?: string }) {
  const { companies } = useCompany();
  const { language } = useI18n();
  if (!companyId) return null;
  const name = companies.find((c) => c.id === companyId)?.name ?? '';
  return (
    <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
      <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
      {language === 'ar' ? 'الشركة: ' : 'Company: '}<bdi className="font-medium text-foreground">{name}</bdi>
    </p>
  );
}

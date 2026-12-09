'use client';

/**
 * Where a new quote or invoice goes on a whole group (one workplace, phase 2):
 * the person chooses a template, and the template's issuing company is where
 * the record is made — its numbering, tax and bank. No company to pick.
 * Without a usable template it falls back to the company choice.
 */
import * as React from 'react';
import { useCompany } from '@/context/company-context';
import { useI18n } from '@/context/i18n-context';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { getTemplateLibrary, type LibraryTemplate } from '@/services/financeService';
import type { TemplateDocumentType } from '@/modules/finance/types';
import { pickTemplate, templateLabel, usableTemplates } from '@/lib/template-library';
import { CreateTargetSelect, useCreateTarget } from './company-picker';
import { InCompany } from './in-company';

export function useTemplateTarget(docType: TemplateDocumentType, permission: string) {
  const fallback = useCreateTarget(permission);
  const { selectedCompany } = useCompany();
  const [library, setLibrary] = React.useState<LibraryTemplate[]>([]);
  const memory = `taskflow_template_${selectedCompany?.id ?? ''}:${docType}`;
  const [chosen, setChosenState] = React.useState('');
  React.useEffect(() => {
    try { setChosenState(localStorage.getItem(memory) ?? ''); } catch { setChosenState(''); }
  }, [memory]);
  const setTemplateId = React.useCallback((id: string) => {
    setChosenState(id);
    try { localStorage.setItem(memory, id); } catch { /* forgets, still works */ }
  }, [memory]);

  const companyId = selectedCompany?.id ?? '';
  React.useEffect(() => {
    let live = true;
    if (!fallback.inTree || !companyId) { setLibrary([]); return; }
    getTemplateLibrary(companyId, docType)
      .then((lib) => { if (live) setLibrary(lib.templates); })
      .catch(() => { if (live) setLibrary([]); });
    return () => { live = false; };
  }, [fallback.inTree, companyId, docType]);

  // Usable, and in a company where the person may create this record.
  const choiceKey = fallback.choices.join(',');
  const templates = React.useMemo(
    () => usableTemplates(library, docType).filter((t) => fallback.choices.includes(t.companyId)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [library, docType, choiceKey],
  );
  const template = pickTemplate(templates, chosen, fallback.target);
  return {
    ...fallback,
    target: template ? template.companyId : fallback.target,
    templates,
    templateId: template?.id ?? '',
    setTemplateId,
  };
}

export type TemplateTarget = ReturnType<typeof useTemplateTarget>;

export function TemplateTargetSelect(props: TemplateTarget) {
  const { inTree, templates, templateId, setTemplateId } = props;
  const { language } = useI18n();
  if (!inTree) return null;
  if (templates.length === 0) return <CreateTargetSelect {...props} />;
  const label = (t: LibraryTemplate) => templateLabel(t, language);
  if (templates.length === 1) {
    return <span className="text-sm text-muted-foreground">{(language === 'ar' ? 'القالب: ' : 'Template: ') + label(templates[0])}</span>;
  }
  return (
    <Select value={templateId} onValueChange={setTemplateId}>
      <SelectTrigger className="h-9 w-[16rem]" aria-label={language === 'ar' ? 'القالب' : 'Template'}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {templates.map((t) => <SelectItem key={t.id} value={t.id}>{label(t)}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/**
 * The create control of a list whose form finds its company by itself, started
 * from a template: on a single company it renders `children` as before; on a
 * whole group the template choice decides the company the form works in.
 */
export function CreateFromTemplate({ docType, permission, children }: {
  docType: TemplateDocumentType;
  permission: string;
  children: (companyId: string, templateId: string) => React.ReactNode;
}) {
  const { selectedCompany } = useCompany();
  const target = useTemplateTarget(docType, permission);
  if (!target.inTree) return <>{children(selectedCompany?.id ?? '', '')}</>;
  if (!target.target) return null;
  return (
    <div className="flex items-center gap-2">
      <TemplateTargetSelect {...target} />
      {/* Another company starts its form afresh: nothing chosen from the last one carries over. */}
      <InCompany key={target.target} companyId={target.target}>{children(target.target, target.templateId)}</InCompany>
    </div>
  );
}

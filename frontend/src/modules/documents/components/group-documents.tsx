'use client';

/**
 * Documents with a whole group open: one library over every company and one
 * template library (each template issued by one company: its letterhead, its
 * numbers). Created documents stay each company's own.
 */
import * as React from 'react';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { useRouter, useSearchParams } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useI18n } from '@/context/i18n-context';
import { usePermissions } from '@/context/permissions-context';
import { IfModule } from '@/modules/groups/components/if-module';
import { PerCompany } from '@/modules/groups/components/per-company';
import { DOCUMENT_WORKSPACE_TABS, getDocumentWorkspaceTab } from '@/modules/documents/document-tabs';
import { DocumentsPanel } from './documents-panel';
import { LibraryPanel } from './library-panel';
import { PapersPanel } from './papers-panel';

/** One company's part, behind that company's own module and permission. */
function Section({ part, onComposing }: { part: 'templates' | 'documents'; onComposing: (composing: boolean) => void }) {
  const { can } = usePermissions();
  const { language } = useI18n();
  return (
    <IfModule module="documents">
      {can('documents.view')
        ? <DocumentsPanel part={part} onComposing={onComposing} />
        : <p className="text-sm text-muted-foreground">{language === 'ar' ? 'لا صلاحية لك هنا.' : 'You have no access here.'}</p>}
    </IfModule>
  );
}

export function GroupDocuments() {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const router = useRouter();
  const params = useSearchParams();
  const active = getDocumentWorkspaceTab(params.get('tab'));
  const confirm = useConfirm();
  // Documents open in a composer, in any company's section.
  const open = React.useRef(0);
  const onComposing = React.useCallback((composing: boolean) => { open.current += composing ? 1 : -1; }, []);
  const change = async (tab: string) => {
    if (open.current > 0 && !(await confirm({
      title: tr('Leave this document?', 'ترك هذا المستند؟'),
      description: tr('What you have not saved is lost.', 'سيضيع ما لم تحفظه.'),
      confirmText: tr('Leave', 'ترك'),
    }))) return;
    const next = new URLSearchParams(params.toString());
    next.set('tab', tab);
    router.replace(`/documents?${next.toString()}`);
  };
  return (
    <Tabs dir={language === 'ar' ? 'rtl' : 'ltr'} value={active} onValueChange={change} className="space-y-4">
      <div className="overflow-x-auto pb-1">
        <TabsList className="h-auto min-w-max">
          {DOCUMENT_WORKSPACE_TABS.map((tab) => <TabsTrigger key={tab.value} value={tab.value}>{tr(tab.label, tab.labelAr)}</TabsTrigger>)}
        </TabsList>
      </div>
      <TabsContent value="library"><Card><CardContent className="p-4 sm:p-6"><LibraryPanel /></CardContent></Card></TabsContent>
      <TabsContent value="papers"><Card><CardContent className="p-4 sm:p-6"><PapersPanel /></CardContent></Card></TabsContent>
      {/* One library for the group: each template names its issuing company (phase 2, 2026-12-09). */}
      <TabsContent value="templates"><DocumentsPanel part="templates" onComposing={onComposing} /></TabsContent>
      <TabsContent value="documents"><PerCompany><Section part="documents" onComposing={onComposing} /></PerCompany></TabsContent>
    </Tabs>
  );
}

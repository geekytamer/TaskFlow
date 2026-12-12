'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import type { Company } from '@/modules/companies/types';
import { getDocumentTemplateType } from '@/modules/documents/document-template-types';
import { getDocumentIdentity, saveDocumentIdentity, type DocumentIdentity } from '@/services/financeService';
import type { CompanyIdentity, InvoiceTemplate } from '../types';
import { starterDoc } from '../doc/edit-doc';
import { PLAIN_SPACE, withIdentity } from '../doc/identity';
import { letterheadRoom, readTemplateAsset, type TemplateAsset } from './template-assets';
import { ColourPick, FilePick, SpaceSliders } from './template-editor-panel';
import { TemplateSheetPreview } from './template-sheet-preview';

const BLANK: CompanyIdentity = { primaryColor: '#111827', space: PLAIN_SPACE };

/** The company's letterhead, logo, colour, stamp and signature in one place, and the templates that follow them. */
export function CompanyIdentityDialog({ companies, companyId, currency, brandColour, onClose, onSaved }: {
  /** The companies whose papers the person may change. */
  companies: Array<{ id: string; name: string; company?: Company }>;
  companyId: string;
  currency: string;
  brandColour?: string;
  onClose: () => void;
  onSaved: (companyId: string, saved: DocumentIdentity) => void;
}) {
  const { language } = useI18n();
  const ar = language === 'ar';
  const tr = (en: string, arabic: string) => (ar ? arabic : en);
  const { toast } = useToast();
  const [of, setOf] = React.useState(companyId);
  const [kept, setKept] = React.useState<DocumentIdentity | null>(null);
  const [identity, setIdentity] = React.useState<CompanyIdentity>(BLANK);
  const [follows, setFollows] = React.useState<string[]>([]);
  const [reading, setReading] = React.useState<TemplateAsset | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [problem, setProblem] = React.useState('');

  React.useEffect(() => {
    let gone = false;
    setKept(null);
    setProblem('');
    getDocumentIdentity(of).then((found) => {
      if (gone) return;
      setKept(found);
      setIdentity(found.identity ?? found.suggested ?? { ...BLANK, ...(brandColour ? { primaryColor: brandColour } : {}) });
      setFollows(found.templates.filter((t) => t.followsIdentity).map((t) => t.id));
    }).catch((error: unknown) => { if (!gone) setProblem(error instanceof Error ? error.message : 'Error'); });
    return () => { gone = true; };
  }, [of, brandColour]);

  const set = (patch: Partial<CompanyIdentity>) => setIdentity((now) => ({ ...now, ...patch }));
  const upload = async (field: TemplateAsset, file: File) => {
    setReading(field);
    try {
      const patch = await readTemplateAsset(field, file, tr);
      if (field === 'letterheadPdfUrl') {
        const letterheadImageUrl = patch.letterheadImageUrl || undefined;
        const room = letterheadImageUrl ? await letterheadRoom(letterheadImageUrl) : undefined;
        // The text keeps inside the empty part of the letterhead.
        setIdentity((now) => ({ ...now, letterheadImageUrl, space: { ...now.space, ...room } }));
      } else {
        set(patch as Partial<CompanyIdentity>);
      }
    } catch (error) {
      toast({ variant: 'destructive', title: tr('Could not use this file', 'تعذّر استخدام الملف'), description: error instanceof Error ? error.message : undefined });
    } finally {
      setReading(null);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const saved = await saveDocumentIdentity(of, { identity, follows });
      toast({
        title: tr('Company identity saved', 'تم حفظ هوية الشركة'),
        description: follows.length ? tr(`${follows.length} templates print with it.`, `عدد القوالب التي تُطبع بها: ${follows.length}`) : tr('No template uses it yet.', 'ما فيه قالب يستخدمها حتى الآن.'),
      });
      onSaved(of, saved);
    } catch (error) {
      toast({ variant: 'destructive', title: tr('Save failed', 'فشل الحفظ'), description: error instanceof Error ? error.message : undefined });
    } finally {
      setSaving(false);
    }
  };

  const company = companies.find((c) => c.id === of)?.company;
  const sample = React.useMemo(() => {
    const own = { docType: 'letter' as const, name: '', layout: 'classic' as const, isDefault: false, watermarkEnabled: false, showCompanyAddress: true, showTaxId: true, primaryColor: '#111827', accentColor: '#111827' };
    return withIdentity({ ...own, id: 'identity', companyId: of, doc: starterDoc('letter', own, ar ? 'ar' : 'en') } as unknown as InvoiceTemplate, identity);
  }, [identity, of, ar]);
  const templates = kept?.templates ?? [];
  const all = templates.length > 0 && follows.length === templates.length;

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      {/* A press beside it would throw away what was uploaded. */}
      <DialogContent className="flex max-h-[92dvh] max-w-5xl flex-col gap-4" onInteractOutside={(event) => event.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{tr('Company identity', 'هوية الشركة')}</DialogTitle>
          <DialogDescription>{tr('Letterhead, logo, colour, stamp and signature in one place. Change them here and every template that uses them changes.', 'الورقة الرسمية والشعار واللون والختم والتوقيع في مكان واحد. غيّرها هنا ويتغيّر كل قالب يستخدمها.')}</DialogDescription>
        </DialogHeader>
        {companies.length > 1 && (
          <div className="space-y-1">
            <Label>{tr('Company', 'الشركة')}</Label>
            <Select value={of} onValueChange={setOf} disabled={saving}>
              <SelectTrigger className="max-w-sm"><SelectValue /></SelectTrigger>
              <SelectContent>{companies.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        )}
        {problem ? <p role="alert" className="py-10 text-center text-sm text-destructive">{problem}</p> : !kept ? (
          <p className="py-10 text-center text-sm text-muted-foreground">{tr('Loading…', 'جارٍ التحميل…')}</p>
        ) : (
          <div className="-mx-1 grid min-h-0 flex-1 grid-cols-1 gap-5 overflow-y-auto px-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="space-y-5">
              {!kept.identity && kept.suggested && (kept.suggested.letterheadImageUrl || kept.suggested.logoUrl || kept.suggested.stampUrl) && (
                <p className="rounded-lg bg-muted px-3 py-2 text-[13px]">{tr('Filled in from the papers already on your templates. Check them, then save.', 'عبّيناها من الأوراق الموجودة في قوالبك. راجعها ثم احفظ.')}</p>
              )}
              <section className="space-y-3">
                <h3 className="text-sm font-semibold">{tr('Letterhead and logo', 'الورقة الرسمية والشعار')}</h3>
                <FilePick big label={tr('Upload the letterhead (PDF or picture)', 'ارفع الورقة الرسمية (ملف أو صورة)')} value={identity.letterheadImageUrl} accept="image/*,application/pdf" busy={reading === 'letterheadPdfUrl'} onPick={(f) => void upload('letterheadPdfUrl', f)} onClear={() => set({ letterheadImageUrl: undefined, space: PLAIN_SPACE })} />
                {identity.letterheadImageUrl && <SpaceSliders margin={identity.space} onSpace={(patch) => setIdentity((now) => ({ ...now, space: { ...now.space, ...patch } }))} />}
                <FilePick label={tr('Upload the logo', 'ارفع الشعار')} value={identity.logoUrl} accept="image/*" busy={reading === 'logoUrl'} onPick={(f) => void upload('logoUrl', f)} onClear={() => set({ logoUrl: undefined })} />
              </section>
              <section className="space-y-3">
                <h3 className="text-sm font-semibold">{tr('Stamp and signature', 'الختم والتوقيع')}</h3>
                <div className="grid grid-cols-2 gap-2">
                  <FilePick label={tr('Upload the stamp', 'ارفع الختم')} value={identity.stampUrl} accept="image/*" busy={reading === 'stampUrl'} onPick={(f) => void upload('stampUrl', f)} onClear={() => set({ stampUrl: undefined })} />
                  <FilePick label={tr('Upload the signature', 'ارفع التوقيع')} value={identity.signatureUrl} accept="image/*" busy={reading === 'signatureUrl'} onPick={(f) => void upload('signatureUrl', f)} onClear={() => set({ signatureUrl: undefined })} />
                </div>
              </section>
              <section className="space-y-3">
                <h3 className="text-sm font-semibold">{tr('Colour', 'اللون')}</h3>
                <ColourPick colour={identity.primaryColor} onColour={(primaryColor) => set({ primaryColor })} />
              </section>
              <section className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{tr('Templates that use it', 'القوالب التي تستخدمها')}</h3>
                  {templates.length > 1 && <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => setFollows(all ? [] : templates.map((t) => t.id))}>{all ? tr('None', 'ولا قالب') : tr('All of them', 'كلها')}</Button>}
                </div>
                <p className="text-[13px] text-muted-foreground">{tr('A template you tick leaves its own papers and takes these. One you untick keeps how it prints now. Documents already issued stay as they are.', 'القالب الذي تختاره يترك أوراقه ويأخذ هذه، والذي تشيله يبقى على شكله الحالي. والمستندات الصادرة ما تتغيّر.')}</p>
                {templates.length === 0 && <p className="text-[13px] text-muted-foreground">{tr('No templates yet. A new one will use it by itself.', 'ما فيه قوالب بعد. أي قالب جديد يستخدمها تلقائيًا.')}</p>}
                <ul className="space-y-1">
                  {templates.map((t) => {
                    const kind = getDocumentTemplateType(t.docType);
                    return (
                      <li key={t.id}>
                        <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-1.5 text-sm hover:bg-muted/50">
                          <Checkbox checked={follows.includes(t.id)} onCheckedChange={(on) => setFollows((now) => (on === true ? [...now, t.id] : now.filter((id) => id !== t.id)))} />
                          <span className="min-w-0 flex-1 truncate" dir="auto">{t.name}</span>
                          <span className="shrink-0 text-xs text-muted-foreground">{tr(kind.label, kind.labelAr)}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </section>
            </div>
            <div className="md:sticky md:top-0 md:self-start"><TemplateSheetPreview template={sample} company={company} currency={currency} /></div>
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>{tr('Cancel', 'إلغاء')}</Button>
          <Button type="button" onClick={() => void save()} disabled={!kept?.canEdit || saving || reading !== null}>{saving ? tr('Saving…', 'جارٍ الحفظ…') : tr('Save', 'حفظ')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

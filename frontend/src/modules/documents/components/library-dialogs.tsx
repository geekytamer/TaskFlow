'use client';

/** The library's windows for one file: adding it, renaming or moving it, a contract's details, and what to change in a design. */
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { displayName } from '@/lib/display-name';
import { getCampaigns } from '@/services/crmService';
import { readFileAsDataUrl } from '@/services/financeService';
import {
  moveToSection, setContract, setReview, updateLibraryFile, uploadToLibrary, type Grant, type LibraryContract, type LibraryItem, type LibrarySection,
} from '@/services/libraryService';
import { makeThumb } from '../lib/thumb';
import { GrantList } from './library-access';
import { badPaperDates, changedPaper, NO_PAPER, paperFields, PaperInputs, type PaperForm } from './paper-inputs';

const MAX_BYTES = 20 * 1024 * 1024;

interface ContractForm { party: string; startsOn: string; endsOn: string }
const NO_CONTRACT: ContractForm = { party: '', startsOn: '', endsOn: '' };
const badContractDates = (c: ContractForm): boolean => c.startsOn !== '' && c.endsOn !== '' && c.endsOn < c.startsOn;
const contractFields = (c: ContractForm): LibraryContract => ({ party: c.party.trim() || undefined, startsOn: c.startsOn || undefined, endsOn: c.endsOn || undefined });

function ContractInputs({ value, onChange }: { value: ContractForm; onChange: (c: ContractForm) => void }) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  return (
    <>
      <div className="space-y-1">
        <Label htmlFor="contract-party">{tr('With whom', 'الطرف الآخر')}</Label>
        <Input id="contract-party" value={value.party} maxLength={160} dir="auto" onChange={(e) => onChange({ ...value, party: e.target.value })} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor="contract-starts">{tr('Starts', 'البداية')}</Label>
          <Input id="contract-starts" type="date" value={value.startsOn} onChange={(e) => onChange({ ...value, startsOn: e.target.value })} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="contract-ends">{tr('Ends', 'النهاية')}</Label>
          <Input id="contract-ends" type="date" value={value.endsOn} onChange={(e) => onChange({ ...value, endsOn: e.target.value })} />
        </div>
      </div>
      {badContractDates(value)
        ? <p className="text-xs text-destructive">{tr('The end date is before the start date.', 'تاريخ النهاية قبل تاريخ البداية.')}</p>
        : <p className="text-xs text-muted-foreground">{tr('Reminders go out 60, 30 and 7 days before it ends.', 'يصل تذكير قبل النهاية بـ ٦٠ و٣٠ و٧ أيام.')}</p>}
    </>
  );
}

export function UploadDialog({
  open, onOpenChange, companyId, target, sections, defaultSection, folders, defaultFolder, onUploaded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
  /** On a whole group: which company the file goes to. */
  target?: React.ReactNode;
  /** The sections this person may add to there. */
  sections: LibrarySection[];
  defaultSection?: string;
  folders: string[];
  defaultFolder: string;
  onUploaded: () => void;
}) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const [files, setFiles] = React.useState<File[]>([]);
  const [folder, setFolder] = React.useState(defaultFolder);
  const [picked, setPicked] = React.useState('');
  const [people, setPeople] = React.useState<Grant[]>([]);
  // Another company may not have the section that was chosen.
  const section = sections.find((s) => s.id === (picked || defaultSection))?.id ?? sections.find((s) => s.id === 'work')?.id ?? sections[0]?.id ?? '';
  const isPrivate = section === 'private';
  const [contract, setContractForm] = React.useState<ContractForm>(NO_CONTRACT);
  const isContract = section === 'contracts';
  const badDates = isContract && badContractDates(contract);
  // A design can belong to a campaign: it is then found by the campaign and its client.
  const [campaigns, setCampaigns] = React.useState<Array<{ value: string; label: string }>>([]);
  const [campaign, setCampaign] = React.useState('');
  const isDesign = section === 'design';
  React.useEffect(() => {
    setCampaigns([]);
    setCampaign('');
    if (!open || !isDesign || !companyId) return undefined;
    let gone = false;
    // Without campaigns there is just no list to choose from.
    getCampaigns(companyId).then((rows) => { if (!gone) setCampaigns(rows.map((c) => ({ value: c.id, label: c.name }))); }).catch(() => undefined);
    return () => { gone = true; };
  }, [open, isDesign, companyId]);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (open) { setFiles([]); setFolder(defaultFolder); setPicked(''); setPeople([]); setContractForm(NO_CONTRACT); }
  }, [open, defaultFolder]);

  // Another company has its own sections and people.
  React.useEffect(() => { setPicked(''); setPeople([]); }, [companyId]);

  const tooBig = files.filter((f) => f.size > MAX_BYTES);

  const submit = async () => {
    if (!files.length || tooBig.length || badDates) return;
    setSaving(true);
    try {
      for (const file of files) {
        const sent = {
          fileName: file.name,
          mimeType: file.type || undefined,
          sizeBytes: file.size,
          contentBase64: await readFileAsDataUrl(file),
          folder: folder.trim() || undefined,
          thumbBase64: await makeThumb(file),
        };
        await uploadToLibrary(companyId, {
          ...sent,
          campaignId: (isDesign && campaign) || undefined,
          sectionId: section || undefined,
          people: isPrivate ? people.map((p) => ({ userId: p.value, level: p.level })) : undefined,
          ...(isContract ? contractFields(contract) : {}),
        });
      }
      toast({ title: files.length === 1 ? tr('File uploaded', 'تم رفع الملف') : tr(`${files.length} files uploaded`, `تم رفع ${files.length} ملفات`) });
      onOpenChange(false);
      onUploaded();
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Upload failed', 'فشل الرفع'), description: error?.message });
      onUploaded();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr('Upload to the library', 'رفع ملف للمكتبة')}</DialogTitle>
          <DialogDescription>
            {tr('Company papers, contracts, profiles — anything the team needs to find later. Up to 20 MB per file.', 'أوراق الشركة، العقود، البروفايلات — أي شيء يحتاجه الفريق لاحقاً. حتى ٢٠ ميغا للملف.')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {target}
          <div className="space-y-1">
            <Label htmlFor="library-files">{tr('Files', 'الملفات')}</Label>
            <Input id="library-files" type="file" multiple onChange={(event) => setFiles(Array.from(event.target.files ?? []))} />
            {tooBig.length > 0 && (
              <p className="text-xs text-destructive">
                {tr('Over 20 MB: ', 'أكبر من ٢٠ ميغا: ')}<bdi>{tooBig.map((f) => f.name).join('، ')}</bdi>
              </p>
            )}
          </div>
          {sections.length > 0 && (
            <div className="space-y-1">
              <Label htmlFor="library-section">{tr('Section', 'القسم')}</Label>
              <Select value={section} onValueChange={setPicked}>
                <SelectTrigger id="library-section"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {sections.map((s) => <SelectItem key={s.id} value={s.id}><bdi>{displayName({ name: s.name, nameAr: s.nameAr, nameEn: s.name }, language)}</bdi></SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          {isPrivate && (
            <div className="space-y-2">
              <Label>{tr('Who can open it', 'من يستطيع فتحه')}</Label>
              <GrantList companyId={companyId} grants={people} onChange={setPeople} peopleOnly />
              <p className="text-sm text-muted-foreground">{tr('You and the library owner can open it too. System admins cannot.', 'أنت ومالك المكتبة تستطيعان فتحه أيضاً. مدير النظام لا يستطيع.')}</p>
            </div>
          )}
          {isContract && <ContractInputs value={contract} onChange={setContractForm} />}
          {isDesign && campaigns.length > 0 && (
            <div className="space-y-1">
              <Label>{tr('Campaign (optional)', 'الحملة (اختياري)')}</Label>
              <Combobox options={campaigns} value={campaign} onValueChange={setCampaign} placeholder={tr('Not for a campaign', 'ليس لحملة')} clearLabel={tr('Not for a campaign', 'ليس لحملة')}
                searchPlaceholder={tr('Type a name', 'اكتب الاسم')} emptyText={tr('No match', 'لا نتيجة')} />
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="library-folder">{tr('Folder (optional)', 'المجلد (اختياري)')}</Label>
            <Input id="library-folder" list="library-folders" value={folder} onChange={(event) => setFolder(event.target.value)} placeholder={tr('e.g. Contracts', 'مثلاً: عقود')} dir="auto" maxLength={80} />
            <datalist id="library-folders">{folders.map((f) => <option key={f} value={f} />)}</datalist>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{tr('Cancel', 'إلغاء')}</Button>
          <Button onClick={submit} disabled={saving || !files.length || tooBig.length > 0 || badDates}>
            {saving ? tr('Uploading…', 'جارٍ الرفع…') : tr('Upload', 'رفع')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function MoveDialog({
  item, sections, folders, onClose, onSaved,
}: {
  item: LibraryItem | null;
  /** Where it can go. A file made private by itself stays private wherever it is kept. */
  sections: LibrarySection[];
  folders: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const [name, setName] = React.useState('');
  const [folder, setFolder] = React.useState('');
  const [paper, setPaper] = React.useState<PaperForm>(NO_PAPER);
  const [section, setSection] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  // Only a company's own file can be one of its papers.
  const canBePaper = item?.entityType === 'company';
  const bad = canBePaper && paper.paperType !== '' && badPaperDates(paper);

  React.useEffect(() => {
    if (!item) return;
    setName(item.name);
    setSection(item.sectionId);
    setFolder(item.folder ?? '');
    setPaper({ paperType: item.paperType ?? '', paperNumber: item.paperNumber ?? '', issuedOn: item.issuedOn ?? '', expiresOn: item.expiresOn ?? '' });
  }, [item]);

  const save = async () => {
    if (!item || !name.trim() || bad) return;
    setSaving(true);
    try {
      if (section !== item.sectionId) await moveToSection(item, section);
      if (item.kind === 'attachment') await updateLibraryFile(item.id, {
        // Only what changed here, so a colleague's newer edit of the rest stays.
        ...(name.trim() !== item.name ? { fileName: name.trim() } : {}),
        ...(folder.trim() !== (item.folder ?? '') ? { folder: folder.trim() } : {}),
        ...(canBePaper ? changedPaper(item, paperFields(paper)) : {}),
      });
      onClose();
      onSaved();
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not save', 'تعذّر الحفظ'), description: error?.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(item)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr('Rename or move', 'إعادة التسمية أو النقل')}</DialogTitle>
          <DialogDescription>{tr('Leave the folder empty to take the file out of its folder.', 'اترك المجلد فارغاً لإخراج الملف من مجلده.')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {sections.length > 0 && item?.sectionId !== 'private' && (
            <div className="space-y-1">
              <Label htmlFor="library-move-section">{tr('Section', 'القسم')}</Label>
              <Select value={section} onValueChange={setSection}>
                <SelectTrigger id="library-move-section"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {sections.map((s) => <SelectItem key={s.id} value={s.id}><bdi>{displayName({ name: s.name, nameAr: s.nameAr, nameEn: s.name }, language)}</bdi></SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          {item?.kind === 'attachment' && <>
          <div className="space-y-1">
            <Label htmlFor="library-name">{tr('File name', 'اسم الملف')}</Label>
            <Input id="library-name" value={name} onChange={(event) => setName(event.target.value)} dir="auto" maxLength={200} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="library-move-folder">{tr('Folder', 'المجلد')}</Label>
            <Input id="library-move-folder" list="library-move-folders" value={folder} onChange={(event) => setFolder(event.target.value)} dir="auto" maxLength={80} />
            <datalist id="library-move-folders">{folders.map((f) => <option key={f} value={f} />)}</datalist>
          </div>
          {canBePaper && <PaperInputs value={paper} onChange={setPaper} withType />}
          </>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{tr('Cancel', 'إلغاء')}</Button>
          <Button onClick={save} disabled={saving || !name.trim() || bad}>{saving ? tr('Saving…', 'جارٍ الحفظ…') : tr('Save', 'حفظ')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ContractDialog({ item, onClose, onSaved }: { item: LibraryItem | null; onClose: () => void; onSaved: () => void }) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const [form, setForm] = React.useState<ContractForm>(NO_CONTRACT);
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => {
    if (item) setForm({ party: item.contract?.party ?? '', startsOn: item.contract?.startsOn ?? '', endsOn: item.contract?.endsOn ?? '' });
  }, [item]);
  const save = async () => {
    if (!item || badContractDates(form)) return;
    setSaving(true);
    try {
      await setContract(item, contractFields(form));
      onClose();
      onSaved();
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not save', 'تعذّر الحفظ'), description: error?.message });
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open={Boolean(item)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr('Contract details', 'تفاصيل العقد')}</DialogTitle>
          <DialogDescription><bdi>{item?.name}</bdi></DialogDescription>
        </DialogHeader>
        <div className="space-y-3"><ContractInputs value={form} onChange={setForm} /></div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{tr('Cancel', 'إلغاء')}</Button>
          <Button onClick={save} disabled={saving || badContractDates(form)}>{saving ? tr('Saving…', 'جارٍ الحفظ…') : tr('Save', 'حفظ')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Sending a design back, with what to change. */
export function ChangesDialog({ item, onClose, onSaved }: { item: LibraryItem | null; onClose: () => void; onSaved: () => void }) {
  const { language } = useI18n();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const { toast } = useToast();
  const [note, setNote] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => { if (item) setNote(''); }, [item]);
  const save = async () => {
    if (!item || !note.trim()) return;
    setSaving(true);
    try {
      await setReview(item, 'changes', note.trim());
      onClose();
      onSaved();
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not save', 'تعذّر الحفظ'), description: error?.message });
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open={Boolean(item)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr('What should change?', 'ما المطلوب تعديله؟')}</DialogTitle>
          <DialogDescription>{tr('Whoever sent the design gets your note.', 'تصل ملاحظتك لمن أرسل التصميم.')}</DialogDescription>
        </DialogHeader>
        <Textarea autoFocus dir="auto" rows={4} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} aria-label={tr('What should change?', 'ما المطلوب تعديله؟')} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{tr('Cancel', 'إلغاء')}</Button>
          <Button onClick={save} disabled={saving || !note.trim()}>{saving ? tr('Sending…', 'جارٍ الإرسال…') : tr('Send', 'إرسال')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

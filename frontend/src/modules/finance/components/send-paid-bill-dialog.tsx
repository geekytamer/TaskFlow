'use client';

import * as React from 'react';
import { Download, Loader2, MessageCircle, Paperclip, Share2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { whatsappDigits } from '@/modules/contacts/lib/contact-finance';
import type { RecordAttachment, VendorBill } from '@/modules/finance/types';
import {
  createRecordAttachment,
  fetchAttachmentBlob,
  fetchVendorBillPdf,
  getRecordAttachments,
  getVendorBillPayee,
  readFileAsDataUrl,
} from '@/services/financeService';
import { paidBillMessage, receiptFileName, sendableReceipts } from '../lib/paid-bill';

const MAX_RECEIPT_BYTES = 20 * 1024 * 1024;

const canShareFiles = (files: File[]) =>
  typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && navigator.canShare({ files });

function saveFile(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * After paying a person: the bill and the payment receipt, ready for the user
 * to send from their own WhatsApp. The system itself sends nothing.
 * Preparing and sharing are two clicks: browsers allow sharing only right after one.
 */
export function SendPaidBillDialog({
  bill, amountText, canAttach, onClose,
}: {
  bill: VendorBill;
  /** What was paid, as shown to the payee. */
  amountText: string;
  canAttach: boolean;
  onClose: () => void;
}) {
  const { language } = useI18n();
  const { toast } = useToast();
  const tr = (en: string, ar: string) => (language === 'ar' ? ar : en);
  const [loading, setLoading] = React.useState(true);
  const [name, setName] = React.useState(bill.vendorName);
  const [phone, setPhone] = React.useState('');
  const [receipts, setReceipts] = React.useState<RecordAttachment[]>([]);
  const [receiptsFailed, setReceiptsFailed] = React.useState(false);
  const [chosen, setChosen] = React.useState<string[]>([]);
  /** The user's own words; until they type, the message follows the chosen files. */
  const [typed, setTyped] = React.useState<string | null>(null);
  const [adding, setAdding] = React.useState(false);
  const [preparing, setPreparing] = React.useState(false);
  const [files, setFiles] = React.useState<File[] | null>(null);
  const fileInput = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    let live = true;
    Promise.allSettled([getVendorBillPayee(bill.id), getRecordAttachments(bill.companyId, 'vendor_bill', bill.id)]).then(([payee, attachments]) => {
      if (!live) return;
      if (payee.status === 'fulfilled' && payee.value.contact) {
        setName(payee.value.contact.name);
        setPhone(payee.value.contact.phone ?? '');
      }
      if (attachments.status === 'fulfilled') {
        const rows = sendableReceipts(attachments.value);
        setReceipts(rows);
        setChosen(rows.map((r) => r.id));
      } else {
        setReceiptsFailed(true);
      }
      setLoading(false);
    });
    return () => { live = false; };
  }, [bill.id, bill.companyId]);

  const message = typed ?? paidBillMessage({ language, name, number: bill.billNumber, amount: amountText, receipts: chosen.length });
  const digits = whatsappDigits(phone);

  const toggle = (id: string, on: boolean) => {
    setChosen((prev) => (on ? [...prev, id] : prev.filter((x) => x !== id)));
    setFiles(null);
  };

  const addReceipt = async (file: File) => {
    if (!/^(image\/|application\/pdf$)/i.test(file.type) || file.size > MAX_RECEIPT_BYTES) {
      toast({ variant: 'destructive', title: tr('Choose a picture or a PDF up to 20 MB', 'اختر صورة أو ملف PDF حتى 20 ميغابايت') });
      return;
    }
    setAdding(true);
    try {
      const saved = await createRecordAttachment(bill.companyId, 'vendor_bill', bill.id, {
        fileName: file.name, mimeType: file.type, sizeBytes: file.size, contentBase64: await readFileAsDataUrl(file),
      });
      setReceipts((prev) => [saved, ...prev]);
      setChosen((prev) => [...prev, saved.id]);
      setFiles(null);
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not add the receipt', 'تعذّرت إضافة الإيصال'), description: error?.message });
    } finally {
      setAdding(false);
    }
  };

  const prepare = async () => {
    setPreparing(true);
    try {
      const pdf = fetchVendorBillPdf(bill.id, language, { forPayee: true });
      const papers = receipts.filter((r) => chosen.includes(r.id)).map(async (r) => {
        const type = r.mimeType || 'application/octet-stream';
        return new File([await fetchAttachmentBlob(r.id, true)], receiptFileName(r.fileName, type), { type });
      });
      const [bytes, ...rest] = await Promise.all([pdf, ...papers]);
      setFiles([new File([bytes], `Bill-${bill.billNumber.replace(/[^a-zA-Z0-9._-]+/g, '-')}.pdf`, { type: 'application/pdf' }), ...(rest as File[])]);
    } catch (error: any) {
      toast({ variant: 'destructive', title: tr('Could not prepare the files', 'تعذّر تجهيز الملفات'), description: error?.message });
    } finally {
      setPreparing(false);
    }
  };

  const share = async () => {
    if (!files) return;
    try {
      await navigator.share({ files, text: message });
      onClose();
    } catch (error: any) {
      // Closing the share sheet is not an error.
      if (error?.name !== 'AbortError') {
        toast({ variant: 'destructive', title: tr('Could not open sharing', 'تعذّر فتح المشاركة'), description: tr('Download the files and attach them yourself.', 'نزّل الملفات وأرفقها بنفسك.') });
      }
    }
  };

  const shareable = files ? canShareFiles(files) : false;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tr(`Send bill ${bill.billNumber}`, `إرسال الفاتورة ${bill.billNumber}`)}</DialogTitle>
          <DialogDescription>
            {tr(`You send it to ${name} yourself, from WhatsApp Business.`, `ترسلها أنت إلى ${name} من واتساب بزنس.`)}
          </DialogDescription>
        </DialogHeader>
        {loading ? <Skeleton className="h-40 w-full" /> : (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>{tr('Payment receipt', 'إيصال الدفع')}</Label>
              {receipts.map((r) => (
                <label key={r.id} className="flex cursor-pointer items-center gap-2 rounded-md border p-2 text-sm">
                  <Checkbox checked={chosen.includes(r.id)} disabled={preparing} onCheckedChange={(v) => toggle(r.id, v === true)} />
                  <span className="min-w-0 flex-1 truncate" dir="auto">{r.fileName}</span>
                </label>
              ))}
              {receipts.length === 0 && (
                <p className="rounded-md border border-dashed p-2 text-sm text-muted-foreground">
                  {receiptsFailed
                    ? tr('The files on this bill could not be loaded. Only the bill will go.', 'تعذّر تحميل ملفات هذه الفاتورة. ستُرسل الفاتورة وحدها.')
                    : tr('No receipt on this bill. Only the bill will go.', 'لا يوجد إيصال على هذه الفاتورة. ستُرسل الفاتورة وحدها.')}
                </p>
              )}
              {canAttach && (
                <>
                  <input
                    ref={fileInput} type="file" accept="image/*,application/pdf" className="hidden"
                    onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void addReceipt(f); }}
                  />
                  <Button type="button" variant="outline" size="sm" disabled={adding || preparing} onClick={() => fileInput.current?.click()}>
                    {adding ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Paperclip className="me-2 h-4 w-4" />}
                    {tr('Add receipt', 'إضافة إيصال')}
                  </Button>
                </>
              )}
            </div>
            <div className="space-y-1">
              <Label htmlFor="paid-bill-message">{tr('Message', 'الرسالة')}</Label>
              <Textarea id="paid-bill-message" rows={3} dir="auto" value={message} onChange={(e) => setTyped(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="paid-bill-phone">{tr('WhatsApp number', 'رقم واتساب')}</Label>
              <Input id="paid-bill-phone" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+968 9xxx xxxx" />
            </div>
            {files && (
              <p className="rounded-md border bg-muted/30 p-2 text-sm" role="status">
                {shareable
                  ? tr('Ready. Press Share, then choose WhatsApp Business.', 'جاهزة. اضغط «مشاركة» ثم اختر واتساب بزنس.')
                  : tr('Ready. Download the files, open the chat, then attach them.', 'جاهزة. نزّل الملفات، ثم افتح المحادثة وأرفقها.')}
              </p>
            )}
          </div>
        )}
        <DialogFooter className="flex-wrap gap-2 sm:space-x-0">
          {!files ? (
            <Button onClick={prepare} disabled={loading || preparing || adding}>
              {preparing && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {preparing ? tr('Preparing…', 'جارٍ التجهيز…') : tr('Prepare files', 'تجهيز الملفات')}
            </Button>
          ) : (
            <>
              {digits && (
                <Button variant="outline" asChild>
                  <a href={`https://wa.me/${digits}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">
                    <MessageCircle className="me-2 h-4 w-4" />{tr('Open chat', 'فتح المحادثة')}
                  </a>
                </Button>
              )}
              <Button variant={shareable ? 'outline' : 'default'} onClick={() => files.forEach(saveFile)}>
                <Download className="me-2 h-4 w-4" />{tr('Download files', 'تنزيل الملفات')}
              </Button>
              {shareable && (
                <Button onClick={share}><Share2 className="me-2 h-4 w-4" />{tr('Share', 'مشاركة')}</Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

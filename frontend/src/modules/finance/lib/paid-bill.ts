import type { RecordAttachment } from '@/modules/finance/types';

/** Sending a paid person their bill: the message, and the files that go with it. Pure, no React. */

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'application/pdf': 'pdf',
};

/** The files on a bill that can go to the payee: stored pictures and PDFs (a pasted link has no file). */
export function sendableReceipts(attachments: RecordAttachment[]): RecordAttachment[] {
  return attachments.filter((a) => a.hasContent && /^(image\/|application\/pdf$)/i.test(a.mimeType ?? ''));
}

/** A receipt saved under a plain name ("إيصال حور") still opens on a phone: it gets its type's ending. */
export function receiptFileName(name: string, mimeType: string): string {
  const base = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').trim() || 'receipt';
  const ext = EXTENSIONS[mimeType.toLowerCase()];
  return !ext || /\.(jpe?g|png|webp|heic|pdf)$/i.test(base) ? base : `${base}.${ext}`;
}

export function paidBillMessage(
  { language, name, number, amount, receipts }: { language: string; name: string; number: string; amount: string; receipts: number },
): string {
  return language === 'ar'
    ? `مرحباً ${name}، تم دفع ${amount}. مرفق الفاتورة رقم ${number}${receipts ? ' مع إيصال الدفع' : ''}.`
    : `Hello ${name}, we have paid you ${amount}. Attached is bill ${number}${receipts ? ' with the payment receipt' : ''}.`;
}

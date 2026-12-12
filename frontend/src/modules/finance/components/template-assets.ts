import type { InvoiceTemplateInput } from '@/services/financeService';

export type TemplateAsset = 'logoUrl' | 'headerImageUrl' | 'footerImageUrl' | 'letterheadPdfUrl' | 'stampUrl' | 'signatureUrl';

const MAX_UPLOAD_SIZE_BYTES = 8 * 1024 * 1024;
/** A picture placed in the design itself is stored with it, so it is kept small (validation caps it at 2,000,000 characters). */
const MAX_PICTURE_CHARS = 1_900_000;
/** A company's four papers are saved in one request of at most 12 MB. */
const MAX_ASSET_CHARS = 2_600_000;

type Tr = (en: string, ar: string) => string;

const readFileAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read selected file.'));
    reader.readAsDataURL(file);
  });

async function read(file: File, tr: Tr): Promise<string> {
  if (file.size > MAX_UPLOAD_SIZE_BYTES) throw new Error(tr('Please upload a file smaller than 8 MB.', 'يرجى رفع ملف أصغر من 8 ميجابايت.'));
  return readFileAsDataUrl(file);
}

/**
 * What a chosen file changes on the template. The letterhead backs the page and
 * only its picture is ever drawn, so a PDF is turned into one (downscaled JPEG)
 * and the raw upload is not kept: two copies once pushed the save past the limit.
 */
export async function readTemplateAsset(field: TemplateAsset, file: File, tr: Tr): Promise<Partial<InvoiceTemplateInput>> {
  const dataUrl = await read(file, tr);
  if (field !== 'letterheadPdfUrl') {
    if (!dataUrl.startsWith('data:image/')) throw new Error(tr('Choose a picture.', 'اختر ملف صورة.'));
    if (dataUrl.length <= MAX_ASSET_CHARS) return { [field]: dataUrl };
    // A photo of a stamp straight from a phone: kept small enough to be saved with the others.
    const { shrinkPicture, rasterizeImageToBackground: flatten } = await import('@/lib/pdf-raster');
    const small = await shrinkPicture(dataUrl);
    return { [field]: small.length <= MAX_ASSET_CHARS ? small : await flatten(dataUrl, 900) };
  }
  const { rasterizePdfFirstPage, rasterizeImageToBackground } = await import('@/lib/pdf-raster');
  const image = dataUrl.startsWith('data:image/') ? await rasterizeImageToBackground(dataUrl) : await rasterizePdfFirstPage(dataUrl);
  return { letterheadImageUrl: image, letterheadPdfUrl: '' };
}

/** A picture put on the sheet. */
export async function readSheetPicture(file: File, tr: Tr): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error(tr('Choose a picture.', 'اختر ملف صورة.'));
  const dataUrl = await read(file, tr);
  if (dataUrl.length <= MAX_PICTURE_CHARS) return dataUrl;
  const { rasterizeImageToBackground } = await import('@/lib/pdf-raster');
  const small = await rasterizeImageToBackground(dataUrl);
  if (small.length > MAX_PICTURE_CHARS) throw new Error(tr('This picture is too large.', 'الصورة كبيرة جدًا.'));
  return small;
}

/** The empty part of a letterhead, in mm; nothing when it cannot be read. */
export async function letterheadRoom(image: string): Promise<{ top: number; bottom: number } | undefined> {
  try {
    const { measureLetterhead } = await import('@/lib/pdf-raster');
    return await measureLetterhead(image);
  } catch {
    return undefined;
  }
}

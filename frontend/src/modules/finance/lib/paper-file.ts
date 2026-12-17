/** Same as the reading route: 10 MB of file. */
const MAX_BYTES = 10 * 1024 * 1024;
/** The most the model looks at; more only costs upload time. */
const MAX_SIDE = 2576;

export class PaperFileError extends Error {
  constructor(public code: 'type' | 'size' | 'photo') { super(code); }
}

/** Upright, at most 2,576 px on the long side and JPEG; a PDF stays as it is. */
export async function preparePaper(file: File): Promise<File> {
  const pdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (pdf) {
    if (file.size > MAX_BYTES) throw new PaperFileError('size');
    return file.type ? file : new File([file], file.name, { type: 'application/pdf' });
  }
  if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) throw new PaperFileError('type');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    // An iPhone HEIC photo outside Safari, or a broken file.
    throw new PaperFileError('photo');
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const g = canvas.getContext('2d');
  if (!g) throw new PaperFileError('photo');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
  if (!blob) throw new PaperFileError('photo');
  return new File([blob], `${file.name.replace(/\.[^.]+$/, '') || 'paper'}.jpg`, { type: 'image/jpeg' });
}

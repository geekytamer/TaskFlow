/** The longest side of the small picture kept for the gallery. */
const SIDE = 480;
/** 80 KB of picture, as base64. */
const MAX_LENGTH = 105_000;
const PICTURE = /^image\/(jpeg|png|webp|gif|avif|bmp)$/;

export const isPicture = (mimeType: string | undefined): boolean => PICTURE.test(mimeType ?? '');

/** The size to draw at: never larger than the picture itself. */
export function thumbSize(width: number, height: number): [number, number] {
  const scale = Math.min(1, SIDE / Math.max(width, height));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}

/** A small copy of a picture, as a data URL. Undefined when the file isn't one the browser can draw: it is uploaded without. */
export async function makeThumb(file: Blob): Promise<string | undefined> {
  if (!isPicture(file.type)) return undefined;
  try {
    const picture = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = thumbSize(picture.width, picture.height);
    const draw = canvas.getContext('2d')!;
    // JPEG has no transparency: a logo drawn on nothing would turn black.
    draw.fillStyle = '#fff';
    draw.fillRect(0, 0, canvas.width, canvas.height);
    draw.drawImage(picture, 0, 0, canvas.width, canvas.height);
    picture.close();
    // A busy photo can still be over what the server keeps.
    return [0.75, 0.5, 0.3].map((q) => canvas.toDataURL('image/jpeg', q)).find((url) => url.length < MAX_LENGTH);
  } catch {
    return undefined;
  }
}

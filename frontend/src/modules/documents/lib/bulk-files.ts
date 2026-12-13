/**
 * Sending a whole folder to the library (spec 2026-12-13): which files go, and
 * the library folder each lands in, kept from the folders inside the one picked.
 */

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** The server keeps folder names to 80 characters. */
const MAX_FOLDER = 80;

/** What computers leave in folders and nobody means to send. */
const JUNK = /^(\.|~\$)|^(thumbs\.db|desktop\.ini|\.ds_store)$/i;

export interface PickedFile { file: File; path: string }
export interface PlannedFile { file: File; name: string; folder?: string; tooBig: boolean }

/** The folder a file lands in: its path inside the picked folder, without the picked folder itself. */
export function libraryFolderOf(path: string): string | undefined {
  const parts = path.split('/').map((p) => p.trim()).filter(Boolean);
  // "Picked/Sub/More/file.pdf" → "Sub / More"; a file right inside the picked folder has none.
  const inner = parts.slice(1, -1);
  if (!inner.length) return undefined;
  const joined = inner.join(' / ').replace(/\s+/g, ' ');
  return joined.length > MAX_FOLDER ? `…${joined.slice(-(MAX_FOLDER - 1))}` : joined;
}

const isJunk = (path: string): boolean => path.split('/').some((part) => JUNK.test(part) || part === '__MACOSX');

/** The files to send, in folder order; junk left out, files over the limit marked. */
export function planUpload(picked: PickedFile[]): PlannedFile[] {
  return picked
    .filter((p) => p.file.size > 0 && !isJunk(p.path))
    .map((p) => ({ file: p.file, name: p.file.name, folder: libraryFolderOf(p.path), tooBig: p.file.size > MAX_FILE_BYTES }))
    .sort((a, b) => (a.folder ?? '').localeCompare(b.folder ?? '') || a.name.localeCompare(b.name));
}

/** A file from a folder picker: its path is webkitRelativePath ("Picked/Sub/file.pdf"). */
export const fromInput = (files: FileList | File[]): PickedFile[] =>
  Array.from(files).map((file) => ({ file, path: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name }));

interface Entry { isFile: boolean; isDirectory: boolean; name: string; fullPath: string }
interface FileEntry extends Entry { file: (ok: (f: File) => void, fail: (e: unknown) => void) => void }
interface DirEntry extends Entry { createReader: () => { readEntries: (ok: (e: Entry[]) => void, fail: (e: unknown) => void) => void } }

/** Everything dropped: files, and folders read all the way down. */
export async function fromDrop(items: DataTransferItemList): Promise<PickedFile[]> {
  const roots: Entry[] = [];
  for (const item of Array.from(items)) {
    const entry = item.webkitGetAsEntry?.() as unknown as Entry | null | undefined;
    if (entry) roots.push(entry);
  }
  const out: PickedFile[] = [];
  const walk = async (entry: Entry): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File>((ok, fail) => (entry as FileEntry).file(ok, fail));
      // A file dropped on its own has no picked folder around it.
      out.push({ file, path: entry.fullPath.replace(/^\//, '').includes('/') ? entry.fullPath.replace(/^\//, '') : `_/${file.name}` });
      return;
    }
    const reader = (entry as DirEntry).createReader();
    // readEntries gives a batch at a time (100 in Chrome) until it gives none.
    for (;;) {
      const batch = await new Promise<Entry[]>((ok, fail) => reader.readEntries(ok, fail));
      if (!batch.length) break;
      for (const child of batch) await walk(child);
    }
  };
  for (const root of roots) await walk(root);
  return out;
}

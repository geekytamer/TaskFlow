/**
 * A small reader for old Excel files (.xls: BIFF8 inside an OLE compound
 * file), the format fingerprint devices export. Only cell text and numbers
 * are read: no formatting, formulas give their cached value only when it is
 * a number. Enough for a device report; no dependency needed.
 */

export interface XlsSheet {
  name: string;
  /** rows[r][c]: text or number, undefined for an empty cell. */
  rows: Array<Array<string | number | undefined>>;
}

export class XlsError extends Error {}

const FREE = 0xffffffff;
const END = 0xfffffffe;

/** The bytes of one named stream of an OLE compound file. */
function readCompoundStream(buf: Buffer, wanted: string[]): Buffer {
  if (buf.length < 512 || buf.readUInt32LE(0) !== 0xe011cfd0 || buf.readUInt32LE(4) !== 0xe11ab1a1) {
    throw new XlsError('This is not an Excel 97-2003 (.xls) file.');
  }
  const sectorSize = 1 << buf.readUInt16LE(30);
  const miniSize = 1 << buf.readUInt16LE(32);
  const fatSectors = buf.readUInt32LE(44);
  const dirStart = buf.readUInt32LE(48);
  const miniCutoff = buf.readUInt32LE(56);
  const miniFatStart = buf.readUInt32LE(60);
  let difatStart = buf.readUInt32LE(68);
  const sectorAt = (n: number) => 512 + n * sectorSize;
  const sector = (n: number) => {
    const at = sectorAt(n);
    if (at >= buf.length) throw new XlsError('The file is cut short.');
    return buf.subarray(at, Math.min(at + sectorSize, buf.length));
  };

  // Where the FAT lives: 109 entries in the header, then DIFAT sectors.
  const fatList: number[] = [];
  for (let i = 0; i < 109 && fatList.length < fatSectors; i++) fatList.push(buf.readUInt32LE(76 + i * 4));
  let guard = 0;
  while (fatList.length < fatSectors && difatStart !== END && difatStart !== FREE) {
    const s = sector(difatStart);
    for (let i = 0; i < sectorSize / 4 - 1 && fatList.length < fatSectors; i++) fatList.push(s.readUInt32LE(i * 4));
    difatStart = s.readUInt32LE(sectorSize - 4);
    if (++guard > 10_000) throw new XlsError('The file is damaged.');
  }
  const fat: number[] = [];
  for (const n of fatList) {
    const s = sector(n);
    for (let i = 0; i + 4 <= s.length; i += 4) fat.push(s.readUInt32LE(i));
  }
  const chain = (start: number, table: number[]) => {
    const out: number[] = [];
    for (let n = start; n !== END && n !== FREE; n = table[n]) {
      if (n >= table.length || out.length > table.length) throw new XlsError('The file is damaged.');
      out.push(n);
    }
    return out;
  };
  const readChain = (start: number) => Buffer.concat(chain(start, fat).map(sector));

  const dir = readChain(dirStart);
  const entries: Array<{ name: string; type: number; start: number; size: number }> = [];
  for (let at = 0; at + 128 <= dir.length; at += 128) {
    const nameLen = dir.readUInt16LE(at + 64);
    const name = dir.subarray(at, at + Math.max(0, nameLen - 2)).toString('utf16le');
    entries.push({ name, type: dir[at + 66], start: dir.readUInt32LE(at + 116), size: dir.readUInt32LE(at + 120) });
  }
  const entry = entries.find((e) => e.type === 2 && wanted.includes(e.name));
  if (!entry) throw new XlsError('No workbook found in this file.');
  if (entry.size >= miniCutoff) return readChain(entry.start).subarray(0, entry.size);

  // A small stream sits in the mini stream, held by the root entry.
  const root = entries.find((e) => e.type === 5);
  if (!root) throw new XlsError('The file is damaged.');
  const miniStream = readChain(root.start);
  const miniFat: number[] = [];
  if (miniFatStart !== END) {
    const m = readChain(miniFatStart);
    for (let i = 0; i + 4 <= m.length; i += 4) miniFat.push(m.readUInt32LE(i));
  }
  return Buffer.concat(chain(entry.start, miniFat).map((n) => miniStream.subarray(n * miniSize, (n + 1) * miniSize))).subarray(0, entry.size);
}

/** An RK number: a packed integer or the top of a double, maybe divided by 100. */
function rk(value: number): number {
  const div100 = value & 1;
  let n: number;
  if (value & 2) n = value >> 2;
  else {
    const b = Buffer.alloc(8);
    b.writeUInt32LE(value & 0xfffffffc, 4);
    n = b.readDoubleLE(0);
  }
  return div100 ? n / 100 : n;
}

/**
 * Reads the records of a BIFF8 stream, joining CONTINUE records onto the one
 * before them, and remembering where each piece started (strings crossing a
 * boundary restart with a fresh option byte).
 */
interface BiffRecord { type: number; data: Buffer; breaks: number[] }
function records(stream: Buffer): BiffRecord[] {
  const out: BiffRecord[] = [];
  for (let at = 0; at + 4 <= stream.length;) {
    const type = stream.readUInt16LE(at);
    const len = stream.readUInt16LE(at + 2);
    const data = stream.subarray(at + 4, at + 4 + len);
    at += 4 + len;
    const last = out[out.length - 1];
    if (type === 0x003c && last) {
      last.breaks.push(last.data.length);
      last.data = Buffer.concat([last.data, data]);
    } else out.push({ type, data, breaks: [] });
  }
  return out;
}

/** A BIFF8 unicode string read from a record, across CONTINUE breaks. */
class Cursor {
  constructor(private rec: BiffRecord, public at = 0) {}
  u8() { return this.rec.data[this.at++]; }
  u16() { const v = this.rec.data.readUInt16LE(this.at); this.at += 2; return v; }
  u32() { const v = this.rec.data.readUInt32LE(this.at); this.at += 4; return v; }
  /** Characters of a string whose header was read, flags (bit 0 = 16-bit) known. */
  chars(count: number, flags: number): string {
    let wide = (flags & 1) === 1;
    let s = '';
    let left = count;
    while (left > 0) {
      const nextBreak = this.rec.breaks.find((b) => b > this.at) ?? this.rec.data.length;
      const room = Math.floor((nextBreak - this.at) / (wide ? 2 : 1));
      const take = Math.min(left, room);
      const bytes = this.rec.data.subarray(this.at, this.at + take * (wide ? 2 : 1));
      s += wide ? bytes.toString('utf16le') : bytes.toString('latin1');
      this.at += bytes.length;
      left -= take;
      if (left > 0) {
        if (this.at >= this.rec.data.length) break;
        // A new piece starts with its own option byte.
        wide = (this.u8() & 1) === 1;
      }
    }
    return s;
  }
  /** A full unicode string: length size 1 or 2 bytes. */
  string(lengthBytes: 1 | 2): string {
    const count = lengthBytes === 2 ? this.u16() : this.u8();
    const flags = this.u8();
    const runs = flags & 8 ? this.u16() : 0;
    const ext = flags & 4 ? this.u32() : 0;
    const s = this.chars(count, flags);
    this.at += runs * 4 + ext;
    return s;
  }
}

/** Every sheet of an .xls workbook, cell text and numbers only. */
export function readXls(file: Buffer): XlsSheet[] {
  const stream = readCompoundStream(file, ['Workbook', 'Book']);
  const recs = records(stream);
  if (!recs.length || recs[0].type !== 0x0809 || recs[0].data.readUInt16LE(0) !== 0x0600) {
    throw new XlsError('Only Excel 97-2003 files are read; save it as .xls (97-2003) or export it again from the device.');
  }
  if (recs.some((r) => r.type === 0x002f)) throw new XlsError('The file is password protected.');

  // Workbook globals: shared strings and where each sheet starts.
  const sst: string[] = [];
  const bounds: Array<{ name: string; offset: number }> = [];
  for (const r of recs) {
    if (r.type === 0x00fc) {
      const c = new Cursor(r, 8);
      const unique = r.data.readUInt32LE(4);
      for (let i = 0; i < unique && c.at < r.data.length; i++) sst.push(c.string(2));
    } else if (r.type === 0x0085) {
      const c = new Cursor(r, 6);
      bounds.push({ name: c.string(1), offset: r.data.readUInt32LE(0) });
    }
    if (r.type === 0x000a) break; // end of the globals
  }

  // Sheets in stream order: walk the records again, by byte offset.
  const sheets: XlsSheet[] = [];
  let current: XlsSheet | null = null;
  const put = (row: number, col: number, v: string | number) => {
    if (!current || row > 65535 || col > 255) return;
    (current.rows[row] ??= [])[col] = v;
  };
  for (let i = 0; i + 4 <= stream.length;) {
    const type = stream.readUInt16LE(i);
    const len = stream.readUInt16LE(i + 2);
    const data = stream.subarray(i + 4, i + 4 + len);
    const bound = bounds.find((b) => b.offset === i);
    if (type === 0x0809 && bound) {
      current = { name: bound.name, rows: [] };
      sheets.push(current);
    } else if (current) {
      if (type === 0x00fd && len >= 10) put(data.readUInt16LE(0), data.readUInt16LE(2), sst[data.readUInt32LE(6)] ?? '');
      else if (type === 0x0203 && len >= 14) put(data.readUInt16LE(0), data.readUInt16LE(2), data.readDoubleLE(6));
      else if (type === 0x027e && len >= 10) put(data.readUInt16LE(0), data.readUInt16LE(2), rk(data.readInt32LE(6)));
      else if (type === 0x00bd && len >= 6) {
        const row = data.readUInt16LE(0);
        const first = data.readUInt16LE(2);
        const count = (len - 6) / 6;
        for (let k = 0; k < count; k++) put(row, first + k, rk(data.readInt32LE(4 + k * 6 + 2)));
      } else if (type === 0x0204 && len >= 8) {
        const c = new Cursor({ type, data, breaks: [] }, 6);
        put(data.readUInt16LE(0), data.readUInt16LE(2), c.string(2));
      } else if (type === 0x0006 && len >= 14 && data.readUInt16LE(12) !== 0xffff) {
        put(data.readUInt16LE(0), data.readUInt16LE(2), data.readDoubleLE(6));
      } else if (type === 0x000a) current = null;
    }
    i += 4 + len;
  }
  return sheets;
}

/** A cell as trimmed text. */
export const cellText = (v: string | number | undefined): string => (v === undefined ? '' : String(v).trim());

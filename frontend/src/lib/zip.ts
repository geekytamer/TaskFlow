const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

const record = (parts: Array<[value: number, bytes: 2 | 4]>) => {
  const out = new Uint8Array(parts.reduce((n, [, b]) => n + b, 0));
  const view = new DataView(out.buffer);
  let at = 0;
  for (const [v, b] of parts) { if (b === 2) view.setUint16(at, v, true); else view.setUint32(at, v, true); at += b; }
  return out;
};

/** A ZIP of files as they are, with UTF-8 names. A repeated name gets a number (letter case aside: Windows and macOS see one file). */
export function makeZip(files: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const used = new Set<string>();
  const unique = (raw: string) => {
    const name = raw.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');
    const dot = name.lastIndexOf('.');
    const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    let out = name;
    for (let n = 2; used.has(out.toLowerCase()); n += 1) out = `${base} (${n})${ext}`;
    used.add(out.toLowerCase());
    return new TextEncoder().encode(out);
  };
  const body: Uint8Array[] = [];
  const index: Uint8Array[] = [];
  let offset = 0;
  for (const { name, data } of files) {
    const n = unique(name);
    const crc = crc32(data);
    // version 20, flag 0x0800 (UTF-8), method 0 (stored), date 1980-01-01.
    const common: Array<[number, 2 | 4]> = [[20, 2], [0x0800, 2], [0, 2], [0, 2], [0x21, 2], [crc, 4], [data.length, 4], [data.length, 4], [n.length, 2], [0, 2]];
    body.push(record([[0x04034b50, 4], ...common]), n, data);
    index.push(record([[0x02014b50, 4], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]]), n);
    offset += 30 + n.length + data.length;
  }
  const indexSize = index.reduce((s, b) => s + b.length, 0);
  const end = record([[0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [indexSize, 4], [offset, 4], [0, 2]]);
  const all = [...body, ...index, end];
  const out = new Uint8Array(all.reduce((s, b) => s + b.length, 0));
  let at = 0;
  for (const b of all) { out.set(b, at); at += b.length; }
  return out;
}

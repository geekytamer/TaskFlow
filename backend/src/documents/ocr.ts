import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * Reading text out of images and scanned PDFs, on this server: tesseract
 * (Arabic + English) and poppler's pdftoppm. Nothing leaves the machine. When
 * the programs are not installed, `available()` says no and callers keep
 * reporting images as unreadable, as before.
 */

export const OCR_LANGS = 'ara+eng';
/** Pages of one scanned PDF that are read; the rest are left (a long scan is rarely all text worth searching). */
export const MAX_SCAN_PAGES = 15;
const PAGE_TIMEOUT_MS = 90_000;
const RENDER_TIMEOUT_MS = 120_000;

export type Run = (cmd: string, args: string[], opts?: { input?: Buffer; timeoutMs?: number }) => Promise<Buffer>;

/** Runs a program; one processing thread, so a scan never takes both of the server's cores. */
export const runProgram: Run = (cmd, args, opts = {}) => new Promise((resolve, reject) => {
  const child = execFile(cmd, args, {
    encoding: 'buffer',
    maxBuffer: 32 * 1024 * 1024,
    timeout: opts.timeoutMs ?? PAGE_TIMEOUT_MS,
    env: { ...process.env, OMP_THREAD_LIMIT: '1' },
  }, (error, stdout, stderr) => {
    if (error) reject(new Error(`${cmd}: ${String(stderr || error.message).slice(0, 200)}`));
    else resolve(stdout as Buffer);
  });
  if (opts.input) child.stdin?.end(opts.input);
});

export interface Ocr {
  available(): Promise<boolean>;
  image(content: Buffer): Promise<string>;
  pdf(content: Buffer): Promise<string>;
}

export function makeOcr(run: Run = runProgram): Ocr {
  let ready: Promise<boolean> | undefined;
  const available = () => (ready ??= Promise.all([
    run('tesseract', ['--list-langs'], { timeoutMs: 10_000 }),
    run('pdftoppm', ['-v'], { timeoutMs: 10_000 }).catch((e: Error) => (/pdftoppm version/i.test(e.message) ? Buffer.from('') : Promise.reject(e))),
  ]).then(([langs]) => {
    const have = langs.toString('utf8').split(/\s+/);
    return have.includes('ara') && have.includes('eng');
  }).catch(() => false));

  const image = async (content: Buffer) =>
    (await run('tesseract', ['stdin', 'stdout', '-l', OCR_LANGS, '--psm', '3'], { input: content })).toString('utf8');

  const pdf = async (content: Buffer) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'taskflow-scan-'));
    try {
      const source = path.join(dir, 'in.pdf');
      await fs.writeFile(source, content);
      await run('pdftoppm', ['-r', '200', '-gray', '-png', '-l', String(MAX_SCAN_PAGES), source, path.join(dir, 'page')], { timeoutMs: RENDER_TIMEOUT_MS });
      const pages = (await fs.readdir(dir)).filter((n) => n.startsWith('page') && n.endsWith('.png'))
        .sort((a, b) => Number(a.match(/(\d+)\.png$/)?.[1] ?? 0) - Number(b.match(/(\d+)\.png$/)?.[1] ?? 0));
      const out: string[] = [];
      for (const page of pages) out.push(await image(await fs.readFile(path.join(dir, page))));
      return out.join('\n\n');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  };

  return { available, image, pdf };
}

/** The server's reader; tests pass their own. */
export const serverOcr = makeOcr();

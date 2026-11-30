// zip.test.ts
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { makeZip } from './zip';

test('a real unzip reads the files, Arabic names and repeated names included', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'zip-'));
  const file = path.join(dir, 'a.zip');
  const bytes = (s: string) => new TextEncoder().encode(s);
  writeFileSync(file, makeZip([{ name: 'سجل.pdf', data: bytes('one') }, { name: 'a/b.pdf', data: bytes('two') }, { name: 'a/b.pdf', data: bytes('three') }]));
  execFileSync('python3', ['-I', '-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; open(sys.argv[2],"w",encoding="utf-8").write("|".join(f"{n}={z.read(n).decode()}" for n in z.namelist()))', file, path.join(dir, 'out')]);
  assert.equal(readFileSync(path.join(dir, 'out'), 'utf8'), 'سجل.pdf=one|a_b.pdf=two|a_b (2).pdf=three');
});

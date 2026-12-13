import assert from 'node:assert/strict';
import test from 'node:test';
import { libraryFolderOf, MAX_FILE_BYTES, planUpload } from './bulk-files';

const f = (name: string, size = 10) => ({ name, size } as File);

test('a file keeps the folders inside the picked one, without the picked one', () => {
  assert.equal(libraryFolderOf('Company files/عقود/2025/a.pdf'), 'عقود / 2025');
  assert.equal(libraryFolderOf('Company files/a.pdf'), undefined);
  assert.equal(libraryFolderOf('a.pdf'), undefined);
});

test('a long folder path stays within 80 characters, kept from its end', () => {
  const folder = libraryFolderOf(`Root/${'x'.repeat(50)}/${'y'.repeat(50)}/f.pdf`)!;
  assert.equal(folder.length, 80);
  assert.ok(folder.endsWith('y'.repeat(50)));
});

test('junk and empty files are left out, big ones marked, and the plan goes folder by folder', () => {
  const plan = planUpload([
    { file: f('b.pdf'), path: 'R/Sub/b.pdf' },
    { file: f('.DS_Store'), path: 'R/.DS_Store' },
    { file: f('Thumbs.db'), path: 'R/Sub/Thumbs.db' },
    { file: f('x.jpg'), path: 'R/__MACOSX/x.jpg' },
    { file: f('~$draft.docx'), path: 'R/~$draft.docx' },
    { file: f('empty.txt', 0), path: 'R/empty.txt' },
    { file: f('huge.mov', MAX_FILE_BYTES + 1), path: 'R/huge.mov' },
    { file: f('a.pdf'), path: 'R/a.pdf' },
  ]);
  assert.deepEqual(plan.map((p) => [p.folder ?? '', p.name, p.tooBig]), [
    ['', 'a.pdf', false],
    ['', 'huge.mov', true],
    ['Sub', 'b.pdf', false],
  ]);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { childFolders, folderSteps, sortReason } from './library-folders';

const FOLDERS = ['Hotel', 'Hotel / 2025', 'Hotel / 2025 / May', 'Hotel / 2026', 'Old'];
const COUNTS = { Hotel: 5, 'Hotel / 2025': 3, 'Hotel / 2025 / May': 1, 'Hotel / 2026': 2, Old: 4 };

test('folder steps for the breadcrumb', () => {
  assert.deepEqual(folderSteps('Hotel / 2025'), [{ name: 'Hotel', path: 'Hotel' }, { name: '2025', path: 'Hotel / 2025' }]);
  assert.deepEqual(folderSteps('A/B'), [{ name: 'A', path: 'A' }, { name: 'B', path: 'A / B' }], 'a folder typed with a bare slash');
});

test('the folders right inside the open one, with their counts', () => {
  assert.deepEqual(childFolders(FOLDERS, COUNTS).map((f) => [f.name, f.count]), [['Hotel', 5], ['Old', 4]]);
  assert.deepEqual(childFolders(FOLDERS, COUNTS, 'Hotel').map((f) => [f.path, f.count]), [['Hotel / 2025', 3], ['Hotel / 2026', 2]]);
  assert.deepEqual(childFolders(FOLDERS, COUNTS, 'Hotel / 2025').map((f) => f.name), ['May']);
  assert.deepEqual(childFolders(FOLDERS, COUNTS, 'Old'), []);
  assert.deepEqual(childFolders(['Hotelier / X'], {}, 'Hotel'), [], 'not a folder that only starts the same');
});

test('why a file is suggested, in words', () => {
  const ar = (_en: string, a: string) => a;
  assert.equal(sortReason('name: فاتورة', ar), 'اسمه فيه «فاتورة»');
  assert.equal(sortReason('learned: Hotel / 2025', ar), 'وضعتَ ملفات «Hotel / 2025» في هذا القسم');
  assert.equal(sortReason('file type: psd', ar), 'ملف من نوع psd');
  assert.equal(sortReason('odd', ar), 'odd');
});

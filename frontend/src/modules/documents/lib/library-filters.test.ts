import assert from 'node:assert/strict';
import test from 'node:test';
import { isFiltered, openMine, openSection, readFilters, writeFilters } from './library-filters';

test('filters go to the address and come back, leaving the tab alone', () => {
  const address = writeFilters('tab=library', { section: 'design', uploader: 'u1', from: '2026-01-01' });
  assert.equal(address, 'tab=library&section=design&by=u1&from=2026-01-01');
  assert.deepEqual(readFilters(new URLSearchParams(address)), { section: 'design', uploader: 'u1', from: '2026-01-01' });
});

test('another section keeps the search and drops the other filters', () => {
  assert.equal(writeFilters('tab=library&section=design&q=logo&folder=2026&by=u1', openSection('work')), 'tab=library&section=work&q=logo');
  assert.equal(writeFilters('section=design&q=logo', openSection(undefined)), 'q=logo');
});

test('a date that is not one is ignored', () => {
  assert.deepEqual(readFilters(new URLSearchParams('from=soon&to=2026-02-01')), { to: '2026-02-01' });
});

test('another section drops its own filters too, and an unknown choice is ignored', () => {
  assert.equal(writeFilters('tab=library&section=invoices&view=files&pay=overdue&party=Noor&q=x', openSection('design')), 'tab=library&section=design&q=x');
  assert.equal(writeFilters('section=design&review=waiting', openMine('starred')), 'mine=starred');
  assert.deepEqual(readFilters(new URLSearchParams('pay=late&review=waiting&mine=all')), { review: 'waiting' });
  assert.equal(isFiltered({ section: 'invoices', view: 'files' }), false);
  assert.equal(isFiltered({ section: 'invoices', pay: 'overdue' }), true);
});

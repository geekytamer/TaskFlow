const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { bookOwnerOf, bookMemberIds } = require('../dist/companies/book');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

const nodes = [
  { id: 'G', parentCompanyId: null, isUmbrella: true, keepsSeparate: false },
  { id: 'GIG', parentCompanyId: 'G', isUmbrella: false, keepsSeparate: false },
  { id: 'SH', parentCompanyId: 'G', isUmbrella: false, keepsSeparate: false },
  { id: 'SUB', parentCompanyId: 'SH', isUmbrella: false, keepsSeparate: false },
  { id: 'PEAK', parentCompanyId: 'G', isUmbrella: false, keepsSeparate: true },
  { id: 'PEAKSUB', parentCompanyId: 'PEAK', isUmbrella: false, keepsSeparate: false },
  { id: 'H', parentCompanyId: null, isUmbrella: false, keepsSeparate: false },
  { id: 'H1', parentCompanyId: 'H', isUmbrella: false, keepsSeparate: false },
  { id: 'SOLO', parentCompanyId: null, isUmbrella: false, keepsSeparate: false },
];

test('the book of a shared company is its umbrella group', () => {
  assert.equal(bookOwnerOf(nodes, 'GIG'), 'G');
  assert.equal(bookOwnerOf(nodes, 'SH'), 'G');
  assert.equal(bookOwnerOf(nodes, 'SUB'), 'G');
  assert.equal(bookOwnerOf(nodes, 'G'), 'G');
});

test('separate companies, real-company groups and lone companies keep their own book', () => {
  assert.equal(bookOwnerOf(nodes, 'PEAK'), 'PEAK');
  assert.equal(bookOwnerOf(nodes, 'PEAKSUB'), 'PEAKSUB');
  assert.equal(bookOwnerOf(nodes, 'H'), 'H');
  assert.equal(bookOwnerOf(nodes, 'H1'), 'H1');
  assert.equal(bookOwnerOf(nodes, 'SOLO'), 'SOLO');
  assert.equal(bookOwnerOf(nodes, 'missing'), 'missing');
});

test('the companies sharing a book: the umbrella first, separate ones left out', () => {
  assert.deepEqual(bookMemberIds(nodes, 'G'), ['G', 'GIG', 'SH', 'SUB']);
  assert.deepEqual(bookMemberIds(nodes, 'PEAK'), ['PEAK']);
  assert.deepEqual(bookMemberIds(nodes, 'GIG'), ['GIG'], 'a company that is not a book owner has only itself');
});

const storeSetup = () => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-book-'), 'taskflow.db'), seedOnEmpty: false });
  const [group, gig, sh, peak] = ['Group', 'GIG', 'SH', 'Peak'].map((name) => store.createCompany({ name }));
  for (const c of [gig, sh, peak]) store.setCompanyParent(c.id, group.id, null);
  store.setCompanyKeepsSeparate(peak.id, true, null);
  store.setCompanyUmbrella(group.id, true);
  return { store, group, gig, sh, peak };
};

test('a contact made in a shared company lives in the group book and is listed everywhere in it', () => {
  const { store, group, gig, sh, peak } = storeSetup();
  const c = store.createContact({ companyId: gig.id, name: 'Omantel', roles: ['Client'] });
  assert.equal(c.companyId, group.id);
  assert.equal(store.contactBookOf(gig.id), group.id);
  for (const co of [group, gig, sh]) assert.deepEqual(store.listContacts(co.id).map((x) => x.id), [c.id], co.name);
  assert.deepEqual(store.listContacts(sh.id, 'Client').map((x) => x.id), [c.id]);
  assert.deepEqual(store.listContacts(peak.id), []);
  const p = store.createContact({ companyId: peak.id, name: 'Peak client', roles: ['Client'] });
  assert.equal(p.companyId, peak.id);
  assert.deepEqual(store.listContacts(gig.id).map((x) => x.id), [c.id], 'Peak stays out of the group book');
  assert.ok(store.sameContactBook(gig.id, sh.id));
  assert.ok(!store.sameContactBook(gig.id, peak.id));
});

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

const setup = () => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-back-to-draft-'), 'taskflow.db'), seedOnEmpty: false });
  const co = store.createCompany({ name: 'Co', website: '', address: '' });
  const client = store.createContact({ companyId: co.id, name: 'Client' });
  const invoice = store.createInvoice({
    companyId: co.id, clientId: client.id, contactId: client.id, issueDate: new Date('2026-11-30'), dueDate: new Date('2026-12-30'),
    lineItems: [{ itemType: 'Manual', description: 'x', quantity: 1, unitPrice: 2295, amount: 2295 }], total: 0, status: 'Draft',
  });
  store.updateInvoiceStatus(invoice.id, 'Sent');
  return { store, co, invoice };
};
const entries = ({ store, co, invoice }) => store.listJournalEntries(co.id).filter((e) => e.sourceType === 'invoice' && e.sourceId === invoice.id);

test('an issued invoice taken back to draft leaves the ledger, and is posted again as corrected', () => {
  const s = setup();
  assert.equal(entries(s).length, 1);
  s.store.updateInvoiceStatus(s.invoice.id, 'Draft');
  assert.equal(entries(s).length, 0);
  s.store.updateInvoice(s.invoice.id, {
    issueDate: new Date('2026-11-03'),
    lineItems: [{ itemType: 'Manual', description: 'y', quantity: 1, unitPrice: 2895, amount: 2895 }],
  });
  assert.equal(entries(s).length, 0);
  s.store.updateInvoiceStatus(s.invoice.id, 'Sent');
  const [entry, ...rest] = entries(s);
  assert.equal(rest.length, 0);
  assert.equal(entry.lines.reduce((sum, l) => sum + l.debit, 0), 2895);
  assert.equal(entry.lines.reduce((sum, l) => sum + l.credit, 0), 2895);
  assert.equal(new Date(entry.entryDate).toISOString().slice(0, 10), '2026-11-03');
});

test('a closed period keeps its invoice: it cannot go back to draft', () => {
  const s = setup();
  s.store.updateCompanyFinanceSettings(s.co.id, { lockedThroughDate: new Date('2026-11-30') });
  assert.throws(() => s.store.updateInvoiceStatus(s.invoice.id, 'Draft'), /locked accounting period/);
  assert.equal(s.store.getInvoiceById(s.invoice.id).status, 'Sent');
  assert.equal(entries(s).length, 1);
});

test('an invoice with a credit note cannot go back to draft', () => {
  const s = setup();
  s.store.createCreditNote({ companyId: s.co.id, invoiceId: s.invoice.id, lineItems: [{ description: 'less', amount: 100 }] });
  assert.throws(() => s.store.updateInvoiceStatus(s.invoice.id, 'Draft'), /credit note/i);
  assert.equal(s.store.getInvoiceById(s.invoice.id).status, 'Sent');
  assert.equal(entries(s).length, 1);
});

test('saving a draft as draft does nothing to the ledger', () => {
  const s = setup();
  s.store.updateInvoiceStatus(s.invoice.id, 'Draft');
  s.store.updateInvoiceStatus(s.invoice.id, 'Draft');
  assert.equal(entries(s).length, 0);
});

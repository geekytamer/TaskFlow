import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { buildEasyDoc, defaultEasyChoices, refreshEasyDoc } from './easy-doc';
import { openDoc, starterDoc } from './edit-doc';
import { withIdentity } from './identity';
import { templateToDoc } from './template-to-doc';

const server = createRequire(import.meta.url)('../../../../../backend/src/finance/company-identity.ts') as { withIdentity: typeof withIdentity };
const IDENTITY = { logoUrl: 'L', letterheadImageUrl: 'P', stampUrl: 'S', primaryColor: '#0f4c5c', space: { top: 42, right: 18, bottom: 30, left: 18 } };
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

test('the sheet being edited shows the identity exactly as the server prints it', () => {
  for (const docType of ['quote', 'invoice', 'delivery', 'bill', 'letter', 'certificate', 'statement', 'memo', 'custom'] as const) {
    const own = { docType, primaryColor: '#114455', accentColor: '#cc8800', headerImageUrl: 'H', stampUrl: 'old' };
    const docs = [undefined, templateToDoc(own as never), openDoc(own as never), starterDoc(docType, own, 'ar'), buildEasyDoc(defaultEasyChoices(docType), own)];
    for (const identity of [IDENTITY, { ...IDENTITY, letterheadImageUrl: undefined, stampUrl: undefined }]) {
      for (const doc of docs) {
        const template = { ...own, doc } as never;
        const before = plain(template);
        const mine = withIdentity(template, identity);
        assert.deepEqual(plain(mine), plain(server.withIdentity(template, identity)), docType);
        assert.deepEqual(plain(template), before, 'the template itself is not touched');
        assert.deepEqual(plain(withIdentity(mine, identity)), plain(mine), 'drawing it twice changes nothing');
      }
    }
  }
});

test('the room of the letterhead is kept on a template with no design, and on an easy one', () => {
  const bare = withIdentity({ docType: 'invoice', primaryColor: '#111111', accentColor: '#111111' } as never, IDENTITY) as never;
  assert.deepEqual(templateToDoc(bare).page.margin, IDENTITY.space);
  const own = { docType: 'quote', primaryColor: '#111111', accentColor: '#111111' } as const;
  const easy = refreshEasyDoc(withIdentity({ ...own, doc: buildEasyDoc(defaultEasyChoices('quote'), own) } as never, IDENTITY) as never) as { doc: ReturnType<typeof buildEasyDoc> };
  assert.equal(easy.doc.page.margin.top, 42);
  assert.equal(easy.doc.theme.primaryColor, '#0f4c5c');
});

/**
 * A campaign invoice line names who delivers it, so the client sees each
 * influencer instead of the same deliverable title over and over:
 * "Khalifa Al Balushi – Instagram – PK/502 - Changan RE Design".
 * The person is left out when the title already names them.
 */
export function campaignLineDescription(title: string, person?: string, platform?: string): string {
  const name = (person ?? '').trim();
  const plain = (title ?? '').trim();
  const named = name && !plain.toLowerCase().includes(name.toLowerCase()) ? name : '';
  return [named, (platform ?? '').trim(), plain].filter(Boolean).join(' – ');
}

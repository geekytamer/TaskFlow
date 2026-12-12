import type { RichNode } from './types';

/** A piece's text as stored ("No. {{invoice.number}}") and as the sheet's writing box holds it. */

export type TextPart = { text: string } | { token: string };

export function textParts(value: string): TextPart[] {
  const out: TextPart[] = [];
  let at = 0;
  for (const match of value.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)) {
    if (match.index! > at) out.push({ text: value.slice(at, match.index) });
    out.push({ token: match[1] });
    at = match.index! + match[0].length;
  }
  if (at < value.length) out.push({ text: value.slice(at) });
  return out;
}

export function toInline(value: string): RichNode[] {
  const nodes: RichNode[] = [];
  for (const part of textParts(value.replace(/\r\n?/g, '\n'))) {
    if ('token' in part) nodes.push({ type: 'token', attrs: { token: part.token } });
    else part.text.split('\n').forEach((line, i) => {
      if (i) nodes.push({ type: 'hardBreak' });
      if (line) nodes.push({ type: 'text', text: line });
    });
  }
  return nodes;
}

export const toWriting = (value: string): RichNode => ({ type: 'doc', content: [{ type: 'paragraph', content: toInline(value) }] });

export function fromWriting(node: RichNode): string {
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'token') return `{{${String(node.attrs?.token ?? '')}}}`;
  if (node.type === 'hardBreak') return '\n';
  const inner = (node.content ?? []).map(fromWriting);
  return inner.join(node.type === 'doc' ? '\n' : '');
}

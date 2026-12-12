import type * as React from 'react';
import { Node, mergeAttributes, nodeInputRule } from '@tiptap/core';
import { ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';

/** A field inside the text ({{client.name}}, {{field.fee}}): one piece the cursor steps over. */
export const tokenNode = (Chip: React.FunctionComponent<NodeViewProps>) => Node.create({
  name: 'token',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      token: { default: '' },
      label: { default: null },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-token]', getAttrs: (el) => ({ token: (el as HTMLElement).dataset.token, label: (el as HTMLElement).dataset.label || null }) }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-token': node.attrs.token, ...(node.attrs.label ? { 'data-label': node.attrs.label } : {}) }), `{{${node.attrs.token}}}`];
  },
  renderText({ node }) {
    return `{{${node.attrs.token}}}`;
  },
  addInputRules() {
    // Typing {{field.fee}} turns into a field.
    return [nodeInputRule({ find: /\{\{\s*([\w.]+)\s*\}\}$/, type: this.type, getAttributes: (match) => ({ token: match[1] }) })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(Chip, { as: 'span' });
  },
});

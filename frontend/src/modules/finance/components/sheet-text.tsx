'use client';

import * as React from 'react';
import { Extension, Node } from '@tiptap/core';
import { EditorContent, NodeViewWrapper, useEditor, type Editor, type NodeViewProps } from '@tiptap/react';
import Placeholder from '@tiptap/extension-placeholder';
import StarterKit from '@tiptap/starter-kit';
import { tokenNode } from '../doc/token-node';
import { fromWriting, textParts, toInline, toWriting } from '../doc/inline-text';
import type { RichNode } from '../doc/types';

/** Wording on the sheet: read (SheetText) and, one at a time, written in place (SheetWriting). */

/** The plain name a piece of data goes by ("اسم العميل"). */
export const SheetNames = React.createContext<(token: string) => string>((token) => token);

const CHIP = 'sheet-chip';

function Chip({ node, selected }: NodeViewProps) {
  const name = React.useContext(SheetNames);
  return <NodeViewWrapper as="span" className={CHIP} data-token={node.attrs.token} data-selected={selected || undefined}>{name(String(node.attrs.token ?? ''))}</NodeViewWrapper>;
}

const SheetToken = tokenNode(Chip);

/** One run of text with line breaks: what a piece of the sheet holds. */
const OneRun = Node.create({ name: 'doc', topNode: true, content: 'paragraph' });

export const SHEET_TEXT_CSS = `
.sheet-chip { display: inline; border-radius: 4px; padding: 1px 5px; background: color-mix(in srgb, currentColor 13%, transparent); white-space: nowrap; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
.sheet-chip[data-selected] { outline: 2px solid #c8963e; }
.sheet-text { cursor: text; border-radius: 3px; outline: none; }
.sheet-text[data-empty] { color: #94a3b8; font-weight: 400; text-transform: none; }
.sheet-text:focus-visible { outline: 2px solid #c8963e; outline-offset: 2px; }
@media (hover: hover) { .sheet-text:hover { background: rgba(200,150,62,.12); } }
.sheet-writing { display: inline-block; max-width: 100%; min-width: 2ch; vertical-align: top; }
.sheet-writing[data-wide] { display: block; }
.sheet-writing .ProseMirror { outline: none; background: rgba(200,150,62,.14); border-radius: 3px; white-space: pre-wrap; word-break: break-word; min-width: 2ch; }
.sheet-writing .ProseMirror p { margin: 0; }
.sheet-writing .ProseMirror p.is-empty::before { content: attr(data-placeholder); color: #94a3b8; font-weight: 400; float: inline-start; height: 0; pointer-events: none; white-space: nowrap; }
.sheet-writing .ProseMirror p.is-empty { min-width: 5em; }
`;

/** Wording at rest. The sheet's own handlers pick it up by data-write. */
export function SheetText({ value, spot, label, placeholder }: { value: string; spot?: string; label: string; placeholder: string }) {
  const name = React.useContext(SheetNames);
  const empty = !value.trim();
  return (
    <span className="sheet-text" data-write={spot} data-empty={empty || undefined} {...(spot ? { role: 'button', tabIndex: 0, 'aria-label': label } : {})}>
      {empty ? placeholder : textParts(value).map((part, i) => ('token' in part
        ? <span key={i} className={CHIP}>{name(part.token)}</span>
        : <React.Fragment key={i}>{part.text}</React.Fragment>))}
    </span>
  );
}

export interface Caret { at?: { left: number; top: number }; pos?: number }

/** The one wording being written now. `value` is read once; a change from outside (undo) remounts it by key. */
export function SheetWriting({ value, wide, lines, label, placeholder, caret, onChange, onEditor, onDone }: {
  value: string;
  /** Takes the whole line (a paragraph), not only its own words. */
  wide: boolean;
  /** Enter starts a new line; otherwise it finishes the writing. */
  lines: boolean;
  label: string;
  placeholder: string;
  /** Where the writing starts, kept across a remount. */
  caret: React.MutableRefObject<Caret>;
  onChange: (text: string) => void;
  onEditor: (editor: Editor | null) => void;
  onDone: () => void;
}) {
  const live = React.useRef({ onChange, onDone, onEditor });
  live.current = { onChange, onDone, onEditor };
  const extensions = React.useMemo(() => [
    OneRun,
    StarterKit.configure({
      document: false, blockquote: false, bold: false, bulletList: false, code: false, codeBlock: false, dropcursor: false, gapcursor: false,
      heading: false, horizontalRule: false, italic: false, link: false, listItem: false, listKeymap: false, orderedList: false, strike: false,
      trailingNode: false, underline: false, undoRedo: false,
    }),
    SheetToken,
    Placeholder.configure({ placeholder }),
    Extension.create({
      name: 'sheetKeys',
      priority: 1000,
      addKeyboardShortcuts() {
        const enter = () => {
          if (lines) return this.editor.commands.setHardBreak();
          live.current.onDone();
          return true;
        };
        return { Enter: enter, 'Shift-Enter': enter };
      },
    }),
  ], [lines, placeholder]);

  const editor = useEditor({
    extensions,
    content: toWriting(value),
    immediatelyRender: true,
    editorProps: {
      attributes: { 'aria-label': label, role: 'textbox', 'aria-multiline': String(lines), spellcheck: 'false', dir: 'auto' },
      // Only words come in, whatever was copied.
      handlePaste: (_view, event) => {
        const text = event.clipboardData?.getData('text/plain') ?? '';
        if (text) editorRef.current?.chain().insertContent(toInline(lines ? text : text.replace(/\s*\n\s*/g, ' ')) as never).run();
        return true;
      },
      handleDrop: () => true,
    },
    onUpdate: ({ editor: e }) => live.current.onChange(fromWriting(e.getJSON() as RichNode)),
    onSelectionUpdate: ({ editor: e }) => { caret.current = { pos: e.state.selection.head }; },
  });
  const editorRef = React.useRef<Editor | null>(editor);
  editorRef.current = editor;

  React.useEffect(() => {
    if (!editor) return undefined;
    live.current.onEditor(editor);
    const { at, pos } = caret.current;
    const found = at ? editor.view.posAtCoords(at)?.pos : pos;
    editor.commands.focus(found === undefined ? 'end' : Math.min(found, editor.state.doc.content.size - 1), { scrollIntoView: false });
    return () => live.current.onEditor(null);
  }, [editor, caret]);

  return <EditorContent editor={editor} className="sheet-writing" data-wide={wide || undefined} />;
}

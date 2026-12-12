'use client';

import * as React from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Check, Eye, GripVertical, LayoutTemplate, Pencil, Plus, Redo2, Stamp, Undo2, ZoomIn, ZoomOut } from 'lucide-react';
import type { Editor } from '@tiptap/react';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/context/i18n-context';
import { useIsMobile } from '@/hooks/use-mobile';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import type { Company } from '@/modules/companies/types';
import { newFieldToken } from '@/modules/documents/written-body';
import type { InvoiceTemplateInput } from '@/services/financeService';
import type { CompanyIdentity, InvoiceTemplate, TemplateDocumentType } from '../types';
import { DocRenderer, type SheetEditor } from '../doc/doc-renderer';
import { addPiece, findBlock, makePiece, nudge, patchBlock, pieceIndex, placePiece, recolour, removeBlock, type PieceKind } from '../doc/edit-doc';
import { freeStamp, holdsStamp, onPaper, placeStamp, resizeStamp, settleStamp, stampSpot } from '../doc/free-stamp';
import { withIdentity } from '../doc/identity';
import { chooseLook } from '../doc/looks';
import { sampleDocument } from '../doc/sample-document';
import { docStrings, localizeLabel } from '../doc/strings';
import { templateFields, tokenName } from '../doc/tokens';
import type { Block, DocLanguage, FreeStamp, InvoiceDoc } from '../doc/types';
import { sheetWidthPx, useSheetZoom } from '../doc/use-sheet-zoom';
import { isWrittenKind } from '../doc/written-kinds';
import { applyWords, getText, hasWord, textPaths, writeText } from '../doc/words';
import { letterheadRoom, readSheetPicture, readTemplateAsset, type TemplateAsset } from './template-assets';
import { AddPanel, LookPanel, PaperPanel } from './template-editor-panel';
import { SheetToolbar, StampToolbar } from './template-editor-toolbar';
import { SHEET_TEXT_CSS, SheetNames, SheetText, SheetWriting, type Caret } from './sheet-text';
import { TemplateSheetPreview } from './template-sheet-preview';

/** Everything a save writes: the template's settings and the design. One step of undo covers both. */
export interface TemplateDraft { form: InvoiceTemplateInput; doc: InvoiceDoc }

const STEPS = 80;
const TYPING_PAUSE_MS = 900;

/** The draft with its undo steps; typing (or dragging a slider) without a pause is one step. */
function useDraft(start: TemplateDraft) {
  const [state, setState] = React.useState({ past: [] as TemplateDraft[], now: start, next: [] as TemplateDraft[] });
  const last = React.useRef({ tag: '', at: 0 });
  const change = React.useCallback((edit: (draft: TemplateDraft) => TemplateDraft, tag = '') => {
    const at = Date.now();
    const same = Boolean(tag) && last.current.tag === tag && at - last.current.at < TYPING_PAUSE_MS;
    last.current = { tag, at };
    setState((s) => {
      const now = edit(s.now);
      if (now === s.now || (now.doc === s.now.doc && now.form === s.now.form)) return s;
      return { past: same && s.past.length ? s.past : [...s.past.slice(1 - STEPS), s.now], now, next: [] };
    });
  }, []);
  const undo = React.useCallback(() => {
    last.current.tag = '';
    setState((s) => (s.past.length ? { past: s.past.slice(0, -1), now: s.past[s.past.length - 1], next: [s.now, ...s.next] } : s));
  }, []);
  const redo = React.useCallback(() => {
    last.current.tag = '';
    setState((s) => (s.next.length ? { past: [...s.past, s.now], now: s.next[0], next: s.next.slice(1) } : s));
  }, []);
  return { draft: state.now, canUndo: state.past.length > 0, canRedo: state.next.length > 0, change, undo, redo };
}

const SHEET_CSS = `
[data-sheet] [data-piece] { position: relative; }
[data-sheet] [data-piece][data-lift] { opacity: .45; }
[data-sheet] [data-part] { position: relative; border-radius: 4px; }
[data-sheet] [data-part][data-selected] { outline: 2px solid #c8963e; outline-offset: 4px; }
@media (hover: hover) { [data-sheet] [data-part]:not([data-selected]):hover { outline: 1px dashed #94a3b8; outline-offset: 4px; } }
.sheet-thin { padding: 6px 0; cursor: pointer; }
.sheet-grip { position: absolute; inset-inline-start: -36px; top: 0; display: flex; align-items: center; justify-content: center; width: 28px; height: 32px; border-radius: 6px; color: #64748b; cursor: grab; touch-action: none; opacity: .35; }
[data-piece]:not(:has([data-part], .sheet-empty)) > .sheet-grip { display: none; }
.sheet-grip:active { cursor: grabbing; }
.sheet-grip:focus-visible { opacity: 1; outline: 2px solid #c8963e; }
@media (hover: hover) { [data-piece]:hover > .sheet-grip { opacity: 1; background: #e2e8f0; } }
.sheet-empty { display: block; width: 100%; min-height: 56px; padding: 10px; border: 1px dashed #94a3b8; border-radius: 6px; color: #64748b; font-size: 13px; text-align: center; }
[data-sheet] [data-doc-stamp] { cursor: grab; touch-action: none; user-select: none; -webkit-user-drag: none; }
[data-sheet] [data-doc-stamp] img { -webkit-user-drag: none; }
@media (hover: hover) { [data-sheet] [data-doc-stamp]:hover { outline: 1px dashed #c8963e; outline-offset: 2px; } }
[data-sheet][data-held] [data-doc-stamp] { cursor: grabbing; }
[data-sheet][data-stamp-on] [data-doc-stamp="free"] { outline: 2px solid #c8963e; outline-offset: 2px; }
[data-sheet][data-stamp-on] [data-doc-stamp="free"]::after { content: ''; position: absolute; right: -10px; bottom: -10px; width: 18px; height: 18px; border: 2px solid #fff; border-radius: 50%; background: #c8963e; cursor: nwse-resize; }
.sheet-page-break { border-top: 2px dashed #94a3b8; padding: 4px; color: #64748b; font-size: 12px; text-align: center; cursor: pointer; }
`;

type Tab = 'look' | 'add' | 'paper';
interface Spot { id: string; path: string }

export interface TemplateEditorProps {
  start: TemplateDraft;
  docType: TemplateDocumentType;
  company?: Company | null;
  currency: string;
  saving: boolean;
  /** A new template is unsaved from the start. */
  isNew: boolean;
  /** The issuing company, for a group. */
  header?: React.ReactNode;
  /** The issuing company's papers kept once; null while it has none. */
  identity?: CompanyIdentity | null;
  onIdentity?: () => void;
  onSave: (draft: TemplateDraft) => void;
  onClose: () => void;
}

/**
 * The template is written on the sheet itself: press any words and type there,
 * add data by name, drag a piece, try a look. What prints is the same sheet.
 */
export function TemplateEditor({ start, docType, company, currency, saving, isNew, header, identity, onIdentity, onSave, onClose }: TemplateEditorProps) {
  const { language } = useI18n();
  const ar = language === 'ar';
  const tr = (en: string, arabic: string) => (ar ? arabic : en);
  const { toast } = useToast();
  const confirm = useConfirm();
  const phone = useIsMobile();

  const { draft, canUndo, canRedo, change, undo, redo } = useDraft(start);
  const follows = Boolean(identity && draft.form.followsIdentity);
  // A template that follows the identity is drawn with it; papers of its own stay in the draft, as they were.
  const shown = React.useMemo((): TemplateDraft => {
    if (!follows || !identity) return draft;
    const { doc: drawn, ...rest } = withIdentity({ ...draft.form, doc: draft.doc } as Partial<InvoiceTemplate>, identity);
    return { form: rest as InvoiceTemplateInput, doc: drawn! };
  }, [draft, follows, identity]);
  const { form, doc } = shown;
  const changeDoc = React.useCallback((edit: (doc: InvoiceDoc) => InvoiceDoc, tag?: string) => change((d) => {
    const next = edit(d.doc);
    return next === d.doc ? d : { ...d, doc: next };
  }, tag), [change]);
  const changeForm = (patch: Partial<InvoiceTemplateInput>, tag?: string) => change((d) => ({ ...d, form: { ...d.form, ...patch } }), tag);

  const byHand = isWrittenKind(docType);
  const [chosen, setChosen] = React.useState<DocLanguage>(ar ? 'ar' : 'en');
  // A document written by hand is in one language, kept with the template.
  const sheet: DocLanguage = byHand && doc.direction ? (doc.direction === 'rtl' ? 'ar' : 'en') : chosen;
  const [tab, setTab] = React.useState<Tab>('look');
  /** On a phone the options cover half the screen, so they open on demand. */
  const [open, setOpen] = React.useState(false);
  const [preview, setPreview] = React.useState(false);
  const [near, setNear] = React.useState(false);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [writing, setWriting] = React.useState<Spot | null>(null);
  /** Raised when the text being written is changed from outside it, to read it again. */
  const [reread, setReread] = React.useState(0);
  const [reading, setReading] = React.useState<TemplateAsset | null>(null);
  const [drop, setDrop] = React.useState<{ id: string; top: number; left: number; width: number } | null>(null);

  /** The stamp, while it is dragged; the design takes it when it is let go. */
  const [held, setHeld] = React.useState<{ stamp: FreeStamp; from?: string } | null>(null);
  const [stampOn, setStampOn] = React.useState(false);
  /** Letting go of the stamp is not a press on what is under it. */
  const moved = React.useRef(false);

  const caret = React.useRef<Caret>({});
  const written = React.useRef<InvoiceDoc>(doc);
  const editor = React.useRef<Editor | null>(null);
  const root = React.useRef<HTMLDivElement>(null);
  const tools = React.useRef<HTMLDivElement>(null);
  const picture = React.useRef<HTMLInputElement>(null);
  const pictureFor = React.useRef<string | null>(null);
  const width = sheetWidthPx(doc.page);
  const { frame, zoom: fit } = useSheetZoom(width);
  const zoom = near ? Math.max(fit, 0.95) : fit;

  const block = findBlock(doc.body, selected);
  const sample = React.useMemo(() => sampleDocument(docType, sheet, currency, { notes: ' ' }), [docType, sheet, currency]);
  const template = React.useMemo(() => ({ ...form, docType }) as unknown as InvoiceTemplate, [form, docType]);
  const nameOf = React.useCallback((token: string) => {
    // What never changes is shown as it is; the rest by its name.
    if (token === 'company.name' && company?.name) return company.name;
    if (token === 'company.address' && company?.address) return company.address;
    return tokenName(token, docType, language, doc.fieldLabels);
  }, [docType, language, doc.fieldLabels, company]);

  const pick = React.useCallback((id: string | null) => { setWriting(null); setSelected(id); setStampOn(false); }, []);
  const pickStamp = () => { setWriting(null); setSelected(null); setStampOn(true); };
  const stampPicked = stampOn && Boolean(form.stampUrl) && Boolean(stampSpot(doc));
  const write = React.useCallback((id: string, path: string, from: Caret = {}) => {
    caret.current = from;
    setSelected(id);
    setStampOn(false);
    setWriting({ id, path });
    setReread((n) => n + 1);
  }, []);
  // Where a text is kept (both languages or this one) is decided from how it was when the writing began.
  const spot = writing ? `${writing.id}:${writing.path}:${sheet}:${reread}` : '';
  const begun = React.useRef('');
  if (begun.current !== spot) {
    begun.current = spot;
    written.current = doc;
  }

  const step = (go: () => void) => { go(); caret.current = {}; setReread((n) => n + 1); };
  const switchSheet = (next: DocLanguage) => {
    setChosen(next);
    if (byHand && next !== sheet) changeDoc((d) => ({ ...d, direction: next === 'ar' ? 'rtl' : 'ltr' }));
    caret.current = {};
  };
  /** An older design without a language takes the one it was written in. */
  const ready = (): TemplateDraft => (byHand && !doc.direction ? { ...shown, doc: { ...doc, direction: sheet === 'ar' ? 'rtl' : 'ltr' } } : shown);

  // A piece taken away (or undone) is no longer selected.
  React.useEffect(() => {
    if (selected && !findBlock(doc.body, selected)) { setSelected(null); setWriting(null); }
  }, [doc.body, selected]);
  React.useEffect(() => {
    if (writing) {
      const at = findBlock(doc.body, writing.id);
      if (!at || !textPaths(at).includes(writing.path)) setWriting(null);
    }
  }, [doc.body, writing]);

  // ─── Leaving ──────────────────────────────────────────────────────────────
  const dirty = isNew || draft !== start;
  const changed = draft.doc !== start.doc || draft.form !== start.form;
  const close = async () => {
    if (changed && !(await confirm({
      title: tr('Leave without saving?', 'تطلع بدون حفظ؟'),
      description: tr('What you changed on this template will be lost.', 'ما غيّرته في هذا القالب سيضيع.'),
      confirmText: tr('Leave', 'اطلع'),
      cancelText: tr('Stay', 'ابقَ'),
      destructive: true,
    }))) return;
    onClose();
  };
  React.useEffect(() => {
    if (!changed) return undefined;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changed]);
  React.useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = before; };
  }, []);

  // ─── Files ────────────────────────────────────────────────────────────────
  const failed = (error: unknown) => toast({ variant: 'destructive', title: tr('Could not use this file', 'تعذّر استخدام الملف'), description: error instanceof Error ? error.message : undefined });
  const upload = async (field: TemplateAsset, file: File) => {
    setReading(field);
    try {
      const patch = await readTemplateAsset(field, file, tr);
      const room = field === 'letterheadPdfUrl' && patch.letterheadImageUrl ? await letterheadRoom(patch.letterheadImageUrl) : undefined;
      change((d) => ({
        form: { ...d.form, ...patch },
        // The text keeps inside the empty part of the letterhead.
        doc: room ? { ...d.doc, page: { ...d.doc.page, margin: { ...d.doc.page.margin, ...room } } } : d.doc,
      }));
    } catch (error) {
      failed(error);
    } finally {
      setReading(null);
    }
  };
  const choosePicture = (of: Block) => {
    // The company's own pictures are changed in its identity, for every template that uses it.
    if (follows && of.type === 'image' && ['logo', 'stamp', 'signature'].includes(of.binding ?? '')) { onIdentity?.(); return; }
    pictureFor.current = of.id;
    picture.current?.click();
  };
  const placePicture = async (file: File) => {
    const of = findBlock(doc.body, pictureFor.current);
    if (of?.type !== 'image') return;
    const field = ({ logo: 'logoUrl', stamp: 'stampUrl', signature: 'signatureUrl', header: 'headerImageUrl', footer: 'footerImageUrl' } as const)[of.binding ?? 'none' as never] as TemplateAsset | undefined;
    if (field) { await upload(field, file); return; }
    try {
      const src = await readSheetPicture(file, tr);
      changeDoc((d) => patchBlock(d, of.id, { src } as Partial<Block>));
    } catch (error) { failed(error); }
  };

  // ─── Writing ──────────────────────────────────────────────────────────────
  const insertToken = (token: string) => {
    if (!writing || !editor.current) return;
    // Back to the text once the menu has closed.
    window.setTimeout(() => {
      const at = editor.current;
      if (!at) return;
      const before = at.state.selection.$from.nodeBefore;
      const apart = before && !(before.isText && /\s$/.test(before.text ?? '')) && before.type.name !== 'hardBreak';
      at.chain().focus().insertContent([...(apart ? [{ type: 'text', text: ' ' }] : []), { type: 'token', attrs: { token, label: null } }]).run();
    }, 0);
  };
  const newField = (name: string) => {
    const token = newFieldToken(name, templateFields(doc));
    changeDoc((d) => ({ ...d, fieldLabels: { ...d.fieldLabels, [token]: name } }));
    insertToken(token);
  };
  const add = (kind: PieceKind) => {
    const piece = makePiece(kind, docType);
    // A stamp piece has a place of its own: the one put by hand goes back to it.
    changeDoc((d) => addPiece(kind === 'stamp' ? { ...d, stamp: undefined } : d, piece, selected));
    setOpen(false);
    const path = textPaths(piece)[0];
    if (path && kind !== 'totals' && kind !== 'lineItems' && kind !== 'payment' && kind !== 'qr' && kind !== 'notes' && kind !== 'supply') write(piece.id, kind === 'intro' || kind === 'terms' ? 'fallback' : kind === 'details' ? 'fields.0.label' : path);
    else pick(piece.id);
    window.requestAnimationFrame(() => frame.current?.querySelector(`[data-piece="${piece.id}"]`)?.scrollIntoView({ block: 'center' }));
  };

  const placeholder = (b: Block, path: string) => {
    if (path.startsWith('who.')) return tr('Who signs', 'من يوقّع');
    if (path.startsWith('columns.')) return tr('Column name', 'اسم العمود');
    if (path === 'title') return tr('Title', 'العنوان');
    if (path.endsWith('.label')) return tr('Name', 'الاسم');
    if (path.endsWith('.value')) return tr('Value', 'القيمة');
    if (b.type === 'slot' && path === 'fallback') return b.slot === 'intro' ? tr('Opening words (or written on each quotation)', 'المقدمة (أو تُكتب في كل عرض)') : tr('Write here (or on each quotation)', 'اكتب هنا (أو في كل عرض)');
    return tr('Write here', 'اكتب هنا');
  };
  const empties = (b: Block): string | null => {
    if (b.type === 'image') {
      if (b.binding === 'header' || b.binding === 'footer') return null;
      return b.binding === 'stamp' ? tr('The stamp: press to upload it', 'الختم: اضغط لترفعه') : b.binding === 'signature' ? tr('The signature: press to upload it', 'التوقيع: اضغط لترفعه') : tr('A picture: press to upload it', 'صورة: اضغط لترفعها');
    }
    if (b.type === 'signature' && doc.stamp && form.stampUrl) return tr('The signature: press to upload it', 'التوقيع: اضغط لترفعه');
    if (b.type === 'signature') return tr('Stamp and signature: press to upload them', 'الختم والتوقيع: اضغط لترفعهما');
    if (b.type === 'pageBreak') return null;
    return null;
  };

  /** The wording as it stands; the sheet's pages follow a change one drawing later. */
  const textNow = (id: string, path: string) => {
    const at = findBlock(applyWords(doc.body, doc.words, sheet), id);
    if (!at) return undefined;
    const text = getText(at, path);
    return hasWord(doc, sheet, id, path) ? text : localizeLabel(text, docStrings(sheet));
  };

  const sheetEditor: SheetEditor = {
    writing: (b, path) => (writing?.id === b.id && writing.path === path)
      // A piece without a title offers a place for one while it is picked.
      || (path === 'title' && !writing && selected === b.id),
    text: (b, path, value, live) => {
      const label = `${tr('Write', 'اكتب')}: ${value.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, token) => nameOf(token)).slice(0, 80) || placeholder(b, path)}`;
      if (!live || writing?.id !== b.id || writing.path !== path) {
        return <SheetText value={value} spot={live ? `${b.id}:${path}` : undefined} label={label} placeholder={placeholder(b, path)} />;
      }
      return (
        <SheetWriting
          key={spot}
          value={textNow(b.id, path) ?? value}
          wide={path === 'content' || path === 'fallback'}
          lines={path === 'content' || path === 'fallback' || path.endsWith('.value')}
          label={label}
          placeholder={placeholder(b, path)}
          caret={caret}
          onChange={(text) => changeDoc((d) => writeText(d, b.id, path, sheet, text, written.current), `write:${spot}`)}
          onEditor={(e) => { editor.current = e; }}
          onDone={() => pick(b.id)}
        />
      );
    },
    part: (b, node, live) => {
      if (node === null || node === undefined) return null;
      if (!live) return node;
      return <div data-part={b.id} data-selected={selected === b.id || undefined}>{b.type === 'spacer' || b.type === 'divider' ? <div className="sheet-thin">{node}</div> : node}</div>;
    },
    piece: (b, node) => (
      <div data-piece={b.id} data-lift={drop?.id === b.id || undefined}>
        <button type="button" className="sheet-grip" data-grip={b.id} aria-label={tr('Drag to move; or use the up and down arrows', 'اسحب لتغيير المكان، أو استخدم السهمين')}><GripVertical className="h-4 w-4" /></button>
        {node}
        {b.type === 'pageBreak' && <div data-part={b.id} data-selected={selected === b.id || undefined} className="sheet-page-break">{tr('New page', 'صفحة جديدة')}</div>}
      </div>
    ),
    empty: (b) => {
      const text = empties(b);
      return text ? <button type="button" data-upload={b.id} className="sheet-empty">{text}</button> : null;
    },
  };

  // ─── Pressing the sheet ───────────────────────────────────────────────────
  const press = (event: React.MouseEvent) => {
    const target = event.target as HTMLElement;
    if (moved.current) { moved.current = false; return; }
    if (target.closest('[data-doc-stamp="free"]')) { pickStamp(); return; }
    if (target.closest('.sheet-writing') || target.closest('[data-grip]')) return;
    const up = target.closest<HTMLElement>('[data-upload]');
    if (up) {
      const of = findBlock(doc.body, up.dataset.upload);
      if (!of) return;
      pick(of.id);
      if (of.type === 'image') choosePicture(of);
      else { setTab('paper'); setOpen(true); }
      return;
    }
    const text = target.closest<HTMLElement>('[data-write]');
    if (text) {
      const [id, ...path] = text.dataset.write!.split(':');
      const grows = phone && !near && fit < 0.95;
      if (grows) {
        // Too small to write on: come closer, to the words that were pressed.
        setNear(true);
        window.requestAnimationFrame(() => frame.current?.querySelector('.sheet-writing')?.scrollIntoView({ block: 'center', inline: 'center' }));
      }
      write(id, path.join(':'), grows || text.dataset.empty ? {} : { at: { left: event.clientX, top: event.clientY } });
      return;
    }
    const part = target.closest<HTMLElement>('[data-part]')?.dataset.part ?? null;
    // How the client pays is written with the template's papers, not on the sheet.
    if (findBlock(doc.body, part)?.type === 'payment') setTab('paper');
    pick(part);
  };

  const keys = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement;
    // Pressing the sheet leaves the focus on the page itself; menus and questions keep their own keys.
    const loose = target === document.body;
    if (preview || (!loose && !root.current?.contains(target))) return;
    const typing = target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
    const command = event.metaKey || event.ctrlKey;
    // By the key's place too: on an Arabic keyboard Z writes another letter.
    const is = (letter: string) => event.key.toLowerCase() === letter || event.code === `Key${letter.toUpperCase()}`;
    if (command && (is('z') || is('y'))) {
      event.preventDefault();
      event.stopPropagation();
      step(event.shiftKey || is('y') ? redo : undo);
      return;
    }
    const grip = target.dataset.grip;
    if (grip && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      changeDoc((d) => nudge(d, grip, event.key === 'ArrowUp' ? -1 : 1));
      return;
    }
    if (target.dataset.write && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      const [id, ...path] = target.dataset.write.split(':');
      write(id, path.join(':'));
      return;
    }
    const onSheet = loose || Boolean(frame.current?.contains(target));
    if (stampPicked && onSheet && !typing && event.key.startsWith('Arrow')) {
      event.preventDefault();
      const by = event.shiftKey ? 10 : 1;
      const across = stampAcross();
      const side = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
      const down = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
      changeStamp((s) => ({ ...s, x: Number((s.x + ((sheet === 'ar' ? -side : side) * by * 100) / across).toFixed(2)), y: s.y + down * by }));
      return;
    }
    if (event.key === 'Escape' && onSheet) pick(writing ? writing.id : null);
    if ((event.key === 'Delete' || event.key === 'Backspace') && selected && onSheet && !typing && !writing) {
      event.preventDefault();
      changeDoc((d) => removeBlock(d, selected));
    }
  };

  const onKeys = React.useRef(keys);
  onKeys.current = keys;
  React.useEffect(() => {
    const listen = (event: KeyboardEvent) => onKeys.current(event);
    window.addEventListener('keydown', listen, true);
    return () => window.removeEventListener('keydown', listen, true);
  }, []);

  // ─── The stamp, put anywhere ──────────────────────────────────────────────
  /** The width of the text, in the sheet's own pixels. */
  const stampAcross = () => (frame.current?.querySelector('[data-doc-stamp="free"]')?.parentElement?.getBoundingClientRect().width ?? 0) / zoom || 600;
  const changeStamp = (next: (stamp: FreeStamp) => FreeStamp) => changeDoc((d) => {
    const now = stampSpot(d);
    return now ? { ...d, stamp: onPaper(next(now)) } : d;
  }, 'stamp');
  const dragStamp = (event: React.PointerEvent, at: HTMLElement) => {
    const box = frame.current;
    if (!box || event.button) return;
    event.preventDefault();
    moved.current = false;
    const { pointerId } = event;
    const r = at.getBoundingClientRect();
    const kind = at.dataset.docStamp;
    const from = kind && kind !== 'free' ? kind : undefined;
    const began = { x: event.clientX, y: event.clientY };
    const middle = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    const size = Math.max(r.width, r.height) / zoom;
    const growing = stampPicked && kind === 'free' && event.clientX > r.right - 12 && event.clientY > r.bottom - 12;
    let now: FreeStamp | undefined;
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      if (!now && Math.hypot(e.clientX - began.x, e.clientY - began.y) < 4) return;
      if (growing) {
        const spot = stampSpot(doc)!;
        const by = Math.max(e.clientX - began.x, e.clientY - began.y) / zoom;
        const grown = resizeStamp(spot, Math.round(by), stampAcross());
        // The corner follows the pointer, so the opposite one stays.
        now = sheet === 'ar' ? { ...grown, x: Number((spot.x - ((grown.w - spot.w) / stampAcross()) * 100).toFixed(2)), y: spot.y } : { ...grown, x: spot.x, y: spot.y };
      } else {
        const pieces = [...box.querySelectorAll<HTMLElement>('[data-piece]')]
          .filter((el) => { const b = doc.body.find((x) => x.id === el.dataset.piece); return b && b.id !== from && holdsStamp(b) && el.offsetHeight > 0; })
          .map((el) => ({ id: el.dataset.piece!, box: el.getBoundingClientRect() }));
        now = placeStamp({ x: middle.x + e.clientX - began.x, y: middle.y + e.clientY - began.y }, size, pieces, zoom, sheet === 'ar') ?? now;
        const edge = box.getBoundingClientRect();
        const scroll = e.clientY > edge.bottom - 48 ? 14 : e.clientY < edge.top + 48 ? -14 : 0;
        if (scroll) { const before = box.scrollTop; box.scrollBy(0, scroll); began.y -= box.scrollTop - before; middle.y -= box.scrollTop - before; }
      }
      if (now) setHeld({ stamp: now, from });
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', done);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', escape, true);
      setHeld(null);
    };
    const done = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      stop();
      if (!now) return;
      const stamp = now;
      changeDoc((d) => freeStamp(d, stamp, from));
      pickStamp();
      moved.current = true;
      window.setTimeout(() => { moved.current = false; }, 50);
    };
    const cancel = (e: PointerEvent) => { if (e.pointerId === pointerId) stop(); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); stop(); } };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', done);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', escape, true);
  };

  // ─── Dragging a piece ─────────────────────────────────────────────────────
  const drag = (event: React.PointerEvent) => {
    const stamp = (event.target as HTMLElement).closest<HTMLElement>('[data-doc-stamp]');
    if (stamp) { dragStamp(event, stamp); return; }
    const grip = (event.target as HTMLElement).closest<HTMLElement>('[data-grip]');
    const box = frame.current;
    if (!grip || !box || event.button) return;
    event.preventDefault();
    const id = grip.dataset.grip!;
    const { pointerId } = event;
    pick(id);
    grip.focus();
    let to: number | null = null;
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      const pieces = [...box.querySelectorAll<HTMLElement>('[data-piece]')].filter((el) => el.offsetHeight > 0);
      const edge = box.getBoundingClientRect();
      const next = pieces.find((el) => { const r = el.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
      const beside = next ?? pieces[pieces.length - 1];
      if (!beside) return;
      const at = pieceIndex(doc, beside.dataset.piece!);
      to = next ? at : at + 1;
      const r = beside.getBoundingClientRect();
      setDrop({ id, top: (next ? r.top - 3 : r.bottom + 3) - edge.top + box.scrollTop, left: r.left - edge.left + box.scrollLeft, width: r.width });
      if (e.clientY > edge.bottom - 48) box.scrollBy(0, 14);
      if (e.clientY < edge.top + 48) box.scrollBy(0, -14);
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', done);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', escape, true);
      setDrop(null);
    };
    const done = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      stop();
      if (to !== null) { const place = to; changeDoc((d) => placePiece(d, id, place)); }
    };
    const cancel = (e: PointerEvent) => { if (e.pointerId === pointerId) stop(); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); stop(); } };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', done);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', escape, true);
  };

  // ─── The tools float over the picked piece; on a phone they are a row of their own ───
  const place = React.useCallback(() => {
    const bar = tools.current;
    const box = frame.current;
    if (!bar || !box) return;
    const part = box.querySelector<HTMLElement>(stampPicked ? '[data-doc-stamp="free"]' : '[data-part][data-selected]');
    if (!part) { bar.style.visibility = 'hidden'; return; }
    const edge = box.getBoundingClientRect();
    const r = part.getBoundingClientRect();
    const above = r.top - edge.top - bar.offsetHeight - 10;
    const below = r.bottom - edge.top + 10;
    // Over it, else under it, else (a piece taller than the screen) at the top.
    const top = above >= 4 ? above : below + bar.offsetHeight <= edge.height - 4 ? below : 4;
    const side = ar ? r.right - edge.left - bar.offsetWidth : r.left - edge.left;
    bar.style.visibility = r.bottom < edge.top || r.top > edge.bottom ? 'hidden' : 'visible';
    bar.style.transform = `translate(${Math.max(6, Math.min(edge.width - bar.offsetWidth - 6, side))}px, ${top}px)`;
  }, [ar, frame, stampPicked]);
  React.useLayoutEffect(() => {
    place();
    const later = window.requestAnimationFrame(place);
    return () => window.cancelAnimationFrame(later);
  });
  React.useEffect(() => {
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [place]);

  const toolbar = stampPicked && !preview && !held ? (
    <StampToolbar
      ar={ar}
      onSize={(by) => changeStamp((s) => resizeStamp(s, by, stampAcross()))}
      onSettle={() => { changeDoc((d) => settleStamp(d, docType)); pick(null); }}
      onPicture={follows && onIdentity ? onIdentity : () => { setTab('paper'); setOpen(true); }}
    />
  ) : block && !preview && !drop && !held && (
    <SheetToolbar
      key={block.id}
      doc={doc}
      block={block}
      path={writing?.path}
      docType={docType}
      sheet={sheet}
      ar={ar}
      change={changeDoc}
      onSelect={pick}
      onToken={insertToken}
      onNewField={docType === 'quote' || byHand ? newField : undefined}
      onUpload={choosePicture}
      onPaper={() => { setTab('paper'); setOpen(true); }}
      onWrite={(id, path) => write(id, path)}
    />
  );

  const tabs: Array<[Tab, React.ElementType, string]> = [['look', LayoutTemplate, tr('Look', 'الشكل')], ['add', Plus, tr('Add', 'إضافة')], ['paper', Stamp, tr('Our paper', 'ورقتنا')]];
  const Back = ar ? ArrowRight : ArrowLeft;
  const langButton = (value: DocLanguage, label: string) => (
    <button type="button" aria-pressed={sheet === value} onClick={() => switchSheet(value)} className={cn('h-full rounded-md px-3 text-[13px]', sheet === value ? 'bg-background font-semibold shadow-sm' : 'text-muted-foreground')}>{label}</button>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div dir={ar ? 'rtl' : 'ltr'} className="fixed inset-0 z-40 flex flex-col bg-background text-foreground" data-template-editor ref={root}>
      <style>{SHEET_TEXT_CSS + SHEET_CSS}</style>
      <header className="flex flex-wrap items-center gap-2 border-b bg-card px-3 py-2">
        <Button type="button" variant="ghost" size="icon" className="h-10 w-10" onClick={() => void close()} aria-label={tr('Back to templates', 'رجوع للقوالب')}><Back className="h-5 w-5" /></Button>
        <Input dir="auto" className="h-10 min-w-0 flex-1 md:max-w-72" aria-label={tr('Template name', 'اسم القالب')} placeholder={tr('Template name', 'اسم القالب')} value={form.name} onChange={(event) => changeForm({ name: event.target.value }, 'name')} />
        <div className="flex">
          <Button type="button" variant="ghost" size="icon" className="h-10 w-10" disabled={!canUndo} onClick={() => step(undo)} aria-label={tr('Undo', 'تراجع')} title={tr('Undo', 'تراجع')}><Undo2 className="h-5 w-5 rtl:-scale-x-100" /></Button>
          <Button type="button" variant="ghost" size="icon" className="h-10 w-10" disabled={!canRedo} onClick={() => step(redo)} aria-label={tr('Redo', 'إعادة')} title={tr('Redo', 'إعادة')}><Redo2 className="h-5 w-5 rtl:-scale-x-100" /></Button>
        </div>
        <span className="hidden flex-1 md:block" />
        {!preview && <div role="group" aria-label={byHand ? tr('Language of the document', 'لغة المستند') : tr('Language of the sheet', 'لغة الورقة')} className="flex h-10 items-center rounded-lg bg-muted p-1">{langButton('ar', 'عربي')}{langButton('en', 'English')}</div>}
        <Button type="button" variant={preview ? 'default' : 'outline'} className="h-10" aria-pressed={preview} onClick={() => { pick(null); setPreview((v) => !v); }}>
          {preview ? <Pencil className="h-4 w-4 md:me-2" /> : <Eye className="h-4 w-4 md:me-2" />}
          <span className="sr-only md:not-sr-only">{preview ? tr('Back to editing', 'رجوع للتعديل') : tr('See it with client data', 'شوفها ببيانات عميل')}</span>
        </Button>
        <Button type="button" className="ms-auto h-10 md:ms-0" onClick={() => onSave(ready())} disabled={saving || !form.name.trim() || !dirty}><Check className="me-2 h-4 w-4" />{saving ? tr('Saving…', 'جارٍ الحفظ…') : tr('Save', 'حفظ')}</Button>
      </header>
      {phone && toolbar && <div className="overflow-x-auto bg-slate-900 px-1.5 py-1">{toolbar}</div>}

      {preview ? (
        <div className="min-h-0 flex-1"><TemplateSheetPreview fill startIn={sheet} template={{ ...template, doc } as InvoiceTemplate} company={company} currency={currency} /></div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <aside className="order-2 flex min-h-0 flex-col border-t bg-card pb-[env(safe-area-inset-bottom)] md:order-none md:w-[304px] md:shrink-0 md:border-e md:border-t-0 md:pb-0">
            <div role="tablist" className="order-2 grid grid-cols-3 md:order-none md:border-b">
              {tabs.map(([key, Icon, label]) => {
                const on = tab === key && (!phone || open);
                return (
                  <button key={key} type="button" role="tab" aria-selected={on} onClick={() => { setOpen(!(open && tab === key)); setTab(key); }} className={cn('flex flex-col items-center gap-0.5 border-b-2 px-1 py-2 text-[13px]', on ? 'border-primary font-semibold text-primary' : 'border-transparent text-muted-foreground')}>
                    <Icon className="h-[18px] w-[18px]" />{label}
                  </button>
                );
              })}
            </div>
            <div className={cn('min-h-0 overflow-y-auto p-4 md:block md:flex-1', open ? 'h-[46vh] border-b md:h-auto md:border-b-0' : 'hidden')}>
              {tab === 'look' && (
                <LookPanel
                  doc={doc}
                  drawn={!start.doc.look}
                  onIdentity={follows ? onIdentity : undefined}
                  onLook={(look) => changeDoc((d) => chooseLook(d, look))}
                  onColour={(colour) => change((d) => {
                    const doc = recolour(d.doc, 'primaryColor', colour);
                    // A look has one colour; a design drawn by hand keeps its second one.
                    return d.doc.look
                      ? { form: { ...d.form, primaryColor: colour, accentColor: colour }, doc: recolour(doc, 'accentColor', colour) }
                      : { form: { ...d.form, primaryColor: colour }, doc };
                  }, 'colour')}
                />
              )}
              {tab === 'add' && <AddPanel doc={doc} docType={docType} onAdd={add} />}
              {tab === 'paper' && (
                <PaperPanel
                  form={form}
                  doc={doc}
                  docType={docType}
                  reading={reading}
                  header={header}
                  identity={onIdentity && {
                    exists: Boolean(identity),
                    follows,
                    onEdit: onIdentity,
                    // Turned off, the template keeps what it shows now as papers of its own.
                    onFollow: (on) => change((d) => (on ? { ...d, form: { ...d.form, followsIdentity: true } } : { form: { ...form, followsIdentity: false }, doc })),
                  }}
                  onForm={changeForm}
                  onNoLetterhead={() => change((d) => ({
                    form: { ...d.form, letterheadImageUrl: '', letterheadPdfUrl: '' },
                    doc: { ...d.doc, page: { ...d.doc.page, margin: { top: 15, right: 15, bottom: 15, left: 15 } } },
                  }))}
                  onTurn={byHand ? (orientation) => changeDoc((d) => ({ ...d, page: { ...d.page, orientation } })) : undefined}
                  onSpace={(margin) => changeDoc((d) => ({ ...d, page: { ...d.page, margin: { ...d.page.margin, ...margin } } }), 'space')}
                  onUpload={(field, file) => void upload(field, file)}
                />
              )}
            </div>
          </aside>
          <div className="relative min-h-0 min-w-0 flex-1">
            <div ref={frame} className="h-full overflow-auto bg-muted/40 px-3 pb-24 pt-3" onScroll={place} onClick={press} onPointerDown={drag} onDragStart={(event) => event.preventDefault()}>
              <div className="mb-3 flex items-center justify-center gap-2 text-center text-[13px] text-muted-foreground">
                <span>{tr('Press any words on the sheet and write in their place', 'اضغط على أي كلام في الورقة واكتب مكانه')}</span>
                {phone && <button type="button" className="inline-flex h-8 items-center gap-1 rounded-md border bg-background px-2 text-xs" onClick={(event) => { event.stopPropagation(); setNear((v) => !v); }}>{near ? <ZoomOut className="h-3.5 w-3.5" /> : <ZoomIn className="h-3.5 w-3.5" />}{near ? tr('Whole sheet', 'الورقة كاملة') : tr('Closer', 'أقرب')}</button>}
              </div>
              <SheetNames.Provider value={nameOf}>
                <div dir={sheet === 'ar' ? 'rtl' : 'ltr'} style={{ zoom, width, marginInline: 'auto' }} data-sheet data-held={held ? '' : undefined} data-stamp-on={stampPicked ? '' : undefined}>
                  <DocRenderer
                    doc={held ? freeStamp(doc, held.stamp, held.from) : doc}
                    editor={sheetEditor}
                    direction={sheet === 'ar' ? 'rtl' : 'ltr'}
                    publicUrl="https://example.com"
                    invoice={sample.invoice}
                    client={sample.client}
                    company={company}
                    fields={sample.fields}
                    extras={sample.extras}
                    template={template}
                  />
                </div>
              </SheetNames.Provider>
              {drop && <div aria-hidden="true" className="pointer-events-none absolute h-[3px] rounded-full bg-primary" style={{ top: drop.top, left: drop.left, width: drop.width }} />}
            </div>
            {!phone && toolbar && <div ref={tools} className="absolute left-0 top-0 z-10 rounded-xl bg-slate-900 p-1 shadow-xl" style={{ visibility: 'hidden' }}>{toolbar}</div>}
          </div>
        </div>
      )}
      <input ref={picture} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(event) => { const f = event.target.files?.[0]; event.target.value = ''; if (f) void placePicture(f); }} />
    </div>,
    document.body,
  );
}

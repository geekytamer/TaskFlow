'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';

/**
 * Asks for a reason before a refusal (owner 2026-12-12: HR writes why a leave
 * or permission is rejected; the employee sees it). `ask` resolves to the
 * text, or null when closed.
 */
export function useReasonPrompt(tr: (en: string, ar: string) => string) {
  const [open, setOpen] = React.useState<{ title: string; resolve: (v: string | null) => void } | null>(null);
  const [text, setText] = React.useState('');
  const ask = React.useCallback((title: string) => new Promise<string | null>((resolve) => {
    setText('');
    setOpen({ title, resolve });
  }), []);
  const close = (value: string | null) => {
    open?.resolve(value);
    setOpen(null);
  };
  const element = (
    <Dialog open={Boolean(open)} onOpenChange={(o) => { if (!o) close(null); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{open?.title}</DialogTitle></DialogHeader>
        <Textarea
          autoFocus dir="auto" value={text} onChange={(e) => setText(e.target.value)}
          placeholder={tr('Why is it rejected? The employee will see this.', 'ليش مرفوض؟ الموظف بيشوف السبب.')}
          aria-label={tr('Reason for rejecting', 'سبب الرفض')}
        />
        <DialogFooter>
          <Button variant="outline" onClick={() => close(null)}>{tr('Cancel', 'إلغاء')}</Button>
          <Button variant="destructive" disabled={!text.trim()} onClick={() => close(text.trim())}>{tr('Reject', 'رفض')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  return { ask, element };
}

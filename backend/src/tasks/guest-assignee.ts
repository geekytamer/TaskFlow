import type { Task } from '../types';

/** What a guest assignee is shown of a task (spec 2026-11-30, §6.2): the work, not the company's money. */
/** A name card of someone on the task (assignee or commenter), so a guest sees who is who. */
export type GuestPerson = { id: string; name: string; nameAr?: string; nameEn?: string; avatar: string | null };
export type GuestTask = Task & { guest: true; companyName: string; projectName: string | null; people?: GuestPerson[] };

const HIDDEN = ['invoiceImage', 'invoiceVendor', 'invoiceNumber', 'invoiceAmount', 'invoiceDate', 'generatedInvoiceId', 'dependencies', 'parentTaskId', 'milestoneId'] as const;

export function guestTask(task: Task, companyName: string, projectName: string | null): GuestTask {
  const out = { ...task, guest: true as const, companyName, projectName };
  for (const field of HIDDEN) delete (out as Record<string, unknown>)[field];
  return out;
}

/** The only change a guest makes to the task itself: its status, alone on it. */
export function guestMayUpdate(task: { assignedUserIds?: string[] }, body: Record<string, unknown>): boolean {
  const keys = Object.keys(body);
  return keys.length === 1 && keys[0] === 'status' && (task.assignedUserIds ?? []).length === 1;
}

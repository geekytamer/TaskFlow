/** Which tasks a view holds, and who they are with. */
import type { Task } from '../types';

export interface TaskView {
  /** The companies on screen. */
  companyIds: readonly string[];
  projectId?: string;
  /** "My Day" or "My tasks": mine from every company. */
  personal: boolean;
  me?: string;
  /** Academy practice companies: theirs show only inside them. */
  practiceIds: ReadonlySet<string>;
  archivedProjectIds: ReadonlySet<string>;
}

/** Whether "my tasks" reach past the companies on screen: not when some, or only this one, were asked for. */
export const reachesAllMine = (v: { personal: boolean; isGroup: boolean; inTree: boolean; filter: readonly string[] }): boolean =>
  v.personal && !(v.isGroup && (!v.inTree || v.filter.length > 0));

export function tasksInView(tasks: Task[], v: TaskView): Task[] {
  // Practice and real work never mix, either way.
  const widen = v.personal && !!v.me && !v.companyIds.some((id) => v.practiceIds.has(id));
  return tasks.filter((t) => {
    if (v.projectId) return t.projectId === v.projectId;
    if (v.archivedProjectIds.has(t.projectId)) return false;
    if (v.companyIds.includes(t.companyId)) return true;
    return widen && !v.practiceIds.has(t.companyId) && !!t.assignedUserIds?.includes(v.me!);
  });
}

export interface PersonTasks { userId: string | null; open: Task[]; overdue: number }

/** Everyone's open tasks: the most overdue person first, unassigned last. */
export function tasksByPerson(tasks: Task[], now: Date): PersonTasks[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const due = (t: Task) => (t.dueDate ? new Date(t.dueDate).getTime() : Infinity);
  const rows = new Map<string | null, Task[]>();
  const add = (id: string | null, t: Task) => rows.set(id, [...(rows.get(id) ?? []), t]);
  for (const t of tasks) {
    if (t.status === 'Done') continue;
    if (!t.assignedUserIds?.length) { add(null, t); continue; }
    for (const id of t.assignedUserIds) {
      // On a shared task, a person who finished their part is not waiting on it.
      if (t.parts?.find((p) => p.userId === id)?.status === 'Done') continue;
      add(id, t);
    }
  }
  return [...rows.entries()]
    .map(([userId, open]) => ({ userId, open: open.sort((a, b) => due(a) - due(b)), overdue: open.filter((t) => due(t) < today).length }))
    .sort((a, b) => Number(a.userId === null) - Number(b.userId === null) || b.overdue - a.overdue || b.open.length - a.open.length);
}

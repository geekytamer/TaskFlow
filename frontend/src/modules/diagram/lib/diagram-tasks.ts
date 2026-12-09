import type { Project, Task } from '@/modules/projects/types';
import { canViewProject } from '@/modules/projects/lib/access';

/**
 * The tasks the diagram draws: those of the companies in view (one company, or
 * every company of a group open whole), in projects the person may see by
 * that project's own company's rules.
 */
export function diagramTasks(
  tasks: readonly Task[],
  projects: readonly Project[],
  companyIds: readonly string[],
  userId: string | null | undefined,
  seesAllIn: (companyId: string) => boolean,
): Task[] {
  const inView = new Set(companyIds);
  const visible = new Set(
    projects
      .filter((p) => inView.has(p.companyId) && canViewProject(p, userId, seesAllIn(p.companyId)))
      .map((p) => p.id),
  );
  return tasks.filter((t) => inView.has(t.companyId) && visible.has(t.projectId));
}

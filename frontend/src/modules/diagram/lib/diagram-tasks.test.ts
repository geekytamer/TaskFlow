import assert from 'node:assert/strict';
import test from 'node:test';
import type { Project, Task } from '@/modules/projects/types';
import { diagramTasks } from './diagram-tasks';

const project = (id: string, companyId: string, visibility: 'Public' | 'Private' = 'Public', memberIds: string[] = []) =>
  ({ id, companyId, visibility, memberIds }) as unknown as Project;
const task = (id: string, companyId: string, projectId: string) => ({ id, companyId, projectId }) as unknown as Task;

const projects = [project('p-group', 'group'), project('p-gig', 'gig'), project('p-gig-private', 'gig', 'Private'), project('p-peak', 'peak')];
const tasks = [task('t1', 'group', 'p-group'), task('t2', 'gig', 'p-gig'), task('t3', 'gig', 'p-gig-private'), task('t4', 'peak', 'p-peak')];

test('a group open whole draws every company in view, never one outside it (separate Peak)', () => {
  const ids = diagramTasks(tasks, projects, ['group', 'gig'], 'u1', () => false).map((t) => t.id);
  assert.deepEqual(ids, ['t1', 't2']);
});

test('a private project shows only where its own company lets the person see all, or they are a member', () => {
  assert.deepEqual(diagramTasks(tasks, projects, ['gig'], 'u1', (c) => c === 'gig').map((t) => t.id), ['t2', 't3']);
  const asMember = [project('p-gig', 'gig'), project('p-gig-private', 'gig', 'Private', ['u1'])];
  assert.deepEqual(diagramTasks(tasks, asMember, ['gig'], 'u1', () => false).map((t) => t.id), ['t2', 't3']);
  assert.deepEqual(diagramTasks(tasks, asMember, ['gig'], 'u2', () => false).map((t) => t.id), ['t2'], 'not a member');
});

test('one company open: only its own tasks', () => {
  assert.deepEqual(diagramTasks(tasks, projects, ['group'], 'u1', () => true).map((t) => t.id), ['t1']);
});

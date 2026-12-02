import assert from 'node:assert/strict';
import test from 'node:test';
import { reachesAllMine, tasksByPerson, tasksInView } from './task-scope';

const t = (id: string, companyId: string, extra: object = {}) =>
  ({ id, companyId, projectId: 'p', status: 'To Do', priority: 'Medium', assignedUserIds: [], ...extra }) as any;

const base = { companyIds: ['a'], personal: false, me: 'me', practiceIds: new Set(['practice']), archivedProjectIds: new Set(['old']) };
const tasks = [t('1', 'a'), t('2', 'b', { assignedUserIds: ['me'] }), t('3', 'practice', { assignedUserIds: ['me'] }), t('4', 'a', { projectId: 'old' })];
const ids = (list: any[]) => list.map((x) => x.id);

test('a company view holds that company only, without archived projects', () => {
  assert.deepEqual(ids(tasksInView(tasks, base)), ['1']);
});
test('my tasks come from every company, never mixed with a practice company', () => {
  assert.deepEqual(ids(tasksInView(tasks, { ...base, personal: true })), ['1', '2']);
  assert.deepEqual(ids(tasksInView(tasks, { ...base, personal: true, companyIds: ['practice'] })), ['3']);
});
test('a task of a sister company I am assigned to shows among my tasks only', () => {
  const g = [t('g', 'x', { guest: true, assignedUserIds: ['me'] })];
  assert.deepEqual(ids(tasksInView(g, { ...base, personal: true })), ['g']);
  assert.deepEqual(ids(tasksInView(g, base)), []);
});
test('my tasks keep to the companies asked for', () => {
  const v = { personal: true, isGroup: true, inTree: true, filter: [] as string[] };
  assert.equal(reachesAllMine(v), true);
  assert.equal(reachesAllMine({ ...v, filter: ['a'] }), false, 'a company filter');
  assert.equal(reachesAllMine({ ...v, inTree: false }), false, 'this company only');
  assert.equal(reachesAllMine({ ...v, isGroup: false, inTree: false }), true, 'one company open');
  assert.equal(reachesAllMine({ ...v, personal: false }), false);
});
test('a project view holds that project, archived or not', () => {
  assert.deepEqual(ids(tasksInView(tasks, { ...base, projectId: 'old' })), ['4']);
});

test('by person: most overdue first, each person\'s own part decides, unassigned last', () => {
  const now = new Date('2026-12-10T10:00:00');
  const rows = tasksByPerson([
    t('x', 'a', { assignedUserIds: ['u1'], dueDate: new Date('2026-12-20') }),
    t('y', 'b', { assignedUserIds: ['u2'], dueDate: new Date('2026-12-01') }),
    t('z', 'a', { assignedUserIds: ['u1', 'u2'], dueDate: new Date('2026-12-02'), parts: [{ userId: 'u1', status: 'Done' }, { userId: 'u2', status: 'To Do' }] }),
    t('done', 'a', { assignedUserIds: ['u1'], status: 'Done' }),
    t('none', 'a'),
  ], now);
  assert.deepEqual(rows.map((r) => [r.userId, r.overdue, ids(r.open)]), [
    ['u2', 2, ['y', 'z']], ['u1', 0, ['x']], [null, 0, ['none']],
  ]);
});

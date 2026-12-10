const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { summaryPeriodStart, summaryDue, summaryItems, sendEmailSummaries } = require('../dist/email-summary');
const { NOTIFICATION_META, normalizeNotificationPrefs } = require('../dist/notifications');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

// 2026-12-10 is a Thursday. 04:00 UTC is 08:00 in Muscat.
const THU = new Date('2026-12-10T09:00:00Z');

test('weekly summaries start on Sunday at 08:00 Muscat; daily ones each morning', () => {
  assert.equal(summaryPeriodStart('weekly', THU).toISOString(), '2026-12-06T04:00:00.000Z');
  assert.equal(summaryPeriodStart('weekly', new Date('2026-12-13T03:59:00Z')).toISOString(), '2026-12-06T04:00:00.000Z');
  assert.equal(summaryPeriodStart('weekly', new Date('2026-12-13T04:00:00Z')).toISOString(), '2026-12-13T04:00:00.000Z');
  assert.equal(summaryPeriodStart('daily', THU).toISOString(), '2026-12-10T04:00:00.000Z');
  assert.equal(summaryPeriodStart('daily', new Date('2026-12-10T03:00:00Z')).toISOString(), '2026-12-09T04:00:00.000Z');
});

test('a summary is due once per period, never when off', () => {
  assert.equal(summaryDue('weekly', new Date('2026-12-10T08:00:00Z'), THU), false, 'sent this week already');
  assert.equal(summaryDue('weekly', new Date('2026-12-06T03:00:00Z'), THU), true, 'last one before Sunday morning');
  assert.equal(summaryDue('weekly', undefined, THU), true);
  assert.equal(summaryDue('daily', new Date('2026-12-10T05:00:00Z'), THU), false);
  assert.equal(summaryDue('daily', new Date('2026-12-09T05:00:00Z'), THU), true);
  assert.equal(summaryDue('off', undefined, THU), false);
});

const n = (over) => ({ id: over.id, type: 'task_due', category: 'tasks', title: 'x', entityType: 'task', entityId: 'T1', createdAt: new Date('2026-12-09T10:00:00Z'), ...over });

test('each item is in the summary once, the newest reminder; old and finished ones are left out but settled', () => {
  const items = [
    n({ id: 'a', createdAt: new Date('2026-12-08T10:00:00Z') }),
    n({ id: 'b', createdAt: new Date('2026-12-09T10:00:00Z') }),
    n({ id: 'c', entityId: 'T2' }),
    n({ id: 'old', entityId: 'T3', createdAt: new Date('2026-11-01T10:00:00Z') }),
    n({ id: 'done', entityId: 'DONE' }),
    n({ id: 'free', type: 'task_comment', entityType: undefined, entityId: undefined }),
    n({ id: 'free2', type: 'task_comment', entityType: undefined, entityId: undefined }),
  ];
  const { send, settled } = summaryItems(items, { since: new Date('2026-12-06T04:00:00Z'), resolved: (x) => x.entityId === 'DONE' });
  assert.deepEqual(send.map((x) => x.id).sort(), ['b', 'c', 'free', 'free2']);
  assert.deepEqual(settled.map((x) => x.id).sort(), ['a', 'b', 'c', 'done', 'free', 'free2', 'old']);
});

test('daily reminders are no longer emailed on their own; decisions and new tasks are', () => {
  for (const type of ['task_due', 'followup_due', 'invoice_overdue', 'low_stock']) assert.equal(NOTIFICATION_META[type].priority, 'normal', type);
  for (const type of ['vendor_bill_approval', 'po_approval', 'approval_needed', 'task_assigned']) assert.equal(NOTIFICATION_META[type].priority, 'critical', type);
});

test('the summary choice is weekly unless the person picked daily or off', () => {
  assert.equal(normalizeNotificationPrefs(undefined).summary, 'weekly');
  assert.equal(normalizeNotificationPrefs({ summary: 'daily' }).summary, 'daily');
  assert.equal(normalizeNotificationPrefs({ summary: 'off' }).summary, 'off');
  assert.equal(normalizeNotificationPrefs({ summary: 'hourly' }).summary, 'weekly');
});

const setup = () => {
  const store = new DataStore({ dbPath: path.join(makeTmpDir('taskflow-summary-'), 'taskflow.db'), seedOnEmpty: true });
  const user = store.createUser({ name: 'Jana', email: 'jana@x.example', password: 'Password1!', role: 'Employee', companyIds: ['1'], companyRoles: [{ companyId: '1', role: 'Employee' }] });
  const task = (title) => store.createTask({ companyId: '1', projectId: '', title, status: 'To Do', priority: 'Medium', assignedUserIds: [user.id], dueDate: new Date(Date.now() - 86400000) });
  const remind = (t) => store.notify({ companyId: '1', userIds: [user.id], type: 'task_due', title: `Overdue: ${t.title}`, data: { title: t.title }, entityType: 'task', entityId: t.id, link: '/tasks' });
  return { store, user, task, remind };
};

test('one summary email per person per week, without repeats or finished work', async () => {
  const { store, user, task, remind } = setup();
  const late = task('Write report');
  const finished = task('Call supplier');
  remind(late); remind(late); remind(finished);
  store.updateTask(finished.id, { status: 'Done' });
  store.setSummarySentAt(user.id, new Date(Date.now() - 8 * 86400000));
  const sent = [];
  const sender = async (input) => { sent.push(input); return { sent: true }; };
  await sendEmailSummaries(store, new Date(), sender);
  const mine = sent.filter((s) => s.to === 'jana@x.example');
  assert.equal(mine.length, 1);
  const due = mine[0].sections.find((s) => s.heading.includes('Tasks due'));
  assert.deepEqual(due.items.map((i) => i.title), ['Write report'], 'once, and not the finished one');
  assert.equal(store.listPendingDigestNotifications(user.id).length, 0, 'all of it is settled');
  sent.length = 0;
  remind(task('Another'));
  await sendEmailSummaries(store, new Date(), sender);
  assert.equal(sent.filter((s) => s.to === 'jana@x.example').length, 0, 'nothing more until next week');
});

test('a failed send is tried again after six hours, not every hour', async () => {
  const { store, user, task, remind } = setup();
  remind(task('Late one'));
  const before = new Date(Date.now() - 8 * 86400000);
  store.setSummarySentAt(user.id, before);
  const failures = new Map();
  const now = new Date();
  await sendEmailSummaries(store, now, async () => ({ sent: false, error: 'quota' }), undefined, failures);
  assert.ok(store.listPendingDigestNotifications(user.id).length > 0, 'kept for the next try');
  assert.equal(store.getSummarySentAt(user.id).getTime(), before.getTime(), 'the period is given back');
  let calls = 0;
  const ok = async (input) => { if (input.to === 'jana@x.example') calls++; return { sent: true }; };
  await sendEmailSummaries(store, new Date(now.getTime() + 60 * 60 * 1000), ok, undefined, failures);
  assert.equal(calls, 0, 'not an hour later');
  await sendEmailSummaries(store, new Date(now.getTime() + 7 * 60 * 60 * 1000), ok, undefined, failures);
  assert.equal(calls, 1, 'six hours later');
});

test('a good send is never sent twice, even if saving after it fails', async () => {
  const { store, user, task, remind } = setup();
  remind(task('Late one'));
  store.setSummarySentAt(user.id, new Date(Date.now() - 8 * 86400000));
  const mark = store.markNotificationEmailed.bind(store);
  store.markNotificationEmailed = () => { throw new Error('SQLITE_BUSY'); };
  let calls = 0;
  const ok = async (input) => { if (input.to === 'jana@x.example') calls++; return { sent: true }; };
  await sendEmailSummaries(store, new Date(), ok, undefined, new Map());
  store.markNotificationEmailed = mark;
  await sendEmailSummaries(store, new Date(Date.now() + 60 * 60 * 1000), ok, undefined, new Map());
  assert.equal(calls, 1);
});

test('off sends nothing, and turning it back on does not send weeks of old news', async () => {
  const { store, user, task, remind } = setup();
  store.setSummarySentAt(user.id, new Date(Date.now() - 30 * 86400000));
  store.updateNotificationPrefs(user.id, { ...store.getNotificationPrefs(user.id), summary: 'off' });
  remind(task('While off'));
  const sent = [];
  const ok = async (input) => { if (input.to === 'jana@x.example') sent.push(input); return { sent: true }; };
  await sendEmailSummaries(store, new Date(), ok, undefined, new Map());
  assert.equal(sent.length, 0);
  store.updateNotificationPrefs(user.id, { ...store.getNotificationPrefs(user.id), summary: 'weekly' });
  await sendEmailSummaries(store, new Date(Date.now() + 60 * 60 * 1000), ok, undefined, new Map());
  assert.equal(sent.length, 0, 'the clock kept moving while off');
});

test('people start with the summary clock set, so nobody gets one the moment this ships', () => {
  const { store, user } = setup();
  assert.ok(store.getSummarySentAt(user.id), 'a new person starts counted from now');
  const seeded = store.listUsers().find((u) => u.email);
  assert.ok(store.getSummarySentAt(seeded.id));
});

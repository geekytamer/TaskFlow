import assert from 'node:assert/strict';
import test from 'node:test';
import { navAllowed } from './nav-permissions';

test('M-11: Projects follows projects.view; Tasks stays open (own tasks are always visible)', () => {
  const none = () => false;
  assert.equal(navAllowed('/projects', none), false);
  assert.equal(navAllowed('/projects', (k) => k === 'projects.view'), true);
  assert.equal(navAllowed('/tasks', none), true);
});

test('employees and leave need more than one\'s own record', () => {
  const ownOnly = (k: string, o?: { scope?: string }) => k === 'hr.view' && (!o?.scope || o.scope === 'own');
  assert.equal(navAllowed('/hr/employees', ownOnly), false);
  assert.equal(navAllowed('/hr/leave', ownOnly), false);
  const company = (k: string) => k === 'hr.view';
  assert.equal(navAllowed('/hr/employees', company), true);
  assert.equal(navAllowed('/hr/leave', company), true);
});

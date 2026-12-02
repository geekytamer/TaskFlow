import assert from 'node:assert/strict';
import test from 'node:test';

const mine = {
  companies: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }],
  missing: [{ id: 'c', name: 'Gamma' }],
  metrics: [{ id: 'open-tasks', label: 'Open Tasks', value: 36, format: 'number' }],
  charts: [], alerts: [], activity: [], quickActions: [],
  insights: { companyId: 'g', days: 30, currency: 'OMR', variant: 'Employee', kpis: [{ id: 'tasks-done', value: 4, previous: 2, format: 'number' }] },
};

async function load(raw: unknown) {
  const originalFetch = globalThis.fetch;
  let asked = '';
  globalThis.fetch = (async (url: string) => { asked = String(url); return { ok: true, json: async () => raw }; }) as never;
  try {
    const { getGroupDashboardPayload } = await import('./dashboardService');
    return { data: await getGroupDashboardPayload('g', ['a', 'b'], 90), asked };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test('a group employee with no company-wide view gets their own work, not an empty overview', async () => {
  const { groupDashboardMode } = await import('./dashboardService');
  const { data, asked } = await load({ metrics: [], charts: [], alerts: [], activity: [], quickActions: [], perCompany: [], missing: [{ id: 'a', name: 'Alpha' }], mine });
  assert.match(asked, /scope=tree&companyIds=a%2Cb&days=90$/);
  assert.equal(groupDashboardMode(data), 'my-work');
  assert.equal(data!.mine!.payload.scope, 'personal');
  assert.equal(data!.mine!.payload.metrics[0].value, 36);
  assert.equal(data!.mine!.insights!.kpis[0].value, 4);
  assert.deepEqual(data!.mine!.missing.map((c) => c.name), ['Gamma']);
});

test('someone with a company-wide view keeps the overview; no own work anywhere keeps it too', async () => {
  const { groupDashboardMode } = await import('./dashboardService');
  const overview = (await load({ perCompany: [{ id: 'a', name: 'Alpha', metrics: [] }], mine })).data;
  assert.equal(groupDashboardMode(overview), 'overview');
  assert.ok(overview!.mine, 'their own work still comes along, for the strip on top');
  const nowhere = (await load({ perCompany: [], mine: { ...mine, companies: [] } })).data;
  assert.equal(groupDashboardMode(nowhere), 'overview', 'nothing of their own to show: the overview explains what is missing');
  const older = (await load({ perCompany: [] })).data;
  assert.equal(older!.mine, null, 'a server without it is read as none');
  assert.equal(groupDashboardMode(older), 'overview');
  assert.equal(groupDashboardMode(null), 'overview');
});

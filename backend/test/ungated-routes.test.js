const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { extractGates, loadRouteSource } = require('../dist/scripts/extract-gates');

/**
 * Routes the permission extractor finds no role check in. Each is public, an
 * authentication route, checks access per record, or is a super-admin tool.
 * A new route lands here only when its handler's role check is hidden in a
 * helper the extractor cannot see, which leaves it out of the permission map:
 * write the check inline instead, or add the route below with the reason.
 */
const KNOWN_UNGATED = new Set([
    'GET /health',
    'GET /public/invoices/:id',
    'GET /public/quotations/:id',
    'GET /public/resolve/:id',
    'GET /public/deliveries/:id',
    'GET /public/vendor-bills/:id',
    'GET /public/documents/:id',
    // Influencer agreements by their unguessable share link: read, accept with a name, or decline (only while sent).
    'GET /public/agreements/:id',
    'POST /public/agreements/:id/code',
    'POST /public/agreements/:id/accept',
    'POST /public/agreements/:id/decline',
    'POST /auth/login',
    'POST /auth/logout',
    'GET /auth/me',
    // Password links: public by nature (the one-time token is the credential), rate-limited.
    'POST /auth/forgot-password',
    'GET /auth/password-token',
    'POST /auth/set-password',
    'PUT /auth/password', // the signed-in person's own password, checked against the current one
    'GET /live', // signals only (topic names); every screen re-reads through gated routes
    'PUT /auth/me',
    'GET /notifications',
    'GET /notifications/unread-count',
    'GET /notifications/preferences',
    'POST /notifications/read-all',
    'POST /notifications/:id/read',
    'PUT /notifications/preferences',
    'GET /admin/overview',
    'GET /admin/companies',
    'GET /admin/users',
    'GET /admin/activity',
    'GET /admin/health',
    'GET /admin/tools/backup',
    'POST /admin/tools/sweep-overdue-all',
    'POST /admin/tools/recompute-commissions-all',
    'POST /admin/tools/refresh-invoice-statuses',
    'POST /admin/impersonate/:userId',
    'GET /companies',
    'GET /users',
    'GET /users/:id',
    'POST /companies',
    'GET /me/approval-delegation', // the caller's own delegation
    'GET /approvals/:docType/:docId', // gated by requireDocOrStepAccess (document's company, or the group signing off)
    'PUT /me/approval-delegation',
    'PUT /companies/:id/parent', // super admin only (requireSuperAdmin), like POST /companies
    'PUT /companies/:id/keeps-separate', // super admin only (requireSuperAdmin), like moving a company
    'PUT /users/:id/work-scope', // super admin only (requireSuperAdmin)
    // Group links: edit permission in each linked record's own company (requireLinkEdit, routes/group-links.ts).
    'POST /group-links',
    'DELETE /group-links/:kind/:id',
    'POST /users',
    'PUT /users/:id',
    'POST /users/:id/password-reset', // like PUT /users/:id: USERS_WRITE in every company the person works in
    'DELETE /companies/:id',
    'DELETE /users/:id',
    'GET /positions',
    'GET /positions/:id',
    'POST /positions',
    'PUT /positions/:id',
    'DELETE /positions/:id',
    'GET /projects',
    'GET /projects/:id',
    'GET /tasks',
    'DELETE /tasks/:id', // per record, like viewing it (requireTaskViewAccess); was misread as gated by the code after it
    'POST /tasks/mark-invoiced',
    'DELETE /time-entries/:id',
    'POST /whatsapp/webhook/:webhookToken',
    // Meta Cloud API webhook: the company's secret token in the path, and a signature made with its app secret.
    'GET /whatsapp/cloud-webhook/:webhookToken',
    'POST /whatsapp/cloud-webhook/:webhookToken',
    'POST /seed',
    // Phone notifications: the public key, and each signed-in person's own devices. No company data.
    'GET /push/public-key',
    'POST /push/subscribe',
    'POST /push/unsubscribe',
    'GET /push/devices',
    'POST /push/devices/:id/test',
    'DELETE /push/devices/:id',
    // Library files and sections: answered by documents/library-guard.ts per file or section (library-sections.test.js).
    'GET /library-files/:kind/:id/access',
    'PUT /library-files/:kind/:id/access',
    'PUT /library-files/:kind/:id/section',
    'PUT /library-files/:kind/:id/contract',
    'PUT /library-files/:kind/:id/review',
    'GET /library-files/attachment/:id/thumb',
    'PUT /library-files/:kind/:id/star',
    'POST /library-files/:kind/:id/opened',
    'PUT /library-sections/:id',
    'DELETE /library-sections/:id',
    // My leave: a person's own requests on the HR record linked to their login (always Pending).
    'GET /me/leave',
    'POST /me/leave-requests',
    // My attendance and payslips: read only, the same linked records.
    'GET /me/attendance',
    'GET /me/payslips',
    'GET /me/attendance-summary',
    'GET /me/attendance-permissions',
    'POST /me/attendance-permissions',
    'POST /me/attendance-permissions/:id/cancel',
    'GET /me/employee-files',
    'POST /me/employee-files',
    'GET /me/employee-files/:id/content',
    'DELETE /me/employee-files/:id',
    // A leave request's excuse: the person, its approvers, or HR whose reach holds the person (routes/hr.ts seesLeave).
    'GET /leave-requests/:id/file',
    // The assistant: each person's own conversations. What it does runs through the gated routes as them.
    'GET /assistant/status',
    'GET /assistant/threads',
    'GET /assistant/threads/:id',
    'DELETE /assistant/threads/:id',
    'GET /assistant/files/:id',
    'GET /assistant/progress/:requestId',
    'GET /assistant/stream/:requestId', // only the person who made the request can open its stream
]);

test('no route is ungated by accident', () => {
  const ungated = extractGates(loadRouteSource(path.join(__dirname, '..', 'src')).source).filter((r) => r.gate === 'none').map((r) => `${r.method} ${r.route}`);
  assert.deepEqual(ungated.filter((r) => !KNOWN_UNGATED.has(r)), [], 'new ungated routes');
  assert.deepEqual([...KNOWN_UNGATED].filter((r) => !ungated.includes(r)), [], 'listed routes that are now gated: remove them from the list');
});

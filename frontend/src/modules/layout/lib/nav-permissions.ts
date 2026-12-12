/**
 * The permission each navigation destination requires: a catalogue key
 * (backend authz/catalogue.ts), held in the selected company.
 *
 * Single source of truth for the sidebar, the phone tab bar, the command
 * palette, the section links and the page guards. A destination absent from
 * this map is open to every member: /tasks decides visibility per record (a
 * person always sees their own tasks), /inbox lists what each person may see (staff chats are for everyone),
 * /academy and /diagram are for everyone; /documents is too (without documents.view it is
 * only the library of the person's own task and project files); /approvals lists what each person decides or asked
 * for (a Legal team member may be an Employee).
 */
export const NAV_PERMISSIONS: Readonly<Record<string, string>> = {
  '/': 'dashboard.view',
  // Every standard role holds projects.view (own or wider), so this changes
  // nothing for them; a role with Projects = None sees no project at all, so
  // the menu entry goes too (M-11).
  '/projects': 'projects.view',
  '/sales': 'sales.view',
  '/purchases': 'purchasing.view',
  '/purchases/requisitions': 'purchasing.view',
  '/purchases/rfq': 'purchasing.view',
  '/purchases/matching': 'purchasing.view',
  '/inventory': 'inventory.view',
  '/inventory/counts': 'inventory.view',
  '/shipments': 'logistics.view',
  '/warehouse': 'inventory.view',
  '/manufacturing': 'manufacturing.view',
  '/finance': 'finance.view',
  '/crm/commissions': 'commissions.view',
  '/contacts': 'contacts.view',
  '/influencers': 'influencers.view',
  '/influencers/discover': 'discover.view',
  '/whatsapp': 'whatsapp.view',
  '/crm/opportunities': 'crm.view',
  '/crm/campaigns': 'campaigns.view',
  '/crm/followups': 'crm.view',
  '/crm/client-requests': 'portal.view',
  // Peak Flexi: reviewing applications and balances; client requests are the portal's.
  '/flexi': 'invoices.flexi_review',
  '/flexi/applications': 'invoices.flexi_review',
  '/flexi/accounts': 'invoices.flexi_review',
  '/flexi/requests': 'portal.handle_requests',
  '/flexi/leads': 'invoices.flexi_review',
  '/flexi/settings': 'invoices.flexi_review',
  '/crm/vendor-requests': 'crm.view',
  '/crm/performance': 'crm.view_performance',
  '/crm/pipeline': 'crm.view',
  '/clients': 'contacts.view_details',
  '/suppliers': 'contacts.view_details',
  '/hr/employees': 'hr.view',
  '/hr/attendance': 'hr.view_attendance',
  '/hr/leave': 'hr.view',
  '/hr/payroll': 'payroll.view',
  '/company-profile': 'settings.edit',
  '/users': 'people.manage',
  // Company settings: the panels there are the administrator's (approval rules).
  '/settings': 'settings.manage_approvals',
  // People and roles: reading them is the server's people.view_roles gate;
  // changing them (people.manage_roles) is decided on each control.
  '/settings/people': 'people.view_roles',
  '/settings/roles': 'people.view_roles',
  // /settings/group is for group administrators (GET /holding-groups), not a company key.
};

/**
 * Destinations that need more than the key: the least scope it must be held
 * at. Employees and everyone's leave are for those who see more than their own
 * record (owner 2026-12-12); a person's own HR is under My HR (/hr/me).
 */
export const NAV_SCOPES: Readonly<Record<string, 'team' | 'company'>> = {
  '/hr/employees': 'team',
  '/hr/leave': 'team',
};

export function navPermission(href: string): string | undefined {
  return NAV_PERMISSIONS[href];
}

/** Whether a destination is open, given `can` from the permissions context. */
export function navAllowed(href: string, can: (key: string, opts?: { scope?: 'own' | 'team' | 'company' | 'group' }) => boolean): boolean {
  const permission = NAV_PERMISSIONS[href];
  if (!permission) return true;
  const scope = NAV_SCOPES[href];
  return scope ? can(permission, { scope }) : can(permission);
}

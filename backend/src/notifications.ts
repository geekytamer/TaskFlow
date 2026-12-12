import type {
  SummaryFrequency,
  NotificationCategory,
  NotificationPriority,
  NotificationPrefs,
  NotificationType,
} from './types';

/**
 * Static metadata for each notification type: which preference category it
 * belongs to, and whether it's "critical" (emailed immediately) or "normal"
 * (rolled into the person's email summary, weekly by default).
 * Owner 2026-12-10: only what needs someone's decision (approvals) or is new
 * work for them (a task given to them) is emailed at once. Daily reminders of
 * the same item (task due, follow-up due, overdue invoice, low stock) go to
 * the summary, once each.
 */
export const NOTIFICATION_META: Record<
  NotificationType,
  { category: NotificationCategory; priority: NotificationPriority }
> = {
  task_assigned: { category: 'tasks', priority: 'critical' },
  task_status: { category: 'tasks', priority: 'normal' },
  task_part_done: { category: 'tasks', priority: 'normal' },
  task_mention: { category: 'tasks', priority: 'normal' },
  task_start: { category: 'tasks', priority: 'normal' },
  task_behind: { category: 'tasks', priority: 'normal' },
  task_week: { category: 'tasks', priority: 'normal' },
  project_budget: { category: 'tasks', priority: 'normal' },
  project_postponed: { category: 'tasks', priority: 'normal' },
  task_completed: { category: 'tasks', priority: 'normal' },
  task_comment: { category: 'tasks', priority: 'normal' },
  task_due: { category: 'tasks', priority: 'normal' },
  invoice_overdue: { category: 'finance', priority: 'normal' },
  invoice_payment: { category: 'finance', priority: 'normal' },
  vendor_bill_approval: { category: 'finance', priority: 'critical' },
  followup_due: { category: 'crm', priority: 'normal' },
  followup_assigned: { category: 'crm', priority: 'normal' },
  mention: { category: 'messages', priority: 'normal' },
  lead_assigned: { category: 'crm', priority: 'normal' },
  low_stock: { category: 'inventory', priority: 'normal' },
  expiry_warning: { category: 'inventory', priority: 'normal' },
  paper_expiry: { category: 'finance', priority: 'critical' },
  library_review: { category: 'tasks', priority: 'normal' },
  employee_file: { category: 'finance', priority: 'critical' },
  po_approval: { category: 'finance', priority: 'critical' },
  po_approval_result: { category: 'finance', priority: 'normal' },
  approval_needed: { category: 'finance', priority: 'critical' },
  approval_result: { category: 'finance', priority: 'normal' },
  recurring_document: { category: 'finance', priority: 'normal' },
  storage_excursion: { category: 'inventory', priority: 'critical' },
  storage_reading_due: { category: 'inventory', priority: 'normal' },
  shipment_due: { category: 'inventory', priority: 'normal' },
  message_received: { category: 'messages', priority: 'normal' },
  thread_assigned: { category: 'messages', priority: 'normal' },
  response_overdue: { category: 'messages', priority: 'normal' },
  whatsapp_assigned: { category: 'messages', priority: 'normal' },
};

/**
 * The module each notification belongs to. A company that switched the module
 * off gets none of them (permissions/company-modules.ts). Typed against every
 * notification type, so a new type cannot be added without choosing one.
 */
export const NOTIFICATION_MODULES: Record<NotificationType, string> = {
  task_assigned: 'tasks',
  task_status: 'tasks',
  task_part_done: 'tasks',
  task_mention: 'tasks',
  task_start: 'tasks',
  task_behind: 'tasks',
  task_week: 'tasks',
  project_budget: 'tasks',
  project_postponed: 'tasks',
  task_completed: 'tasks',
  task_comment: 'tasks',
  task_due: 'tasks',
  invoice_overdue: 'invoices',
  invoice_payment: 'invoices',
  vendor_bill_approval: 'vendor-bills',
  followup_due: 'crm',
  followup_assigned: 'crm',
  mention: 'contacts',
  lead_assigned: 'contacts',
  low_stock: 'inventory',
  expiry_warning: 'inventory',
  paper_expiry: 'documents',
  library_review: 'documents',
  employee_file: 'hr',
  po_approval: 'purchasing',
  po_approval_result: 'purchasing',
  // Approvals cover many modules; they ride on settings, which is always on.
  approval_needed: 'settings',
  approval_result: 'settings',
  recurring_document: 'invoices',
  storage_excursion: 'inventory',
  storage_reading_due: 'inventory',
  shipment_due: 'inventory',
  message_received: 'contacts',
  thread_assigned: 'contacts',
  response_overdue: 'contacts',
  whatsapp_assigned: 'whatsapp',
};

export const SUMMARY_FREQUENCIES: SummaryFrequency[] = ['weekly', 'daily', 'off'];

export const NOTIFICATION_CATEGORIES: NotificationCategory[] = ['tasks', 'finance', 'crm', 'inventory', 'messages'];

/**
 * Everything on by default — users opt out in preferences. Messages skip email:
 * a chat is answered in the inbox, not from a mailbox.
 */
export function defaultNotificationPrefs(): NotificationPrefs {
  return {
    tasks: { inApp: true, email: true, push: true },
    finance: { inApp: true, email: true, push: true },
    crm: { inApp: true, email: true, push: true },
    inventory: { inApp: true, email: true, push: true },
    messages: { inApp: true, email: false, push: true },
    pushPreview: true,
    summary: 'weekly',
  };
}

/** Coerce a stored/partial prefs blob into a complete, valid prefs object. */
export function normalizeNotificationPrefs(raw: unknown): NotificationPrefs {
  const base = defaultNotificationPrefs();
  if (!raw || typeof raw !== 'object') return base;
  const input = raw as Record<string, unknown>;
  for (const category of NOTIFICATION_CATEGORIES) {
    const entry = input[category];
    if (entry && typeof entry === 'object') {
      const e = entry as Record<string, unknown>;
      const fallback = base[category];
      base[category] = {
        inApp: typeof e.inApp === 'boolean' ? e.inApp : fallback.inApp,
        email: typeof e.email === 'boolean' ? e.email : fallback.email,
        push: typeof e.push === 'boolean' ? e.push : fallback.push,
      };
    }
  }
  base.pushPreview = input.pushPreview !== false;
  base.summary = SUMMARY_FREQUENCIES.includes(input.summary as SummaryFrequency) ? (input.summary as SummaryFrequency) : 'weekly';
  return base;
}

import { apiFetch } from '@/lib/api-client';

export type NotificationCategory = 'tasks' | 'finance' | 'crm' | 'inventory' | 'messages';
export type NotificationPriority = 'critical' | 'normal';

export interface AppNotification {
  id: string;
  companyId: string;
  userId: string;
  category: NotificationCategory;
  type: string;
  priority: NotificationPriority;
  title: string;
  body?: string;
  link?: string;
  entityType?: string;
  entityId?: string;
  /** Structured params for client-side localization (title/body are the fallback). */
  data?: Record<string, string | number> & { tKey?: string; bKey?: string };
  readAt?: Date;
  emailedAt?: Date;
  createdAt: Date;
}

/**
 * Localized title/body for a notification. Uses the structured `data` (a `tKey`/
 * `bKey` plus interpolation params) when present, falling back to the stored
 * English title/body for older rows or untemplated types.
 */
export function localizeNotification(
  n: AppNotification,
  t: (key: string, fallback?: string, params?: Record<string, string | number>) => string,
): { title: string; body?: string } {
  const d = n.data;
  const title = d?.tKey ? t(d.tKey, n.title, d) : n.title;
  const body = d?.bKey ? t(d.bKey, n.body ?? '', d) : n.body;
  return { title, body };
}

export interface NotificationChannelPref {
  inApp: boolean;
  email: boolean;
  /** Phone notifications on this person's devices. */
  push: boolean;
}

export type NotificationPrefs = Record<NotificationCategory, NotificationChannelPref> & {
  /** Show the start of a client's message on the lock screen. */
  pushPreview: boolean;
  /** The email summary: weekly (Sunday 08:00), daily (08:00) or off. */
  summary: SummaryFrequency;
};

export type SummaryFrequency = 'weekly' | 'daily' | 'off';

export const NOTIFICATION_CATEGORIES: NotificationCategory[] = ['tasks', 'finance', 'crm', 'inventory', 'messages'];

const toDate = (v: any) => (v ? new Date(v) : undefined);

function mapNotification(raw: any): AppNotification {
  return {
    ...raw,
    readAt: toDate(raw.readAt),
    emailedAt: toDate(raw.emailedAt),
    createdAt: toDate(raw.createdAt) ?? new Date(),
  };
}

export async function getNotifications(
  options: { unreadOnly?: boolean; limit?: number } = {},
): Promise<AppNotification[]> {
  const params = new URLSearchParams();
  if (options.unreadOnly) params.set('unreadOnly', 'true');
  if (options.limit) params.set('limit', String(options.limit));
  const query = params.toString() ? `?${params.toString()}` : '';
  const data = await apiFetch<any[]>(`/notifications${query}`);
  return data.map(mapNotification);
}

export async function getUnreadCount(): Promise<number> {
  const data = await apiFetch<{ count: number }>('/notifications/unread-count');
  return data.count ?? 0;
}

/** Lets independent components (e.g. the header bell) refresh after a change. */
export const NOTIFICATIONS_CHANGED_EVENT = 'taskflow-notifications-changed';
function emitNotificationsChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT));
  }
}

export async function markNotificationRead(id: string): Promise<void> {
  await apiFetch(`/notifications/${id}/read`, { method: 'POST' });
  emitNotificationsChanged();
}

export async function markAllNotificationsRead(): Promise<number> {
  const data = await apiFetch<{ updated: number }>('/notifications/read-all', { method: 'POST' });
  emitNotificationsChanged();
  return data.updated ?? 0;
}

export async function getNotificationPrefs(): Promise<NotificationPrefs> {
  return apiFetch<NotificationPrefs>('/notifications/preferences');
}

export async function updateNotificationPrefs(prefs: NotificationPrefs): Promise<NotificationPrefs> {
  return apiFetch<NotificationPrefs>('/notifications/preferences', {
    method: 'PUT',
    body: JSON.stringify(prefs),
  });
}

export const getPushKey = () => apiFetch<{ enabled: boolean; publicKey?: string }>('/push/public-key');
export const subscribePush = (subscription: PushSubscriptionJSON) =>
  apiFetch<{ subscribed: boolean }>('/push/subscribe', { method: 'POST', body: JSON.stringify(subscription) });
export const unsubscribePush = (endpoint: string) =>
  apiFetch<void>('/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint }) });

/** A device that gets this person's phone notifications; `current` is the one asking. */
export interface PushDevice { id: string; label: string; lastSentAt: string | null; createdAt: string; current: boolean }
export const listPushDevices = (currentEndpoint?: string) =>
  apiFetch<PushDevice[]>(`/push/devices${currentEndpoint ? `?endpoint=${encodeURIComponent(currentEndpoint)}` : ''}`);
export const testPushDevice = (id: string) =>
  apiFetch<{ delivered: boolean; removed: boolean }>(`/push/devices/${encodeURIComponent(id)}/test`, { method: 'POST' });
export const removePushDevice = (id: string) =>
  apiFetch<void>(`/push/devices/${encodeURIComponent(id)}`, { method: 'DELETE' });

import type { AppData, ReminderSyncResult } from '@astro-guru/domain';

/** expo-notifications has no web support; the web app has its own in-tab reminders. */
export const notificationsSupported = false;
export type PermissionState = 'granted' | 'denied' | 'undetermined';
export async function getPermission(): Promise<PermissionState> {
  return 'denied';
}
export async function requestPermission(): Promise<PermissionState> {
  return 'denied';
}
export function lastReminderSync(): ReminderSyncResult | null {
  return null;
}
export function onReminderSync(_listener: (r: ReminderSyncResult) => void): () => void {
  return () => {};
}
export async function rescheduleReminders(_data: AppData): Promise<ReminderSyncResult> {
  return { status: 'cleared' };
}

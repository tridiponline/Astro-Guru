import type { AppData } from '@astro-guru/domain';

/** expo-notifications has no web support; the web app has its own in-tab reminders. */
export const notificationsSupported = false;
export type PermissionState = 'granted' | 'denied' | 'undetermined';
export async function getPermission(): Promise<PermissionState> {
  return 'denied';
}
export async function requestPermission(): Promise<PermissionState> {
  return 'denied';
}
export async function rescheduleReminders(_data: AppData): Promise<number> {
  return 0;
}

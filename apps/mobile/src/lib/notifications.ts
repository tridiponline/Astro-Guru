import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { createReminderSync, type AppData, type ReminderPort, type ReminderSyncResult } from '@astro-guru/domain';
import { formatNotification, lookup } from '@astro-guru/i18n';

const CHANNEL_ID = 'reminders';

export const notificationsSupported = true;

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

export type PermissionState = 'granted' | 'denied' | 'undetermined';

let channel: Promise<unknown> | null = null;
/**
 * Android: the named "Reminders" channel, created once per launch and before
 * any permission prompt or schedule (Android 13+ prompts only once a channel
 * exists; below 13 permission is granted without a prompt, so the channel
 * must not depend on it; audit NOTIF-14).
 */
function ensureChannel(): Promise<unknown> {
  if (Platform.OS !== 'android') return Promise.resolve();
  channel ??= Notifications.setNotificationChannelAsync(CHANNEL_ID, { name: 'Reminders', importance: AndroidImportance.DEFAULT }).catch((e: unknown) => {
    channel = null;
    throw e;
  });
  return channel;
}

export async function getPermission(): Promise<PermissionState> {
  const p = await Notifications.getPermissionsAsync();
  return p.granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied';
}

export async function requestPermission(): Promise<PermissionState> {
  await ensureChannel();
  const p = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: false, allowSound: true } });
  return p.granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied';
}

const port: ReminderPort = {
  async permission() {
    await ensureChannel();
    return getPermission();
  },
  cancelAll: () => Notifications.cancelAllScheduledNotificationsAsync(),
  async schedule(r) {
    await Notifications.scheduleNotificationAsync({
      identifier: r.id,
      // The date and zone let a tap open the day the reminder is about.
      content: { title: r.title, body: r.body, data: { date: r.date, timeZone: r.timeZone, kind: r.kind } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.fireAtMs, channelId: CHANNEL_ID },
    });
  },
};

/**
 * Serialized, plan-first sync of the OS queue (see createReminderSync): a
 * week ahead, at most 60 pending (iOS keeps 64), ending with an "open the
 * app" notice. Quiet hours are judged in the device's zone, so travellers are
 * not woken by their home city's reminders.
 */
const sync = createReminderSync(port, {
  render: (n, data) => ({
    title: lookup(data.preferences.language, 'app.name'),
    body: formatNotification(n, { locale: data.preferences.language, timeZone: n.timeZone, hour12: data.preferences.timeFormat === '12h' }),
  }),
  deviceZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
});

let last: ReminderSyncResult | null = null;
const listeners = new Set<(r: ReminderSyncResult) => void>();

/** The outcome of the latest finished sync (for Settings: what is scheduled, until when, or what failed). */
export function lastReminderSync(): ReminderSyncResult | null {
  return last;
}
export function onReminderSync(listener: (r: ReminderSyncResult) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Bring the OS queue in line with the app document. Called whenever the
 * document changes and when the app comes to the foreground; an unchanged
 * plan touches nothing, and a newer call overtakes an older one.
 */
export async function rescheduleReminders(data: AppData): Promise<ReminderSyncResult> {
  const r = await sync.request(data);
  if (r.status !== 'superseded') {
    last = r;
    for (const l of listeners) l(r);
  }
  return r;
}

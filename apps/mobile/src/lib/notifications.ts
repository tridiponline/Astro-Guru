import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { addDays, computePanchang, localDateOf } from '@astro-guru/astrology-engine';
import { planNotifications, type AppData } from '@astro-guru/domain';
import { formatNotification, lookup } from '@astro-guru/i18n';

const CHANNEL_ID = 'reminders';
/** Plan a week ahead; iOS keeps at most 64 pending local notifications (the planner caps at 60). */
const HORIZON_DAYS = 7;

export const notificationsSupported = true;

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

export type PermissionState = 'granted' | 'denied' | 'undetermined';

export async function getPermission(): Promise<PermissionState> {
  const p = await Notifications.getPermissionsAsync();
  return p.granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied';
}

export async function requestPermission(): Promise<PermissionState> {
  if (Platform.OS === 'android') {
    // Android 13+ shows the prompt only once a channel exists.
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, { name: 'Reminders', importance: AndroidImportance.DEFAULT });
  }
  const p = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: false, allowSound: true } });
  return p.granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied';
}

/**
 * Replace all scheduled reminders with the plan for the next week. Called
 * whenever rules, place or display preferences change and when the app
 * comes to the foreground, so the OS queue never goes stale for long.
 */
export async function rescheduleReminders(data: AppData, now = Date.now()): Promise<number> {
  await Notifications.cancelAllScheduledNotificationsAsync();
  const place = data.preferences.place;
  if (!place || !data.notificationRules.some((r) => r.enabled)) return 0;
  if ((await getPermission()) !== 'granted') return 0;

  const today = localDateOf(now, place.timeZone);
  const days = Array.from({ length: HORIZON_DAYS + 2 }, (_, i) =>
    computePanchang({ date: addDays(today, i - 1), location: place, timeZone: place.timeZone, options: { riseSet: data.preferences.riseSet } }),
  );
  const plan = planNotifications({ rules: data.notificationRules, days, now, quietHours: data.preferences.quietHours });
  const locale = data.preferences.language;
  const opts = { locale, timeZone: place.timeZone, hour12: data.preferences.timeFormat === '12h' };
  for (const n of plan) {
    await Notifications.scheduleNotificationAsync({
      identifier: n.id,
      content: { title: lookup(locale, 'app.name'), body: formatNotification(n, opts) },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: n.fireAtMs, channelId: CHANNEL_ID },
    });
  }
  return plan.length;
}

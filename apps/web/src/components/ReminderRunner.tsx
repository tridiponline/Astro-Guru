'use client';

import { useEffect, useState } from 'react';
import { addDays, computePanchang, localDateOf } from '@astro-guru/astrology-engine';
import { planNotifications } from '@astro-guru/domain';
import { formatNotification, lookup } from '@astro-guru/i18n';
import { useAppStore } from '@/lib/store';

const RESCHEDULE_MS = 6 * 60 * 60 * 1000;

/**
 * Web reminders: while a tab is open, shows the notifications planned by
 * @astro-guru/domain for the next few hours. Nothing runs unless the user
 * enabled a rule and granted notification permission; nothing leaves the
 * device. The mobile app schedules the same plan with the OS instead.
 */
export function ReminderRunner() {
  const hydrated = useAppStore((s) => s.hydrated);
  const rules = useAppStore((s) => s.notificationRules);
  const prefs = useAppStore((s) => s.preferences);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const place = prefs.place;
    if (!hydrated || !place || !rules.some((r) => r.enabled)) return;
    if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') return;

    const now = Date.now();
    const today = localDateOf(now, place.timeZone);
    // Yesterday through tomorrow+1 so eve-of-tithi and post-midnight periods are covered.
    const days = [-1, 0, 1, 2].map((i) =>
      computePanchang({ date: addDays(today, i), location: place, timeZone: place.timeZone, options: { riseSet: prefs.riseSet } }),
    );
    const plan = planNotifications({ rules, days, now, horizonMs: RESCHEDULE_MS + 60_000, quietHours: prefs.quietHours });
    const timers = plan.map((n) =>
      window.setTimeout(() => {
        const body = formatNotification(n, { locale: prefs.language, timeZone: place.timeZone, hour12: prefs.timeFormat === '12h' });
        // The tag de-duplicates across tabs showing the same reminder.
        new Notification(lookup(prefs.language, 'app.name'), { body, tag: n.id, lang: prefs.language });
      }, Math.max(0, n.fireAtMs - now)),
    );
    const again = window.setTimeout(() => setTick((x) => x + 1), RESCHEDULE_MS);
    return () => {
      timers.forEach(clearTimeout);
      clearTimeout(again);
    };
  }, [hydrated, rules, prefs, tick]);

  return null;
}

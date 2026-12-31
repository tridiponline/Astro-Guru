/**
 * Origin of the Astro Guru API (apps/api), inlined at build time from
 * EXPO_PUBLIC_API_URL. Only the companion uses it: every calculation runs on
 * the device. An Android emulator reaches the host computer at 10.0.2.2.
 */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8787').replace(/\/$/, '');

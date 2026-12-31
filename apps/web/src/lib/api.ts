/**
 * Origin of the Astro Guru API (apps/api). Inlined at build time, so set
 * NEXT_PUBLIC_API_URL before `next build`. Only the companion uses it: every
 * calculation runs in the browser.
 */
export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8787').replace(/\/$/, '');

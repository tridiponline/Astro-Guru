import { parseCivilDate } from '@astro-guru/astrology-engine';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar date inside the supported range (1900–2100). */
export function isSupportedDate(s: string | null | undefined): s is string {
  if (!s || !DATE_RE.test(s) || s < '1900-01-01' || s > '2100-12-31') return false;
  try {
    parseCivilDate(s);
    return true;
  } catch {
    return false;
  }
}

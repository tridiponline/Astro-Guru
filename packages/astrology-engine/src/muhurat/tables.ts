/**
 * Traditional groupings used by the Muhurat planner. Only classifications
 * that are stated identically across classical and contemporary sources are
 * included; activity-specific nakshatra or lagna rules are deliberately not
 * encoded (see docs/FEATURE_REGISTER.md, MUH-02).
 */

/**
 * Five-fold tithi classification by number within the paksha (1–15):
 * Nanda 1/6/11, Bhadra 2/7/12, Jaya 3/8/13, Rikta 4/9/14, Purna 5/10/15.
 * Source: classical muhurta texts (e.g. Muhurta Chintamani, Shubhashubha
 * prakarana), reproduced in most printed Panchangs. Rikta ("empty") tithis
 * are conventionally avoided for auspicious beginnings.
 */
export const TITHI_GROUPS = {
  nanda: [1, 6, 11],
  bhadra: [2, 7, 12],
  jaya: [3, 8, 13],
  rikta: [4, 9, 14],
  purna: [5, 10, 15],
} as const;
export type TithiGroup = keyof typeof TITHI_GROUPS;

/**
 * Tithi numbers (1–30, both pakshas) in a group. Amavasya (30) is left out:
 * sources discuss it on its own rather than as a Purna tithi, so the planner
 * offers it as a separate choice.
 */
export function tithiNumbersInGroup(group: TithiGroup): number[] {
  return TITHI_GROUPS[group].flatMap((n) => [n, n + 15]).filter((n) => n !== 30);
}

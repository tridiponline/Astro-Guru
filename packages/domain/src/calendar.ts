/** Calendar helpers shared by the web and mobile month grids. */

/** Day within the paksha (1–15) for a tithi number 1–30: Krishna Pratipada (16) is day 1. */
export function pakshaDayNumber(tithiNumber: number): number {
  return tithiNumber > 15 ? tithiNumber - 15 : tithiNumber;
}

/** Tithi number within its paksha (1–15) for a tithi numbered 1–30 (Shukla 1–15, Krishna 16–30). */
export function pakshaDayNumber(tithiNumber: number): number {
  return tithiNumber > 15 ? tithiNumber - 15 : tithiNumber;
}

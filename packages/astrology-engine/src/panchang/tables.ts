/**
 * Traditional tables used by the Panchang. Each table is defined once, with
 * the rule it encodes and where it comes from, so the UI can show its
 * provenance. Keys are stable ASCII identifiers; display names (Sanskrit,
 * Hindi, English) live in @astro-guru/i18n.
 */

export const GRAHAS = ['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn', 'rahu', 'ketu'] as const;
export type Graha = (typeof GRAHAS)[number];

/** Tithi names within a paksha (1–14), then purnima (Shukla 15) / amavasya (Krishna 15). */
export const TITHI_KEYS = [
  'pratipada',
  'dwitiya',
  'tritiya',
  'chaturthi',
  'panchami',
  'shashthi',
  'saptami',
  'ashtami',
  'navami',
  'dashami',
  'ekadashi',
  'dwadashi',
  'trayodashi',
  'chaturdashi',
  'purnima',
  'amavasya',
] as const;
export type TithiKey = (typeof TITHI_KEYS)[number];

/** Tithi key for tithi number 1–30 (1–15 Shukla, 16–30 Krishna). */
export function tithiKey(number: number): TithiKey {
  if (number === 15) return 'purnima';
  if (number === 30) return 'amavasya';
  return TITHI_KEYS[(number - 1) % 15]!;
}

export const NAKSHATRA_KEYS = [
  'ashwini',
  'bharani',
  'krittika',
  'rohini',
  'mrigashira',
  'ardra',
  'punarvasu',
  'pushya',
  'ashlesha',
  'magha',
  'purva-phalguni',
  'uttara-phalguni',
  'hasta',
  'chitra',
  'swati',
  'vishakha',
  'anuradha',
  'jyeshtha',
  'mula',
  'purva-ashadha',
  'uttara-ashadha',
  'shravana',
  'dhanishta',
  'shatabhisha',
  'purva-bhadrapada',
  'uttara-bhadrapada',
  'revati',
] as const;
export type NakshatraKey = (typeof NAKSHATRA_KEYS)[number];

/** Vimshottari dasha lords in nakshatra order (repeats every 9 nakshatras). */
export const VIMSHOTTARI_ORDER: readonly Graha[] = ['ketu', 'venus', 'sun', 'moon', 'mars', 'rahu', 'jupiter', 'saturn', 'mercury'];
/** Vimshottari mahadasha lengths in years (total 120). */
export const VIMSHOTTARI_YEARS: Readonly<Record<Graha, number>> = {
  ketu: 7,
  venus: 20,
  sun: 6,
  moon: 10,
  mars: 7,
  rahu: 18,
  jupiter: 16,
  saturn: 19,
  mercury: 17,
};

export function nakshatraLord(index0: number): Graha {
  return VIMSHOTTARI_ORDER[index0 % 9]!;
}

export const YOGA_KEYS = [
  'vishkambha',
  'priti',
  'ayushman',
  'saubhagya',
  'shobhana',
  'atiganda',
  'sukarma',
  'dhriti',
  'shula',
  'ganda',
  'vriddhi',
  'dhruva',
  'vyaghata',
  'harshana',
  'vajra',
  'siddhi',
  'vyatipata',
  'variyan',
  'parigha',
  'shiva',
  'siddha',
  'sadhya',
  'shubha',
  'shukla',
  'brahma',
  'indra',
  'vaidhriti',
] as const;
export type YogaKey = (typeof YOGA_KEYS)[number];

/**
 * Karanas: 60 half-tithis per lunar month. The first half of Shukla Pratipada
 * is Kimstughna; the next 56 cycle through the 7 movable karanas 8 times;
 * the last three half-tithis are Shakuni, Chatushpada and Naga.
 */
export const MOVABLE_KARANAS = ['bava', 'balava', 'kaulava', 'taitila', 'gara', 'vanija', 'vishti'] as const;
export const KARANA_KEYS = [...MOVABLE_KARANAS, 'kimstughna', 'shakuni', 'chatushpada', 'naga'] as const;
export type KaranaKey = (typeof KARANA_KEYS)[number];

export function karanaKey(index0: number): KaranaKey {
  if (index0 === 0) return 'kimstughna';
  if (index0 === 57) return 'shakuni';
  if (index0 === 58) return 'chatushpada';
  if (index0 === 59) return 'naga';
  return MOVABLE_KARANAS[(index0 - 1) % 7]!;
}

export const RASHI_KEYS = [
  'mesha',
  'vrishabha',
  'mithuna',
  'karka',
  'simha',
  'kanya',
  'tula',
  'vrishchika',
  'dhanu',
  'makara',
  'kumbha',
  'meena',
] as const;
export type RashiKey = (typeof RASHI_KEYS)[number];

export const RASHI_LORDS: readonly Graha[] = [
  'mars',
  'venus',
  'mercury',
  'moon',
  'sun',
  'mercury',
  'venus',
  'mars',
  'jupiter',
  'saturn',
  'saturn',
  'jupiter',
];

export const VARA_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
export type VaraKey = (typeof VARA_KEYS)[number];
export const VARA_LORDS: readonly Graha[] = ['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn'];

export const LUNAR_MONTH_KEYS = [
  'chaitra',
  'vaishakha',
  'jyeshtha',
  'ashadha',
  'shravana',
  'bhadrapada',
  'ashwin',
  'kartika',
  'margashirsha',
  'pausha',
  'magha',
  'phalguna',
] as const;
export type LunarMonthKey = (typeof LUNAR_MONTH_KEYS)[number];

/** Vedic ritus by pairs of lunar months starting with Chaitra. */
export const RITU_KEYS = ['vasanta', 'grishma', 'varsha', 'sharad', 'hemanta', 'shishira'] as const;
export type RituKey = (typeof RITU_KEYS)[number];

/**
 * Daytime (sunrise→sunset) divided into 8 equal parts. Which part is Rahu
 * Kaal, Yamaganda and Gulika Kaal depends on the weekday (Sunday first).
 * Source: the standard South-Indian kalam table reproduced in all modern
 * almanacs (e.g. Rahu Kaal: Mon 2, Sat 3, Fri 4, Wed 5, Thu 6, Tue 7, Sun 8).
 */
export const RAHU_KAAL_PART: readonly number[] = [8, 2, 7, 5, 6, 4, 3];
export const YAMAGANDA_PART: readonly number[] = [5, 4, 3, 2, 1, 7, 6];
export const GULIKA_PART: readonly number[] = [7, 6, 5, 4, 3, 2, 1];

/**
 * Dur Muhurtam: inauspicious muhurtas (1/15 of day or night) by weekday.
 * Day muhurtas are counted from sunrise, night muhurtas from sunset.
 * Source: the weekday Dur Muhurta table of Muhurta Chintamani tradition as
 * reproduced by modern Drik-style almanacs. Flagged for expert review in
 * docs/FEATURE_REGISTER.md.
 */
export const DUR_MUHURTAM: ReadonlyArray<ReadonlyArray<{ part: 'day' | 'night'; muhurta: number }>> = [
  [{ part: 'day', muhurta: 14 }],
  [
    { part: 'day', muhurta: 9 },
    { part: 'day', muhurta: 12 },
  ],
  [
    { part: 'day', muhurta: 4 },
    { part: 'night', muhurta: 7 },
  ],
  [{ part: 'day', muhurta: 8 }],
  [
    { part: 'day', muhurta: 6 },
    { part: 'day', muhurta: 12 },
  ],
  [
    { part: 'day', muhurta: 4 },
    { part: 'day', muhurta: 9 },
  ],
  [
    { part: 'day', muhurta: 1 },
    { part: 'day', muhurta: 2 },
  ],
];

/**
 * Planetary hour (hora) order: descending geocentric period
 * (Saturn → Moon) read cyclically from the Sun. The first hora after sunrise
 * belongs to the weekday lord; each following hora takes the next planet.
 */
export const HORA_ORDER: readonly Graha[] = ['sun', 'venus', 'mercury', 'moon', 'saturn', 'jupiter', 'mars'];

/**
 * Choghadiya: day and night each split into 8 equal parts. Each part is named
 * after the planet ruling it: Sun → Udveg, Venus → Char, Mercury → Labh,
 * Moon → Amrit, Saturn → Kaal, Jupiter → Shubh, Mars → Rog.
 * Day: starts with the weekday lord and advances one step in HORA_ORDER.
 * Night: starts with the lord of the weekday four days later and advances
 * five steps in HORA_ORDER. (Gives e.g. Sunday day: Udveg, Char, Labh,
 * Amrit, Kaal, Shubh, Rog, Udveg; Sunday night: Shubh, Amrit, Char, Rog,
 * Kaal, Labh, Udveg, Shubh — the standard published table.)
 */
export const CHOGHADIYA_BY_GRAHA: Readonly<Partial<Record<Graha, ChoghadiyaKey>>> = {
  sun: 'udveg',
  venus: 'char',
  mercury: 'labh',
  moon: 'amrit',
  saturn: 'kaal',
  jupiter: 'shubh',
  mars: 'rog',
};
export const CHOGHADIYA_KEYS = ['udveg', 'char', 'labh', 'amrit', 'kaal', 'shubh', 'rog'] as const;
export type ChoghadiyaKey = (typeof CHOGHADIYA_KEYS)[number];

export type Quality = 'auspicious' | 'neutral' | 'inauspicious';
export const CHOGHADIYA_QUALITY: Readonly<Record<ChoghadiyaKey, Quality>> = {
  amrit: 'auspicious',
  shubh: 'auspicious',
  labh: 'auspicious',
  char: 'neutral',
  udveg: 'inauspicious',
  kaal: 'inauspicious',
  rog: 'inauspicious',
};

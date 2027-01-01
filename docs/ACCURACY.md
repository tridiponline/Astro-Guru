# Calculation accuracy

Astro Guru's astronomical results are verified against two independent
references. Fixtures live in
`packages/astrology-engine/test/fixtures/reference/` with the exact request
URL and retrieval time; refresh them with `npm run fixtures:refresh`
(needs network). Tests never use the network.

| Reference | What it checks | Fixture |
| --- | --- | --- |
| US Naval Observatory API v4 | Sun and Moon rise/set (16 places × 7 dates), moon phases 2025–2027, equinoxes/solstices 2025–2027 | `usno-*.json` |
| NASA/JPL Horizons, DE441 | Apparent geocentric ecliptic-of-date longitudes of Sun, Moon, Mercury…Pluto at 30 instants 1900–2050; hourly Sun/Moon for three week-long windows in 2026; the Moon's osculating ascending node (J2000 ecliptic) at the same 30 instants | `horizons-*.json` |
| Meeus, *Astronomical Algorithms* (2nd ed.), Example 22.a | Mean lunar node Ω = 11.2531° on 1987-04-10 0h TD | in `test/kundli.test.ts` |

Places cover India (5 cities), Kathmandu (UTC+5:45), Dubai, Singapore, DST
zones in Europe and North America, the southern hemisphere (Johannesburg,
Sydney), high latitude (Reykjavik) and polar day/night (Tromsø).

## Measured agreement (captured 2026-12-31)

| Quantity | n | Max error | Mean error | Test tolerance | Notes |
| --- | --- | --- | --- | --- | --- |
| Sunrise / sunset vs USNO | 220 | 30.3 s | 15.2 s | 45 s | USNO rounds to the minute (±30 s) — the engine is within rounding everywhere. Polar day/night detected at every Tromsø date. |
| Moonrise / moonset vs USNO | 205 | 30.6 s | 15.0 s | 45 s | Same rounding. |
| Moon phases vs USNO | 148 | 35.4 s | 15.1 s | 45 s | New/full moon = Amavasya/Purnima tithi ends. |
| Equinox / solstice vs USNO | 12 | 60.5 s | 27.6 s | 90 s | The Sun moves ≈ 24 s of time per arcsecond; engine solar error ≤ 2″ (≈ 49 s) plus USNO rounding (30 s) gives the 90 s budget. |
| Sun longitude vs DE441 | 30 | 1.9″ | 0.6″ | 3″ | |
| Moon longitude vs DE441 | 30 | 12.9″ | 2.9″ | 15″ | Worst at 2050; ≈ 3″ near the present. |
| Mercury / Venus / Mars | 30 each | 6.9″ / 11.8″ / 6.9″ | 2.3″ / 2.7″ / 1.6″ | 10″ / 15″ / 10″ | |
| Jupiter / Saturn | 30 each | 6.9″ / 10.2″ | 2.9″ / 2.8″ | 10″ / 15″ | |
| Uranus / Neptune / Pluto | 30 each | 10.8″ / 18.0″ / 4.8″ | 3.4″ / 9.1″ / 2.1″ | 15″ / 25″ / 10″ | |
| Tithi ends vs DE441 | 23 | 9.3 s | 6.8 s | 20 s | Engine boundary instant evaluated with interpolated JPL Sun/Moon. |
| Karana ends vs DE441 | 34 | 9.9 s | 7.0 s | 20 s | |
| Nakshatra ends vs DE441 | 23 | 6.4 s | 5.0 s | 20 s | Uses the engine's Lahiri ayanamsa on JPL longitudes. |
| Yoga ends vs DE441 | 23 | 6.5 s | 3.7 s | 20 s | Same. |
| Moon osculating node vs DE441 | 30 | 10.4″ | — | 15″ | True (osculating) Rahu, compared on the J2000 ecliptic (Horizons' frame for elements); the of-date rotation is the same one the longitude checks above exercise. |
| Mean node vs Meeus Ex. 22.a | 1 | 0.00001° | — | 0.0001° | Meeus gives four decimals. |
| Ascendant / midheaven | 1,000 random + 500 polar | < 0.0001° altitude | — | 0.0001° | Property tests: the computed ascendant lies on the eastern horizon (azimuth between 0° and 180°) and the midheaven on the meridian, by astronomy-engine's own horizon transform, at random instants 1900–2100 and latitudes uniform in ±85° (about a fifth of them inside a polar circle), plus 500 instants at 67°–85° N and S where the polar-circle rule below is exercised. |

For scale: 1″ of Moon longitude ≈ 2 s of time; an error of 1′ (60″) in the
Moon would move a nakshatra boundary by about 2 minutes. Displayed times are
rounded to the minute in the UI.

## What is *not* independently verifiable here

- **Ayanamsa.** The sidereal zodiac is a convention, not an observable. The
  engine implements Lahiri from its published definition (23°15′00.658″ on
  1956-03-21, Indian Astronomical Ephemeris; the Swiss Ephemeris anchor) and
  IAU 2006 precession. Checks: the anchor is reproduced to 0.04″, J2000 mean
  value is 23.857056° (Swiss Ephemeris: 23.8571°), and Spica's sidereal
  longitude is 179.984° (Lahiri places Chitra ≈ 1′ short of 180°).
  Different almanacs' "Lahiri" implementations differ by up to ~1′, which
  shifts nakshatra/yoga/sankranti instants by up to a few minutes and
  sankranti by up to ~25 minutes. The Panchang's `method` block states the
  ayanamsa value used so users can compare.
- **Kundli conventions.** Whole-sign houses, the navamsa counting rule
  (checked against its classical statement for all 108 padas) and the
  Vimshottari periods are definitions. The dasha year length is a convention
  (Julian 365.25 days by default; tropical and 360-day savana years are
  options) and is named in every result. A local birth time that clocks
  skipped (spring forward) is read with the offset in force just before the
  change; a time that happened twice (fall back) uses the earlier
  occurrence. Both cases are flagged to the user. Without a birth time,
  positions are for local noon and the Moon (about 13° a day) is shown only
  as the nakshatras and signs it passed through that day.
- **Traditional tables** (Rahu Kaal order, Choghadiya, Dur Muhurtam, Hora)
  are conventions. Their encoding is unit-tested against the published
  tables; see `packages/astrology-engine/src/panchang/tables.ts` for sources.
- **Drik Panchang / timeanddate.com** block automated requests, so they are
  not used as test oracles.

## Kundli edge cases

### Ascendant inside the polar circles (CALC-4)

The ecliptic meets the horizon in two opposite points. The textbook formula
ASC = atan2(cos RAMC, −(sin RAMC · cos ε + tan φ · sin ε)) returns the
eastern one exactly when cos ε + tan φ · sin ε · sin RAMC > 0, which always
holds for |φ| < 90° − ε (≈ 66.56°). Inside the polar circles it can return
the *setting* point on the western horizon instead: about 6% of random
instants at 67°, 17% at Tromsø (69.65°) and 44% at 85°. The engine then uses
the opposite point (+180°), so the ascendant is always the ecliptic point
rising in the east.

- **Why this is right.** The eastern intersection is the rising one at every
  latitude: a fixed point's altitude changes at ω · cos φ · sin A, positive
  for every azimuth A between 0° and 180°. The derivation is in
  `packages/astrology-engine/src/ascendant.ts`.
- **Source.** It is the Swiss Ephemeris convention (documentation §6.4, "House
  cusps beyond the polar circle": "We make sure that the ascendant is always
  in the eastern hemisphere"; retrieved 2026-12-31 from astro.com). As there,
  the midheaven stays the upper meridian point and may be below the horizon.
  Older software (Placalc and programs built on it) kept the MC above the
  horizon and turned the ascendant instead, so polar charts can differ
  between programs; the `high-latitude` warning (shown above 66°) says so.
- **Checks.** The swap equals the test "ASC − MC, taken in (−180°, 180°], is
  negative" at 40,000 random instants (67°–85° N and S). The property tests
  now draw latitudes uniformly over ±85°. The earlier ±60° test drew them
  with `fc.double`, which picks uniformly among representable doubles and so
  mostly tested latitudes near 0°.

### Historical local time (CALC-5)

Birth times are converted with the IANA time-zone database (tzdb), which
records railway time for British India and says why that may not match a
birth record. Its `asia` file (India section, release 2026f, retrieved
2026-12-31 from data.iana.org) notes that Calcutta, Bombay and Karachi kept
local time for civil purposes, that "some municipalities retained their
former time" after the 1906 switch to +05:30, that the "Battle of the
Clocks" "lasted nearly half a century", and that its 1941–1945 Indian offsets
rest on one source it calls dubious. The effect can be large: Mumbai
1950-03-10 07:30 read as IST gives ascendant Meena 6°54′54″ and a dasha
balance of 6.088 years; the same clock time on Bombay Time (about +04:51, 39
minutes behind IST) gives Meena 19°24′21″ and 5.541 years.

The engine does not guess which clock was used. For a known birth time it
raises `historical-local-time`:

- in Asia/Kolkata, Dhaka, Karachi, Colombo, Kathmandu, Thimphu and Yangon
  (and their tzdb aliases) for local dates before 1956-01-01, the end of
  tzdb's "half a century" from 1906 (a disclosure threshold, not a claim
  about any one city);
- anywhere, when tzdb reads the instant as local mean time: an offset that is
  not a whole number of minutes (tzdb gives mean times to the second, e.g.
  Madras time +05:21:10), or an instant in the zone's first period (e.g.
  Indian/Maldives +04:54 until 1960). Fixed-offset zones never qualify.

Entering a custom UTC offset or local mean time for a birth is not
implemented yet.

### Navamsa ascendant sensitivity (CALC-12)

The navamsa (D9) lagna changes every 3°20′ of the ascendant: about every
13 minutes on average (at Delhi about 9½ minutes with Meena rising, 15 with
Kanya). The engine raises `navamsa-ascendant-sensitive` when the D9 lagna at
any whole minute within ±5 minutes of the birth time differs from the one at
the birth time. Up to 66° latitude the ascendant only moves forward, at most
about 11° a minute (computed at 66°), far less than the 40° after which
navamsa signs repeat, so minute sampling cannot miss a change. At Delhi on
2000-01-01, 1,076 of the day's 1,440 minutes (75%) are flagged, in line with
the audit's 71–76% for 1990-08-15. A test checks minute by minute over two
hours that the warning appears exactly when a neighbouring minute's D9 lagna
differs.

A birth time marked approximate is covered by `birth-time-approximate`, whose
text names the navamsa (D9) ascendant as well as the houses: on average the
ascendant changes sign about every two hours (1,436 minutes / 12) and the D9
lagna about every 13 minutes (1,436 / 108), so any approximate time leaves the
D9 chart uncertain. The audit suggested also raising
`navamsa-ascendant-sensitive` for approximate times; it is not, because that
text states the computed fact that the D9 lagna changes within 5 minutes of
the given time, which is false for many approximate times (Delhi 2000-01-01
00:07: Mesha from 00:00 to 00:14), and one note per cause avoids repeating
the same advice. A test checks that an approximate birth gets
`birth-time-approximate` alone when the D9 lagna holds for ±5 minutes, and the
i18n tests check that both locales' text names the navamsa ascendant.

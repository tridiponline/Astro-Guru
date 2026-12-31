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
| Ascendant / midheaven | 300 random | < 0.0001° altitude | — | 0.0001° | Property test: the computed ascendant lies on the eastern horizon and the midheaven on the meridian, by astronomy-engine's own horizon transform, at random instants 1900–2100 and latitudes ±60°. |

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

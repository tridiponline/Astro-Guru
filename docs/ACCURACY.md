# Calculation accuracy

Astro Guru's astronomical results are independently validated against two
references, USNO and JPL Horizons (first two rows below). Fixtures live in
`packages/astrology-engine/test/fixtures/reference/` with the exact request
URL and retrieval time; refresh them with `npm run fixtures:refresh`
(needs network). Tests never use the network.

Every verified calculation, its reference, input, expected and actual
values, tolerance and status (independently validated, pinned or not
verified) is listed in the
[calculation verification register](CALCULATION_VERIFICATION.md). The
register is generated from engine output by
`npm run verification:register -w @astro-guru/astrology-engine -- --write`,
and a test fails when it is out of date.

| Reference | What it checks | Fixture |
| --- | --- | --- |
| US Naval Observatory API v4 | Sun and Moon rise/set (16 places × 7 dates), moon phases 2025–2027, equinoxes/solstices 2025–2027 | `usno-*.json` |
| NASA/JPL Horizons, DE441 | Apparent geocentric ecliptic-of-date longitudes of Sun, Moon, Mercury…Pluto at 30 instants 1900–2050; hourly Sun/Moon for three week-long windows in 2026; the Moon's osculating ascending node (J2000 ecliptic) at the same 30 instants | `horizons-*.json` |
| Meeus, *Astronomical Algorithms* (2nd ed.), Example 22.a | Mean lunar node Ω = 11.2531° on 1987-04-10 0h TD | in `test/kundli.test.ts` |
| Indian Astronomical Ephemeris (IAE) and Swiss Ephemeris documentation, as quoted at astro.com/swisseph (§2.8.5, Appendix E) | Lahiri anchor definition, five printed IAE mean ayanamsa values 1989–2020, and Spica's sidereal longitude under Lahiri | `published-ayanamsa.json` (hand-transcribed; secondary source for the IAE values) |

The last two rows are published values, not machine-readable fixtures from
USNO or JPL: the Meeus value is a textbook worked example, the IAE values are
a secondary transcription, and the Spica values state neither convention nor
instant. Tests assert agreement with them, but the register lists them as
*pinned*, not independently validated.

Places cover India (5 cities), Kathmandu (UTC+5:45), Dubai, Singapore, DST
zones in Europe and North America, the southern hemisphere (Johannesburg,
Sydney), high latitude (Reykjavik) and polar day/night (Tromsø).

## Measured agreement (captured 2026-12-31)

| Quantity | n | Max error | Mean error | Test tolerance | Notes |
| --- | --- | --- | --- | --- | --- |
| Sunrise / sunset vs USNO | 220 | 30.3 s | 15.2 s | 45 s | USNO rounds to the minute (±30 s) — the engine is within rounding everywhere. Polar day/night detected at every Tromsø date. |
| Moonrise / moonset vs USNO | 205 | 30.6 s | 15.0 s | 45 s | Same rounding. |
| Moon phases vs USNO | 148 | 35.4 s | 15.1 s | 45 s | New/full moon = Amavasya/Purnima tithi ends. The quarters (90°, 270°) are not tithi boundaries: they fall inside Shukla and Krishna Ashtami, which end at 96° and 276°. |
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
| Mean node vs Meeus Ex. 22.a | 1 | 0.00001° | — | 0.0001° | Meeus gives four decimals. Pinned (published worked example). |
| Ascendant / midheaven | 300 random | < 0.0001° altitude | — | 0.0001° | Property test: the computed ascendant lies on the eastern horizon and the midheaven on the meridian, by astronomy-engine's own horizon transform, at random instants 1900–2100 and latitudes ±60°. |
| Lahiri anchor (true, 1956-03-21 0h TT) vs IAE definition 23°15′00.658″ | 1 | 0.042″ | — | 0.1″ | Pinned. The mean anchor 23.250182778° − 0.004658035° (the Swiss Ephemeris source constant for SE_SIDM_LAHIRI) assumes nutation +16.77″; astronomy-engine's IAU 2000B nutation gives +16.81″. The Swiss Ephemeris documentation says only that nutation on that date was over 16″. |
| Lahiri mean ayanamsa vs printed IAE values (1989.0, 1990.0, 2000, 2019, 2020) | 5 | 0.25″ | 0.16″ | 0.3″ | Pinned (secondary transcription). Engine is always below IAE: it uses IAU 2006 precession, IAE uses IAU 1976, whose rate is 0.30″/century higher (≈ 0.19″ by 2020 from the 1956 anchor), plus an unexplained 0.06″ in IAE 2019 noted by the Swiss Ephemeris documentation. The IAE 1950.0 value is excluded: it was carried over from the pre-1985 definition. |
| Spica sidereal longitude vs Swiss Ephemeris documentation | 3 | 0.65″ | 0.47″ | 1″ | Pinned; a consistency check. 179°59′04″ (2000) and 179°59′08″ (1900) read as true positions, 179°58′58″ (2000) as the apparent position at J2000.0. The source quotes whole arcseconds and states neither convention nor instant; each reading was chosen because it reproduces the value (the other reading misses by about 5″, and the apparent position moves by 41″ during 2000). |

For scale: 1″ of Moon longitude ≈ 2 s of time; an error of 1′ (60″) in the
Moon would move a nakshatra boundary by about 2 minutes.

**Displayed times are truncated, not rounded.** The engine returns ISO-8601
times rounded to the second. The web and mobile screens (`formatTime` in
`packages/i18n/src/index.ts`, via `Intl.DateTimeFormat` with hours and
minutes) and the AI companion's grounding (`clock()` in
`packages/ai/src/grounding.ts`) show only hours and minutes and drop the
seconds. A shown time is therefore the start of the minute that contains the
computed instant: up to 59 s earlier than it (59.5 s counting the rounding to
the second), and never more than 0.5 s later. Example: New Delhi sunrise on
2026-01-15 is computed as 07:14:58 IST and shown as 07:14, while USNO, which
rounds, prints 07:15. The same applies to the start and end of every period:
a period shown as 10:30–12:00 can begin as late as 10:30:59 and end as late
as 12:00:59. The calendar (ICS) export keeps the seconds. This is the current
behaviour, not a deliberate rounding policy (audit MISS-1).

## What is *not* independently verifiable here

- **Ayanamsa.** The sidereal zodiac is a convention, not an observable. The
  engine implements Lahiri from its published definition: 23°15′00.658″
  (true, i.e. including nutation) on 1956-03-21 0h TT, the value the Indian
  Astronomical Ephemeris (IAE) uses from 1985 (IAE 1989, p. 556) and the
  Swiss Ephemeris anchor; it is advanced with IAU 2006 precession. Tested in
  `packages/astrology-engine/test/ayanamsa.test.ts` against
  `published-ayanamsa.json` (values quoted by the Swiss Ephemeris
  documentation, https://www.astro.com/swisseph/swisseph.htm, §2.8.5 and
  Appendix E, retrieved 2026-12-31):
  - the anchor is reproduced to +0.042″ (tolerance 0.1″);
  - the mean value at J2000.0 is 23°51′25.40″ = 23.857056° (pinned to
    0.01″); IAE 2019 prints 23°51′25.53″, and all five printed IAE mean
    values 1989–2020 agree within 0.25″ (tolerance 0.3″), the difference
    being the IAU 1976 vs IAU 2006 precession rate;
  - Spica's sidereal longitude (Hipparcos position, van Leeuwen 2007) is
    179°59′03.5″ at J2000.0 as a true position (179.984°), against
    179°59′04″ in the Swiss Ephemeris documentation, i.e. Lahiri places
    Chitra about 1′ short of 180°. The documentation does not say whether
    its values are true or apparent positions, or for which instant; the
    readings used are the ones that reproduce them, so this is a
    consistency check, not an independent validation;
  - the ayanamsa in the Panchang method block for New Delhi sunrise on
    2026-01-15 is pinned to 24°13′21.16″ ± 1″ (`test/panchang.test.ts`;
    before audit CALC-6 this was a 3′ band).

  These checks pin the engine to the definition (the register lists them
  as *pinned*); they do not make one almanac's "Lahiri" more correct than
  another's. Implementations differ by up to ~1′, which shifts
  nakshatra/yoga instants by up to a few minutes and sankranti by up to ~25
  minutes. The nakshatra and yoga boundary checks
  against DE441 apply the engine's own ayanamsa to the JPL longitudes, so
  they verify lunar and solar motion, not the ayanamsa. The Panchang's
  `method` block states the ayanamsa value used so users can compare.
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
- **Traditional tables** (Rahu Kaal, Yamaganda, Gulika Kaal, Dur Muhurtam,
  Choghadiya, Hora, the fixed muhurtas) are conventions. Their encoding is
  pinned by `test/panchang.test.ts` on a synthetic 12-hour day (sunrise
  06:00, sunset 18:00) against the familiar weekday clock times, e.g.
  Yamaganda Sun 12:00–13:30 … Sat 13:30–15:00 and Gulika Sun 15:00–16:30 …
  Sat 06:00–07:30; Dur Muhurtam clock times are derived from the weekday
  table and agree with the list commonly printed by Drik-style almanacs.
  The source notes in `packages/astrology-engine/src/panchang/tables.ts`
  name no edition, chapter or verse, so these rows are *pinned*, not
  independently validated (see the register).
- **Calendar logic** (adhika and kshaya months, purnimanta naming, samvat)
  is pinned by the author's expected values, not by a stored almanac. The
  kshaya month of 1982–83 (Pausha, 14 Jan – 13 Feb 1983, between Adhika
  Ashwin 1982 and Adhika Phalguna 1983) is the engine's own result and has
  not been checked against a printed 1982–83 almanac.
- **Drik Panchang / timeanddate.com** block automated requests, so they are
  not used as test oracles.

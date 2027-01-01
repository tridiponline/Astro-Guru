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
| US Naval Observatory API v4 | Sun and Moon rise/set (16 places × 7 dates), moon phases 2025–2027, equinoxes/solstices 2025–2027; every sunrise and sunset on 13 Tromsø dates around the 2026 polar transitions, and on 7 dates at Utqiagvik and Vardø (polar edge cases) | `usno-*.json` |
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
| Polar transition day boundaries vs USNO | 20 | 28.8 s | 16.4 s | 45 s | Tromsø, 6 dates: sunrise, sunset after it, next sunrise and previous sunset (`test/reference-polar-transitions.test.ts`). Each boundary the USNO events say is missing is also missing in the engine (see below). |
| Polar edge day boundaries vs USNO | 7 | 24.6 s | 13.4 s | 45 s | Utqiagvik 2026-01-22 (first sunrise after the polar night, no previous sunset) and Vardø 2026-05-14 (sunset 23:47 and next sunrise 23:56 on one date), same test file; the first sunrise, or none, also matches USNO on all 7 fixture dates. Captured 2027-01-01. |
| Moon phases vs USNO | 148 | 35.4 s | 15.1 s | 45 s | New/full moon = Amavasya/Purnima tithi ends. The quarters (90°, 270°) are not tithi boundaries: they fall inside Shukla and Krishna Ashtami, which end at 96° and 276°. |
| Equinox / solstice vs USNO | 12 | 60.5 s | 27.6 s | 90 s | The Sun moves ≈ 24 s of time per arcsecond; engine solar error ≤ 2″ (≈ 49 s) plus USNO rounding (30 s) gives the 90 s budget. |
| Sun longitude vs DE441 | 30 | 1.9″ | 0.6″ | 3″ | |
| Moon longitude vs DE441 | 30 | 12.9″ | 2.9″ | 15″ | Worst at 2050; ≈ 3″ near the present. |
| Mercury / Venus / Mars | 30 each | 6.9″ / 11.8″ / 6.9″ | 2.3″ / 2.7″ / 1.6″ | 10″ / 15″ / 10″ | |
| Jupiter / Saturn | 30 each | 6.9″ / 10.2″ | 2.9″ / 2.8″ | 10″ / 15″ | |
| Uranus / Neptune / Pluto | 30 each | 10.8″ / 18.0″ / 4.8″ | 3.4″ / 9.1″ / 2.1″ | 15″ / 25″ / 10″ | |
| Tithi ends vs DE441 | 23 | 9.3 s | 6.8 s | 15 s | Engine boundary instant evaluated with interpolated JPL Sun/Moon. |
| Karana ends vs DE441 | 34 | 9.9 s | 7.0 s | 15 s | The four limb tolerances were 20 s until 2027-01-01; tightened to 15 s (measured worst 9.9 s) so that a regression towards 20 s fails (audit TEST-13). |
| Nakshatra ends vs DE441 | 23 | 6.4 s | 5.0 s | 15 s | Uses the engine's Lahiri ayanamsa on JPL longitudes. |
| Yoga ends vs DE441 | 23 | 6.5 s | 3.7 s | 15 s | Same. |
| Moon osculating node vs DE441 | 30 | 10.4″ | — | 15″ | True (osculating) Rahu, compared on the J2000 ecliptic (Horizons' frame for elements); the of-date rotation is the same one the longitude checks above exercise. |
| Mean node vs Meeus Ex. 22.a | 1 | 0.00001° | — | 0.0001° | Meeus gives four decimals. Pinned (published worked example). |
| Ascendant / midheaven | 1,000 random + 500 polar | < 0.0001° altitude | — | 0.0001° | Property tests: the computed ascendant lies on the eastern horizon (azimuth between 0° and 180°) and the midheaven on the meridian, by astronomy-engine's own horizon transform, at random instants 1900–2100 and latitudes uniform in ±85° (about a fifth of them inside a polar circle), plus 500 instants at 67°–85° N and S where the polar-circle rule below is exercised. |
| Lahiri anchor (true, 1956-03-21 0h TT) vs IAE definition 23°15′00.658″ | 1 | 0.042″ | — | 0.1″ | Pinned. The mean anchor 23.250182778° − 0.004658035° (the Swiss Ephemeris source constant for SE_SIDM_LAHIRI) assumes nutation +16.77″; astronomy-engine's IAU 2000B nutation gives +16.81″. The Swiss Ephemeris documentation says only that nutation on that date was over 16″. |
| Lahiri mean ayanamsa vs printed IAE values (1989.0, 1990.0, 2000, 2019, 2020) | 5 | 0.25″ | 0.16″ | 0.3″ | Pinned (secondary transcription). Engine is always below IAE: it uses IAU 2006 precession, IAE uses IAU 1976, whose rate is 0.30″/century higher (≈ 0.19″ by 2020 from the 1956 anchor), plus an unexplained 0.06″ in IAE 2019 noted by the Swiss Ephemeris documentation. The IAE 1950.0 value is excluded: it was carried over from the pre-1985 definition. |
| Spica sidereal longitude vs Swiss Ephemeris documentation | 3 | 0.65″ | 0.47″ | 1″ | Pinned; a consistency check. 179°59′04″ (2000) and 179°59′08″ (1900) read as true positions, 179°58′58″ (2000) as the apparent position at J2000.0. The source quotes whole arcseconds and states neither convention nor instant; each reading was chosen because it reproduces the value (the other reading misses by about 5″, and the apparent position moves by 41″ during 2000). |

## Polar transition days

Close to the polar night or the midnight sun, a date can have a sunrise but no
sunset after it, a sunset but no sunrise after it, or a sunrise with no sunset
before it. The engine keeps sunrise as the reference whenever there is one
and treats a daytime or night of **24 hours or more** as polar day or polar
night (the usual definition), which is not divided into muhurtas, Choghadiya
or Hora. Only the periods that need a missing boundary are left out, and the
Panchang names the case in `warnings` (`no-sunset-after-sunrise`,
`no-next-sunrise`, `no-previous-sunset`; `no-sunrise` and `no-sunset` when
the date has no sunrise and local midnight is the reference). The 24-hour
limit is a convention of this app, not a traditional rule. The boundary
instants and which of them exist are checked against USNO on Tromsø's 2026
transition dates (Jan 15, May 17–18, Jul 26–27, Nov 27), Utqiagvik 2026-01-22
and Vardø 2026-05-14.

Consecutive dates never leave a gap in the limb lists. A date without a
sunrise is reckoned from local midnight and runs to the next date's start:
its first sunrise, or its local midnight if it has none. Before this, such a
date stopped at midnight while the next date began at its sunrise, and the
hours between were listed on neither: at Utqiagvik the Vishti karana of
2026-01-22, 00:11–11:58, appeared nowhere. Likewise, a date whose next sunrise
falls on the same civil date (Vardø 2026-05-14, 23:56) lists its limbs to the
next date's start. Checked for every 2026 date at Tromsø, Vardø and Utqiagvik
(spans), and for every limb across their 21 transition pairs
(`test/panchang.test.ts`); a scan of 8 polar places over 2025–2027 found no
limb left out.

A date's next sunrise, when it falls on the next civil date, is now exactly
that date's sunrise. It used to come from a separate search started a minute
after the day's sunrise; the two searches for the same event agreed within
0.2 s, but rounded to different seconds on 183 of the 5,722 place-days of 2026
at the 16 reference places, so a date's "next sunrise" and the next date's
"sunrise" could differ by a second on screen. No tolerance changed.

astronomy-engine can return the start instant when a rise/set search starts
exactly on an event. For a Sun crossing the horizon slowly it did so for the
wrong kind of event: a backward search for the sunset from the sunrise
instant returned that sunrise (1 ms before it) at Tromsø on 2026-05-17,
05-18, 07-26 and 07-27, which gave a zero-length Brahma Muhurta. Rise/set
searches now discard a result within 1 s of their start and search again from
60 s further on (`src/riseSet.ts`). Checked over the 5,724 place-days of 2026
with a sunrise at the 16 reference places (previous sunset, next sunset and
next sunrise searched from each sunrise): only those 4 dates change, and
every other result is identical to the millisecond.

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

## Days near a tithi boundary (CALC-8)

The tithi in force at sunrise (udaya tithi) names the day and decides
observances such as Ekadashi, Purnima and Amavasya. When a tithi boundary is
closer to the sunrise than the engine's own measured error, the engine cannot
tell which side is right, and other almanacs may pick the other day. The
error budget for this decision is **40 s**: the largest sunrise or sunset error
against USNO (30.3 s, a sunset; 30.32 s unrounded) plus the largest tithi-end error against
DE441 (9.3 s; 9.34 s unrounded), rounded up (`UDAYA_TITHI_BUDGET_SECONDS`
in `src/panchang/udaya.ts`). `test/udaya.test.ts` recomputes both maxima from
the fixtures and fails if the constant no longer equals their sum rounded up,
or if the table above stops matching.

The Panchang and the day summary carry a `nearBoundary` list: the key
`udaya-tithi-near-boundary` when a tithi boundary is less than 40 s from the
sunrise, and `kshaya-tithi-near-boundary` when a tithi that began after the
sunrise ends less than 40 s from the next sunrise (it may be kshaya on this
day or the next day's udaya tithi). Each entry gives the side of the sunrise,
the margin in seconds and the two tithis. The computed tithi is still
reported. Example: New Delhi 2026-06-30, Purnima ends 4.1 s after sunrise.
A scan of 2024–2030 at 8 places (the Indian reference cities, Kathmandu,
London, New York) found 20 such sunrises in 56 place-years, about one every
three years at a place, and 13 days flagged for a possible kshaya tithi
(recounted in review with the committed engine). The budget covers the
engine's error only; an almanac with another sunrise convention
(`center-unrefracted` moves this sunrise 4 minutes) or ephemeris can differ
by more. The nakshatra at sunrise is not flagged: no
observance in the app uses it, and its boundary also depends on the
ayanamsa realisation, whose spread between almanacs is not measured.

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

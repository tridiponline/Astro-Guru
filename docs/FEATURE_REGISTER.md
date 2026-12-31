# Feature register

Status values: **verified** (implemented, tested, and checked against an
independent reference), **done** (implemented and unit-tested; no external
oracle), **partial**, **planned**, **blocked**, **won't guess** (needs an
authoritative source before implementing).

Evidence paths are relative to the repo root. Update this file in the same
commit as the feature.

## Calculation engine (`packages/astrology-engine`)

| ID | Feature | Status | Evidence / notes |
| --- | --- | --- | --- |
| ENG-01 | Time zones via IANA names (DST, UTC+5:45, historical offsets) | done | `src/time.ts`; `test/panchang.test.ts` (Kathmandu, invalid zone/date) |
| ENG-02 | Apparent tropical longitudes: Sun, Moon, Mercury–Pluto | verified | `test/reference-ephemeris.test.ts` vs JPL DE441, 1900–2050 |
| ENG-03 | Lahiri ayanamsa (true and mean) | done | `src/ayanamsa.ts`; definitional checks in `docs/ACCURACY.md` (anchor, J2000, Spica) |
| ENG-04 | Lunar nodes: mean (Meeus) and true (osculating) | done | `src/ephemeris.ts`; unit tests pending in Kundli work |
| ENG-05 | Sunrise/sunset, moonrise/moonset; polar day/night | verified | `test/reference-rise-set.test.ts` vs USNO (16 places × 7 dates) |
| ENG-06 | Alternative rise convention (disc centre, no refraction) | done | `src/riseSet.ts` option `center-unrefracted`; not yet surfaced in UI |
| ENG-07 | Moon phases, equinoxes/solstices, sankranti search | verified | `test/reference-phases-seasons.test.ts` vs USNO |
| ENG-08 | Ascendant / Midheaven | partial | `src/ascendant.ts`; horizon property test to be added with Kundli |

## Panchang

| ID | Feature | Status | Evidence / notes |
| --- | --- | --- | --- |
| PAN-01 | Tithi with paksha, start/end (incl. kshaya/vriddhi naturally) | verified | `test/reference-panchang-transitions.test.ts` (≤ 10 s vs DE441) |
| PAN-02 | Nakshatra with lord and pada at sunrise | verified | same |
| PAN-03 | Yoga | verified | same |
| PAN-04 | Karana (fixed + movable cycle) | verified | same; names unit-tested |
| PAN-05 | Vara (weekday at sunrise) and lord | done | `test/panchang.test.ts` |
| PAN-06 | Moon sign and Sun sign spans; sankranti instants | done | `test/panchang.test.ts` (Makara Sankranti 2026-01-14) |
| PAN-07 | Lunar month amanta/purnimanta, adhika, kshaya flag | done | Adhika Jyeshtha 2026, Adhika Shravana 2023 tests |
| PAN-08 | Vikram / Shaka samvat (Chaitradi) | done | changeover at Chaitra Shukla Pratipada 2026 tested |
| PAN-09 | Ritu (lunar/Vedic), Ayana (tropical) | done | Drik-style *solar* ritu not offered yet |
| PAN-10 | Rahu Kaal, Yamaganda, Gulika Kaal | done | table test against familiar 12-hour-day clock times |
| PAN-11 | Abhijit (flag on Wednesday), Vijaya, Nishita, Brahma Muhurta | done | `test/panchang.test.ts` |
| PAN-12 | Dur Muhurtam | done — needs expert review | table in `src/panchang/tables.ts` |
| PAN-13 | Choghadiya (day/night) | done | all 7 weekday start names tested |
| PAN-14 | Hora (24 planetary hours) | done | cycle tests |
| PAN-15 | Varjyam, Amrit Kalam | won't guess | needs an authoritative nakshatra ghati table |
| PAN-16 | Samvatsara (60-year cycle) name | planned | north/south reckonings differ; document both before shipping |
| PAN-17 | Festivals and vrat days (Ekadashi, Purnima, Amavasya, Sankranti, Pradosh…) | planned | rules must be per tradition (Smarta/Vaishnava) and documented |
| PAN-18 | Solar (Drik) ritu, Gujarati/Kartikadi samvat | planned | |

## Domain, API, apps

| ID | Feature | Status | Evidence / notes |
| --- | --- | --- | --- |
| DOM-01 | Zod schemas (profile, birth details, location, preferences) | planned | |
| DOM-02 | City catalog with IANA zones | planned | |
| DOM-03 | Local-first storage (web + mobile adapters) | planned | |
| DOM-04 | Notification rules (e.g. before Rahu Kaal, Ekadashi eve) | planned | |
| DOM-05 | Calendar export (ICS, RFC 5545) | planned | |
| API-01 | Panchang / Kundli / Muhurat endpoints (Hono) | planned | |
| API-02 | Auth (Better Auth) and profile sync (Drizzle, PGlite/Postgres) | planned | |
| UI-01 | Design tokens shared web/mobile | planned | |
| UI-02 | i18n (en, hi) for every engine key | planned | |
| WEB-01 | Web: Today, Calendar, Muhurat, Kundli, Companion, Settings | planned | |
| MOB-01 | Mobile (Expo): same screens | planned | |
| MUH-01 | Muhurat planner (activity rules, transparent scoring) | planned | |
| KUN-01 | Kundli: D1, D9, houses, Vimshottari dasha | planned | |
| AI-01 | AI companion grounded only in engine output | planned | |
| QA-01 | Playwright E2E + axe + visual snapshots | planned | |

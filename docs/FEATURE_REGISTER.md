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
| ENG-04 | Lunar nodes: mean (Meeus) and true (osculating) | verified | `test/kundli.test.ts`: osculating node vs JPL Horizons DE441 elements (30 instants 1900–2050, max 10.4″); mean node vs Meeus Example 22.a; true−mean within 2° |
| ENG-05 | Sunrise/sunset, moonrise/moonset; polar day/night | verified | `test/reference-rise-set.test.ts` vs USNO (16 places × 7 dates) |
| ENG-06 | Alternative rise convention (disc centre, no refraction) | done | `src/riseSet.ts` option `center-unrefracted`; not yet surfaced in UI |
| ENG-07 | Moon phases, equinoxes/solstices, sankranti search | verified | `test/reference-phases-seasons.test.ts` vs USNO |
| ENG-08 | Ascendant / Midheaven | verified | `src/ascendant.ts`; `test/kundli.test.ts` property test: ascendant on the eastern horizon and MC on the meridian by astronomy-engine's horizon transform (300 random instants/places) |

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
| PAN-19 | Day summary: udaya tithi (tithi at sunrise), kshaya tithi of the day, nakshatra at sunrise | done | `src/panchang/daySummary.ts`; `test/day-summary.test.ts` |

## Domain (`packages/domain`)

| ID | Feature | Status | Evidence / notes |
| --- | --- | --- | --- |
| DOM-01 | Zod schemas: place, birth details (unknown time allowed), profile, preferences, notification rules, versioned app document | done | `src/schemas.ts`; `test/schemas-cities.test.ts` (rejects abbreviations such as `IST` as zones) |
| DOM-02 | City catalog (3,524 places, IANA zones, former names such as Bombay/Benares), search and nearest city | done | `scripts/build-city-catalog.ts` from GeoNames (CC BY 4.0); every row validated as a `Place` |
| DOM-03 | Local-first storage: versioned document, migrations hook, corrupt-data backup, export/import (with localizable error codes), delete-all | done | `src/storage.ts`, `src/store.ts`; `test/storage-store.test.ts`. Web flushes pending saves on `pagehide` (E2E reload test). Mobile adapter pending (MOB-01) |
| DOM-04 | Notification planner (period reminders, tithi eve, daily summary; quiet hours; iOS 64-pending cap) | done | `src/notifications.ts`; DST and Abhijit-Wednesday tests. Delivery wiring pending in apps |
| DOM-05 | Calendar export (RFC 5545, UTC instants, UTF-8-safe folding) | done | `src/ics.ts`; parsed back with ical.js in `test/notifications-ics.test.ts` |
| DOM-07 | Kundli support: profile → engine input, North/South Indian chart geometry shared by web (SVG) and mobile (react-native-svg), current-period lookup, `chartStyle` preference | done | `packages/domain/src/kundli.ts`; `test/kundli.test.ts` (cells tile the square without overlap, label anchors inside their cells, North numbered by sign from the top diamond anticlockwise, South with Pisces top-left numbered by house) |
| DOM-06 | Muhurat support: planner form shared by web and mobile (defaults equal the engine's), request schema for the API, chunked search that yields to the UI and can be cancelled | done | `src/muhurat.ts`; `test/muhurat.test.ts` (chunked result identical to one engine call; form defaults equal `DEFAULT_CRITERIA`; schema rejects bad input) |

## API (`apps/api`)

| ID | Feature | Status | Evidence / notes |
| --- | --- | --- | --- |
| API-01 | Public Panchang endpoints: `/v1/panchang`, `/v1/panchang/range`, `/v1/cities`, `/v1/calendar.ics` | done | `src/routes/public.ts`; `test/public.test.ts` (validation, caching headers, ICS parse, rate limit) |
| API-02 | Accounts (Better Auth, email + password, cookie or bearer) | done | `src/auth.ts`; `test/sync.test.ts` |
| API-03 | Opt-in sync of the app document with optimistic concurrency (ETag / If-Match, 409 returns server copy) | done | `src/routes/me.ts`; `test/sync.test.ts` (conflict, isolation, account deletion cascades) |
| API-04 | Ops: env validation (secret + `DATABASE_URL` required in production), path-only request logs (no query strings, so no birth data), secure headers, body limit | done | `src/env.ts`, `src/app.ts` |
| API-05 | Muhurat endpoint `POST /v1/muhurat` (JSON body validated by the domain schema; tighter rate limit) | done — no Kundli endpoint by design: charts are computed on the device so birth details are never sent to the server | `src/routes/public.ts`; `test/public.test.ts` (result equals the engine's, structured validation issues) |
| API-06 | Distributed rate limiting (current limiter is per-process memory) | planned | needed before running more than one instance |
| API-07 | Companion endpoint: `GET /v1/companion` (availability) and `POST /v1/companion` streaming the reply as server-sent events (`text`, `done` with stop reason and model, `error` busy/timeout/upstream); provider chosen by `COMPANION_PROVIDER` (`anthropic`, `offline`, `off`); `COMPANION_ACCESS` signed-in (production default) or open; per-minute and per-day limits per account or address; 2-minute reply limit; bodies never stored or logged (errors log name and status only) | done | `apps/api/src/routes/companion.ts`, `src/env.ts`, `.env.example`; `test/companion.test.ts` (unconfigured 503, SSE stream, server-side grounding ignores client-sent sky data, validation, refusal pass-through, busy/upstream/timeout events, no request text in logs, sign-in gating, per-account and per-address limits) |

## Design system and language

| ID | Feature | Status | Evidence / notes |
| --- | --- | --- | --- |
| UI-01 | Design tokens shared by web (CSS variables) and mobile; light and dark | done | `packages/design-tokens`; every text/background pair ≥ WCAG AA, tested |
| UI-02 | i18n (en, hi) for every engine key, glossary and method notes; shared day-relative time formatting ("(next day)" once per range); zone-free clock times (birth times); companion screens and error messages | done | `packages/i18n`; parity, placeholder, engine-key coverage (including graha abbreviations and every Kundli warning) and range-marker tests. Hindi needs a native-speaker review |

## Apps

| ID | Feature | Status | Evidence / notes |
| --- | --- | --- | --- |
| WEB-01 | Web Today: full Panchang for any date and place, period table with "now" marker, method disclosure | done | `apps/web/src/components/TodayView.tsx`, `PanchangView.tsx`; build + manual Playwright check |
| WEB-02 | Web Calendar: month grid with udaya tithi and kshaya days, Ekadashi/Purnima/Amavasya marked, lunar month span, on-device ICS export | done | `apps/web/src/components/CalendarView.tsx`; `tests/e2e/calendar.spec.ts` (Jan 2026 Varanasi observance days, 35-event ICS) |
| WEB-03 | Web Settings: place, language, theme, time format, month system, sunrise definition, reminder rules, quiet hours, export/import/delete data | done | `SettingsView.tsx`; `tests/e2e/settings.spec.ts` |
| WEB-04 | Web About: method, accuracy (test-enforced bounds), traditional-table notes, what is not shown, privacy, glossary | done | `AboutView.tsx` |
| WEB-05 | Web reminders while a tab is open (Notification API, planned by DOM-04) | partial | `ReminderRunner.tsx`; not covered by automated tests (headless Chromium denies notifications) |
| WEB-06 | Web sign-in and opt-in sync UI (API-02/03) | planned | |
| WEB-07 | Web Muhurat planner: start date, 7–60 days, time of day, periods to avoid, Choghadiya, Rikta/Amavasya switch, more filters (preferred periods, minimum length, weekdays, nakshatras); results by date or score with per-part explanation and method disclosure | done | `apps/web/src/components/MuhuratView.tsx`; `tests/e2e/muhurat.spec.ts` (Varanasi 15–21 Jan 2026: 13 windows, exact times and scores, ranking, "(next day)" before sunrise, filters, empty state) and axe on the results in light/dark, English/Hindi |
| WEB-08 | Web Kundli: birth profiles stored on the device (add, edit, switch, delete with confirmation; place search without geolocation), D1 and D9 charts in North or South Indian style (remembered), positions and houses tables, Vimshottari dasha with the current periods open and marked, warnings and method disclosure; unknown birth time shows the Moon chart and the Moon's range for the day instead of a noon position | done | `apps/web/src/components/KundliView.tsx`, `ChartSvg.tsx`; `tests/e2e/kundli.spec.ts` (fictional 15 Aug 1990 06:30 Varanasi birth: exact ascendant/Moon rows, house occupants, chart cells, dasha balance, current Jupiter–Mercury periods, persistence, South layout, unknown time, delete); axe on the form and on a chart in light/dark, English/Hindi |
| WEB-09 | Web Companion: questions about a day's Panchang (Today links to it with the date) and, by choice, a stored chart (Kundli links to it with the profile; off by default, with a note that dasha dates can hint at the birth date); suggested questions; streamed replies with Stop; refusals replace any partial text with a respectful note and are not sent back; error messages for limits, outages and unavailable servers; "What the companion sees" shows the exact data block; the model that answered is named; conversation kept in memory only | done | `apps/web/src/components/CompanionView.tsx`, `src/lib/api.ts` (`NEXT_PUBLIC_API_URL`); `tests/e2e/companion.spec.ts` (mocked API: request body, history, chart without name/birth date/time/place, refusal, Stop, 429/busy/unavailable/offline, Today link, data disclosure; axe in English (light) and Hindi (dark), desktop and mobile) |
| MOB-01 | Mobile (Expo Router tabs): Today, Calendar (grid + observance list), Muhurat, Kundli, Settings; About opens from Settings (five tabs fit a phone); English/Hindi; light/dark | done — not yet run on a device | `apps/mobile/src/app`; `tests/e2e/expo/` runs the screens through react-native-web with axe; `expo export` builds Android and iOS Hermes bundles |
| MOB-02 | On-device storage via the expo-sqlite `localStorage` polyfill (same domain store as web), flushed when the app backgrounds | done — not yet run on a device | `apps/mobile/src/lib/storage.ts`, `store.tsx` |
| MOB-03 | Local reminders: planner output scheduled with expo-notifications (DATE triggers, 7-day horizon, rescheduled on change and on foreground) | partial | `apps/mobile/src/lib/notifications.ts`. Untested on device; Android 12+ exact-alarm permission is not requested, so reminders may arrive late there |
| MOB-04 | "Use my location" (one foreground fix → nearest catalog city, exact coordinates kept on device) | done — not yet run on a device | `apps/mobile/src/lib/location.ts` |
| MOB-07 | Mobile Muhurat tab (same form and results as web; chips for weekdays and nakshatras; scrolls to the results) | done — not yet run on a device | `apps/mobile/src/app/(tabs)/muhurat.tsx`; `tests/e2e/expo/mobile-app.spec.ts` (weekday filter, 10 windows, axe) |
| MOB-08 | Mobile Kundli tab (same profiles, charts drawn with react-native-svg, positions/houses as lists, dasha disclosures with the current period open, inline delete confirmation) | done — not yet run on a device | `apps/mobile/src/app/(tabs)/kundli.tsx`, `src/components/KundliChart.tsx`; `tests/e2e/expo/mobile-app.spec.ts` (add a profile, same expected values as web, style persists, unknown time, delete, axe light/dark) |
| MOB-09 | Mobile Companion screen (not a tab: opened from Today and Kundli), same behaviour as WEB-09; streams with the WinterCG `fetch` Expo installs on native (`EXPO_PUBLIC_API_URL`) | done — not yet run on a device | `apps/mobile/src/app/(tabs)/companion.tsx`; `tests/e2e/expo/companion.spec.ts` (from Kundli with the chart, refusal, data disclosure; from Today with the date; axe) |
| MOB-05 | Mobile ICS export and data import | planned | export currently shares the JSON through the system share sheet |
| MOB-06 | Device verification: Hermes `Intl` with IANA `timeZone` and `hi-IN`, SQLite storage, notifications | planned | needs an emulator or device; this environment has no KVM |
| MUH-01 | Muhurat planner: search up to 62 Hindu days for continuous windows that avoid chosen periods (Rahu Kaal, Yamaganda, Gulika, Dur Muhurtam…), keep allowed Choghadiya qualities, a local clock window, tithi/nakshatra/weekday filters; preferred periods (Abhijit, Vijaya, Brahma) only raise a transparent score | done | engine `src/muhurat/planner.ts`, `intervals.ts`, `tables.ts`; `test/muhurat.test.ts` (property test re-checks every window against an independent `computePanchang` at 9 probe instants, random places/dates/criteria; polar and weekday skips; Abhijit not credited on Wednesday); screens WEB-07 and MOB-07; API-05 |
| MUH-02 | Activity-specific rules (marriage, griha pravesh, vehicle…: nakshatra/lagna/tara-bala/chandra-bala tables) | won't guess | the rules differ between texts and regions and could not be confirmed from a verifiable source here; the planner exposes the generic filters instead. Default tithi exclusion (Rikta 4/9/14 and Amavasya) follows the Nanda/Bhadra/Jaya/Rikta/Purna grouping in `src/muhurat/tables.ts` |
| KUN-01 | Kundli: D1 positions (sign, degree, nakshatra, pada, retrograde), ascendant, whole-sign houses, navamsa (D9), Vimshottari maha/antardasha; Chandra lagna (Moon chart); unknown birth time leaves out ascendant/houses/dasha and shows the Moon's range for the day; warnings for approximate times near a sign/nakshatra change and for DST-skipped or repeated local times (a repeated time uses the earlier occurrence) | done | engine `src/kundli/`; `test/kundli.test.ts` (positions equal the JPL-verified sidereal longitudes; navamsa vs classical rule for 108 padas; dasha contiguity and 120-year sum; historical IST +06:30 in 1943; New York and Sydney DST gaps and overlaps); screens WEB-08 and MOB-08 |
| KUN-02 | Other house systems (Sripati/Bhava Chalit, Placidus), other divisional charts, yogas, combustion, ashtakavarga | planned / won't guess | combustion orbs and yoga definitions differ between texts; add only with a cited table |
| AI-01 | AI companion grounded only in engine output: the server recomputes the Panchang from date and place and writes it, the next 15 sunrises' tithi and nakshatra, and an optional chart (engine keys and numbers only; no name, birth date, time or place) into an `<app_data>` block quoted with the same times as the screens; standing instructions forbid other sky data, predictions of harm, remedies and fear; replies in English or Hindi; Claude (`claude-opus-5-6`, effort medium, server-side refusal fallbacks, prompt caching) or an offline demo provider | done — live model call not yet exercised (no API credentials in this environment) | `packages/ai/src/{schemas,grounding,chart,prompt,provider,anthropic,client}.ts`; `test/companion.test.ts` (grounding times equal the Today screen's; property test re-checks every quoted boundary against an independent `computePanchang` at random places and dates; chart block holds no birth details; schema strips unknown fields and bounds size; Anthropic request shape and stop-reason mapping with a stub client); `test/client.test.ts` (history trimming always fits the limits, SSE parsing across arbitrary chunk splits, error mapping, abort) |
| AI-02 | Answer-quality evaluation of the companion (grounding fidelity, tone, Hindi) against real model replies | planned | needs API credentials and a reviewed question set; replies are not yet sampled |
| QA-01 | Playwright E2E + axe (WCAG 2.2 AA) on every web route, light/dark, English/Hindi, desktop and mobile viewport; Expo screens via react-native-web | done | `tests/e2e/` (121 tests; `npm run test:e2e`). The suite also starts the real API in memory with the offline companion, and `companion-live.spec.ts` / `expo/companion-live.spec.ts` check real CORS, server-sent events and server-side grounding through it; the other companion tests use a mocked API |
| QA-02 | Visual regression: 19 baselines (every web screen on desktop, light and dark, Hindi; four at phone width; five Expo screens) at a fixed time and place, 0.1% pixel tolerance (a one-step font-size change on one line fails) | done — baselines tied to the capture environment | `tests/e2e/visual.spec.ts`, `expo/visual.spec.ts`, `__screenshots__/`; stable over repeated runs on fresh builds. The web uses system font stacks (`system-ui` was Inter where captured), so other machines need their own baselines or `SKIP_VISUAL=1` |
| QA-03 | Continuous integration (typecheck, unit, E2E on every push) | planned | needs a decision on fonts first: bundle web fonts, or capture baselines on the CI runner |

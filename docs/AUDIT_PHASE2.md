# Phase 2 independent audit and remediation backlog

Audit date: 2026-12-31, against `3f70897` on `claude/eloquent-einstein-evj85i`.
Full findings, evidence and verifier notes: [audit/phase2-findings.md](audit/phase2-findings.md).

## Scope and method

Nine specialist reviewers each examined one area and wrote findings with
evidence (file and line, reproduction script or command output):

| Code | Area |
| --- | --- |
| CALC | Astrology calculation accuracy |
| PROD | Product and user journeys |
| ARCH | Architecture and runtime |
| MOBILE | Mobile and responsive layout |
| SEC | Security and privacy |
| AI | AI companion safety and integration |
| NOTIF | Notifications |
| TEST | Testing and infrastructure |
| LIC | Dependencies, licensing and store policy |

An independent verifier then tried to refute each reviewer's findings and
could confirm, partially confirm, downgrade or upgrade them. None were
refuted. One severity changed: CALC-1 went from critical to high. The
verifiers also added findings the reviewers had missed; these are the `*-M*`,
`MISS-*` and `MISSED-*` items.

All work stayed inside `tridiponline/astro-guru`. No other repository was read.

## Baseline reproduced (before any Phase 2 change)

| Check | Claimed | Reproduced |
| --- | --- | --- |
| Unit tests | 168 | 168 pass |
| Typecheck (8 workspaces) | clean | clean |
| Web lint | clean | clean |
| E2E | 121 | 120 pass, 1 flaky (fixed, see below) |
| Visual baselines | 19 | match on the capture machine only; other machines differ (fonts) (baseline at the start of phase 2; now 20, produced in the pinned container) |
| `npm audit` | not stated | 11 advisories (2 high, 9 moderate) |
| CI | not stated | none |

The flaky test, expo-web "Kundli: unknown birth time and deleting a profile
(dark)", failed 1 in 12 and 2 in 24 runs. Cause: Expo Router's lazy route
chunks on web (`asyncRoutes` defaults to `{ web: true }`) race with an early tab
press. Fix: `asyncRoutes: false` in `apps/mobile/app.json`. After the fix it
passed 40 of 40 runs. Native builds use one bundle and were never affected.

## Counts (final severity)

| Severity | Count |
| --- | --- |
| Critical | 0 |
| High | 24 |
| Medium | 56 |
| Low | 69 |
| Future | 6 |

## Status key

- **Fixed:** changed and covered by tests in this phase. The test file is named.
- **Partly fixed:** the most important part is fixed; the rest is stated.
- **Open:** not started. The task that will cover it is named.

## High

| ID | Finding | Status | Evidence / remaining work |
| --- | --- | --- | --- |
| SEC-01, ARCH-04 | Rate limits trusted the leftmost X-Forwarded-For | Fixed | `client-address.ts`: XFF is used only from `TRUSTED_PROXIES`, walked right to left; IPv6 is keyed per /64. Tests: `apps/api/test/client-address.test.ts`, `companion.test.ts` "believes X-Forwarded-For only from a trusted proxy". Limiter state is still per process; a multi-instance deployment also needs an edge limit (documented in `http.ts`). |
| SEC-02 | Better Auth limits could be bypassed with a spoofed XFF | Fixed | Better Auth reads only `x-astro-client-ip`, which the server sets from the verified address and overwrites if a client sends it (`auth.ts`, `withVerifiedClientAddress`). Test: `http.test.ts`. |
| SEC-03, ARCH-03 | Synchronous multi-day computation blocked the event loop | Fixed | Range, ICS and Muhurat requests compute 7 days at a time and yield between chunks. At most 2 run at once (others get 503 with Retry-After). Each client has a budget of computed days per minute. Chunked results are identical to a single pass. Tests: `public.test.ts`. |
| SEC-04 | Database errors logged the synced document | Fixed | `describeError` logs only error names and SQLSTATE codes. U+0000 in a document is now rejected with 400 instead of causing a 500. Tests: `http.test.ts`, `sync.test.ts`. |
| SEC-05, AI-01 | No spending control on the AI companion | Partly fixed | `companion/guard.ts`: app-wide USD caps per UTC day and month, per-person token budgets, concurrency caps, worst-case reservation, a block after repeated rejected requests, an emergency stop (env and admin endpoint), and usage metered from provider token counts. Production refuses `COMPANION_ACCESS=open` with a paid model and requires a verified email by default. Tests: `guard.test.ts`, `companion.test.ts`, `admin.test.ts`. **Remaining:** sending verification emails and the sign-up UI (task 13). Until then a production companion cannot be used by anyone, which is the safe failure. |
| AI-02, LIC-3, SEC-07 | Privacy text hid Anthropic and its retention | Fixed | New texts (en, hi) name Anthropic and state 30-day deletion, up to 2 years for content flagged under its usage policy, and legal holds. Source: Anthropic privacy centre and API data-retention docs, read 2026-12-31. Shown in the companion, the consent notice and About. |
| LIC-M1 | No explicit consent before data goes to a third-party AI | Fixed | Consent notice before the first question when the provider is Anthropic. The accepted version is stored in `preferences.companionConsent`, and a new version asks again. E2E: `companion.spec.ts`, `expo/companion.spec.ts`. |
| LIC-M2 | No in-app report for AI replies (Google Play) | Fixed | "Report reply" on web and mobile, `POST /v1/companion/reports`. Only server-signed replies can be reported. Reports are limited per day, kept 90 days and listed at `/v1/admin/companion/reports`. Tests: API, client and E2E. |
| AI-04 | Tone safeguards never checked against a real model | Partly fixed | The prompt now says how to answer distress (care first, the chart does not decide, someone trusted, emergency services or a crisis line; never the timing of death or danger). An evaluation harness (docs/AI_EVAL.md) asks 18 fixed questions in English and Hindi, screens each reply and writes a review sheet; its screens are tested, and each was broken once on purpose to confirm a test fails. **Outstanding:** the run against a real model, which costs money and was not authorized. The runner refuses a paid model unless `--max-usd` covers its worst case. |
| CALC-1 | Purnimanta month wrong in the Krishna paksha of adhika months | Fixed | `panchang.ts`: an adhika month keeps its name and flag in both halves. 15 pinned dates for 2023 and 2026 in `test/panchang.test.ts`. |
| PROD-1 | No sign-in or sync UI | Open (task 13) | The server side is done (commit 3cb4184 and the security fixes after it); the web and mobile UI are next. |
| PROD-3 | No festivals or named vrat days | Partly fixed | Sankranti reminder rules (astronomical ingress). Named Ekadashis and festivals need a cited day-selection rule per tradition first (rule 5). |
| NOTIF-02 | Mobile reminders stop after about 7 days | Partly fixed | Planner side: `planReminders` can end the queue with a notice to open the app and reports how far reminders are planned (`summary.coveredUntilMs`). Test: `notifications-plan.test.ts`. **Remaining:** use it in the mobile app, background refresh. |
| MOBILE-01 | No keyboard avoidance in the native app | Open (task 18) | |
| TEST-1 | No CI | Fixed | `.github/workflows/ci.yml` has separate jobs: install, unit, integration, integration on postgres:16 with the migration drift check, typecheck, web lint, mobile lint, web build plus a client-bundle secret scan and the third-party notices check, Expo exports (web, Android, iOS) with the same checks, E2E, visual in a pinned Playwright container, a vulnerability gate and a license gate. All 15 jobs passed on GitHub for a220810 (run 53101010966), the postgres job on its first run. |
| TEST-2, SEC-08, ARCH-06 | Delete-all leaves corrupt-data backups | Fixed (domain); UI part open | Backups live under one key (at most 3, no duplicates). Delete-all removes every `astro-guru:` key, including backups from older builds. Test: `storage-store.test.ts` "delete-all leaves no astro-guru key". **Remaining:** the apps do not yet tell the person that data was recovered, or offer the backup for export. |
| TEST-7 | Native code and web reminders untested | Open (task 18) | |
| ARCH-01 | Web tabs overwrite each other's data | Fixed | Saves are operations. Before writing, a tab reads the stored copy and replays only its own unsaved changes on top of another tab's write; stale changes that no longer apply are dropped. Tabs follow each other through `storage` events, and a deletion in one tab clears the others. Tests: `storage-store.test.ts` "several tabs on one storage". **Limit:** the read and the write are not atomic across tabs, so two saves within the same few milliseconds can still lose one. |
| ARCH-02 | Stored-document versioning breaks across app versions | Fixed (domain and API); UI part open | Compatibility policy above `AppDataSchema`. Stored objects keep unknown fields, top-level ones included. `minReaderVersion` marks breaking changes. A document that needs a newer build loads as `too-new`: read-only and never overwritten. The sync API uses the same parser: it keeps unknown fields and answers 422 `document_too_new`. Tests: `storage-store.test.ts` "documents from other app versions" and `sync.test.ts`. **Remaining:** the apps do not yet show the `too-new` notice. |
| ARCH-05 | The store never saves again after one failed save | Fixed (domain); UI part open | A failed save is recorded as `saveError`, and the changes are kept and retried (1 s, 5 s, then every 30 s). `flush()` never rejects; it reports whether everything was saved. Delete-all works after a failure. Tests: `storage-store.test.ts` "failed saves". **Remaining:** the apps do not yet show the notice. |

## Medium and low items fixed in this phase

| ID | Finding | Fix and test |
| --- | --- | --- |
| AI-03, ARCH-M1 | Rate limiter did O(n) work per new key after 10,000 keys | Expired entries are swept at most once per window, and the oldest are evicted above `maxKeys`. Test: `http.test.ts`. |
| AI-05 | Client could forge assistant turns and fake `<app_data>` | Each reply is signed with HMAC-SHA256, bound to the question it answers. Unsigned or altered turns get 400. `<app_data>` tags in user text are defused. Tests: `companion.test.ts`, `packages/ai/test/companion.test.ts`. |
| AI-06 | Free-text place names reached the system-level data block | The server names a place only if it is a catalog city within 100 km of the coordinates. Otherwise it uses coordinates rounded to 0.1°. Test: "names a place only when the server finds it in the city catalog". |
| AI-07, ARCH-10 | Usage, served model and refusals were discarded | The provider reports per-model usage, including server-side fallback iterations. Usage is recorded per subject, per day and per month. |
| AI-08 | Open access when not in production | Production refuses it with a paid model; other environments log a warning. Test: `sync.test.ts` (environment). |
| AI-09 | Prompt cache missed every follow-up | The per-minute time moved out of the cached data block into a turn note, sent as a mid-conversation system message, with a fallback for models that do not support it. |
| AI-10 | No keep-alive; SDK retry and timeout settings left at defaults | SSE keep-alive comments every 15 s. 1 SDK retry, an SDK timeout, and a route timeout of 120 s. |
| AI-M4 | 120 s abort against `max_tokens` 16,000 | Output allowance is now 6,000 tokens (`COMPANION_MAX_OUTPUT_TOKENS`). |
| AI-12 | "What the companion sees" differed from the model input | The preview now includes the turn note. |
| SEC-M2, AI-M3 | Without a proxy, all clients shared one bucket | The TCP peer address is used. |
| SEC-M3 | Better Auth's logger wrote personal data | A custom logger drops emails and reduces errors to names and codes. Test: `http.test.ts`. |
| SEC-M4 | `/v1/cities` and `/v1/me` writes had no limit | Both are now rate-limited. |
| SEC-13, TEST-14 | ICS let a bare CR through | Any line break becomes `\n`; other control characters are removed. Calendar names from the query are cleaned. Tests: domain `notifications-ics.test.ts`, `public.test.ts`. |
| SEC-14, LIC-4 | 2 high npm advisories | npm override `css-select@^7` (only used by `react-native-svg/css`, which the app never imports). `npm audit --omit=dev --audit-level=high` now passes. 7 moderate advisories remain in development tools (drizzle-kit's esbuild, Expo's minimatch); they have no fix without a major downgrade. |
| ARCH-11 (part) | — | The migration for usage, settings and reports is generated by drizzle-kit and runs at startup, as before. |
| TEST-9 | The Postgres path and migration drift were untested | The API tests run on a real Postgres when `TEST_DATABASE_URL` is set (`test/support/database.ts`: one database per test file, through `openPostgres`), and on PGlite otherwise. `npm run db:check -w @astro-guru/api` fails on drift between `schema.ts` and `drizzle/` (journal order, idx and dates, missing SQL or snapshot files, snapshot chain, schema against the last snapshot, and the committed SQL against `schema.ts` built from scratch; each check is tested in `test/migrations.test.ts` and was disabled once to confirm a test fails; a migration that does not apply is reported instead of stopping the check). CI job `integration-postgres` (postgres:16) runs both. Running the suite on Postgres 16 found two production-only bugs, both fixed in `src/db/client.ts`: processes starting together failed their migrations with 23505 (now under an advisory lock), and an idle connection closed by the server ended the process (now logged). Tests: `database.test.ts`; in `sync.test.ts`, simultaneous If-Match writes and first uploads. On Postgres those requests are held behind a table lock until all four wait on it, then released together; without that they reached the table one after another, and a read-then-write update or a check-then-insert upload failed the tests only in some runs (1 of 10 and 2 of 6). With the lock, each fails them 5 of 5 runs. On PGlite (one connection) they run in turn. |

## Calculation fixes (task 15)

Merged into `claude/eloquent-einstein-evj85i` from three review branches:
calc/evidence (aa248c7, 03db856, 6d20203), calc/kundli (3e4b314, 13bf3e3,
9a56047) and calc/day-boundaries (946cbcb, 58ca5b9). Engine tests live in
`packages/astrology-engine/test/`. Every verified calculation has a row in
[CALCULATION_VERIFICATION.md](CALCULATION_VERIFICATION.md), generated from the
tests' own comparison code; `verification-register.test.ts` fails when it is
out of date.

| ID | Finding | Severity | Status | Fix and test |
| --- | --- | --- | --- | --- |
| CALC-2 | Polar transition days dropped all daily periods and the next sunrise; Today and Calendar disagreed | low | Fixed | Day boundaries (`src/panchang/dayBoundaries.ts`): sunset is the first one within 24 h after sunrise, and the next sunrise the first within 24 h after that sunset. Only the periods whose boundary is missing are left out, each named in `warnings`. The day summary uses the same bounds. The planner skips such days with a reason. Web and mobile show one note per warning. Tests: `panchang.test.ts` (Tromsø, 36 dates; consecutive dates meet), `reference-polar-transitions.test.ts` (27 boundaries against two USNO fixtures, max 28.8 s), `muhurat.test.ts`, E2E `today.spec.ts` and `expo/mobile-app.spec.ts`. The 24 h limit is an app convention. |
| CALC-3 | The planner's Brahma Muhurta preference could never score | medium | Fixed | The planner uses the Brahma Muhurta inside the sunrise-to-next-sunrise span: the 14th muhurta of the day's own night (`brahma-before-next-sunrise`). Tests: `muhurat.test.ts` (Delhi, 14 days equal the next date's Panchang value; Vardø 2026-05-14, where the night ends on the same date) and `muhurat-property.test.ts` (random preferred and avoided periods against a brute-force oracle). |
| CALC-4 | Inside the polar circles the ascendant was sometimes the setting point | low | Fixed | `src/ascendant.ts` adds 180° when the textbook point is on the western horizon, as in the Swiss Ephemeris documentation §6.4. Tests: `kundli.test.ts` (1,000 instants within ±85° and 500 polar instants checked with astronomy-engine's horizon transform; the audit's Tromsø example; unchanged within ±66°). These are property checks, not a reference comparison. |
| CALC-5 | Historical Indian local times were not modelled, could not be overridden and raised no warning | medium | Partly fixed | Warning `historical-local-time` for South Asian zones before 1956 and for any instant where the tz database gives local mean time (`isLocalMeanTime`). Tests: `kundli.test.ts` (23 cases). The 1956 cut-off is a disclosure threshold taken from the tz database's notes, not a per-city end date. **Remaining:** a per-birth clock override (KUN-03). |
| CALC-6 | Ayanamsa accuracy claims were not enforced by a test | low | Fixed | `ayanamsa.test.ts`: anchor, J2000, five IAE mean values, Spica and the method-block value. The IAE values are a secondary transcription from the Swiss Ephemeris documentation; the Spica check is a consistency check. The register lists all of them as Pinned. |
| CALC-7 | Calendar logic and several traditional tables had no independent or pinned tests | low | Partly fixed | Pinned table tests for Yamaganda, Gulika, Dur Muhurtam, Abhijit, Vijaya, Nishita and Brahma Muhurta, and the kshaya month of 1982–83. **Remaining:** edition and verse citations for the tables, and a fixture transcribed from a printed almanac (for example the Rashtriya Panchang). |
| CALC-8 | Udaya-tithi and observance decisions inside the engine's own error budget were not flagged | low | Fixed (engine, strings, companion) | `nearBoundary` on the Panchang and the day summary (`src/panchang/udaya.ts`): `udaya-tithi-near-boundary` when a tithi boundary is less than 40 s from the sunrise, `kshaya-tithi-near-boundary` when a tithi that began after the sunrise ends less than 40 s from the next sunrise. 40 s = largest sunrise-or-sunset error vs USNO (30.32 s) + largest tithi-end error vs DE441 (9.34 s), rounded up; the test recomputes it. English and Hindi notes; the companion's grounding includes them. Tests: `udaya.test.ts` (property test, 7 pinned dates incl. the audit's Delhi 2026-06-30 at 4.1 s, a scan of 2,924 days). **Remaining:** showing the notes on Today and Calendar (UI branch) and in reminders; each day still re-runs the ±0.5 s boundary search, so neighbouring days can print a boundary 1 s apart; the nakshatra at sunrise is not flagged. |
| CALC-9 | Samvat and month changed a day after a kshaya Chaitra Shukla Pratipada | low | Fixed | Documented and pinned: the year and month are those in force at sunrise (`method.samvat`, `method.lunarMonth`). Test: `panchang.test.ts`, Delhi 2026-03-19 is VS 2082 Phalguna, 2026-03-20 VS 2083 Chaitra. The New Year observance on a kshaya Pratipada belongs to PAN-17. |
| CALC-11 | `computePanchang` input validation was weaker than `computeKundli`'s | low | Fixed | `src/validate.ts` is used by the Panchang, day summary, Muhurat and Kundli. Test: `validate.test.ts` (17 bad inputs through all 4 entry points). A civil date the zone's clock skipped (Pacific/Apia 2011-12-30, Pacific/Kiritimati 1994-12-31) is now rejected with a RangeError that names it (`localDateExists` in `time.ts`). Month summaries leave that date out, and the calendar grids on web and mobile are laid out by date, so the weekday columns stay right. The Muhurat planner reports it as a skipped day (`date-not-in-zone`, English and Hindi). Mutation check: without the new check, 8 tests fail. |
| CALC-12 | Navamsa (D9) lagna sensitivity to birth-time error was not disclosed | low | Fixed | Warning `navamsa-ascendant-sensitive` when the D9 lagna changes within ±5 min; the approximate-time note names the D9 lagna. Tests: `kundli.test.ts` (trigger and no-trigger cases, 121 minutes checked one by one), E2E `kundli.spec.ts`. |
| CALC-13 | Ayana (tropical) and Ritu (lunar) were shown under plain labels that differ from common usage | low | Fixed | The labels now name the convention: Ritu (lunar), Ayana (tropical) and a new Ayana (sidereal) row (`ayanaSidereal`: Uttarayana from Makara Sankranti to Karka Sankranti, as most printed Panchangs count it), in English and Hindi, on web and mobile. The method panel explains both and the companion grounding names both. Tests: `panchang.test.ts` checks the tropical change date against the 6 USNO solstices 2025–2027 and the sidereal change against the Sun entering sidereal Makara and Karka (swapping the two formulas fails both). Verification register: a new independently validated row (tropical) and a pinned row (sidereal). Solar ritu is still not computed (PAN-18). |
| TEST-4 | Yamaganda, Gulika, Dur Muhurtam, Vijaya and Nishita had no value tests | medium | Fixed | Exact 12-hour-day table tests in `panchang.test.ts`. |
| CALC MISS-1 | Displayed times are truncated to the minute, not rounded as documented | low | Documented | `docs/ACCURACY.md` now says times are truncated, so a shown time can be up to 59 s earlier. Formatting is unchanged; the choice between rounding and truncation is open. |
| TEST MISS-1 | The Lahiri ayanamsa had no test of its documented checks | medium | Fixed | Same tests as CALC-6. PAN-02 and PAN-03 now say their boundaries are verified relative to the engine's ayanamsa. The Makara Sankranti instant is still tested only to the date. |

## Muhurat property test (TEST-5)

Branch `test/muhurat-property`. The old property test in `muhurat.test.ts`
returned no window in 67% of runs (measured: 269 of 400 runs, seeds 1–10 × 40),
and it only checked windows that came back. It is replaced by
`test/muhurat-property.test.ts`.

| ID | Finding | Severity | Status | Fix and test |
| --- | --- | --- | --- | --- |
| TEST-5 | The Muhurat property test was vacuous in about 69% of runs and never checked completeness | medium | Fixed | A brute-force oracle reads only the Panchang output and the Intl clock, samples every Hindu day each minute, and requires every allowed stretch of at least the minimum length to be one returned window and every window to be one allowed stretch. The only boundary tolerance is the one-minute sampling step; window edges are also checked to the second. Segment facts and scores are checked on the same grid. Inputs: 10 places (DST changes at 01:00, 02:00 and midnight, a 30-minute DST, +05:45, +12:45, 64° N, and Havana, whose clocks go back across midnight); in zones with DST, one start date in four is a day or two before a change; 1–3 days; included nakshatras mostly ones that occur. 83% of runs now return a window (827 of 1,000, seeds 1–10, with Havana; 82% before Havana was added); the test fails below 60%. 100 runs take about 6.5 s in the engine suite. Nine planner mutations (always empty, last window of a day dropped, day ends 30 min early, minimum length × 1.5, excluded nakshatras ignored, segment facts off by 1 ms, subtraction 1 s late, and the two bugs below) each fail the new test (the DST one in about 37% of runs, as the review measured; its four fixed-date tests in `muhurat.test.ts` fail every time); the old test caught only the segment one. |
| TEST-5a | Repeated Choghadiya qualities lifted the restriction: the API accepts `['auspicious','auspicious','auspicious']`, and three entries were read as "all three" (reachable through `POST /v1/muhurat`; the apps send presets) | low | Fixed | The planner restricts unless all three qualities are named. Test: `muhurat.test.ts` "restricts to the named Choghadiya qualities even when they are repeated". |
| TEST-5b | On daylight-saving days the local clock window was wrong: a skipped start began an hour late (New York 2026-03-08, 02:30–05:00 began at 03:30), a skipped end ran an hour long, and a repeated clock time counted once. Which occurrence counted depended on the date the search ran, because Luxon reads a repeated local time with the zone's current offset | low | Fixed | The window is computed on stretches of constant UTC offset (`utcOffsetStretches` in `src/time.ts`). Tests: `muhurat.test.ts` "local clock window on daylight-saving days" (New York both ways, Sydney; the fall-back case under two different "today" dates). Results for zones and dates without a change are unchanged (checked against the old planner: Varanasi 7 days, Delhi 30, New York 30 and 40). |

Found while building the oracle (outside the planner):

- **Repeated local midnight** [low, fixed after the merge]: where clocks go
  back across midnight (America/Havana, 2026-11-01, 01:00 → 00:00),
  `startOfLocalDay` and `endOfLocalDay` resolved the two midnights
  differently, and which one depended on the date the code ran (Luxon guesses
  the offset from the current time). The Panchang of 2026-10-31 then ended
  slightly after that of 2026-11-01 began (1 s in the review's run, 29 ms on
  2027-01-01), so consecutive days did not meet as documented. Fix:
  `startOfLocalDay` returns the first instant of the date (the earlier of two
  midnights, or the clock change when midnight is skipped), and `endOfLocalDay`
  and `nextLocalMidnight` are defined through it. Tests:
  `test/local-day.test.ts` (Havana and Santiago under a summer and a winter
  "today"; every offset change 1990–2035 in 11 zones, including Beirut, Lord
  Howe, Troll, and the skipped dates at Apia and Kiritimati; random dates).
  Havana is back in the property test, which catches the old code on its
  first Havana case near a November change. Each of these tests fails on the
  old `src/time.ts`.
- **Un-awaited fast-check assertions** [low, TEST-12]: fast-check 5 reports a
  failed property by rejecting the promise `fc.assert` returns. Without
  `await`, Vitest marks the test as passed and fails the run with an
  "unhandled rejection" instead (checked with a broken `subtract`). Fixed:
  every call is awaited now (`kundli.test.ts`, 5 calls; `packages/ai`
  `client.test.ts` and `companion.test.ts`, one each; all 7 properties pass
  when awaited), and `scripts/check-test-hygiene.mjs`, run in the CI unit
  job, fails on an `fc.assert` that is neither awaited nor returned. Property
  tests in the engine and AI packages take `FC_SEED=<seed>` to replay a run
  (`scripts/fast-check-seed.ts`; checked: one seed repeats its values, no seed
  varies). Still open in TEST-12: `networkidle` waits in two Expo specs,
  `failOnFlakyTests` in CI, and local E2E runs reusing whatever server
  listens on the ports.

## Security review of the account server (commit 3cb4184)

An independent reviewer attacked the account server with scratch tests. They
confirmed 10 defects: 5 medium and 5 low. They also found a test-suite gap:
Vitest sets `TEST`, and Better Auth then skips its own origin and callback
checks. The fixes are in the commit that follows 3cb4184. Each attack is
repeated in `apps/api/test/account-security.test.ts`, which must now fail to
succeed. The reviewer's original attack files were re-run against the fixes:
every attack now fails.

| # | Severity | Finding | Fix | Test |
| --- | --- | --- | --- | --- |
| Gap | — | Better Auth skipped its origin and callback checks under Vitest, so the suite never exercised them | `advanced.disableOriginCheck: false` is set explicitly | The redirect tests below now see Better Auth's 403s |
| 1 | medium | Password-reset tokens were written to the request log (the token is in the link path) | The request log redacts `/reset-password/<token>` and any path segment of 20 or more token characters (`redactPath`, `app.ts`) | "finding 1" (opens the emailed link with logging on) |
| 2 | medium | The verification link signed in whoever opened it: account pre-hijacking and login CSRF | `autoSignInAfterVerification: false`; the person signs in with the password. The existing-account email says a reset makes the account theirs alone | "finding 2" (pre-registration; signed-in person opening someone else's link) |
| 3 | medium | With `NODE_ENV` unset, a public server used the development mailbox, readable by anyone | Production rules now also apply when `BETTER_AUTH_URL` is not a development host (`isDevelopmentHost`, `env.ts`). The development mailbox is refused under those rules and answers only loopback clients | "finding 3"; `sync.test.ts` "a public BETTER_AUTH_URL means production" |
| 4 | medium | Sign-up still revealed registered addresses through name and image validation | A Better Auth `before` hook validates and trims name and image before the account lookup, for `/sign-up/email` and `/update-user` | "finding 4" (new and existing addresses give identical answers) |
| 5 | medium | Reset response time revealed registered addresses (about 250 ms more with a slow mail server) | Mail is sent in the background and never awaited by the request. Under production rules, sign-up, reset and resend-verification answers take at least 400 ms | "finding 5" |
| 6 | low | Reset links could be sent to the `astroguru://` scheme, which any Android app can claim | `/request-password-reset` accepts only relative paths or the web app's own origins (`isAllowedResetRedirect`) | "finding 6" |
| 7 | low | If cleanup after deletion failed, the account was gone and the cleanup never ran | Cleanup runs in `beforeDelete`, so a failure aborts the deletion (500, account kept) | "finding 7" |
| 8 | low | The export left out companion reports | Reports made by the account are in the export, without the internal subject key | "finding 8" |
| 9 | low | Production accepted an empty `CORS_ORIGINS` and plain `smtp://` without TLS | Production requires at least one origin. An `smtp://` URL must upgrade to TLS (`requireTLS`) | `sync.test.ts` |
| 10 | low | No limit on account email per recipient (mail bombing from many addresses) | At most 5 messages per address per hour and 20 per day, dropped silently so the answer does not change (`RecipientLimiter`, `mail.ts`) | "finding 10" |

Confirmed unchanged after the fixes (reviewer's production-mode checks re-run):
- Better Auth origin checks: 403 for a foreign or missing origin.
- Bad `redirectTo` and `callbackURL`: 403.
- Cookie writes to `/v1/me` from a foreign origin: refused.
- A foreign-origin preflight gets no `Access-Control-Allow-Origin`.
- Cookies are `__Secure-`, HttpOnly, Secure, SameSite=Lax.
- Rate limiting answers 429 after repeated failed sign-ins under production rules.

Limits that remain:
- The per-recipient mail limit and Better Auth's rate limits are kept per process. Several instances need a shared store or an edge limit.
- Development mode still defaults to the in-memory mailbox. It is safe only because it now answers loopback clients alone.

## Review of the local-data store rewrite (commit 7e476d5)

Two independent reviewers attacked the rewritten store with scratch tests:
one looked at concurrency and data loss, the other at compatibility and
privacy. Verifiers then re-ran every finding with their own tests. All nine
distinct findings were confirmed (two only in part). Each now has a
regression test in `packages/domain/test/storage-store.test.ts` (block "data-layer
review of commit 7e476d5"), `apps/api/test/sync.test.ts` or
`tests/e2e/tabs.spec.ts`. The reviewers' and verifiers' scripts were re-run
against the fixes and now show the fixed behaviour.

| # | Severity | Finding | Fix | Test |
| --- | --- | --- | --- | --- |
| 1 | Medium | A newer build's document that this build cannot validate (say, a longer name limit, with no `minReaderVersion`) was treated as damaged: backed up out of sight and overwritten with stale data at version 1; the sync API answered 400 | `parseAppDocument` treats a failing document with a higher `schemaVersion` as too new (read-only, never written; 422 from the API). The policy now lists relaxed limits among the changes that raise `minReaderVersion` | Unit: read-only on event and on save, stored text unchanged, no backup. API: 422 |
| 2 | Medium | Editing a profile rebuilt the birth details from the form: fields a newer build added were lost, and HH:MM:SS became HH:MM even when only the name changed | `updateProfile` merges birth details (`mergeBirthDetails`): unknown fields stay, and a time with seconds stays when the form's HH:MM is unchanged | Unit: rename keeps seconds and unknown fields; a changed time replaces it |
| 3 | Medium | Export dropped a newer version's top-level fields; import kept the replaced document's fields, and could write a v1 body beside v2 fields | `actions.exportData` exports the document with its unknown fields; `importAppDocument` returns them; `replaceAll(data, extras)` replaces them, also when merged onto another tab's write. Both apps use these | Unit: export/import round trips, v1 import leaves no v2 fields, merge keeps the import's fields |
| 4 | Low | In read-only mode, export wrote empty defaults labelled as the person's data | A read-only store exports the stored document unchanged | Unit |
| 5 | Low | A storage event arriving after the tab had already merged that change rolled the tab back to an old copy; a late deletion event dropped changes made after it | The store re-reads storage on every event instead of trusting the event's value, and ignores it when nothing changed since its own write. Events, saves and deletions run one at a time | Unit: held events released late. E2E: a real browser tab whose events are held, then delivered. Both fail with the old behaviour |
| 6 | Low | `flush()` reported success after changes were dropped (failed delete-all, switch to read-only) | `flush()` resolves false once when changes were dropped, and waits for work queued while it waits. A failed delete-all keeps the changes if the document is still stored | Unit |
| 7 | Low | With an async adapter, a save could run during delete-all and write the data back; a deletion during a write was undone in memory | Delete-all runs in the save queue; saves wait while it runs; a generation counter makes a save abandon its result when the document was replaced meanwhile. Both shipped adapters are synchronous, so this was latent | Unit, with a timed async adapter. Breaking the sequencing and the guard together fails 2 tests; each alone is covered by the other |
| 8 | Low | If keys could not be listed, delete-all deleted nothing; the apps showed no error | The known keys (document, backups) are deleted anyway and the failure is reported. Web and mobile show "Could not delete everything from this device. Try again." | Unit |
| 9 | Low | Sync upload answered 500 for lone UTF-16 surrogates (now also in unknown fields) and echoed a stack-overflow message for deep nesting | An iterative check before validation rejects NUL, lone surrogates (keys and values) and nesting deeper than 32 levels with fixed 400 messages. A literal backslash-u0000 is no longer refused | API: 5 cases plus 20,000 levels |
| Gap | — | The two-tab E2E test's "writes nothing back" check passed with the old store | Tab B now makes a change after the deletion and the stored document must hold only that change; a second test covers late events | Both tests fail against the old behaviour |

Decision: a document that is damaged (not JSON, or invalid at this build's
own version) is still backed up and replaced by what the tab shows, as before.
With finding 1 fixed, that path no longer applies to newer documents.

Mutation check: twelve deliberate breaks of the fixes were run against the new
unit tests. Eight were caught on their own. Four are overlapping guards, each
covered by another guard; breaking the overlapping pairs is caught.

## Task 17 progress (domain layer)

These are fixed in `packages/domain` and covered by `test/notifications-plan.test.ts`; the app wiring and rule editor UI are still open.

| ID | Finding | Status |
| --- | --- | --- |
| NOTIF-01, PROD-4 | Rules could not express weekdays, a place per rule or festivals | Domain fixed: optional `weekdays`, `place`, `ignoreQuietHours` on every rule, a `sankranti` kind, Nishita Muhurta added to the notifiable periods. Old stored rules load unchanged. UI open. |
| NOTIF-06 | Quiet hours used the Panchang place's zone | Fixed in the planner: judged in `deviceZone`; bodies name the place when it differs. Apps must pass the device zone. |
| NOTIF-07 | Vriddhi tithi gave two "tomorrow" reminders | Fixed: one reminder per tithi occurrence, on the first sunrise day. Regression: Bengaluru 2026-05-26/27. |
| NOTIF-08 (text part) | "starts in N min" went stale when delivered late | Fixed: bodies give absolute times. The Android exact-alarm part is open (task 18). |
| NOTIF-09 (planner part) | No plan summary | `summary` gives the next reminder, covered-until, whether the cap cut the plan, and per-rule counts suppressed by quiet hours. |
| NOTIF-11 | Quiet hours silently swallowed rules | Suppressions are counted per rule, rules can opt out, and `clockTimeInQuietHours` lets editors warn. |
| NOTIF-12 | Eve-of-tithi reminder lost at the horizon edge | Fixed in `planRemindersForData`: days cover the horizon plus the largest lead. |
| PROD-7 (data part) | Muhurat windows could not be saved or reminded | `savedMuhurats` in the app document with an optional reminder; planned with the other reminders. UI open. |
| NOTIF-05, ARCH-12 | Overlapping mobile reschedules left stale notifications; reschedules ran on unrelated changes | Fixed: `createReminderSync` serializes runs, a newer request overtakes an older one (including an OS call still in flight), and an unchanged plan touches nothing. The mobile app uses it. Tests: `reminder-sync.test.ts`. Not yet run on a device. |
| NOTIF-09 (platform part) | Everything cancelled before replanning; errors swallowed | Fixed: the plan is computed first, and a failure keeps the current reminders. Every run reports its outcome and summary (`lastReminderSync` in the mobile app). Showing it in Settings is UI work. |
| NOTIF-14 (channel part) | The Android channel was created only when asking for permission | Fixed: the channel is created once per launch, before any prompt or schedule. The stale "blocked" notice is UI work. |
| NOTIF-15 (ICS part), PROD-7 (export part) | ICS had no alarms; Muhurat windows could not be exported | Fixed in the domain: VALARM support and `savedMuhuratToEvent` (stable UID, alarm, reasons). Tests: `ics-muhurat.test.ts`. The export button is UI work. |

## Task 16 progress (mobile app)

Fixed in `apps/mobile` on the mobile branch of task 16 and covered by the Expo E2E tests (react-native-web, with axe). The web findings of task 16 (PROD-11, MOBILE-05, 06, 08, 09 and 10) are fixed on web (next section).

| ID | Finding | Fix and test |
| --- | --- | --- |
| MOBILE-02 | Companion and About were hidden tabs: back went to Today, no back button, no tab highlighted | Five tabs with `expo-router/js-tabs` and `backBehavior="history"`; the Companion is a real tab; Settings and About are stack screens above the tabs with a Back button; inactive tabs are hidden from the accessibility tree on web (`enableScreens`). Test: `tests/e2e/expo/mobile-app.spec.ts` "Tab bar: five tabs, Settings in every header, Back returns to the tab it came from (MOBILE-02)" (Kundli → Companion → back to Kundli; Settings → Back) and "List rows are links to the screens they name" (About → Back). |
| MOBILE-03 | The Companion kept a stale chart when reopened from Kundli | The conversation is keyed by date, place and profile, so a new profile starts a new conversation with that chart selected. Test: `tests/e2e/expo/companion.spec.ts` "Companion: asking about another chart from Kundli selects that chart (MOBILE-03)". |
| MOBILE-11 | Tab labels clipped at the descenders | The tab button no longer adds 5px padding on every side, which left the label 9px of the row; labels use the caption role (12/16 English, 14/20 Hindi) with bundled fonts; calendar cells grow (`minHeight`) instead of a fixed aspect ratio. Tabs are as wide as their pill or label, whichever is wider, and share the rest (like the web bar's `minmax(max-content, 1fr)`), so "Companion" (67px) is not cut to "Compan…" at 320; labels stay under the icons at 768 and wider. Test: "Tab labels are not clipped (MOBILE-11, en/hi, 412px and 320px)" checks each label's line box, that it sits inside the bar on every side, is not truncated and uses Inter or Noto Sans Devanagari; "Tablets keep the phone tab bar" checks 768. Under large device text on the narrowest phones the labels shrink to fit (`adjustsFontSizeToFit`, at least 75% on iOS); that is still to check on a device (MOB-06). |

### Review of the mobile branch (fixed on `ui/mobile-fix`)

An independent review of `ui/mobile` probed every Expo screen at 320, 360, 375, 412 and 768 in English and Hindi. Its findings and fixes, each with an Expo E2E test in `tests/e2e/expo/mobile-app.spec.ts` or `companion.spec.ts`:

| Finding | Fix and test |
| --- | --- |
| "Delete all my data from this device" ran past the card and the screen at 320-375 | Buttons are never wider than their row, so the label wraps. Test: "Nothing runs past the screen edge at 320px / 360px" (Today, Calendar, Muhurat results, Kundli, Settings; also no text cut off with an ellipsis). |
| The Day/Night choice carried over to other dates | Both Day/Night switches are keyed by date, so each date starts on the part holding now (today) or Day. Test: "Day or Night follows the date". |
| Labels beside the icons at 768 and wider, the pill touching its label | `tabBarLabelPosition: 'below-icon'`. Test: "Tablets keep the phone tab bar". |
| Screen readers on iOS and Android never heard a period's quality | The row's label now reads name, note, quality, time and Now. Test: "Period rows are read with their traditional quality". |
| A time range broke inside "(next day)" at 320 | Period rows put the time on its own line (Now badge beside it); Muhurat windows put the score on the date line. Test: "Time ranges break only after the dash at 320px" (Nishita and a Muhurat window). |
| Hindi chart labels overlapped and were 10-13px as drawn | Hindi labels are at least 14px as drawn (16-20 chart units) with a 1.45 em line step; the chart geometry is unchanged. Test: "Kundli chart labels in Hindi". |
| Today's calendar disc touched the paksha day | A 32px circle drawn by the day number's own box, the paksha day below it. Test: "Calendar: today's circle clears the paksha day". |
| Companion suggestions centred their wrapped lines; "Try again" while offline was silent | Suggestions align to the start; the offline check is announced ("Checking…", then the offline message again) and the button is busy while it runs; on iOS and Android the check also runs when the app returns to the foreground. Test: "Companion: offline notice; Try again says whether the connection is back". |
| The web header's Back button was 30×30 | 44×44. Test: the MOBILE-02 tab bar test measures it. |

## Task 16 progress (web)

The "Quiet Sky" design (`docs/DESIGN.md`) on web, from branches `ui/web` and `ui/web-fix`, covered by the web E2E tests (with axe). The native findings (MOBILE-02, MOBILE-03, MOBILE-11) are in the mobile section above. Both apps use one implementation of the shared tokens, strings, range parts and `glance()` helper.

| ID | Finding | Status | Evidence |
| --- | --- | --- | --- |
| PROD-11 | Phone web: nav on two rows, Rahu Kaal far down, Kundli tables clipped | Fixed (web) | A bottom tab bar of five below 64rem; an "At a glance" card at the top of Today with what is in effect now, the next change and the key times (Rahu Kaal, Abhijit); Kundli positions and houses become cards. `tests/e2e/navigation.spec.ts` (one row of five at 320–412px in en and hi; no horizontal scroll at 320px on Today, Calendar, Muhurat results, Kundli and Settings), `today.spec.ts` (glance region). The D9 chart labels were not moved; the chart drawing is unchanged. |
| MOBILE-05 | Kundli positions hid 4 of 7 columns on phones | Fixed | `rtable--cards`: below a 40rem container each graha is a card showing all 7 fields with labels; the table semantics stay (explicit roles). Reflow test for Kundli at 320px; `kundli.spec.ts` row assertions unchanged and passing. |
| MOBILE-06 | Period and Choghadiya times broke across lines; "now" missed the name | Fixed | `TimeRange` keeps each time and its day marker on one line and breaks only between start and end; below a 34rem container the tables become two-line lists with the badge under it. `tr.is-now` tints every cell, with a 3px bar and a Now badge. `today.spec.ts` ("Yamaganda" row with "Now"), axe on Today at desktop, Pixel 7 and 320px. |
| MOBILE-08 | Choghadiya grid overflowed at 320px | Fixed | Every grid uses `minmax(min(Xrem, 100%), 1fr)` or container queries. `narrow` Playwright project (320×640) runs every `@mobile` test including axe; `navigation.spec.ts` reflow checks. |
| MOBILE-09 | Calendar observance labels wider than the cells on phones | Fixed | Below a 52rem grid (phones and tablets up to about 880px wide) a cell shows the day, the paksha day number and a moon glyph; the marker name and tithi are visually hidden (clip), so the accessible names are unchanged. A list of observance days follows the grid. The first web pass switched at 34rem, which left tithi names and marker pills spilling into the next day between 641px and about 880px; the threshold now follows the measured widest content. `calendar.spec.ts` (names unchanged; no cell content outside its cell and no cell cut off by the card at 320, 412, 641, 700, 768, 834, 900, 1024 and 1280px in en and hi, for January 2026 and February 2027), `navigation.spec.ts` (observance list rows). |
| MOBILE-10 | Web header nav wrapped to two rows on phones | Fixed | One `nav` element: a 64px header row at 64rem and above; below it a 56px header with a Settings link and a bottom bar of five. On short viewports (400% zoom) the row is static and runs edge to edge, so the five tabs fit 320px. In forced colours the current item keeps a `Highlight` pill or underline. `navigation.spec.ts` (phone and desktop rows, header height, `aria-current`, 320×256 and 320×480 with no horizontal scroll in en and hi, axe), `a11y.spec.ts` (forced colours). |

## Remaining backlog (open)

These are grouped by the task that will cover them. Severity is shown in brackets.

- **Task 13, auth and accounts:** PROD-1 [high], PROD-2 [medium], SEC-15 [future].
  - Server side fixed in commit 3cb4184 and hardened after the security review above:
    - SEC-06: verification, reset and identical sign-up answers.
    - SEC-11: production requires https URLs and explicit origins.
    - SEC-12: deletion needs the password or a fresh session, and cookie writes need a trusted origin.
    - ARCH-08: the shared `@astro-guru/api-client` package.
  - The UI half of ARCH-08 (telling a signed-in user apart) is still open.
- **Task 15, calculation:** CALC-1 to CALC-4, CALC-6, CALC-8, CALC-9, CALC-11 to CALC-13 and TEST-4 are fixed (see the table above).
  - CALC-5 remainder: per-birth clock override, KUN-03 [medium]
  - CALC-7 remainder: table citations and a printed-almanac fixture [low]
  - CALC-8 remainder: Today shows the near-boundary notes on web and mobile; still to do: the Calendar grid and reminders (UI), and sharing one boundary search between neighbouring days [low]
  - CALC-10 [low]
  - CALC-13: fixed. Ayana and Ritu are labelled by convention, and the sidereal ayana is shown next to the tropical one.
  - CALC-11: fixed. Skipped civil dates are rejected, left out of month summaries and calendar grids, and reported by the Muhurat planner.
  - MISS-1: documented; rounding or truncation still to decide [low]
  - MISS-2 to MISS-4 (accuracy and vriddhi)
  - TEST-5: fixed, with two planner bugs it found (see "Muhurat property test" above). The repeated local midnight it found is fixed too.
  - TEST-6: fixed. The grounding property test rebuilds every period line, each limb line, the sunrise line and the Choghadiya lines from an independent engine call and the English strings, and requires the period list to match exactly. Mutation-checked in `grounding.ts`: dropping Rahu Kaal, swapping the Rahu and Gulika labels, writing a period's start as its end, and dropping a tithi each fail it (the old test passed the first two).
  - TEST-13: fixed. The limb-boundary tolerance is 15 s (measured worst 9.9 s), and the docs and the About text state the measured figure and the tested bound.
- **Task 16, UI/UX:** all fixed (tables above): MOBILE-02, MOBILE-03 and MOBILE-11 on mobile; PROD-11, MOBILE-05, MOBILE-06 [medium] and MOBILE-08, MOBILE-09, MOBILE-10 [low] on web. LIC-2 [medium] and MISSED-01 [low]: fixed. Every icon is rendered from one original mark (`packages/design-tokens/brand/mark.svg`, register UI-05); a test fails if a template icon returns, and the web app has Apple touch, SVG and manifest icons.
- **Task 17, notifications and Muhurat:**
  - NOTIF-01 to NOTIF-10 [medium]
  - NOTIF-11 to NOTIF-14 [low]
  - NOTIF-15 [future]
  - PROD-3 [high]
  - PROD-4, PROD-5, PROD-7 [medium]
  - CALC-14 [future]
  - New Year observance on a kshaya Chaitra Shukla Pratipada (CALC-9 follow-up, PAN-17)
- **Task 18, native readiness:** docs/NATIVE.md gives run and signing steps for every target, checked against the SDK 58 Expo docs. An Android release APK compiled and packaged here (debug-signed, arm64-v8a; never installed or run: no device, no KVM); the iOS project was generated, not built.
  - MOBILE-01 [high]
  - MOBILE-02, MOBILE-03 [medium]: fixed in task 16 (table above).
  - MOBILE-04 [medium]: fixed in configuration; not yet seen on a device. The app icon, adaptive layers and splash are the project's own, with a dark splash image and a 96 px white notification icon (`expo-notifications` `icon`).
  - MOBILE-07 [low]: fixed (`expo-system-ui` installed; prebuild not re-run).
  - MOBILE-13 [low]: partly fixed. The iOS location strings are accurate and the motion and full-accuracy keys are gone; the Android channel is created at launch (8029e19). Notification taps still open nothing specific.
  - MOBILE-12, MOBILE-14, MOBILE-15 [low]
  - TEST-7 [high]: partly addressed: a release build compiles; nothing native has run.
  - SEC-09 [low]: partly fixed. Android Auto Backup is off (`allowBackup: false`). iCloud backup on iOS and the unencrypted SQLite file remain open decisions.
  - MISSED-02 to MISSED-04 [low]
- **Data layer:**
  - ARCH-01, ARCH-02, ARCH-05, TEST-2, SEC-08, ARCH-06: fixed in the domain (see the table above). The app notices are still open.
  - ARCH-07 [medium]
  - ARCH-12, ARCH-M3 [low]
  - PROD-12 [medium]
  - MISS-3 [medium]
- **Licensing and policy:** LIC-1 [medium]: partly fixed. Notices for every npm package the web browser build and the iOS and Android JavaScript bundles contain are generated from their source maps and checked in CI (register LEG-01). About on web links the notices file, and About on mobile opens an "Open-source licences" screen listing each package with its licence text (E2E with axe on both). Open: native-library notices, which need native builds. LIC-5 [low]: fixed. About on web and mobile credits GeoNames with links to its site and to the CC BY 4.0 licence, and says the data was modified (a selection of cities, only names, regions, coordinates and time zones, some former names added). The dataset's download date was never recorded, so none is claimed; LIC-6 [low]: fixed (license policy and an inventory by target in docs/THIRD_PARTY.md); LIC-7 [low]: fixed (`scripts/license-gate.mjs`, CI job "License gate"; a planted GPL package, an AGPL package inside an AND, a package with no license and Swiss Ephemeris as a dev dependency each fail it); LIC-8 [low]: fixed (react-i18next removed from both apps; lucide-react is now used by the web icons); LIC-9 [future]; LIC-M3 [low]: fixed with LIC-2 (the Expo web favicon is replaced too).
- **Security headers:** SEC-10 [medium]: fixed (register WEB-10). One gap is deliberate: `script-src` keeps `'unsafe-inline'`, because Next.js streams page data in inline scripts and prerendered pages (cacheComponents) cannot carry per-request nonces; without it every page fails. The policy still confines script files to this origin and all connections to this origin and the API. Nonces would mean rendering every page per request; hashes would mean hashing each build's inline scripts. HSTS is sent without includeSubDomains; an operator can extend it.
- **Testing infrastructure:** TEST-3 [medium]; TEST-8, TEST-10 to TEST-12 [low] (TEST-12: the un-awaited `fc.assert` calls and the seed policy are fixed; the Playwright items remain); TEST-15 [future]. TEST-9 is fixed (table above). All 20 visual baselines were regenerated in the pinned container after the task 16 merges, reviewed, and matched by a second container run (20 of 20); CI then passed the visual job on GitHub.
- **Product:** PROD-6, PROD-13 [low], PROD-8 to PROD-10 [medium], PROD-14 [future].
- **AI:**
  - AI-04 [high]: harness done; the real-model run needs authorization to spend (docs/AI_EVAL.md).
  - AI-11 [low]
  - AI-M2, SEC-M1 [medium]: fixed. Device positions are rounded to 0.01° (about 1 km) at capture, in the companion client and in the context builder; the iOS permission text is corrected. Places saved before the fix keep their precise position on the device until the person picks the place again, but leave it only rounded.
  - AI-M1 [medium]: fixed as far as it can be, and disclosed. A shared chart now carries whole degrees and dasha months (no dasha balance), and the server cuts finer values from older clients. This does not hide the birth moment: for six sample charts, the window of birth times that give the identical shared chart was 10 s to 4 min 20 s (the boundaries of degrees, padas and navamsas intersect), against about a second before. Any chart useful for explanation reveals the birth date and time, so the consent notice (version 2, asked again), the chart note and the privacy text now say so, and CLAUDE.md rule 6 records the exception.

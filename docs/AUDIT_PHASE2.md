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
| Visual baselines | 19 | match on the capture machine only; other machines differ (fonts) |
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
| AI-04 | Tone safeguards never checked against a real model | Open | Needs a paid API run, which was not authorized in this phase. An evaluation harness is planned; it will be documented as the outstanding real test. |
| CALC-1 | Purnimanta month wrong in the Krishna paksha of adhika months | Fixed | `panchang.ts`: an adhika month keeps its name and flag in both halves. 15 pinned dates for 2023 and 2026 in `test/panchang.test.ts`. |
| PROD-1 | No sign-in or sync UI | Open (task 13) | |
| PROD-3 | No festivals or named vrat days | Partly fixed | Sankranti reminder rules (astronomical ingress). Named Ekadashis and festivals need a cited day-selection rule per tradition first (rule 5). |
| NOTIF-02 | Mobile reminders stop after about 7 days | Partly fixed | Planner side: `planReminders` can end the queue with a notice to open the app and reports how far reminders are planned (`summary.coveredUntilMs`). Test: `notifications-plan.test.ts`. **Remaining:** use it in the mobile app, background refresh. |
| MOBILE-01 | No keyboard avoidance in the native app | Open (task 18) | |
| TEST-1 | No CI | Partly fixed | `.github/workflows/ci.yml` has separate jobs: install, unit, integration, typecheck, web lint, mobile lint, web build plus a client-bundle secret scan, Expo exports (web, Android, iOS), E2E, visual in a pinned Playwright container, and a vulnerability gate. Not yet run on GitHub. |
| TEST-2, SEC-08, ARCH-06 | Delete-all leaves corrupt-data backups | Open (task 15 follow-up) | |
| TEST-7 | Native code and web reminders untested | Open (task 18) | |
| ARCH-01 | Web tabs overwrite each other's data | Open | |
| ARCH-02 | Stored-document versioning breaks across app versions | Open | New fields are optional with defaults (for example `companionConsent`), which avoids the problem for this phase's change only. |
| ARCH-05 | The store never saves again after one failed save | Open | |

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

## Task 16 progress (web, branch `ui/web`)

The "Quiet Sky" design (`docs/DESIGN.md`) on web. The native findings (MOBILE-02, MOBILE-03, MOBILE-11) are handled on the mobile branch.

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

- **Task 13, auth and accounts:** PROD-1 [high], SEC-06 [medium], SEC-12 [low], ARCH-08 [medium], PROD-2 [medium], SEC-11 [low], SEC-15 [future].
- **Task 15, calculation:**
  - CALC-1 [high]
  - CALC-3, CALC-5 [medium]
  - CALC-2, CALC-4, CALC-6 to CALC-13 [low]
  - MISS-1 to MISS-4 (accuracy and vriddhi)
  - TEST-4, TEST-5 [medium]
  - TEST-6, TEST-13 [low]
- **Task 16, UI/UX:** web fixed on `ui/web` (PROD-11, MOBILE-05, 06, 08, 09, 10; see above). Open: MOBILE-11 [low] (native, mobile branch); LIC-2 [medium]; MISSED-01 [low].
- **Task 17, notifications and Muhurat:**
  - NOTIF-01 to NOTIF-10 [medium]
  - NOTIF-11 to NOTIF-14 [low]
  - NOTIF-15 [future]
  - PROD-3 [high]
  - PROD-4, PROD-5, PROD-7 [medium]
  - CALC-14 [future]
- **Task 18, native readiness:**
  - MOBILE-01 [high]
  - MOBILE-02, MOBILE-03, MOBILE-04 [medium]
  - MOBILE-07, MOBILE-12 to MOBILE-15 [low]
  - TEST-7 [high]
  - SEC-09 [low]
  - MISSED-02 to MISSED-04 [low]
- **Data layer:**
  - ARCH-01, ARCH-02, ARCH-05 [high]
  - TEST-2, SEC-08 [high/medium]
  - ARCH-06, ARCH-07 [medium]
  - ARCH-12, ARCH-M3 [low]
  - PROD-12 [medium]
  - MISS-3 [medium]
- **Licensing and policy:** LIC-1 [medium]; LIC-5 to LIC-8 [low]; LIC-9 [future]; LIC-M3 [low].
- **Security headers:** SEC-10 [medium].
- **Testing infrastructure:** TEST-3, TEST-9 [medium]; TEST-8, TEST-10 to TEST-12 [low]; TEST-15 [future].
- **Product:** PROD-6, PROD-13 [low], PROD-8 to PROD-10 [medium], PROD-14 [future].
- **AI:**
  - AI-04 [high], which needs an authorized paid run.
  - AI-11 [low]
  - AI-M1, AI-M2, SEC-M1 [medium]: exact device coordinates still reach the server, which uses them for the Panchang. The model sees them rounded to 0.1°.

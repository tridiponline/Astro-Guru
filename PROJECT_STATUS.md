# Project status

_Last updated: 2027-01-01 (session continuing from `feature/astroguru-foundation-v1` @ 712ed3d)._

## Phase 2 (in progress): audit, hardening, cross-platform

- **Independent audit done.** Nine specialist reviews were each checked by an
  adversarial verifier: 24 high, 56 medium, 69 low and 6 future findings, none
  refuted. The backlog with the status of each finding is in
  [docs/AUDIT_PHASE2.md](docs/AUDIT_PHASE2.md); the evidence is in
  [docs/audit/phase2-findings.md](docs/audit/phase2-findings.md).
- **Baseline reproduced:** 168 unit tests and 120 of 121 E2E tests passed. One
  Expo-web E2E test was flaky because of lazy route chunks; it is fixed with
  `asyncRoutes: false`.
- **Fixed so far:**
  - The API trusts forwarding headers only from `TRUSTED_PROXIES`, for its
    own limits and for Better Auth's.
  - Multi-day calculations no longer block the server.
  - Logs carry no personal data.
  - AI companion spending controls: dollar caps, token quotas, concurrency
    caps, abuse blocks, an emergency stop and admin usage endpoints.
  - Companion replies are signed, and only catalog place names reach the
    model.
  - A consent notice and privacy texts name Anthropic and its retention.
  - "Use my location" keeps the position only to 0.01° (about 1 km): it is
    rounded where it is captured, again when a question leaves the device
    (for places saved earlier), and where the companion's context is built,
    so the device preview matches the server. Measured effect on rise and
    set times: at most 2.3 s up to 41° latitude, 4.6 s at 60°. The iOS
    permission text no longer says the location never leaves the device
    (audit SEC-M1, AI-M2).
  - Native readiness: `docs/NATIVE.md` has exact run and signing steps for
    iPhone, iOS Simulator, Android phone and emulator, Expo Go and
    development builds. An Android release APK compiled and packaged here
    (debug-signed, arm64-v8a, from 8029e19), but it has never been
    installed or run: there is no device, and no emulator without KVM. The
    iOS project was generated only (no macOS).
  - Native configuration from the Android build check: Auto Backup is off
    (the local database holds birth data), three unused template
    permissions are removed, the iOS location and encryption keys are
    accurate, `expo-system-ui` is installed for automatic dark mode, and
    signing files are git-ignored. The API reads `apps/api/.env` and treats
    `KEY=` as unset, so the example file no longer crashes it.
  - The web app sends security headers on every page (audit SEC-10): a
    Content-Security-Policy that allows connections only to this origin
    and the API and forbids framing, plus the usual companions. Inline
    scripts stay allowed (Next.js needs them on prerendered pages). E2E
    checks all 7 routes for violations and that another site cannot frame
    the app.
  - A chart shared with the companion carries whole degrees and dasha
    months, and the server cuts finer values. That still reveals the birth
    date and time to within minutes (measured), so the consent notice
    (raised to version 2, so everyone is asked again), the chart note and
    the privacy text now say so plainly (audit AI-M1).
  - The app's icons are its own (audit LIC-2, MOBILE-04, MISSED-01): one
    original mark, a sunrise over the horizon with a crescent moon
    (`packages/design-tokens/brand/mark.svg`), rendered by a committed
    script into the web favicon, SVG, Apple touch and manifest icons (the
    web app is now installable), the mobile app icon, Android adaptive and
    monochrome layers, light and dark splash, and a white Android
    notification icon. A test fails if a Next.js or Expo template icon
    returns. Not yet seen on a device.
  - Open-source notices (audit LIC-1, LIC-5): `npm run notices` lists
    every npm package the browser build and the iOS/Android JavaScript
    bundles actually contain (from their source maps), with each package's
    own license text: 16 on web, 60 on mobile. CI rebuilds with source maps
    and fails if a shipped package has no notice. About links them on web
    and opens an "Open-source licences" screen on mobile, and credits
    GeoNames with links and a note that the data was modified. Still open:
    native-library notices (they need native builds).
  - License gate (audit LIC-7, LIC-6): CI fails if any package that can
    reach production has a license outside the written policy
    (docs/THIRD_PARTY.md), or if Swiss Ephemeris appears anywhere.
  - Replies can be reported.
  - ICS escaping is fixed.
  - The two high npm advisories are removed.
  - Calculation (task 15), merged from three review branches; details in
    docs/AUDIT_PHASE2.md, "Calculation fixes":
    - Fixed: CALC-1 (purnimanta month in adhika months), CALC-2 (polar
      transition days), CALC-3 (Brahma Muhurta in the planner), CALC-4
      (polar ascendant), CALC-6 (ayanamsa tests), CALC-9 (samvat and month
      at sunrise), CALC-12 (navamsa warning) and TEST-4 (table tests).
    - CALC-8 (engine part): the Panchang and day summary flag a tithi
      boundary less than 40 s from a sunrise (`nearBoundary`), where the
      udaya or kshaya tithi may differ in other almanacs. 40 s is the
      measured sunrise-or-sunset error plus tithi-end error (docs/ACCURACY.md).
      English and Hindi notes; the companion quotes them, and Today shows
      them on web and mobile (E2E: New Delhi 2026-06-30). Not yet on the
      Calendar grid or in reminders.
    - Partly fixed: CALC-5 (historical local time is flagged; no override
      yet, KUN-03), CALC-7 (table sources are not cited; no printed-almanac
      fixture).
    - CALC-11 fixed: a civil date the zone's clock skipped (Apia
      2011-12-30) is rejected. Month summaries and calendar grids leave it
      out, and the Muhurat planner lists it as skipped.
    - CALC-13 fixed: Ritu (lunar), Ayana (tropical) and a new Ayana
      (sidereal) row, from Makara Sankranti as most printed Panchangs count
      it. The tropical change dates are checked against the USNO solstices.
    - MISS-1 documented: displayed times are truncated, so a shown time can
      be up to 59 s earlier. Formatting is unchanged.
  - Muhurat planner checked against a brute-force oracle (audit TEST-5,
    branch `test/muhurat-property`): every allowed stretch is found and every
    window is allowed, to the sampling minute, with exact edges. 82% of runs
    return a window (was 33%). It found two planner bugs, both fixed:
    repeated Choghadiya qualities lifted the restriction, and the local clock
    window was wrong on daylight-saving days. It also exposed a day-boundary
    bug, now fixed: where the clock goes back across midnight (Havana), the
    two ends of consecutive Panchang days picked different midnights,
    depending on the date the code ran. A day now starts at the first instant
    of its date (`startOfLocalDay` in `src/time.ts`, `test/local-day.test.ts`:
    every offset change 1990-2035 in 11 zones), and Havana is in the
    property test.
  - Account server side: email verification, password reset, deletion with
    re-authentication, data export, a labelled development mailbox instead of
    real email, and an origin check for cookie requests (commit 3cb4184).
  - Account server security: an independent review found 10 issues (5
    medium, 5 low), including account takeover paths. All 10 are fixed,
    each with a test that repeats the attack
    (`apps/api/test/account-security.test.ts`). Highlights:
    - Verification links no longer sign anyone in.
    - Reset tokens stay out of the logs.
    - A public server URL turns on production rules.
    - The development mailbox answers this machine only.
    - Sign-up and reset answers no longer reveal registered addresses.
    - Account email is capped per recipient.
    See `docs/AUDIT_PHASE2.md`.
  - Postgres path (audit TEST-9): the API tests also run on a real
    Postgres when `TEST_DATABASE_URL` is set (one database per test file),
    and `npm run db:check -w @astro-guru/api` fails when `schema.ts` and the
    committed migrations disagree. A CI job runs both on postgres:16. The
    first run on Postgres 16 found two bugs PGlite cannot show, both fixed:
    API processes starting together failed their migrations (now under an
    advisory lock), and a connection closed by the server ended the process
    (now logged). On Postgres the simultaneous-write tests in `sync.test.ts`
    hold the requests behind a lock on `user_data` so they really overlap
    (before, a racy update was caught in 1 run of 10). Every drift check is
    tested. API tests: 129 pass on Postgres 16.16, 127 on PGlite (2 are
    Postgres-only).
  - Local data safety (domain):
    - Browser tabs no longer overwrite each other's data.
    - A failed save is reported and retried instead of stopping all saves.
    - "Delete all" removes backups too.
    - Documents from newer app versions are kept, not emptied, including
      ones this build cannot validate.
    - An independent review of the rewrite confirmed 9 findings; all are
      fixed with regression tests (docs/AUDIT_PHASE2.md): late tab events,
      export/import of newer fields, profile edits keeping birth fields,
      failed and async delete-all, sync uploads Postgres cannot store.
    - The apps still need to show these states (after the UI merge).
  - Reminder planner (domain): weekday filters, a place per rule, Sankranti
    rules, saved-Muhurat reminders, quiet hours in the device zone, one
    reminder per vriddhi tithi, absolute-time wording and a plan summary.
  - Reminder delivery:
    - A reminder sync that serializes runs and plans before cancelling, used by the mobile app.
    - The Android channel is created at launch.
    - Calendar export with alarms, including saved Muhurats with the reasons they qualified.
    - Not yet run on a device.
  - Navigation and UI redesign ("Quiet Sky", task 16), specified in
    [docs/DESIGN.md](docs/DESIGN.md), on web and mobile:
    - Shared step, one implementation used by both apps: colour, type-scale,
      elevation, motion and layout tokens (with contrast tests), the task 16
      strings in English and Hindi, `formatRangePartsOnDay` (byte-identical
      to `formatRangeOnDay`), and the pure `glance()` and
      `pakshaDayNumber()` helpers in `packages/domain`. The web and mobile
      branches each wrote one; the merge kept the mobile branch's tokens,
      strings, range parts and `glance()` (its key times follow the engine's
      polar-day periods) and added the web branch's extra tests.
    - Web: one navigation element: a header row at 64rem and above, and a
      bottom bar of five tabs with a Settings gear in the header below it.
      Every screen is rebuilt on shared components
      (`apps/web/src/components/ui.tsx`); tables turn into lists or cards on
      narrow screens, and nothing scrolls sideways at 320px. Fixes PROD-11
      and MOBILE-05, 06, 08, 09 and 10. Review fixes: the calendar's compact
      cells cover tablets (below a 52rem grid), the nav row fits 320px at
      400% zoom, forced colours keep the current page, today and the now row
      visible, and Companion has one primary button. Polar transition days
      keep one note per missing day boundary (in the "At a glance" card) and
      show a single Day or Night table where only one part exists.
    - Mobile: five tabs with the Companion, the Settings gear on every tab,
      Settings and About as stack screens with Back, bundled fonts
      (Fraunces, Inter, Noto Sans Devanagari) loaded before the splash screen
      hides, and every screen and state in the new components; fixes
      MOBILE-02, MOBILE-03 and MOBILE-11. The independent review's findings
      are fixed: wrapping buttons, Day/Night per date, labels under the tab
      icons on tablets, the quality in period rows' spoken labels, no time
      broken inside "(next day)" at 320, Hindi chart labels of 14px or more,
      the calendar's today circle, the offline companion's "Try again"
      feedback and a 44px Back button (see docs/AUDIT_PHASE2.md).
- **Visual baselines regenerated** after the task 16 merges, in the pinned
  container (`scripts/visual-docker.sh --update-snapshots`), reviewed, and
  confirmed by a second container run that compared against them: 20 of
  20 pass. Before/after screenshots of every screen are in
  `docs/screenshots/before` and `docs/screenshots/after`.
- **Not yet done:** auth UI, the reminder rule editor and app wiring, native
  readiness. Calculation items still open: CALC-5, CALC-7 and CALC-8
  remainders, CALC-10, the rounding decision for MISS-1, and MISS-2 to
  MISS-4 (TEST-6 and TEST-13 are fixed). CI on GitHub: all 15 jobs passed
  for a33a917 (run 53103169642), including the visual job and the postgres
  job. See the backlog.

## Where things stand

- **Monorepo scaffold** (from 712ed3d): npm workspaces install cleanly
  (Node 22, npm 10). Versions are listed in `CLAUDE.md`.
- **Calculation engine** (`packages/astrology-engine`): positions, Lahiri
  ayanamsa, rise/set, moon phases, sankranti, ascendant, and a full daily
  Panchang (tithi, nakshatra, yoga, karana, vara, moon/sun sign, lunar month
  with adhika detection, samvat, ritu, ayana, Rahu Kaal/Yamaganda/Gulika,
  muhurtas, Dur Muhurtam, Choghadiya, Hora) plus a light day summary (udaya
  tithi, kshaya tithi, near-boundary flags) for calendars, and a Muhurat planner (window search
  over exact period/Choghadiya/tithi/nakshatra boundaries with a transparent
  score), and a Kundli (D1, whole-sign houses, D9, Vimshottari dasha). Every
  result carries a `method` block.
- **Reference verification**: USNO and JPL Horizons fixtures committed;
  measured agreement is in `docs/ACCURACY.md` (sunrise within USNO's own
  rounding; day boundaries on polar transition days, 27 instants, max
  28.8 s against a 45 s tolerance; tithi, nakshatra, yoga and karana boundaries measured within 9.9 s of DE441, tested to 15 s). The
  calculation verification register
  ([docs/CALCULATION_VERIFICATION.md](docs/CALCULATION_VERIFICATION.md)) has
  one row per verified calculation: 22 independently validated against USNO
  or JPL fixtures, 27 pinned, 3 not verified. It is generated by
  `npm run verification:register -w @astro-guru/astrology-engine -- --write`
  from the tests' own comparison code, and a test fails when it is out of
  date. Engine tests: 223 in 15 files.
- **Domain** (`packages/domain`): Zod schemas, 3,524-place city catalog
  (import `@astro-guru/domain/cities` so the catalog is code-split),
  local-first versioned storage with export/import, a zustand store,
  notification planner and ICS export.
- **i18n and tokens**: English and Hindi for every engine key; shared
  colour/space/type tokens with tested WCAG AA contrast.
- **API** (`apps/api`): public Panchang/cities/ICS endpoints; Better Auth
  accounts; opt-in sync of the app document with ETag/If-Match conflict
  handling; PGlite locally and by default in tests, Postgres in production
  (`DATABASE_URL`) and in tests with `TEST_DATABASE_URL`; `POST /v1/muhurat`; `POST /v1/companion` (streamed AI
  replies, see below). Run with `npm run dev -w @astro-guru/api`; settings are
  in `apps/api/.env.example`.
- **AI companion** (`packages/ai`, API, web and mobile): answers questions
  about a day's Panchang and, only if the person chooses, a stored chart. The
  server recomputes the Panchang and sends the model an `<app_data>` block
  (the same times the screens show, the next 15 sunrises, and chart keys and
  numbers without name, birth date, time or place) with standing instructions
  that forbid other sky data, predictions of harm and remedies. Claude
  (`claude-opus-5-6`, effort medium, server-side refusal fallbacks, prompt
  caching) or an offline demo provider; replies stream as server-sent events;
  nothing is stored or logged. Screens show "What the companion sees" and the
  model that answered.
- **Web** (`apps/web`): Today (an "At a glance" card with what is in effect
  now, the next change and key times; a night-sky Sun and Moon panel; full
  Panchang, "now" highlight, method disclosure), Calendar (month grid, observance markers,
  ICS export), Settings (preferences, reminders, export/import/delete),
  About (method, accuracy, privacy, glossary) and a Muhurat planner (filters,
  results by date or score, each window explained part by part) and Kundli
  (birth profiles on the device, North/South Indian D1 and D9 charts,
  positions, houses, Vimshottari dasha) and the Companion (linked from Today
  and Kundli; an offline notice keeps "Ask" disabled until the connection
  returns). Navigation: a header row at 64rem and above; below it, a bottom
  bar with the five sections and a Settings link in the header.
  `NEXT_PUBLIC_API_URL` points it at the API.
- **Mobile** (`apps/mobile`, Expo SDK 58): Today, Calendar, Muhurat,
  Kundli and Companion tabs (the Companion uses `EXPO_PUBLIC_API_URL`; it
  also opens from Today and Kundli). Settings is the gear in every tab's
  header; Settings and About are stack screens with Back. Same engine, domain
  store and strings as web; bundled fonts (Fraunces, Inter, Noto Sans
  Devanagari); on-device
  storage (expo-sqlite `localStorage` polyfill), local reminders
  (expo-notifications) and "use my location" (expo-location). Android and iOS
  bundles build with Hermes; the screens are exercised on web through
  react-native-web. **Not yet run on a device or emulator.**
- **E2E** (`tests/e2e`): 275 Playwright tests (across the desktop, mobile, narrow and
  expo-web projects, 33 of them the opt-in screenshot gallery) against production builds of the
  web app and the Expo web export, plus the real API (in memory, offline
  companion): axe WCAG 2.2 AA scans of every route in light/dark and
  English/Hindi on desktop, Pixel 7 and a 320×640 `narrow` project,
  navigation and reflow checks (`navigation.spec.ts`), live companion round
  trips, and 20 visual-regression baselines (`tests/e2e/__screenshots__/`),
  produced in the pinned container.

## Verification commands (last run green)

```bash
npm test                      # every workspace
npm run typecheck             # every workspace
npm run db:check -w @astro-guru/api   # migration drift: src/db/schema.ts against apps/api/drizzle
TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5432/postgres npm test -w @astro-guru/api
                              # API tests on a real Postgres; each test file creates and drops its own database,
                              # so the role must be allowed to create databases
npm run test:e2e              # builds web + Expo web export, starts the API, then Playwright + axe + visual
                              # (SKIP_VISUAL=1 on machines whose fonts differ from the baselines')
npm run test:e2e -- visual --update-snapshots   # after an intended visual change; review the images
(cd apps/web && npx eslint src)
(cd apps/mobile && npx @expo/agent-cli typecheck && npx @expo/agent-cli lint)
(cd apps/mobile && npx expo export --platform android --platform ios)   # Hermes bundles
```

## Next steps (planned order)

1. ~~Calculation engine and reference fixtures~~
2. ~~Domain~~
3. ~~API~~ (Kundli/Muhurat endpoints come with those phases)
4. ~~Design tokens and i18n~~
5. ~~Web Calendar, Settings, About~~; ~~mobile screens~~; web and mobile
   sign-in/sync UI; device verification of the mobile app (MOB-06)
6. ~~Muhurat planner~~ (engine, web, mobile, API)
7. ~~Kundli~~ (engine, web, mobile; no API endpoint, so birth details stay on the device)
8. ~~AI companion~~ (package, API, web, mobile); evaluation harness done
   (docs/AI_EVAL.md); next: a real-model run once spending is authorized (AI-02)
9. ~~End-to-end and visual QA~~ (live API round trips, visual baselines);
   next: CI (QA-03) and on-device runs of the mobile app (MOB-06)

## Known gaps and decisions to revisit

- The master prompt (sections 1–35) is not in the repo; requirements were
  reconstructed from the session brief. Add it as `docs/MASTER_PROMPT.md`.
- Varjyam / Amrit Kalam intentionally not implemented (no verifiable table).
- Dur Muhurtam table needs review by a practitioner. The traditional tables
  (Rahu Kaal, Yamaganda, Gulika, Dur Muhurtam, Choghadiya, Hora, the fixed
  muhurtas) are pinned by tests, but their source notes cite no edition or
  verse.
- The IAE ayanamsa values in the tests are a secondary transcription (Swiss
  Ephemeris documentation); the printed IAE was not consulted.
- Polar day and polar night use a 24 h limit, an app convention rather than a
  traditional rule. The Muhurat planner skips polar days with no sunset after
  sunrise or no next sunrise. At polar places a date's span can overlap the
  next date's, so a tithi or other limb can be listed on both dates; this is
  intended, so that no hours fall between dates.
- Historical Indian clock times (Bombay and Calcutta time, local mean time)
  are flagged in the Kundli but cannot be overridden yet (KUN-03). The 1956
  cut-off is a disclosure threshold taken from the tz database's notes, not a
  per-city history.
- Inside the polar circles the ascendant follows the Swiss Ephemeris rule
  (the eastern, rising point); older software can differ.
- Civil dates that never existed in a zone (Pacific/Apia 2011-12-30) are not
  rejected; they get the next day's sunrise.
- The New Year observance on a kshaya Chaitra Shukla Pratipada (19 Mar 2026)
  waits for festival rules (PAN-17); the samvat changes at the next sunrise.
- Hindi strings need review by a native speaker.
- Hindi strings for task 16 need native-speaker review (the task 16 blocks
  in `packages/i18n/src/locales/hi.ts`).
- Only the Lahiri ayanamsa is implemented.
- Festival rules (Ekadashi etc.) not yet implemented.
- Kundli shows whole-sign houses, D1 and D9 only; other house systems,
  divisional charts, yogas and combustion need cited tables (KUN-02). The
  dasha year (Julian 365.25 days) is not yet a user setting.
- Muhurat applies generic filters only; ceremony-specific rules (marriage,
  griha pravesh…) are not implemented (MUH-02) and the screens say so.
- API request-rate limiting is in-process memory (bounded, constant work per
  request); add an edge limit before scaling out.
- Better Auth email verification and password reset need an email provider;
  not configured.
- Simultaneous sign-ups with one address: one succeeds, the others get 422
  `FAILED_TO_CREATE_USER` instead of the usual sign-up answer (Better Auth
  checks for the address, then inserts). Same on PGlite and Postgres; seen
  while testing TEST-9, not fixed.
- Web reminders use the Notification API while a tab is open; not covered by
  automated tests.
- Mobile has not run on a device: Hermes `Intl` support for IANA time zones
  and `hi-IN` (used by Luxon and the formatters) is unverified, as are SQLite
  storage and notifications. Android 12+ exact alarms are not requested.
- AI companion:
  - No live model call has run: this environment has no Anthropic
    credentials, and spending was not authorized. The evaluation harness
    (docs/AI_EVAL.md) is ready for that run and refuses to spend without an
    explicit `--max-usd` ceiling. The request shape is tested with a stub client. To try it,
    run the API with `COMPANION_PROVIDER=anthropic` and `ant auth login` (or
    `ANTHROPIC_API_KEY`) on the server.
  - The default model, `claude-opus-5-6`, needs 30-day data retention on the
    Anthropic account. Under zero data retention, set
    `COMPANION_MODEL=claude-opus-5-5`.
  - Production requires `COMPANION_ACCESS=signed-in` with a paid model and a
    verified email, but neither app has a sign-in screen and no email sender
    is configured yet (task 13). Until then a production companion is
    unusable, which is the safe failure.
  - Spending caps (API-09) are shared through Postgres. Request-count limits
    (6 a minute, 60 a day) and reservations are per process; with P
    processes the caps can be exceeded by at most P × concurrent worst-case
    replies. Forwarding headers are believed only from `TRUSTED_PROXIES`.
  - The data block is written in English. Hindi replies depend on the model
    following the language instruction; this has not yet been reviewed.
- Visual baselines depend on the capture environment's fonts (Linux,
  Playwright 1.63.0 Chromium, `system-ui` = Inter). The CI workflow (QA-03)
  runs them in the pinned Playwright container via `scripts/visual-docker.sh`;
  the fonts are bundled, and the baselines were regenerated there after
  task 16. Full-page phone shots show the fixed tab bar where the viewport
  ended, over the content below; that is how Playwright captures fixed
  elements and is the same on every run.
- Mobile app identifiers `com.astroguru.app` (iOS bundle ID, Android package)
  and the `astroguru` URL scheme are placeholders: the owner must confirm them
  before any store build. EAS is not configured.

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
  - Replies can be reported.
  - ICS escaping is fixed.
  - The two high npm advisories are removed.
  - CALC-1 (purnimanta month in adhika months) is fixed.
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
- **In progress:**
  - Calculation fixes CALC-2 to CALC-12 on review branches.
  - The navigation and UI redesign ("Quiet Sky", task 16) on web and mobile
    branches. Shared step landed with it: new colour, type-scale, elevation,
    motion and layout tokens (with contrast tests), the task 16 strings in
    English and Hindi, `formatRangePartsOnDay` (byte-identical to
    `formatRangeOnDay`), and the pure `glance()` and `pakshaDayNumber()`
    helpers in `packages/domain`. Mobile (branch `ui/mobile`): five tabs
    with the Companion, the Settings gear on every tab, Settings and About as
    stack screens with Back, bundled fonts (Fraunces, Inter, Noto Sans
    Devanagari) loaded before the splash screen hides, and every screen and
    state in the new components; fixes MOBILE-02, MOBILE-03 and MOBILE-11.
    The independent review's findings are fixed on `ui/mobile-fix` (which
    also merges the current development branch): wrapping buttons, Day/Night
    per date, labels under the tab icons on tablets, the quality in period
    rows' spoken labels, no time broken inside "(next day)" at 320, Hindi
    chart labels of 14px or more, the calendar's today circle, the offline
    companion's "Try again" feedback and a 44px Back button (see
    docs/AUDIT_PHASE2.md).
- **Not yet done:** auth UI, the reminder rule editor and app wiring, native
  readiness. CI ran on GitHub (run 53049318787): every job passed except the
  visual job, which differs on fonts; bundled fonts and baselines regenerated
  in the pinned container are the fix in progress. See the backlog.

## Where things stand

- **Monorepo scaffold** (from 712ed3d): npm workspaces install cleanly
  (Node 22, npm 10). Versions are listed in `CLAUDE.md`.
- **Calculation engine** (`packages/astrology-engine`): positions, Lahiri
  ayanamsa, rise/set, moon phases, sankranti, ascendant, and a full daily
  Panchang (tithi, nakshatra, yoga, karana, vara, moon/sun sign, lunar month
  with adhika detection, samvat, ritu, ayana, Rahu Kaal/Yamaganda/Gulika,
  muhurtas, Dur Muhurtam, Choghadiya, Hora) plus a light day summary (udaya
  tithi, kshaya tithi) for calendars, and a Muhurat planner (window search
  over exact period/Choghadiya/tithi/nakshatra boundaries with a transparent
  score), and a Kundli (D1, whole-sign houses, D9, Vimshottari dasha). Every
  result carries a `method` block.
- **Reference verification**: USNO and JPL Horizons fixtures committed;
  measured agreement is in `docs/ACCURACY.md` (sunrise within USNO's own
  rounding; tithi/nakshatra boundaries within 10 s of DE441).
- **Domain** (`packages/domain`): Zod schemas, 3,524-place city catalog
  (import `@astro-guru/domain/cities` so the catalog is code-split),
  local-first versioned storage with export/import, a zustand store,
  notification planner and ICS export.
- **i18n and tokens**: English and Hindi for every engine key; shared
  colour/space/type tokens with tested WCAG AA contrast.
- **API** (`apps/api`): public Panchang/cities/ICS endpoints; Better Auth
  accounts; opt-in sync of the app document with ETag/If-Match conflict
  handling; PGlite locally and in tests, Postgres in production
  (`DATABASE_URL`); `POST /v1/muhurat`; `POST /v1/companion` (streamed AI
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
- **Web** (`apps/web`): Today (date/place navigation, full Panchang, "now"
  highlight, method disclosure), Calendar (month grid, observance markers,
  ICS export), Settings (preferences, reminders, export/import/delete),
  About (method, accuracy, privacy, glossary) and a Muhurat planner (filters,
  results by date or score, each window explained part by part) and Kundli
  (birth profiles on the device, North/South Indian D1 and D9 charts,
  positions, houses, Vimshottari dasha) and the Companion (linked from Today
  and Kundli). `NEXT_PUBLIC_API_URL` points it at the API.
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
- **E2E** (`tests/e2e`): 129 Playwright tests against production builds of the
  web app and the Expo web export, plus the real API (in memory, offline
  companion): axe WCAG 2.2 AA scans of every route in light/dark and
  English/Hindi on desktop and Pixel 7 viewports, live companion round trips,
  and 19 visual-regression baselines (`tests/e2e/__screenshots__/`).

## Verification commands (last run green)

```bash
npm test                      # every workspace
npm run typecheck             # every workspace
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
- Dur Muhurtam table needs review by a practitioner.
- Hindi strings need review by a native speaker.
- Hindi strings for task 16 need native-speaker review.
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
  bundling the web fonts (task 12) would make them portable.
- At phone width the web navigation (six items) wraps onto two rows; a
  compact menu may read better.
- Mobile app identifiers `com.astroguru.app` (iOS bundle ID, Android package)
  and the `astroguru` URL scheme are placeholders: the owner must confirm them
  before any store build. EAS is not configured.

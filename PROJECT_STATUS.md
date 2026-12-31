# Project status

_Last updated: 2026-12-31 (session continuing from `feature/astroguru-foundation-v1` @ 712ed3d)._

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
  Kundli and Settings tabs (About opens from Settings; the Companion from
  Today and Kundli, using `EXPO_PUBLIC_API_URL`) on the same engine, domain store and strings as web; on-device
  storage (expo-sqlite `localStorage` polyfill), local reminders
  (expo-notifications) and "use my location" (expo-location). Android and iOS
  bundles build with Hermes; the screens are exercised on web through
  react-native-web. **Not yet run on a device or emulator.**
- **E2E** (`tests/e2e`): 121 Playwright tests against production builds of the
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
8. ~~AI companion~~ (package, API, web, mobile); next: evaluate real replies
   once API credentials are available (AI-02)
9. ~~End-to-end and visual QA~~ (live API round trips, visual baselines);
   next: CI (QA-03) and on-device runs of the mobile app (MOB-06)

## Known gaps and decisions to revisit

- The master prompt (sections 1–35) is not in the repo; requirements were
  reconstructed from the session brief. Add it as `docs/MASTER_PROMPT.md`.
- Varjyam / Amrit Kalam intentionally not implemented (no verifiable table).
- Dur Muhurtam table needs review by a practitioner.
- Hindi strings need review by a native speaker.
- Only the Lahiri ayanamsa is implemented.
- Festival rules (Ekadashi etc.) not yet implemented.
- Kundli shows whole-sign houses, D1 and D9 only; other house systems,
  divisional charts, yogas and combustion need cited tables (KUN-02). The
  dasha year (Julian 365.25 days) is not yet a user setting.
- Muhurat applies generic filters only; ceremony-specific rules (marriage,
  griha pravesh…) are not implemented (MUH-02) and the screens say so.
- API rate limiting is in-process memory; replace before scaling out.
- Better Auth email verification and password reset need an email provider;
  not configured.
- Web reminders use the Notification API while a tab is open; not covered by
  automated tests.
- Mobile has not run on a device: Hermes `Intl` support for IANA time zones
  and `hi-IN` (used by Luxon and the formatters) is unverified, as are SQLite
  storage and notifications. Android 12+ exact alarms are not requested.
- AI companion:
  - No live model call has run: this environment has no Anthropic
    credentials. The request shape is tested with a stub client. To try it,
    run the API with `COMPANION_PROVIDER=anthropic` and `ant auth login` (or
    `ANTHROPIC_API_KEY`) on the server.
  - The default model, `claude-opus-5-6`, needs 30-day data retention on the
    Anthropic account. Under zero data retention, set
    `COMPANION_MODEL=claude-opus-5-5`.
  - Production defaults to `COMPANION_ACCESS=signed-in`, but neither app has
    a sign-in screen yet (WEB-06). Until then the apps show "sign-in
    required" unless the operator sets `COMPANION_ACCESS=open`.
  - The limits (6 a minute, 60 a day) are in process memory, like the other
    API limits (API-06). With `COMPANION_ACCESS=open` they are per address
    and trust `X-Forwarded-For`, which a client can forge unless a proxy in
    front of the API overwrites it. There is no global spending cap yet.
  - The data block is written in English. Hindi replies depend on the model
    following the language instruction; this has not yet been reviewed.
- Visual baselines depend on the capture environment's fonts (Linux,
  Playwright 1.63.0 Chromium, `system-ui` = Inter). There is no CI yet
  (QA-03): bundling web fonts would make the baselines portable.
- At phone width the web navigation (six items) wraps onto two rows; a
  compact menu may read better.
- Mobile app identifiers `com.astroguru.app` (iOS bundle ID, Android package)
  and the `astroguru` URL scheme are placeholders: the owner must confirm them
  before any store build. EAS is not configured.

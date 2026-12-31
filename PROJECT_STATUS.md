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
  tithi, kshaya tithi) for calendars. Every result carries a `method` block.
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
  (`DATABASE_URL`). Run with `npm run dev -w @astro-guru/api`.
- **Web** (`apps/web`): Today screen (date/place navigation, full Panchang,
  "now" marker, method disclosure). Other nav targets are not built yet.

## Verification commands (last run green)

```bash
npm run typecheck -w @astro-guru/astrology-engine -w @astro-guru/domain -w @astro-guru/i18n -w @astro-guru/design-tokens -w @astro-guru/api -w @astro-guru/web
npm run test -w @astro-guru/astrology-engine -w @astro-guru/domain -w @astro-guru/i18n -w @astro-guru/design-tokens -w @astro-guru/api
npm run build -w @astro-guru/web
```

Root `npm test` still fails on workspaces that have no tests yet
(`packages/ai`, `apps/mobile`, `apps/web`); fix when those get tests.

## Next steps (planned order)

1. ~~Calculation engine and reference fixtures~~
2. ~~Domain~~
3. ~~API~~ (Kundli/Muhurat endpoints come with those phases)
4. ~~Design tokens and i18n~~
5. Web: Calendar, Settings (preferences, data export/delete, sync sign-in),
   About/method pages; then mobile (Expo) screens
6. Muhurat planner
7. Kundli
8. AI companion
9. End-to-end and visual QA (Playwright + axe)

## Known gaps and decisions to revisit

- The master prompt (sections 1–35) is not in the repo; requirements were
  reconstructed from the session brief. Add it as `docs/MASTER_PROMPT.md`.
- Varjyam / Amrit Kalam intentionally not implemented (no verifiable table).
- Dur Muhurtam table needs review by a practitioner.
- Hindi strings need review by a native speaker.
- Only the Lahiri ayanamsa is implemented.
- Festival rules (Ekadashi etc.) not yet implemented.
- API rate limiting is in-process memory; replace before scaling out.
- Better Auth email verification and password reset need an email provider;
  not configured.

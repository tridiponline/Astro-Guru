# Astro Guru — agent guide

Astro Guru is a transparent, calculation-first personal astrology companion
(Vedic / Hindu Panchang tradition) for web, iOS and Android. Every number the
app shows must be traceable to a documented calculation method, and every
calculation must be verified against an independent reference where one exists.

**Resume here:** read `PROJECT_STATUS.md` (what is done, what is next, known
gaps) and `docs/FEATURE_REGISTER.md` (every feature, its status and evidence)
before changing anything. Update both in the same commit as the work.

> The original "master prompt" (sections 1–35) that defines the mission is not
> stored in this repository. Requirements recorded here and in the feature
> register were reconstructed from the session brief. If you have the master
> prompt, add it as `docs/MASTER_PROMPT.md` and reconcile the register with it.

## Layout (npm workspaces)

| Path | Package | Purpose |
| --- | --- | --- |
| `packages/astrology-engine` | `@astro-guru/astrology-engine` | Pure calculation: time, positions, ayanamsa, rise/set, Panchang, Kundli, Muhurat search. No I/O, no UI strings. |
| `packages/domain` | `@astro-guru/domain` | Zod schemas, city catalog, local-first storage, notification rules, calendar (ICS) export. |
| `packages/i18n` | `@astro-guru/i18n` | Display strings for every engine key (en, hi). |
| `packages/design-tokens` | `@astro-guru/design-tokens` | Colors, type, spacing shared by web (CSS vars) and mobile. |
| `packages/ai` | `@astro-guru/ai` | AI companion: grounding context built only from engine output; provider adapters. |
| `apps/api` | `@astro-guru/api` | Hono 5 + Drizzle; PGlite for local dev/test, Postgres in production; Better Auth. |
| `apps/web` | `@astro-guru/web` | Next.js 16.5 (App Router), React 19.3. |
| `apps/mobile` | `@astro-guru/mobile` | Expo SDK 58, React Native 0.88, expo-router. |

Packages export TypeScript source directly (`"main": "./src/index.ts"`); there
is no build step for packages.

## Commands

```bash
npm install                 # once; Node 22 (see .nvmrc)
npm run typecheck           # all workspaces
npm test                    # all workspaces (Vitest 5)
npm run test -w @astro-guru/astrology-engine
npm run fixtures:refresh    # re-download USNO/JPL reference data (network)
npm run build               # Next.js production build
npm run test:e2e            # Playwright (pinned 1.63.0 = preinstalled Chromium): web app + Expo web export + API (offline companion)
npm run test:e2e -- visual --update-snapshots   # refresh visual baselines (tests/e2e/__screenshots__) after an intended change
(cd apps/mobile && npx @expo/agent-cli typecheck && npx @expo/agent-cli lint)
```

Mobile routes live in `apps/mobile/src/app` (Expo Router; `@/` → `src/`).
Platform-only modules use `.web.ts` siblings (e.g. `src/lib/notifications.web.ts`).
react-native-web attaches a `ScrollView` ref only when it mounts, so pass the
same ref in every render branch (see `Screen` in `src/components/ui.tsx`).

## Rules for this codebase

1. **Read framework docs before framework code.** Next.js 16 and Expo 58 differ
   from training data. Read `apps/web/AGENTS.md` and the guides in
   `node_modules/next/dist/docs/`; for Expo follow `apps/mobile/AGENTS.md`
   (`npx @expo/agent-cli docs:search …`). Install Expo packages with
   `npx @expo/agent-cli install`.
2. **Engine purity.** `astrology-engine` takes instants (epoch ms / `Date`),
   coordinates and an IANA zone; it returns stable string keys (`'ashwini'`,
   `'rahu-kaal'`), numbers and ISO-8601 local timestamps. No display text, no
   network, no storage.
3. **Transparency.** Every engine result carries a `method` block naming the
   ayanamsa, sunrise convention, node type and any traditional table used.
   Rules taken from tradition (Rahu Kaal order, Choghadiya, Dur Muhurtam…)
   live in one table each with a source note.
4. **Verify against independent references.** Astronomical outputs are tested
   against stored fixtures from USNO (rise/set, moon phases, seasons) and JPL
   Horizons (DE441 apparent ecliptic longitudes). Fixtures are captured by
   `packages/astrology-engine/scripts/fetch-reference.ts` and committed with
   their source URL and retrieval date; tests never hit the network. Do not
   loosen a tolerance to make a test pass without recording why in
   `docs/ACCURACY.md`.
5. **Do not guess traditional tables.** If a rule cannot be confirmed (e.g.
   Varjyam / Amrit Kalam ghati tables), leave it unimplemented and list it in
   the feature register instead of shipping a plausible-looking guess.
6. **Local-first and private.** Birth data stays on device unless the user
   signs in and opts into sync. Never log birth details.
7. **Respectful tone.** No fear-based messaging. Inauspicious periods are
   presented as traditional guidance, not threats. The AI companion only
   explains data the engine computed and never invents positions or
   predictions of harm.
8. **Accessibility and i18n.** UI strings come from `@astro-guru/i18n`; screens
   must pass axe checks in Playwright.

## Conventions

- TypeScript strict, `noUncheckedIndexedAccess`. ES modules everywhere.
- Angles in degrees, normalized to [0, 360). Times in UTC epoch ms internally.
- Tests live in `<package>/test/**/*.test.ts`.
- Reference sources reachable from the cloud environment: USNO
  (`aa.usno.navy.mil`) and JPL Horizons (`ssd.jpl.nasa.gov`).
  drikpanchang.com and timeanddate.com block automated requests (403); do not
  build tests on them.
- Commit on the session's development branch; keep `PROJECT_STATUS.md` and the
  feature register in sync with each commit.

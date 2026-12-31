# Project status

_Last updated: 2026-12-31 (session continuing from `feature/astroguru-foundation-v1` @ 712ed3d)._

## Where things stand

- **Monorepo scaffold** (from 712ed3d): npm workspaces install cleanly
  (Node 22, npm 10). Versions are listed in `CLAUDE.md`.
- **Calculation engine** (`packages/astrology-engine`): positions, Lahiri
  ayanamsa, rise/set, moon phases, sankranti, ascendant, and a full daily
  Panchang (tithi, nakshatra, yoga, karana, vara, moon/sun sign, lunar month
  with adhika detection, samvat, ritu, ayana, Rahu Kaal/Yamaganda/Gulika,
  muhurtas, Dur Muhurtam, Choghadiya, Hora). Every result carries a `method`
  block.
- **Reference verification**: USNO and JPL Horizons fixtures committed;
  measured agreement is in `docs/ACCURACY.md` (sunrise within USNO's own
  rounding; tithi/nakshatra boundaries within 10 s of DE441).

## Verification commands (last run green)

```bash
npm run typecheck -w @astro-guru/astrology-engine
npm run test -w @astro-guru/astrology-engine
```

## Next steps (planned order)

1. ~~Calculation engine and reference fixtures~~ (Kundli/Muhurat engine parts
   come with their phases)
2. Domain: schemas, city catalog, local-first storage, notification rules,
   calendar export
3. API
4. Design system (tokens) and i18n
5. Web and mobile screens
6. Muhurat planner
7. Kundli
8. AI companion
9. End-to-end and visual QA

## Known gaps and decisions to revisit

- The master prompt (sections 1–35) is not in the repo; requirements were
  reconstructed from the session brief. Add it as `docs/MASTER_PROMPT.md`.
- Varjyam / Amrit Kalam intentionally not implemented (no verifiable table).
- Dur Muhurtam table needs review by a practitioner.
- Only the Lahiri ayanamsa is implemented.
- Festival rules (Ekadashi etc.) not yet implemented.

# Third-party data and libraries

The complete notices for what each app ships are generated from the
production bundles' source maps by `npm run notices`
(`scripts/third-party-notices.mjs`): `apps/web/public/third-party-notices.txt`
for the browser, and `apps/mobile/src/generated/third-party-notices.ts` for the
iOS and Android JavaScript bundles. CI rebuilds both with source maps and fails
if a shipped package has no notice. Native libraries linked into the iOS and
Android apps (Hermes, React Native's C++ libraries, Google Play services,
Firebase, CocoaPods and Gradle dependencies) are not covered yet; they need the
platforms' own tooling in a native build (audit LIC-1). The table below lists
the components that matter for the method and the data.

| Component | Used for | License | Attribution / notes |
| --- | --- | --- | --- |
| GeoNames `cities15000`, `admin1CodesASCII`, `countryInfo` | City catalog (`packages/domain/src/cities/*.json`) | CC BY 4.0 | "City data © GeoNames (geonames.org), CC BY 4.0" — shown in the app's About/attribution screen. Regenerate with `npm run cities:build -w @astro-guru/domain -- <dir>`. |
| astronomy-engine 2.1.19 (Don Cross) | Planetary/lunar positions, rise/set | MIT | |
| Luxon | IANA time-zone arithmetic | MIT | |
| US Naval Observatory API | Test fixtures only | US Government work | Not shipped in the app. |
| NASA/JPL Horizons (DE441) | Test fixtures only | Public | Not shipped in the app. |
| ical.js (Mozilla) | Test oracle for ICS export (dev dependency) | MPL-2.0 | Not shipped in the app. |
| @anthropic-ai/sdk (Anthropic TypeScript SDK) | The companion's Claude provider (`@astro-guru/ai/anthropic`), API server only | Apache-2.0 | Not bundled in the web or mobile apps. |
| fast-check | Property tests (dev dependency) | MIT | Not shipped in the app. |
| Astro Guru mark (`packages/design-tokens/brand/mark.svg`) | Every app icon: web favicon, SVG, Apple touch and manifest icons; mobile app icon, Android adaptive and monochrome layers, splash (light and dark), Android notification icon | Original artwork for this project | Drawn from basic shapes for Astro Guru; no third-party logo or template art. The icons are rendered from it by `npm run icons -w @astro-guru/design-tokens` (Chromium via Playwright), and `packages/design-tokens/test/brand-assets.test.ts` fails if a Next.js or Expo template icon returns. |

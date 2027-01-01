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

## License policy

`node scripts/license-gate.mjs` runs in CI (job "License gate") over every
package in `package-lock.json` that can reach production (entries not marked
dev-only):

- **Allowed:** MIT, MIT-0, ISC, 0BSD, BSD-2-Clause, BSD-3-Clause, Apache-2.0,
  Unlicense, CC0-1.0, BlueOak-1.0.0, Python-2.0; OFL-1.1 for fonts;
  CC-BY-4.0 for data, with attribution; MPL-2.0 for unmodified packages only
  (today only lightningcss, a CSS build tool; changing an MPL file obliges
  publishing that file). An `OR` expression passes if one choice is allowed
  (node-forge is BSD-3-Clause or GPL-2.0; we take BSD-3-Clause).
- **Named exception:** sharp's optional prebuilt libvips binaries
  (`@img/sharp-*`, LGPL-3.0-or-later, dynamically linked). Next.js may use
  them on the server to resize images; they are never sent to browsers or
  bundled into the apps.
- **Refused:** GPL, AGPL, SSPL, LGPL outside the exception, non-commercial
  licenses, and packages with no declared license. **Swiss Ephemeris is
  refused anywhere in the tree, dev tools included** (AGPL or a commercial
  license): the engine uses astronomy-engine (MIT) and is verified against
  USNO and JPL instead.

Adding an exception needs a reason in the script and in this section.

## Inventory by target

| Target | What ships | Notices |
| --- | --- | --- |
| Web (browser) | The packages in `apps/web/public/third-party-notices.txt`: Next.js and the React it bundles, astronomy-engine, Luxon, Zod, Zustand, i18next, @swc/helpers, and the Inter, Fraunces and Noto Sans Devanagari fonts (OFL-1.1) | Generated from the browser build's source maps; CI fails if one is missing |
| iOS and Android (JavaScript) | The packages in `apps/mobile/src/generated/third-party-notices.ts`: React Native, Expo modules, expo-router, react-native-screens, safe-area-context and svg, the same calculation and i18n libraries, and the Expo Google Fonts packages (OFL-1.1 fonts; Material Symbols under Apache-2.0) | Generated from the bundles' source maps; CI fails if one is missing |
| iOS and Android (native) | Hermes, React Native's C++ libraries (folly, boost, glog, fmt, double-conversion), Expo's native modules, and through expo-notifications and expo-location: Firebase Messaging, Google Play services location, ShortcutBadger (Android) | **Not yet generated.** Needs the platforms' tooling in a native build: Google's OSS licenses plugin or an equivalent for Gradle, and the CocoaPods acknowledgements for iOS (audit LIC-1) |
| API server | Hono and @hono/node-server (MIT), Drizzle ORM (Apache-2.0), PGlite (Apache-2.0, bundles PostgreSQL under the PostgreSQL License) or pg (MIT), Better Auth (MIT), Nodemailer (MIT-0), Zod (MIT), the Anthropic SDK (Apache-2.0) | Not distributed to users; whoever operates the server keeps the notices |


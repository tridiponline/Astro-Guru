# Third-party data and libraries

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

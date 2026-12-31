/**
 * Builds src/cities/cities.json and src/cities/countries.json from a GeoNames
 * dump (https://download.geonames.org/export/dump/, CC BY 4.0).
 *
 *   mkdir /some/empty/dir && cd /some/empty/dir
 *   curl -O https://download.geonames.org/export/dump/cities15000.zip   # unzip it
 *   curl -O https://download.geonames.org/export/dump/admin1CodesASCII.txt
 *   curl -O https://download.geonames.org/export/dump/countryInfo.txt
 *   npx tsx packages/domain/scripts/build-city-catalog.ts /some/empty/dir
 *
 * Selection (keeps the bundle small but covers the audience):
 * - India: population ≥ 100 000, state capitals, and listed pilgrimage towns
 * Former English names (Bombay, Madras…) are curated below; GeoNames'
 * unranked alternate-name lists are not used.
 * - South Asia, Gulf and Indian-diaspora countries: population ≥ 100 000
 * - Everywhere: population ≥ 300 000 and national capitals
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = process.argv[2];
if (!src) throw new Error('usage: build-city-catalog.ts <geonames-dir>');
const OUT = fileURLToPath(new URL('../src/cities/', import.meta.url));

const DIASPORA = new Set([
  'NP', 'LK', 'BD', 'PK', 'BT', 'MV', 'MU', 'FJ', 'TT', 'GY', 'SR', 'MY', 'SG', 'AE', 'QA', 'OM', 'KW', 'BH', 'SA',
  'GB', 'US', 'CA', 'AU', 'NZ', 'ZA', 'KE', 'TZ', 'UG', 'ID', 'TH',
]);

const PILGRIMAGE = new Set(
  [
    'Ayodhya', 'Pushkar', 'Shirdi', 'Dwarka', 'Vrindavan', 'Rameswaram', 'Kanniyakumari', 'Bodh Gaya', 'Rishikesh',
    'Haridwar', 'Kurukshetra', 'Gaya', 'Puri', 'Tirupati', 'Ujjain', 'Mathura', 'Nashik', 'Varanasi', 'Prayagraj',
    'Allahabad', 'Amritsar', 'Guruvayur', 'Udupi', 'Srirangam', 'Kanchipuram', 'Chidambaram', 'Palani', 'Sabarimala',
    'Katra', 'Somnath', 'Omkareshwar', 'Pandharpur', 'Shegaon', 'Nathdwara', 'Chitrakoot', 'Deoghar', 'Kumbakonam',
    'Thanjavur', 'Madurai', 'Tiruvannamalai', 'Mantralayam', 'Sringeri', 'Gokarna', 'Dharmasthala', 'Hampi',
  ].map((s) => s.toLowerCase()),
);

const admin1 = new Map<string, string>();
for (const line of readFileSync(join(src, 'admin1CodesASCII.txt'), 'utf8').split('\n')) {
  const [code, name] = line.split('\t');
  if (code && name) admin1.set(code, name);
}

const countries: Record<string, string> = {};
for (const line of readFileSync(join(src, 'countryInfo.txt'), 'utf8').split('\n')) {
  if (!line || line.startsWith('#')) continue;
  const cols = line.split('\t');
  if (cols[0] && cols[4]) countries[cols[0]] = cols[4];
}

/** Well-known former or alternate English names, so "Bombay" finds Mumbai. */
const FORMER_NAMES: Record<string, string[]> = {
  'Mumbai|IN': ['Bombay'],
  'Chennai|IN': ['Madras'],
  'Kolkata|IN': ['Calcutta'],
  'Bengaluru|IN': ['Bangalore'],
  'Varanasi|IN': ['Benares', 'Banaras', 'Kashi'],
  'Pune|IN': ['Poona'],
  'Vadodara|IN': ['Baroda'],
  'Prayagraj|IN': ['Allahabad'],
  'Gurugram|IN': ['Gurgaon'],
  'Kochi|IN': ['Cochin'],
  'Thiruvananthapuram|IN': ['Trivandrum'],
  'Puducherry|IN': ['Pondicherry'],
  'Mysuru|IN': ['Mysore'],
  'Mangaluru|IN': ['Mangalore'],
  'Kozhikode|IN': ['Calicut'],
  'Kanpur|IN': ['Cawnpore'],
  'Shimla|IN': ['Simla'],
  'Belagavi|IN': ['Belgaum'],
  'Hubballi|IN': ['Hubli'],
  'Kalaburagi|IN': ['Gulbarga'],
  'Visakhapatnam|IN': ['Vizag', 'Vishakhapatnam'],
  'Tiruchirappalli|IN': ['Trichy'],
  'Thoothukudi|IN': ['Tuticorin'],
  'New Delhi|IN': ['Delhi', 'Dilli'],
  'Kathmandu|NP': ['Kantipur'],
};

type Row = [id: number, name: string, admin1: string, cc: string, lat: number, lon: number, tz: string, pop: number, alt: string];
const rows: Row[] = [];

for (const line of readFileSync(join(src, 'cities15000.txt'), 'utf8').split('\n')) {
  if (!line) continue;
  const c = line.split('\t');
  const id = Number(c[0]);
  const name = c[2] || c[1] || '';
  const lat = Number(c[4]);
  const lon = Number(c[5]);
  const featureCode = c[7] ?? '';
  const cc = c[8] ?? '';
  const adminName = admin1.get(`${cc}.${c[10]}`) ?? '';
  const pop = Number(c[14] ?? 0);
  const tz = c[17] ?? '';
  if (!tz || !name) continue;

  const isCapital = featureCode === 'PPLC';
  const isStateCapital = featureCode === 'PPLA';
  let keep = pop >= 300_000 || isCapital;
  if (cc === 'IN') keep ||= pop >= 100_000 || isStateCapital || PILGRIMAGE.has(name.toLowerCase());
  else if (DIASPORA.has(cc)) keep ||= pop >= 100_000;
  if (!keep) continue;

  const alt = (FORMER_NAMES[`${name}|${cc}`] ?? []).join('|');
  rows.push([id, name, adminName, cc, Math.round(lat * 1e4) / 1e4, Math.round(lon * 1e4) / 1e4, tz, pop, alt]);
}

const missing = Object.keys(FORMER_NAMES).filter((k) => !rows.some((r) => `${r[1]}|${r[3]}` === k));
if (missing.length) console.warn(`former-name keys not matched: ${missing.join(', ')}`);

rows.sort((a, b) => b[7] - a[7]);
const usedCountries = Object.fromEntries(
  [...new Set(rows.map((r) => r[3]))].sort().map((cc) => [cc, countries[cc] ?? cc]),
);

writeFileSync(join(OUT, 'cities.json'), JSON.stringify(rows) + '\n');
writeFileSync(join(OUT, 'countries.json'), JSON.stringify(usedCountries, null, 1) + '\n');
console.log(`cities: ${rows.length} (India ${rows.filter((r) => r[3] === 'IN').length}), countries: ${Object.keys(usedCountries).length}`);

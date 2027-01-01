/**
 * Device positions ("use my location") are kept to two decimal places of a
 * degree: about 1.1 km north–south, and less east–west away from the
 * equator. A fix to four decimals (about 11 m) can point at a home; two
 * decimals name a neighbourhood. The Panchang barely notices: sunrise moves
 * by 4 minutes per degree of longitude, so rounding by at most 0.005° moves
 * it by about a second, and latitude rounding adds a few seconds more at
 * mid-latitudes (`test/place.test.ts` measures both).
 */
export const DEVICE_LOCATION_DECIMALS = 2;

/** A coordinate in degrees rounded to `DEVICE_LOCATION_DECIMALS` places. */
export function coarseCoordinate(deg: number): number {
  const f = 10 ** DEVICE_LOCATION_DECIMALS;
  const r = Math.round(deg * f) / f;
  return r === 0 ? 0 : r; // no -0
}

/**
 * The same place with its coordinates rounded to `DEVICE_LOCATION_DECIMALS`
 * places. Rounding again leaves the place unchanged, so a place can be
 * coarsened both where it is captured and where it leaves the device.
 */
export function coarsePlace<T extends { latitude: number; longitude: number }>(place: T): T {
  return { ...place, latitude: coarseCoordinate(place.latitude), longitude: coarseCoordinate(place.longitude) };
}

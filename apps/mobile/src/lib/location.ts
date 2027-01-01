import * as Location from 'expo-location';
import type { Place } from '@astro-guru/domain';

type Catalog = typeof import('@astro-guru/domain/cities');

export type LocateResult =
  | { kind: 'ok'; place: Place; cityName: string; distanceKm: number }
  | { kind: 'denied' }
  | { kind: 'unavailable' };

/**
 * One foreground position fix mapped to the nearest catalog city (for its
 * name and time zone). The device's coordinates are rounded to about 1 km
 * (`placeNearPosition`); the precise fix is neither stored nor sent.
 */
export async function locateNearestPlace(catalog: Catalog): Promise<LocateResult> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return { kind: 'denied' };
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    const { place, city, distanceKm } = catalog.placeNearPosition(pos.coords.latitude, pos.coords.longitude);
    return { kind: 'ok', place, cityName: city.name, distanceKm };
  } catch {
    return { kind: 'unavailable' };
  }
}

import * as Location from 'expo-location';
import type { Place } from '@astro-guru/domain';

type Catalog = typeof import('@astro-guru/domain/cities');

export type LocateResult =
  | { kind: 'ok'; place: Place; cityName: string; distanceKm: number }
  | { kind: 'denied' }
  | { kind: 'unavailable' };

/**
 * One foreground position fix mapped to the nearest catalog city (for its
 * time zone), keeping the device's exact coordinates. Nothing is sent anywhere.
 */
export async function locateNearestPlace(catalog: Catalog): Promise<LocateResult> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return { kind: 'denied' };
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    const { city, distanceKm } = catalog.nearestCity(pos.coords.latitude, pos.coords.longitude);
    return {
      kind: 'ok',
      place: { ...catalog.cityToPlace(city), latitude: pos.coords.latitude, longitude: pos.coords.longitude },
      cityName: city.name,
      distanceKm,
    };
  } catch {
    return { kind: 'unavailable' };
  }
}

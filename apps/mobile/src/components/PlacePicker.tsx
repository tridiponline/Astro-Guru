import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { Place } from '@astro-guru/domain';
import type { City } from '@astro-guru/domain/cities';
import { useT } from '@/lib/i18n';
import { locateNearestPlace } from '@/lib/location';
import { font, minTouchTarget, radius, space, useColors } from '@/lib/theme';
import { Button } from './ui';

type CatalogModule = typeof import('@astro-guru/domain/cities');
let catalogPromise: Promise<CatalogModule> | null = null;
function loadCatalog(): Promise<CatalogModule> {
  catalogPromise ??= import('@astro-guru/domain/cities');
  return catalogPromise;
}

/**
 * City search plus "use my location" (nearest catalog city, keeping the
 * device's exact coordinates). Coordinates never leave the device.
 */
export function PlacePicker({
  onSelect,
  autoFocus = false,
  allowLocate = true,
  initialQuery = '',
}: {
  onSelect: (place: Place) => void;
  autoFocus?: boolean;
  /** Offer "use my location" (not for a birth place, which is rarely where the user is). */
  allowLocate?: boolean;
  initialQuery?: string;
}) {
  const t = useT();
  const c = useColors();
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<City[]>([]);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const catalog = useRef<CatalogModule | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadCatalog().then((m) => {
      if (!cancelled) catalog.current = m;
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function search(q: string) {
    setQuery(q);
    if (q.trim().length < 2) {
      setResults([]);
      setStatus('');
      return;
    }
    const m = catalog.current ?? (await loadCatalog());
    const r = m.searchCities(q, { limit: 8 });
    setResults(r);
    setStatus(r.length ? '' : t('ui.noResults'));
  }

  async function choose(city: City) {
    const m = catalog.current ?? (await loadCatalog());
    setResults([]);
    setQuery(m.formatPlace({ name: city.name, region: city.region, countryCode: city.countryCode }));
    onSelect(m.cityToPlace(city));
  }

  async function locate() {
    setBusy(true);
    setStatus(t('ui.locating'));
    const m = catalog.current ?? (await loadCatalog());
    const result = await locateNearestPlace(m);
    setBusy(false);
    if (result.kind === 'ok') {
      setStatus(t('ui.nearest', { name: result.cityName, km: Math.round(result.distanceKm) }));
      onSelect(result.place);
    } else {
      setStatus(t(result.kind === 'denied' ? 'ui.locationDenied' : 'ui.locationUnavailable'));
    }
  }

  return (
    <View style={{ gap: space[2] }}>
      <Text style={{ color: c.text, fontWeight: '600', fontSize: font.size.md }}>
        {t('ui.searchPlace')}
      </Text>
      <Text style={{ color: c.textMuted, fontSize: font.size.sm }}>{t('ui.searchPlaceHint')}</Text>
      <TextInput
        accessibilityLabel={t('ui.searchPlace')}
        accessibilityHint={t('ui.searchPlaceHint')}
        value={query}
        onChangeText={(q) => void search(q)}
        autoFocus={autoFocus}
        autoCorrect={false}
        autoCapitalize="words"
        returnKeyType="search"
        placeholderTextColor={c.textMuted}
        style={[styles.input, { borderColor: c.border, color: c.text, backgroundColor: c.surface }]}
      />
      {results.length > 0 && (
        <View accessibilityRole="list" style={[styles.list, { borderColor: c.border, backgroundColor: c.surfaceRaised }]}>
          {results.map((city) => (
            <Pressable
              key={city.id}
              accessibilityRole="button"
              onPress={() => void choose(city)}
              style={({ pressed }) => [styles.option, pressed && { backgroundColor: c.accentSoft }]}
            >
              <Text style={{ color: c.text, fontSize: font.size.md, fontWeight: '600' }}>{city.name}</Text>
              <Text style={{ color: c.textMuted, fontSize: font.size.sm }}>{[city.region, city.countryCode].filter(Boolean).join(', ')}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {allowLocate ? <Button label={`⌖ ${t('ui.useMyLocation')}`} onPress={() => void locate()} disabled={busy} /> : null}
      {status ? (
        <Text accessibilityLiveRegion="polite" style={{ color: c.textMuted, fontSize: font.size.sm }}>
          {status}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: minTouchTarget, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space[3], fontSize: font.size.md },
  list: { borderWidth: 1, borderRadius: radius.md, overflow: 'hidden' },
  option: { minHeight: minTouchTarget, paddingHorizontal: space[3], paddingVertical: space[2], justifyContent: 'center' },
});

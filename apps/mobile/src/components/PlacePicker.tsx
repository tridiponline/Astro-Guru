import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { Place } from '@astro-guru/domain';
import type { City } from '@astro-guru/domain/cities';
import { useT } from '@/lib/i18n';
import { locateNearestPlace } from '@/lib/location';
import { minTouchTarget, radius, space, useColors, useElevation, useInputFont } from '@/lib/theme';
import { Icon, SunMark } from './icons';
import { AppText, Button, Card, headingProps } from './ui';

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
  const e = useElevation();
  const inputFont = useInputFont();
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
      <View style={{ gap: space[1] }}>
        <AppText variant="label">{t('ui.searchPlace')}</AppText>
        <AppText variant="bodySm" tone="muted">
          {t('ui.searchPlaceHint')}
        </AppText>
      </View>
      <TextInput
        accessibilityLabel={t('ui.searchPlace')}
        accessibilityHint={t('ui.searchPlaceHint')}
        value={query}
        onChangeText={(q) => void search(q)}
        autoFocus={autoFocus}
        autoCorrect={false}
        autoCapitalize="words"
        returnKeyType="search"
        keyboardAppearance={c.scheme}
        placeholderTextColor={c.textMuted}
        style={[styles.input, inputFont, { borderColor: c.border, color: c.text, backgroundColor: c.surface }]}
      />
      {results.length > 0 && (
        <View accessibilityRole="list" style={[styles.list, { backgroundColor: c.surfaceRaised }, e[2]]}>
          {results.map((city) => (
            <Pressable
              key={city.id}
              accessibilityRole="button"
              onPress={() => void choose(city)}
              style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [styles.option, (pressed || hovered) && { backgroundColor: c.surfaceSunken }]}
            >
              <AppText variant="body" weight={600}>
                {city.name}
              </AppText>
              <AppText variant="bodySm" tone="muted">
                {[city.region, city.countryCode].filter(Boolean).join(', ')}
              </AppText>
            </Pressable>
          ))}
        </View>
      )}
      {allowLocate ? <Button label={t('ui.useMyLocation')} icon="place" onPress={() => void locate()} busy={busy} /> : null}
      {status ? (
        <AppText variant="bodySm" tone="muted" accessibilityLiveRegion="polite">
          {status}
        </AppText>
      ) : null}
    </View>
  );
}

/** Shown when no place is chosen yet (Today, Calendar, Muhurat, Companion). */
export function ChoosePlace({ onSelect, autoFocus, lede }: { onSelect: (place: Place) => void; autoFocus?: boolean; lede?: string }) {
  const t = useT();
  const c = useColors();
  return (
    <Card style={styles.choose}>
      <View style={[styles.markCircle, { backgroundColor: c.surfaceSunken }]}>
        <SunMark size={28} />
      </View>
      <View style={{ gap: space[2] }}>
        <AppText variant="title" {...headingProps(1)}>
          {t('ui.choosePlaceTitle')}
        </AppText>
        <AppText variant="body" tone="muted">
          {lede ?? t('ui.choosePlaceLede')}
        </AppText>
      </View>
      <PlacePicker autoFocus={autoFocus} onSelect={onSelect} />
    </Card>
  );
}

/** "⌖ Varanasi, Uttar Pradesh · Change place": the place a screen is calculated for. */
export function PlaceEyebrow({ place }: { place: Place }) {
  const t = useT();
  const c = useColors();
  const router = useRouter();
  return (
    <>
      <Icon name="place" size={16} color={c.textMuted} />
      <AppText variant="bodySm" tone="muted">
        {[place.name, place.region].filter(Boolean).join(', ')}
      </AppText>
      <AppText variant="bodySm" tone="muted" aria-hidden>
        ·
      </AppText>
      <Pressable accessibilityRole="link" onPress={() => router.push('/settings')} hitSlop={8} style={styles.inlineLink}>
        <AppText variant="bodySm" tone="link" style={{ textDecorationLine: 'underline' }}>
          {t('ui.changePlace')}
        </AppText>
      </Pressable>
    </>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 14 },
  list: { borderRadius: radius.md, overflow: 'hidden' },
  option: { minHeight: minTouchTarget, paddingHorizontal: 14, paddingVertical: space[2], justifyContent: 'center' },
  choose: { width: '100%', maxWidth: 512, alignSelf: 'center', gap: space[4] },
  markCircle: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  inlineLink: { paddingVertical: 2 },
});

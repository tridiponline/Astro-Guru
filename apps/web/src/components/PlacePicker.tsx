'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { Place } from '@astro-guru/domain';
import type { City } from '@astro-guru/domain/cities';
import { useT } from '@/lib/i18n';
import { Icon } from './icons';

type CatalogModule = typeof import('@astro-guru/domain/cities');
let catalogPromise: Promise<CatalogModule> | null = null;
/** The 3 500-city catalog is loaded only when the picker is used. */
function loadCatalog(): Promise<CatalogModule> {
  catalogPromise ??= import('@astro-guru/domain/cities');
  return catalogPromise;
}

/**
 * Accessible city search (WAI-ARIA 1.2 combobox with listbox popup) plus
 * "use my location", which maps device coordinates to the nearest catalog
 * city. Coordinates never leave the browser.
 */
export function PlacePicker({
  onSelect,
  autoFocus = false,
  allowLocate = true,
  initialQuery = '',
}: {
  onSelect: (place: Place) => void;
  autoFocus?: boolean;
  /** Offer "Use my location" (not for a birth place). */
  allowLocate?: boolean;
  /** Text shown in the field before the user types, e.g. the saved place. */
  initialQuery?: string;
}) {
  const t = useT();
  const id = useId();
  const listId = `${id}-list`;
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<City[]>([]);
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState('');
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
      setOpen(false);
      return;
    }
    const m = catalog.current ?? (await loadCatalog());
    const r = m.searchCities(q, { limit: 8 });
    setResults(r);
    setActive(r.length ? 0 : -1);
    setOpen(true);
    setStatus(r.length ? '' : t('ui.noResults'));
  }

  async function choose(city: City) {
    const m = catalog.current ?? (await loadCatalog());
    setOpen(false);
    setQuery(m.formatPlace({ name: city.name, region: city.region, countryCode: city.countryCode }));
    onSelect(m.cityToPlace(city));
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open || results.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (a + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (a - 1 + results.length) % results.length);
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      void choose(results[active]!);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  }

  function locateMe() {
    if (!('geolocation' in navigator)) {
      setStatus(t('ui.locationUnavailable'));
      return;
    }
    setStatus(t('ui.locating'));
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const m = catalog.current ?? (await loadCatalog());
        const { city, distanceKm } = m.nearestCity(pos.coords.latitude, pos.coords.longitude);
        // Use the device coordinates for accuracy, the nearest city for its name and zone.
        const place: Place = { ...m.cityToPlace(city), latitude: pos.coords.latitude, longitude: pos.coords.longitude };
        setStatus(t('ui.nearest', { name: city.name, km: Math.round(distanceKm) }));
        setQuery(m.formatPlace(place));
        onSelect(place);
      },
      () => setStatus(t('ui.locationDenied')),
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 600_000 },
    );
  }

  return (
    <div className="stack">
      <div className="field combo">
        <label htmlFor={`${id}-input`}>{t('ui.searchPlace')}</label>
        <span id={`${id}-hint`} className="field__hint">
          {t('ui.searchPlaceHint')}
        </span>
        <input
          id={`${id}-input`}
          type="search"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-describedby={`${id}-hint`}
          aria-activedescendant={open && active >= 0 ? `${id}-opt-${active}` : undefined}
          autoComplete="off"
          autoFocus={autoFocus}
          value={query}
          onChange={(e) => void search(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
        />
        {open && results.length > 0 && (
          <ul id={listId} role="listbox" className="combo__list" aria-label={t('ui.searchPlace')}>
            {results.map((c, i) => (
              <li
                key={c.id}
                id={`${id}-opt-${i}`}
                role="option"
                aria-selected={i === active}
                className="combo__option"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => void choose(c)}
              >
                {c.name}
                <span className="muted">
                  {' '}
                  — {[c.region, c.country].filter(Boolean).join(', ')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {allowLocate && (
        <div className="row">
          <button type="button" className="button" onClick={locateMe}>
            <Icon name="place" /> {t('ui.useMyLocation')}
          </button>
        </div>
      )}
      <p role="status" aria-live="polite" className="muted">
        {status}
      </p>
    </div>
  );
}

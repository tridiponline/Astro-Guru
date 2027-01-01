'use client';

import { addDays } from '@astro-guru/astrology-engine';
import { isSupportedDate } from '@/lib/dates';
import { useT } from '@/lib/i18n';
import { Icon } from '../icons';

/**
 * Previous / date / Next / Today. Below 64rem the step buttons show only
 * their chevrons; their text stays in the accessible name.
 */
export function DateNav({ date, today, onGo }: { date: string; today: string | null; onGo: (date: string) => void }) {
  const t = useT();
  return (
    <nav aria-label={t('ui.dateNavigation')} className="date-nav">
      <button type="button" className="button date-nav__step" onClick={() => onGo(addDays(date, -1))}>
        <Icon name="chevronLeft" />
        <span className="date-nav__label">{t('common.previous')}</span>
      </button>
      <label className="visually-hidden" htmlFor="date-input">
        {t('term.date')}
      </label>
      <input
        id="date-input"
        className="date-nav__input"
        type="date"
        value={date}
        min="1900-01-01"
        max="2100-12-31"
        onChange={(e) => isSupportedDate(e.target.value) && onGo(e.target.value)}
      />
      <button type="button" className="button date-nav__step" onClick={() => onGo(addDays(date, 1))}>
        <span className="date-nav__label">{t('common.next')}</span>
        <Icon name="chevronRight" />
      </button>
      {today && date !== today && (
        <button type="button" className="button date-nav__today" onClick={() => onGo(today)}>
          {t('common.today')}
        </button>
      )}
    </nav>
  );
}

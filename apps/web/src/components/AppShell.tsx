'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useAppStore } from '@/lib/store';
import { useT } from '@/lib/i18n';
import { Icon, SunMark, type IconName } from './icons';
import { ReminderRunner } from './ReminderRunner';

/**
 * One navigation list for every width (docs/DESIGN.md §2.2): at 64rem and
 * above it is the header's top navigation; below, the five primary items
 * become a bottom tab bar and Settings moves to the gear in the header.
 */
const NAV: ReadonlyArray<{ href: string; key: string; icon: IconName; utility?: boolean }> = [
  { href: '/', key: 'nav.today', icon: 'today' },
  { href: '/calendar', key: 'nav.calendar', icon: 'calendar' },
  { href: '/muhurat', key: 'nav.muhurat', icon: 'muhurat' },
  { href: '/kundli', key: 'nav.kundli', icon: 'kundli' },
  { href: '/companion', key: 'nav.companion', icon: 'companion' },
  { href: '/settings', key: 'nav.settings', icon: 'settings', utility: true },
  { href: '/about', key: 'nav.about', icon: 'about', utility: true },
];

const isActive = (pathname: string, href: string) => (href === '/' ? pathname === '/' : pathname.startsWith(href));

/** Keeps <html lang> and data-theme in sync with the user's preferences. */
function DocumentSync() {
  const language = useAppStore((s) => s.preferences.language);
  const theme = useAppStore((s) => s.preferences.theme);
  const hydrated = useAppStore((s) => s.hydrated);
  useEffect(() => {
    if (!hydrated) return;
    document.documentElement.lang = language;
    if (theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
  }, [language, theme, hydrated]);
  return null;
}

export function AppShell({ children }: { children: ReactNode }) {
  const t = useT();
  const pathname = usePathname();
  const settingsActive = isActive(pathname, '/settings');
  return (
    <>
      <DocumentSync />
      <ReminderRunner />
      <a className="skip-link" href="#main">
        {t('ui.skipToContent')}
      </a>
      <header className="site-header">
        <div className="site-header__inner">
          <Link href="/" className="brand">
            <SunMark className="brand__mark" />
            <span className="brand__name">{t('app.name')}</span>
          </Link>
          <Link href="/settings" className="header-settings" aria-label={t('nav.settings')} aria-current={settingsActive ? 'page' : undefined}>
            <Icon name="settings" size={24} />
          </Link>
          <nav className="app-nav" aria-label={t('ui.mainNav')}>
            <ul className="app-nav__list">
              {NAV.map((item) => (
                <li key={item.href} className={item.utility ? 'app-nav__item app-nav__item--utility' : 'app-nav__item'}>
                  <Link href={item.href} className="app-nav__link" aria-current={isActive(pathname, item.href) ? 'page' : undefined}>
                    <span className="app-nav__icon">
                      <Icon name={item.icon} size={item.utility ? 20 : 24} />
                    </span>
                    <span className="app-nav__label">{t(item.key)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </header>
      <main id="main" className="main" tabIndex={-1}>
        {children}
      </main>
      <footer className="site-footer">
        <div className="site-footer__inner">
          <p>{t('disclaimer.short')}</p>
          <p>
            {t('attribution.cities')} · <Link href="/about">{t('method.title')}</Link>
          </p>
        </div>
      </footer>
    </>
  );
}

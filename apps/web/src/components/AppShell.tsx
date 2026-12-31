'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useAppStore } from '@/lib/store';
import { useT } from '@/lib/i18n';
import { ReminderRunner } from './ReminderRunner';

const NAV = [
  { href: '/', key: 'nav.today' },
  { href: '/calendar', key: 'nav.calendar' },
  { href: '/muhurat', key: 'nav.muhurat' },
  { href: '/kundli', key: 'nav.kundli' },
  { href: '/companion', key: 'nav.companion' },
  { href: '/settings', key: 'nav.settings' },
] as const;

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
            <span aria-hidden="true" className="brand__mark">
              ☉
            </span>
            {t('app.name')}
          </Link>
          <nav aria-label={t('ui.mainNav')}>
            <ul className="nav">
              {NAV.map((item) => {
                const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
                return (
                  <li key={item.href}>
                    <Link href={item.href} className="nav__link" aria-current={active ? 'page' : undefined}>
                      {t(item.key)}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>
      </header>
      <main id="main" className="main" tabIndex={-1}>
        {children}
      </main>
      <footer className="site-footer">
        <p>{t('disclaimer.short')}</p>
        <p>
          {t('attribution.cities')} · <Link href="/about">{t('method.title')}</Link>
        </p>
      </footer>
    </>
  );
}

'use client';

/**
 * Shared "Quiet Sky" components (docs/DESIGN.md §3). Each has the same name
 * and props as its React Native counterpart in apps/mobile.
 */
import Link from 'next/link';
import { useId, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react';
import type { Quality } from '@astro-guru/astrology-engine';
import { useRangeParts, useT } from '@/lib/i18n';
import { Icon, SunMark, type IconName } from './icons';

const cx = (...names: Array<string | false | null | undefined>) => names.filter(Boolean).join(' ');

// --- Page structure ---------------------------------------------------------------

export function PageHeader({
  title,
  variant = 'title',
  eyebrow,
  lede,
  actions,
  titleId,
}: {
  title: ReactNode;
  variant?: 'title' | 'display';
  eyebrow?: ReactNode;
  lede?: ReactNode;
  actions?: ReactNode;
  titleId?: string;
}) {
  return (
    <header className={cx('page-header', actions ? 'page-header--actions' : null)}>
      <div className="page-header__text">
        {eyebrow ? <p className="page-header__eyebrow t-body-sm">{eyebrow}</p> : null}
        <h1 id={titleId} className={cx('page-header__title', variant === 'display' ? 't-display' : 't-title')}>
          {title}
        </h1>
        {lede ? <p className="page-header__lede t-body-lg">{lede}</p> : null}
      </div>
      {actions ? <div className="page-header__actions">{actions}</div> : null}
    </header>
  );
}

/** The place line used as the eyebrow of Today, Calendar and Muhurat. */
export function PlaceEyebrow({ name, region, onChange }: { name: string; region?: string | null; onChange?: ReactNode }) {
  const t = useT();
  return (
    <>
      <Icon name="place" size={16} />
      <span>
        {name}
        {region ? `, ${region}` : ''}
      </span>
      <span aria-hidden="true">·</span>
      {onChange ?? <Link href="/settings#place">{t('ui.changePlace')}</Link>}
    </>
  );
}

export function Section({
  id,
  title,
  description,
  actions,
  children,
  className,
}: {
  id: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const titleId = `${id}-title`;
  return (
    <section className={cx('section', className)} id={id} aria-labelledby={titleId}>
      <div className="section__head">
        <div>
          <h2 id={titleId} className="section__title t-section">
            {title}
          </h2>
          {description ? <p className="section__desc t-body-sm">{description}</p> : null}
        </div>
        {actions ? <div className="section__actions">{actions}</div> : null}
      </div>
      <div className="section__body">{children}</div>
    </section>
  );
}

export function Card({
  variant = 'default',
  padding = 'md',
  className,
  children,
  as: As = 'div',
  ...rest
}: {
  variant?: 'default' | 'quiet' | 'raised';
  padding?: 'md' | 'flush';
  className?: string;
  children: ReactNode;
  as?: 'div' | 'section' | 'article' | 'li' | 'aside';
  id?: string;
  'aria-labelledby'?: string;
  'aria-label'?: string;
  'aria-busy'?: boolean;
}) {
  return (
    <As className={cx('card', variant !== 'default' && `card--${variant}`, padding === 'flush' && 'card--flush', className)} {...rest}>
      {children}
    </As>
  );
}

// --- Buttons ------------------------------------------------------------------------

type ButtonVariant = 'secondary' | 'primary' | 'tertiary' | 'danger';

export function buttonClass(variant: ButtonVariant = 'secondary', extra?: string) {
  return cx('button', variant !== 'secondary' && `button--${variant}`, extra);
}

export function Button({
  variant = 'secondary',
  icon,
  busy,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; icon?: IconName; busy?: boolean }) {
  return (
    <button type={type} className={buttonClass(variant, className)} disabled={disabled || busy} aria-disabled={disabled || busy || undefined} {...rest}>
      {icon ? <Icon name={icon} /> : null}
      {children}
    </button>
  );
}

export function IconButton({
  icon,
  label,
  className,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & { icon: IconName; label: string }) {
  return (
    <button type="button" className={cx('icon-button', className)} aria-label={label} {...rest}>
      <Icon name={icon} />
    </button>
  );
}

// --- Badges -------------------------------------------------------------------------

const QUALITY_ICON: Record<Quality, IconName> = { auspicious: 'check', neutral: 'dot', inauspicious: 'minus' };

export function QualityBadge({ quality }: { quality: Quality }) {
  const t = useT();
  return (
    <span className={`badge badge--${quality}`}>
      <Icon name={QUALITY_ICON[quality]} size={14} />
      {t(`quality.${quality}`)}
    </span>
  );
}

/** "Now": text plus a decorative dot; never colour alone. */
export function NowBadge({ label }: { label?: string }) {
  const t = useT();
  return (
    <span className="badge badge--now">
      <span className="badge__dot" aria-hidden="true" />
      {label ?? t('ui.now')}
    </span>
  );
}

export function ScoreBadge({ score }: { score: number }) {
  const t = useT();
  return <span className={`badge ${score > 0 ? 'badge--auspicious' : 'badge--neutral'}`}>{t('muhurat.score', { score })}</span>;
}

export function Badge({ children }: { children: ReactNode }) {
  return <span className="badge badge--plain">{children}</span>;
}

// --- Times --------------------------------------------------------------------------

/**
 * A start–end range whose times never break inside themselves: a line can
 * break only after the dash or before a "(next day)" marker. The text is
 * exactly formatRangeOnDay's.
 */
/** "until {time}" with the time (and its day marker) kept on one line. */
export function Until({ iso, time, className }: { iso: string; time: string; className?: string }) {
  const t = useT();
  const segments = t('common.until').split(/(\{\{time\}\})/);
  return (
    <span className={className}>
      {segments.map((seg, i) =>
        seg === '{{time}}' ? (
          <time key={i} dateTime={iso} className="time-nowrap">
            {time}
          </time>
        ) : (
          seg
        ),
      )}
    </span>
  );
}

export function TimeRange({ start, end, referenceDate, timeZone, className }: { start: string; end: string; referenceDate: string; timeZone: string; className?: string }) {
  const t = useT();
  const parts = useRangeParts(timeZone, referenceDate)(start, end);
  const marker = (text: string) =>
    text ? (
      <>
        {' '}
        <span className="time-range__marker">{text}</span>
      </>
    ) : null;
  const segments = t('common.range').split(/(\{\{start\}\}|\{\{end\}\})/);
  return (
    <span className={cx('time-range', className)}>
      {segments.map((seg, i) =>
        seg === '{{start}}' ? (
          <span key={i}>
            <time dateTime={start}>{parts.start}</time>
            {marker(parts.startMarker)}
          </span>
        ) : seg === '{{end}}' ? (
          <span key={i}>
            <time dateTime={end}>{parts.end}</time>
            {marker(parts.endMarker)}
          </span>
        ) : (
          seg
        ),
      )}
      {marker(parts.sharedMarker)}
    </span>
  );
}

// --- Selection controls ---------------------------------------------------------------

export interface Option<V extends string> {
  value: V;
  label: ReactNode;
  description?: ReactNode;
}

/** Radio group drawn as a segmented control; the inputs cover their labels. */
export function SegmentedControl<V extends string>({
  legend,
  hideLegend,
  hint,
  name,
  value,
  options,
  onChange,
  className,
}: {
  legend: ReactNode;
  hideLegend?: boolean;
  hint?: ReactNode;
  name: string;
  value: V;
  options: Option<V>[];
  onChange: (v: V) => void;
  className?: string;
}) {
  const hintId = useId();
  return (
    <fieldset className={cx('segmented', className)} aria-describedby={hint ? hintId : undefined}>
      <legend className={hideLegend ? 'visually-hidden' : 't-label'}>{legend}</legend>
      {hint ? (
        <p id={hintId} className="field__hint segmented__hint">
          {hint}
        </p>
      ) : null}
      <div className="segmented__track">
        {options.map((o) => (
          <label key={o.value} className="segmented__option">
            <input className="segmented__input" type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function DayNightTabs({
  label,
  initial,
  day,
  night,
  captions,
}: {
  label: string;
  initial: 'day' | 'night';
  /** null when the part does not exist (polar transition days): the other part is then shown without tabs. */
  day: ReactNode | null;
  night: ReactNode | null;
  captions: { day: ReactNode; night: ReactNode };
}) {
  const t = useT();
  const base = useId();
  const [selected, setSelected] = useState<'day' | 'night'>(initial);
  const refs = { day: useRef<HTMLButtonElement>(null), night: useRef<HTMLButtonElement>(null) };
  const parts = ['day', 'night'] as const;
  const only = day === null ? 'night' : night === null ? 'day' : null;
  if (only) {
    return (
      <div className="tabs">
        <div className="tabs__panel">
          <h3 className="tabs__single t-eyebrow">{t(`term.${only}`)}</h3>
          <p className="tabs__caption t-body-sm">{captions[only]}</p>
          {only === 'day' ? day : night}
        </div>
      </div>
    );
  }
  const select = (p: 'day' | 'night') => {
    setSelected(p);
    refs[p].current?.focus();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const keys: Record<string, 'day' | 'night'> = { ArrowLeft: 'day', Home: 'day', ArrowRight: 'night', End: 'night' };
    const target = e.key === 'ArrowLeft' || e.key === 'ArrowRight' ? (selected === 'day' ? 'night' : 'day') : keys[e.key];
    if (!target) return;
    e.preventDefault();
    select(target);
  };
  return (
    <div className="tabs">
      <div className="segmented segmented--tabs">
        <div className="segmented__track" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
          {parts.map((p) => (
            <button
              key={p}
              ref={refs[p]}
              type="button"
              role="tab"
              id={`${base}-${p}-tab`}
              aria-selected={selected === p}
              aria-controls={`${base}-${p}-panel`}
              tabIndex={selected === p ? 0 : -1}
              className="segmented__option segmented__tab"
              onClick={() => setSelected(p)}
            >
              {t(`term.${p}`)}
            </button>
          ))}
        </div>
      </div>
      {parts.map((p) => (
        <div key={p} role="tabpanel" id={`${base}-${p}-panel`} aria-labelledby={`${base}-${p}-tab`} hidden={selected !== p} className="tabs__panel">
          <p className="tabs__caption t-body-sm">{captions[p]}</p>
          {p === 'day' ? day : night}
        </div>
      ))}
    </div>
  );
}

export function ChipCheckbox({ label, checked, onChange, disabled }: { label: ReactNode; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) {
  return (
    <label className="chip">
      <input className="chip__input" type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <Icon name="check" size={16} className="chip__check" />
      <span>{label}</span>
    </label>
  );
}

export function ChipGroup({ legend, children, className }: { legend: ReactNode; children: ReactNode; className?: string }) {
  return (
    <fieldset className={cx('chip-group', className)}>
      <legend className="t-label">{legend}</legend>
      <div className="chip-group__chips">{children}</div>
    </fieldset>
  );
}

/** Visible native radios, one option per row. */
export function ChoiceList<V extends string>({
  label,
  hint,
  name,
  value,
  options,
  onChange,
}: {
  label: ReactNode;
  hint?: ReactNode;
  name: string;
  value: V;
  options: Option<V>[];
  onChange: (v: V) => void;
}) {
  return (
    <fieldset className="choice-list">
      <legend className="t-label">{label}</legend>
      {hint ? <p className="field__hint">{hint}</p> : null}
      {options.map((o) => (
        <label key={o.value} className="choice-list__row">
          <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
          <span className="choice-list__text">
            <span>{o.label}</span>
            {o.description ? <span className="choice-list__desc t-body-sm">{o.description}</span> : null}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

// --- Disclosures ----------------------------------------------------------------------

function DisclosureSummary({ title, summary, badge }: { title: ReactNode; summary?: ReactNode; badge?: ReactNode }) {
  return (
    <summary className="disclosure__summary">
      <span className="disclosure__heading">
        <span className="disclosure__title">{title}</span>
        {badge}
        {summary ? <span className="disclosure__sub">{summary}</span> : null}
      </span>
      <Icon name="chevronDown" className="disclosure__chevron" />
    </summary>
  );
}

export function SectionDisclosure({
  title,
  summary,
  badge,
  defaultOpen,
  children,
  id,
  className,
}: {
  title: ReactNode;
  summary?: ReactNode;
  badge?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
  id?: string;
  className?: string;
}) {
  return (
    <details className={cx('disclosure', className)} open={defaultOpen} id={id}>
      <DisclosureSummary title={title} summary={summary} badge={badge} />
      <div className="disclosure__body">{children}</div>
    </details>
  );
}

/** "How this is calculated": closed by default, with a one-line summary and a link to About. */
export function MethodPanel({ summary, lines, coords, id }: { summary: string; lines: ReactNode[]; coords?: ReactNode; id?: string }) {
  const t = useT();
  return (
    <Card padding="flush" className="method-card">
      <details className="method-panel" id={id}>
        <DisclosureSummary title={t('common.showMethod')} summary={summary} />
        <div className="disclosure__body">
          <ul className="method-panel__list">
            {lines.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
          {coords ? <p className="method-panel__coords t-body-sm">{coords}</p> : null}
        </div>
        <ListRow href="/about" icon="about" title={t('ui.aboutTitle')} />
      </details>
    </Card>
  );
}

// --- Feedback -------------------------------------------------------------------------

export function Notice({
  tone = 'info',
  title,
  action,
  icon,
  children,
  live,
}: {
  tone?: 'info' | 'attention' | 'error';
  title?: ReactNode;
  action?: ReactNode;
  icon?: IconName;
  children?: ReactNode;
  /** Politely announce changes (used for status-like notices). */
  live?: boolean;
}) {
  const role = tone === 'error' ? 'alert' : live ? 'status' : 'note';
  const glyph: IconName = icon ?? (tone === 'error' ? 'minus' : 'info');
  return (
    <div className={`notice notice--${tone}`} role={role}>
      <Icon name={glyph} className="notice__icon" />
      <div className="notice__body">
        {title ? <p className="notice__title">{title}</p> : null}
        {children}
        {action ? <div className="notice__action">{action}</div> : null}
      </div>
    </div>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: IconName; title: ReactNode; body: ReactNode; action?: ReactNode }) {
  return (
    <div className="card card--quiet empty-state">
      <span className="empty-state__icon">
        <Icon name={icon} size={28} />
      </span>
      <p className="empty-state__title t-subsection">{title}</p>
      <p className="empty-state__body">{body}</p>
      {action}
    </div>
  );
}

export function Skeleton({ shape = 'text', width, height, night }: { shape?: 'text' | 'block'; width?: string; height?: string; night?: boolean }) {
  return <span className={cx('skeleton', `skeleton--${shape}`, night && 'skeleton--night')} style={{ width, height }} aria-hidden="true" />;
}

/** Screen-shaped static placeholder while stored preferences load. */
export function PageSkeleton({ kind = 'page' }: { kind?: 'today' | 'calendar' | 'page' }) {
  const t = useT();
  return (
    <div className="page-skeleton" aria-busy="true">
      <p className="visually-hidden" role="status">
        {t('common.loading')}
      </p>
      {kind === 'today' ? (
        <>
          <Skeleton width="40%" />
          <Skeleton shape="block" width="70%" height="34px" />
          <Skeleton width="50%" />
          <div className="today-top">
            <Skeleton shape="block" height="180px" />
            <Skeleton shape="block" height="240px" night />
          </div>
        </>
      ) : kind === 'calendar' ? (
        <>
          <Skeleton shape="block" width="50%" height="34px" />
          <div className="page-skeleton__grid">
            {Array.from({ length: 35 }, (_, i) => (
              <Skeleton key={i} shape="block" height="56px" />
            ))}
          </div>
        </>
      ) : (
        <>
          <Skeleton shape="block" width="50%" height="34px" />
          <Skeleton shape="block" height="160px" />
          <Skeleton shape="block" height="160px" />
        </>
      )}
    </div>
  );
}

// --- Rows -----------------------------------------------------------------------------

export function ListRow({
  href,
  icon,
  leading,
  title,
  description,
  trailing,
  className,
  plain = false,
}: {
  href: string;
  /** A plain link for files outside the app's routes (no client-side navigation). */
  plain?: boolean;
  icon?: IconName;
  /** A custom leading visual (decorative) instead of an icon. */
  leading?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  trailing?: ReactNode;
  className?: string;
}) {
  const body = (
    <>
      <span className="list-row__icon" aria-hidden="true">
        {leading ?? (icon ? <Icon name={icon} /> : null)}
      </span>
      <span className="list-row__text">
        <span className="list-row__title">{title}</span>
        {description ? <span className="list-row__desc">{description}</span> : null}
      </span>
      <span className="list-row__trailing">{trailing ?? <Icon name="chevronRight" />}</span>
    </>
  );
  return plain ? (
    <a href={href} className={cx('list-row', className)}>
      {body}
    </a>
  ) : (
    <Link href={href} className={cx('list-row', className)}>
      {body}
    </Link>
  );
}

// --- No place yet ---------------------------------------------------------------------

export function ChoosePlace({ lede, children }: { lede?: ReactNode; children: ReactNode }) {
  const t = useT();
  return (
    <section className="card choose-place" aria-labelledby="choose-place">
      <span className="choose-place__mark">
        <SunMark size={28} />
      </span>
      <h1 id="choose-place" className="t-title">
        {t('ui.choosePlaceTitle')}
      </h1>
      <p className="lede">{lede ?? t('ui.choosePlaceLede')}</p>
      {children}
    </section>
  );
}

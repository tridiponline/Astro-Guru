import {
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Dot,
  Flag,
  Grid3x3,
  Info,
  Lock,
  MapPin,
  MessagesSquare,
  Minus,
  Moon,
  MoonStar,
  Pencil,
  Plus,
  Settings,
  Sun,
  Sunrise,
  Sunset,
  Trash,
  type LucideIcon,
} from 'lucide-react';

/** The app's icon set (docs/DESIGN.md §1.10): one name per meaning, shared with the native app. */
const ICONS = {
  today: Sun,
  calendar: CalendarDays,
  muhurat: Clock,
  kundli: Grid3x3,
  companion: MessagesSquare,
  settings: Settings,
  about: Info,
  info: Info,
  sunrise: Sunrise,
  sunset: Sunset,
  moonrise: MoonStar,
  moonset: Moon,
  chevronDown: ChevronDown,
  chevronLeft: ChevronLeft,
  chevronRight: ChevronRight,
  place: MapPin,
  privacy: Lock,
  edit: Pencil,
  add: Plus,
  delete: Trash,
  report: Flag,
  check: Check,
  dot: Dot,
  minus: Minus,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

/** Decorative icon: always hidden from assistive technology; the text next to it carries the meaning. */
export function Icon({ name, size = 20, className }: { name: IconName; size?: number; className?: string }) {
  const C = ICONS[name];
  return <C size={size} strokeWidth={1.75} aria-hidden="true" focusable="false" className={className ? `icon ${className}` : 'icon'} />;
}

/** The Astro Guru sun mark: a disc inside a ring, in the accent colour. */
export function SunMark({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg
      className={className ? `sun-mark ${className}` : 'sun-mark'}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="8" cy="8" r="3" fill="currentColor" />
      <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export type MoonKind = 'purnima' | 'amavasya' | 'ekadashi';

/** Observance marker: ring (Purnima), disc (Amavasya), half-filled ring (Ekadashi). Decorative. */
export function MoonGlyph({ kind, size = 10 }: { kind: MoonKind; size?: number }) {
  return (
    <svg className={`moon-glyph moon-glyph--${kind}`} width={size} height={size} viewBox="0 0 10 10" aria-hidden="true" focusable="false">
      {kind === 'amavasya' ? (
        <circle cx="5" cy="5" r="5" fill="currentColor" />
      ) : (
        <>
          {kind === 'ekadashi' && <path d="M5 0 A5 5 0 0 0 5 10 Z" fill="currentColor" />}
          <circle cx="5" cy="5" r="4" fill="none" stroke="currentColor" strokeWidth="2" />
        </>
      )}
    </svg>
  );
}

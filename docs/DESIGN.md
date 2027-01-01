# Astro Guru design spec: "Quiet Sky" (task 16)

**Status:** final. This is the single source of truth for task 16, *Navigation and premium UI/UX refinement*. The web engineer and the mobile engineer both work from this file.

**Base:** Proposal A ("Quiet Sky"), with ideas grafted from Proposal B (marked **[B]**). Where this file differs from either proposal, this file wins.

**Closes:**
- PROD-11
- MOBILE-02, MOBILE-03, MOBILE-05, MOBILE-06, MOBILE-08, MOBILE-09, MOBILE-10, MOBILE-11
- The "nav wraps to two rows" gap in `PROJECT_STATUS.md`

**Out of scope:**
- App icons: LIC-2 and MISSED-01. The sun mark below is reusable for them.
- Task 18: MOBILE-01 (keyboard), MOBILE-07 (expo-system-ui), MOBILE-12 (native date picker).
- Task 17: notification and reminder UX.

**Hard limits:**
- No engine change and no calculation change.
- No existing string in `en.ts` or `hi.ts` changes its text. Only the keys in §8 are added.
- No new runtime dependency. Use what is installed: `lucide-react`, `react-native-svg`, `expo-symbols`, `expo-font`, `expo-splash-screen`, and the three font packages.

Sections §1-§10 are the core scope: one focused pass per platform. §11 lists optional polish; do it only after §10 is green.

---

## 0. Direction and principles

The product is calm, editorial and calculation-first. Each screen opens with the answer: what is happening now, what changes next, and the key times. The full, verifiable detail follows below.

Use these principles to settle any open question:

1. **Answer first.** Today opens with the date, place, the "Now" group and the next change.
2. **Type carries hierarchy; colour carries meaning.**
   - Fraunces is for display and section headings.
   - Inter is for everything you read or compare, and always for numbers.
   - No heading is coloured.
3. **Saffron budget.** `accent` appears only where §1.6 allows it. There is at most one primary button per view.
4. **Night is for the sky.** The `night*` tokens are used only inside `SkyPanel`.
5. **Lists on phones, tables on desks.**
   - The same `<table>` markup is used at every width.
   - Container queries switch it to list rows when the container is narrow.
6. **Calm by default.**
   - No red rows, warning triangles, pulsing, sound or vibration.
   - An "usually avoided" row looks like every other row except for its badge.
7. **Same names everywhere.** Each component in §3 has the same name and props on web (React + CSS class) and native (React Native component).

---

## 1. Foundations

### 1.1 Breakpoints

| Name | Web | Native |
| --- | --- | --- |
| phone | `max-width: 40rem` (≤ 640px) | all phones |
| tablet | `40.0625rem`-`63.9375rem` | width ≥ 700dp: phone layout, content `maxWidth: 720`, centred **[B]** |
| desktop | `min-width: 64rem` (≥ 1024px) | not used (tablet layouts are MOBILE-14, task 18) |

- **Navigation switches at 64rem.** Below 64rem the web uses the compact header plus the bottom tab bar (phone and tablet). At 64rem and above it uses the full top navigation.
  - Reason: measured, the 5 primary items plus 2 utility items plus the brand need about 700px. At 641px only about 593px is available.
- **Lists and grids switch by container queries, not the viewport.**
  - Every `.section__body`, `.card` and `.rtable-wrap` has `container-type: inline-size`.
  - So a list inside a narrow desktop column behaves like a phone list.
- **Every grid** uses `repeat(auto-fit, minmax(min(<X>rem, 100%), 1fr))` or explicit fractions. Nothing has a fixed width over 288px. This fixes MOBILE-08.

### 1.2 Layout values (new `layout` token, §1.5)

| Value | Phone | Tablet | Desktop |
| --- | --- | --- | --- |
| Container max width | 100% | 100% | 72rem (1152px), centred |
| Inline page padding (gutter) | 16 | 24 | 32 |
| Reading measure (prose, forms, conversation) | 100% | 44rem | 44rem |
| Header height | 56 | 56 | 64 |
| Tab bar height (+ safe area) | 68 | 68 | none |
| Page top padding | 24 | 24 | 32 |
| Page header → first content | 24 | 24 | 32 |
| Gap between sections | 32 | 40 | 48 |
| Section heading → body | 16 | 16 | 16 |
| Card padding | 20 | 20 | 24 |
| Inside a card: related items / groups | 12 / 24 | same | same |
| Form: label→hint / hint→control / between fields / between groups | 4 / 8 / 16 / 24 | same | same |
| Inline control gap / button row gap | 8 / 12 | same | same |
| List row | min-height 52, padding 12 block × 20 inline | same | same |

Web bottom padding is 48, plus the tab bar height and safe area below 64rem.

### 1.3 New colour tokens (`packages/design-tokens/src/index.ts`)

Add each token to `ColorScheme` and to both themes. `cssVariables()` emits them automatically as `--ag-color-divider`, `--ag-color-surface-sunken`, `--ag-color-night-deep`, `--ag-color-on-night-muted`, `--ag-color-accent-on-night` and `--ag-color-focus-on-night`.

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `divider` | `#E8E1D6` | `#38333F` | Decorative hairlines only (see below) |
| `surfaceSunken` | `#F3EEE6` | `#100E15` | Quiet panels, segmented-control track, skeletons, the companion context block, icon circles |
| `nightDeep` | `#121638` | `#1C2152` | Top stop of the sky gradient (`nightDeep` → `night`) |
| `onNightMuted` | `#C9C6EE` | `#C9C6EE` | Terms, secondary text and icons on night |
| `accentOnNight` | `#FFB061` | `#FFB061` | "Now" dot and sun marker on night |
| `focusOnNight` | `#8AB4FF` | `#8AB4FF` | Focus ring inside night surfaces. The light `focus` token is only 2.45:1 on `night` |

**Where `divider` applies:** card outlines, list separators, the header and tab-bar edges, and calendar grid lines. It is **never the only boundary of a control and never the only indicator of state.** Controls keep `border`.

Put this comment on `divider`:

```ts
/** Decorative hairline. Never the only boundary of a control or indicator of state (WCAG 1.4.11): use `border`. */
```

Put this comment on the night group:

```ts
/** On night surfaces never use `focus`, `link` or `accent` (2.45:1 in light theme). */
```

### 1.4 New `CONTRAST_PAIRS` (all verified with `contrastRatio`)

| Foreground | Background | Min | Measured light / dark | Why |
| --- | --- | --- | --- | --- |
| text | surfaceSunken | 4.5 | 14.92 / 17.01 | quiet panels |
| textMuted | surfaceSunken | 4.5 | 6.50 / 10.08 | quiet panels |
| link | surfaceSunken | 4.5 | 5.27 / 9.18 | links in quiet panels |
| border | surfaceSunken | 3 | 3.31 / 5.55 | control on a quiet panel |
| focus | surfaceSunken | 3 | 5.27 / 9.18 | focus on a quiet panel |
| accent | surfaceSunken | 3 | 5.26 / 10.62 | selected-segment ring on the track |
| accent | background | 4.5 | 5.73 / 10.29 | accent marks on page |
| text | accentSoft | 4.5 | 14.58 / 12.56 | now row, user bubble |
| textMuted | accentSoft | 4.5 | 6.35 / 7.44 | notes in now row |
| accent | accentSoft | 3 | 5.14 / 7.84 | selected ring, now bar |
| link | accentSoft | 4.5 | 5.14 / 6.77 | links in attention notices |
| focus | accentSoft | 3 | 5.14 / 6.77 | focus in now row and notices |
| text | inauspiciousSoft | 4.5 | 14.31 / 14.16 | error notice body |
| textMuted | surfaceRaised | 4.5 | 7.51 / 8.17 | popovers, dialog |
| accent | surfaceRaised | 4.5 | 6.07 / 8.60 | popovers, dialog |
| border | surfaceRaised | 3 | 3.82 / 4.49 | popovers, dialog |
| onNight | nightDeep | 4.5 | 15.73 / 13.56 | sky gradient top |
| onNightMuted | night | 4.5 | 9.07 / 7.20 | sky |
| onNightMuted | nightDeep | 4.5 | 10.68 / 9.21 | sky |
| accentOnNight | night | 3 | 8.24 / 6.55 | sky markers |
| accentOnNight | nightDeep | 3 | 9.72 / 8.38 | sky markers |
| focusOnNight | night | 3 | 7.12 / 5.66 | sky focus |
| focusOnNight | nightDeep | 3 | 8.39 / 7.24 | sky focus |

Also add these tests:
- In both themes, `1.2 ≤ contrastRatio(divider, surface) < 3`. Measured: 1.30 / 1.40.
- In both themes, `contrastRatio(divider, background) < 3`. Measured: 1.23 / 1.51.

### 1.5 Other token additions (same file)

```ts
// font: add one size and one family
size: { xs: 12, sm: 14, md: 16, lg: 18, xl: 22, '2xl': 28, '3xl': 34, '4xl': 44 },
family: { ...existing, displayDevanagari: '"Noto Sans Devanagari Variable", "Inter Variable", system-ui, sans-serif' },

export type TypeRole =
  | 'display' | 'title' | 'section' | 'subsection' | 'eyebrow' | 'bodyLg' | 'body'
  | 'bodySm' | 'label' | 'data' | 'dataLg' | 'caption' | 'badge';
export interface TypeStep { size: number; lineHeight: number }            // px
export interface TypeSpec {
  family: 'display' | 'sans';                                              // 'display' → Fraunces (en) / Noto Sans Devanagari (hi)
  weight: 400 | 500 | 600;
  tabular?: boolean;
  en: { phone: TypeStep; tablet?: TypeStep; desktop?: TypeStep; tracking: number /* em */; uppercase?: boolean };
  hi: { phone: TypeStep; tablet?: TypeStep; desktop?: TypeStep };          // hi: tracking 0, never uppercase
}
export const typeScale: Record<TypeRole, TypeSpec>;                        // values: §1.7
/** React Native style for a role. Family encodes the weight; never combine with fontWeight. */
export function nativeTextStyle(role: TypeRole, language: 'en' | 'hi', weight?: 400 | 500 | 600 | 700):
  { fontFamily: string; fontSize: number; lineHeight: number; letterSpacing?: number; fontVariant?: ['tabular-nums']; textTransform?: 'uppercase' };

export const elevation = {
  light: { 1: '0 1px 2px rgba(31,26,23,0.04), 0 2px 12px rgba(31,26,23,0.05)',
           2: '0 2px 6px rgba(31,26,23,0.08), 0 12px 32px rgba(31,26,23,0.10)' },
  dark:  { 1: 'none',
           2: '0 2px 6px rgba(0,0,0,0.40), 0 12px 32px rgba(0,0,0,0.50)' },
} as const;
export const motion = { fast: 120, normal: 200, slow: 320, easing: 'cubic-bezier(0.2, 0, 0, 1)' } as const; // + easing
export const layout = {
  container: 1152, measure: 704, gutter: { phone: 16, tablet: 24, desktop: 32 },
  header: { compact: 56, full: 64 }, tabBar: 68, sectionGap: { phone: 32, tablet: 40, desktop: 48 },
  breakpoint: { phone: 640, desktop: 1024 }, nativeMaxContent: 720,
} as const;
```

**`cssVariables(theme)` must also emit:**
- `--ag-font-size-4xl: 2.75rem;`
- `--ag-font-display-hi: <displayDevanagari>;`
- `--ag-shadow-1`, `--ag-shadow-2` (per theme)
- `--ag-motion-fast: 120ms; --ag-motion-normal: 200ms; --ag-motion-slow: 320ms; --ag-ease: cubic-bezier(0.2, 0, 0, 1);`
- `--ag-container: 72rem; --ag-measure: 44rem; --ag-tabbar: 68px;`

**Token tests to add:**
- every `nativeTextStyle(role, lang, w)` family is a value of `font.native.*`
- `cssVariables` contains `--ag-color-divider` and `--ag-shadow-1`
- the contrast pairs above

**Unchanged:** radius (`sm 6`, `md 10`, `lg 16`, `pill 999`) and spacing.

**Regenerate** `apps/web/src/app/tokens.css` with `apps/web/scripts/gen-tokens.ts`.

### 1.6 Colour usage rules

| Element | Tokens |
| --- | --- |
| Page | `background` |
| Card (default) | `surface`, 1px `divider`, `--ag-shadow-1` (light only) |
| Quiet card | `surfaceSunken`, no border, no shadow |
| Raised (dialog, combobox list, popover) | `surfaceRaised`, `--ag-shadow-2` |
| Controls (inputs, selects, textarea, secondary buttons, unchecked chips) | `surface` + 1px `border` |
| **Selected state** (checked chip, selected segment) **[B]** | `accentSoft` background + 1px `accent` border + `onAccentSoft` text, weight 600; chips also show a check icon |
| Text | `text`; secondary `textMuted`. Never use `textMuted` for a name or a time value |
| Links | `link`, 1px underline, `text-underline-offset: 3px`. On night: `onNight` + underline |
| Primary action | `accent` / `onAccent`; **at most one per view** |
| **Saffron allowed only for** | primary button; active-nav indicator (desktop underline, phone tab pill); `NowBadge`; the 3px now-row bar; selected ring; calendar today circle; brand mark; `MoonGlyph`; current-dasha Now badge |
| Saffron forbidden for | headings, section backgrounds, hover backgrounds, disclosure titles, general icons, focus |
| Quality | only inside `QualityBadge` (soft background + strong foreground + glyph + text). Rows are never tinted by quality |
| Now | row background `accentSoft`, all cells `onAccentSoft`, 3px `accent` inline-start bar, plus `NowBadge` |
| Night | only in `SkyPanel` |
| Focus | 3px solid `var(--ag-focus-ring, var(--ag-color-focus))`, offset 2px. Inside `.sky`: `--ag-focus-ring: var(--ag-color-focus-on-night)` **[B]** |
| Errors | `inauspicious` text or border; error notice on `inauspiciousSoft` with the body in `text` |

### 1.7 Type scale

**Families**
- en: `display` roles use Fraunces 600; `sans` roles use Inter.
- hi: `display` roles use Noto Sans Devanagari 600; sans roles use Noto Sans Devanagari at the role's weight. On web, `data` and `dataLg` keep the Inter-first stack even in Hindi, so Latin digits stay tabular.

**Tracking and case:** en tracking is as listed. hi tracking is always 0, with no uppercase.

**Devanagari text is never below 14px.** Latin-only digits, such as the calendar paksha-day number, may be 12px.

| Role | Family / weight | en phone | en tablet | en desktop | hi phone | hi desktop | en tracking | Use |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `display` | display 600 | 28/34 | 34/40 | 44/52 | 28/40 | 44/60 (tablet 34/46) | −0.01em | Today date `h1` only |
| `title` | display 600 | 28/34 | 28/34 | 34/40 | 28/40 | 34/46 | −0.005em | every other page `h1` |
| `section` | display 600 | 22/28 | | | 22/32 | | 0 | `h2`, SkyPanel title, profile name, brand (at 20/24; 18/24 below 64rem) |
| `subsection` | sans 600 | 18/24 | | | 18/28 | | 0 | `h3`, card titles, glance item names, limb values |
| `eyebrow` | sans 600 | 12/16 UPPERCASE | | | 14/22 | | 0.08em | overlines, limb terms, glance group labels, sky terms, column heads |
| `bodyLg` | sans 400 | 18/28 | | | 18/30 | | 0 | ledes, hero subline, About prose |
| `body` | sans 400 | 16/24 | | | 16/26 | | 0 | default |
| `bodySm` | sans 400 | 14/20 | | | 14/22 | | 0 | hints, notes, meta, footer |
| `label` | sans 600 | 16/22 | | | 16/24 | | 0 | form labels, legends |
| `data` | sans 500, tabular | 16/24 | | | 16/26 | | 0 | times in lists, degrees, dates |
| `dataLg` | sans 600, tabular | 22/28 | | | 22/32 | | −0.005em | sky times, next-change time, Muhurat window time |
| `caption` | sans 500 | 12/16 | | | **14/20** | | 0.01em | tab labels, "Answered by …" |
| `badge` | sans 600 | 14/20 | | | 14/22 | | 0 | badges, chips |

A blank cell means the role uses its phone value at that width.

**Rules**
- Fraunces is used only for `display`, `title` and `section`. It is never used for numbers, body text, buttons or labels.
- Native uses the phone column at every width.
- Keep importing `@fontsource-variable/fraunces/wght.css`. The optical-size axis is optional (§11).

**Web classes**
- Role classes: `.t-display .t-title .t-section .t-subsection .t-eyebrow .t-body-lg .t-body .t-body-sm .t-label .t-data .t-data-lg .t-caption .t-badge .tabular`.
- Element defaults: `h1` = title, `h2` = section, `h3` = subsection, `legend` / `label` = label.
- Tablet and desktop sizes are set in `@media (min-width: 40.0625rem)` and `(min-width: 64rem)`.
- **Hindi:** set `font-family` directly, not by overriding `--ag-font-display`. The token blocks for `[data-theme]` and the media query would win on specificity. The rule, in `base.css`:

```css
html:lang(hi) :is(h1, h2, .t-display, .t-title, .t-section, .brand__name) { font-family: var(--ag-font-display-hi); letter-spacing: 0; }
html:lang(hi) .t-eyebrow, html:lang(hi) thead th { text-transform: none; letter-spacing: 0; font-size: .875rem; line-height: 1.375rem; }
```

Hindi line heights follow the hi columns. Use `:lang(hi)` overrides in the same file as each role.

**Native**
- `useType()` in `apps/mobile/src/lib/theme.ts` returns `Record<TypeRole, TextStyle>` built from `nativeTextStyle(role, language)`.
- `AppText` (see §3) is the only way screens set text styles.
- **Never set `fontWeight` together with these families.** Android picks the wrong face.
- `allowFontScaling` stays on. `maxFontSizeMultiplier` is used only on tab labels (1.3) and calendar day numbers (1.5).

**Native font loading** (`apps/mobile/src/app/_layout.tsx`):
1. Call `SplashScreen.preventAutoHideAsync()` at module level.
2. Call `useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Fraunces_600SemiBold, NotoSansDevanagari_400Regular, NotoSansDevanagari_500Medium, NotoSansDevanagari_600SemiBold, NotoSansDevanagari_700Bold })` from the three `@expo-google-fonts/*` packages.
3. Render `null` until `loaded || error`, then call `SplashScreen.hideAsync()`.
4. Confirm the API with `npx @expo/agent-cli docs:search "useFonts splash"`.

This also makes the Expo-web screenshots deterministic.

### 1.8 Radius, borders, elevation

**Radius**
- `lg` 16: cards, sky panel, dialog
- `md` 10: inputs, buttons (**native buttons move from pill to md**), segmented track
- `sm` 6: segmented option, combobox option, skip link
- `pill`: badges, chips, tab icon pill, calendar today circle, icon buttons

**Borders**
- Always 1px.
- `divider` is for decoration; `border` is for controls.
- Focus is always an outline, never a border change.

**Elevation**
- `e1`: default cards (light only).
- `e2`: dialog, combobox list, popovers.
- The header and tab bar have no shadow, only a `divider` hairline.
- Native uses the same strings through the React Native `boxShadow` style prop (New Architecture).

### 1.9 Dark mode

- Use the same token names. There are no hard-coded colours.
- There is no `e1` shadow. Depth comes from the surface steps: `background` #14121A → `surface` #1D1A24 → `surfaceRaised` #26222F, plus `divider` #38333F.
- The sky gradient is `nightDeep` #1C2152 → `night` #2B3170. It stays lighter than the page.
- The primary button is `accent` #FFB061 on `onAccent`. It is bright in dark mode, so the one-primary-per-view rule is mandatory.
- Theme handling is unchanged: web uses `data-theme`, native uses `useColors()`, which now also returns the new tokens.

### 1.10 Icons

**Web:** `lucide-react` 1.98 (already a dependency).
- Wrap the icons in `apps/web/src/components/icons.tsx` as `Icon name="…"`, with the names below.
- `strokeWidth={1.75}`, `aria-hidden="true"`, `focusable="false"`.
- Size 20 in buttons, 24 in the tab bar, 16 inline.

**Native:** `expo-symbols` `SymbolView` with `{ ios, android, web }` names, wrapped as `Icon`. It is always `aria-hidden` / `accessibilityElementsHidden`.

| Name | lucide (web) | iOS | Android / Expo web |
| --- | --- | --- | --- |
| today | `Sun` | `sun.max` | `today` |
| calendar | `CalendarDays` | `calendar` | `calendar_month` |
| muhurat | `Clock` | `clock` | `schedule` |
| kundli | `Grid3x3` | `square.grid.3x3` | `grid_view` |
| companion | `MessagesSquare` | `bubble.left.and.bubble.right` | `forum` |
| settings | `Settings` | `gearshape` | `settings` |
| about | `Info` | `info.circle` | `info` |
| sunrise / sunset | `Sunrise` / `Sunset` | `sunrise` / `sunset` | `wb_twilight` / `wb_twilight` |
| moonrise / moonset | `MoonStar` / `Moon` | `moonrise` / `moonset` | `nightlight` / `bedtime` |
| chevron down / left / right | `ChevronDown` / `ChevronLeft` / `ChevronRight` | `chevron.down` / `.left` / `.right` | `expand_more` / `chevron_left` / `chevron_right` |
| place | `MapPin` | `mappin` | `location_on` |
| privacy | `Lock` | `lock` | `lock` |
| edit / add / delete | `Pencil` / `Plus` / **`Trash`** (`Trash2` does not exist in 1.98) | `pencil` / `plus` / `trash` | `edit` / `add` / `delete` |
| report | `Flag` | `flag` | `flag` |

**Brand mark** (`SunMark`)
- An inline SVG in `accent`: a filled disc of r = 3 and a ring of r = 6.5 with a 1.5 stroke, in a 16-unit viewBox, rendered at 24px.
- `aria-hidden`. It replaces the "☉" glyph.
- Native uses react-native-svg with the same geometry.

**Quality glyphs** (inside badges only)
- favourable: `Check`
- neutral: `Dot`
- usually avoided: `Minus`. This replaces "!", which reads as an alarm.
- Native uses the text glyphs `✓`, `•`, `−` (U+2212).
- The wording is unchanged.

### 1.11 Motion

- Chevron rotation: `normal`. Segmented selection: `fast`. Both use `--ag-ease`.
- Nothing else animates in core. The skeleton is static; a shimmer is optional (§11).
- The companion "replying" indicator is the static text "…".
- The existing global `prefers-reduced-motion` rule stays. Native reads `useReducedMotion()` from Reanimated.

---

## 2. Navigation

### 2.1 Information architecture (all platforms)

| Destination | Web ≥ 64rem | Web < 64rem | Native |
| --- | --- | --- | --- |
| Today, Calendar, Muhurat, Kundli, **Companion** | header primary nav | bottom tab bar (5 items) | bottom tabs (5). Companion is **new as a tab** |
| Settings | header utility item (icon + label) | gear icon link in the header (right) | gear `SettingsButton` in the header of every tab; pushes `/settings` |
| About | header utility item (icon + label) | Settings → "How Astro Guru calculates" row; footer link; link in every `MethodPanel` | Settings row, `MethodPanel` link; `/about` stack screen |

URLs are unchanged: `/`, `/calendar`, `/muhurat`, `/kundli`, `/companion`, `/settings`, `/about`, plus the existing query parameters and anchors.

### 2.2 Web markup (`AppShell.tsx`), one nav element for every width

```
a.skip-link
header.site-header > div.site-header__inner
  a.brand[href=/]            > SunMark.brand__mark + span.brand__name {t('app.name')}
  a.header-settings[href=/settings][aria-label={t('nav.settings')}] > Icon settings   (aria-current="page" on /settings)
  nav.app-nav[aria-label={t('ui.mainNav')}] > ul.app-nav__list
    li.app-nav__item > a.app-nav__link > span.app-nav__icon > Icon ; span.app-nav__label      × 5 (today…companion)
    li.app-nav__item.app-nav__item--utility > a.app-nav__link (Settings, About)                  × 2
main#main.main[tabindex=-1]
footer.site-footer
```

- `aria-current="page"`: exact match for `/`, prefix match for the others (existing logic).
- Do not wrap the gear in a `nav`. `settings.spec` relies on `getByRole('navigation').first()` being the main nav.

### 2.3 Web ≥ 64rem (full header)

**Header**
- `position: sticky; top: 0; z-index: 20; min-height: 64px`.
- Background `background`; `border-bottom: 1px solid divider`.
- Inner: flex, centred, `gap: 40px`, container width and gutter.
- Becomes `position: static` under `(max-height: 30rem)`.
- Set `html { scroll-padding-top: 80px }`.

**Other elements**
- `.header-settings`: `display: none`.
- Brand: `SunMark` 24 + name in the `section` role at 20/24, colour `text`.
- `nav.app-nav { flex: 1 }`; list is a flex row with `gap: 4px`.
- The first utility item gets `margin-inline-start: auto`. Use the selector `.app-nav__item:not(.app-nav__item--utility) + .app-nav__item--utility`.

**Link**
- `position: relative; min-height: 44px; padding: 0 12px; border-radius: 10px`.
- Inter 16/500, colour `textMuted`, no underline.
- Primary items hide `.app-nav__icon`. Utility items show the icon (20) and the label with an 8px gap.

**States**
- Hover: colour `text`, background `surfaceSunken`.
- `[aria-current=page]`: colour `text`, weight 600, plus `::after { content: ''; position: absolute; inset-inline: 12px; bottom: -10px; height: 2px; border-radius: 2px; background: accent }`. The bar sits on the header's bottom edge.

### 2.4 Web < 64rem (compact header + bottom tab bar)

**Header**
- `position: static; min-height: 56px`.
- Inner: `justify-content: space-between; gap: 16px`. Brand name at 18/24.
- `.header-settings`: a 44×44 icon link with radius pill. Hover `surfaceSunken`. `[aria-current]` adds a `surfaceSunken` background with the icon in `text`.
- `.app-nav__item--utility`: `display: none`.

**Tab bar**, under `@media (max-width: 63.9375rem) and (min-height: 30.0625rem)`:

```css
.app-nav { position: fixed; inset-inline: 0; bottom: 0; z-index: 30; background: var(--ag-color-surface);
  border-top: 1px solid var(--ag-color-divider); padding-bottom: env(safe-area-inset-bottom); }
.app-nav__list { display: grid; grid-template-columns: repeat(5, minmax(max-content, 1fr)); overflow-x: auto; }
.app-nav__link { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px;
  min-height: var(--ag-tabbar); padding: 6px 2px; color: var(--ag-color-text-muted);
  font: 500 .75rem/1rem var(--ag-font-sans); text-decoration: none; text-align: center; }
.app-nav__icon { display: grid; place-items: center; width: 56px; height: 32px; border-radius: 999px; }
.app-nav__link[aria-current="page"] { color: var(--ag-color-text); font-weight: 600; }
.app-nav__link[aria-current="page"] .app-nav__icon { background: var(--ag-color-accent); color: var(--ag-color-on-accent); }
.app-nav__link:hover:not([aria-current]) .app-nav__icon { background: var(--ag-color-surface-sunken); }
.app-nav__link:focus-visible { outline-offset: -3px; }                 /* never clipped by the screen edge [B] */
html:lang(hi) .app-nav__link { font-size: .875rem; line-height: 1.25rem; }
body { padding-bottom: calc(var(--ag-tabbar) + env(safe-area-inset-bottom)); }
html { scroll-padding-bottom: calc(var(--ag-tabbar) + 16px + env(safe-area-inset-bottom)); }   /* WCAG 2.4.11 */
```

- Why `minmax(max-content, 1fr)`: "Companion" at 12/600 measures 66.6px, and a 320px screen gives 64px per column. The widest label gets its width; the others share the rest. Labels never truncate or wrap. `overflow-x: auto` only matters under extreme text zoom.
- Add `viewportFit: 'cover'` to the `viewport` export in `apps/web/src/app/layout.tsx`, so `env()` works on iOS.

**Short viewports** (`max-width: 63.9375rem` and `max-height: 30rem`: landscape phones, 200-400% zoom):
- Nothing is fixed.
- `.site-header__inner { flex-wrap: wrap }` and `.app-nav { order: 3; flex: 0 0 calc(100% + 2 × gutter); margin-inline: −gutter; min-width: 0; border-top: 1px solid divider }`.
  - The nav row runs edge to edge, outside the header gutter. The five tabs need 310px in English; inside a 16px gutter only 288px of a 320px viewport (400% zoom) is left.
  - `min-width: 0` lets the list scroll inside the nav, never the page, if it still overflows.
- The same 5-column grid, with link `min-height: 56px`.

### 2.5 Native (iOS / Android / Expo web)

**Files**
- Move `app/(tabs)/settings.tsx` → `app/settings.tsx`.
- Move `app/(tabs)/about.tsx` → `app/about.tsx`.
- Routes stay `/settings` and `/about`.
- `app/(tabs)/` now holds `index`, `calendar`, `muhurat`, `kundli`, `companion`.
- Remove every `href: null`.

**Tabs** (`app/(tabs)/_layout.tsx`)
- Import **`Tabs` from `'expo-router/js-tabs'`** **[B]**. The `expo-router` export is `@deprecated` in 58.1.2.
- `backBehavior="history"`. Android back from Companion (opened from Kundli) returns to Kundli. This fixes MOBILE-02.

**`screenOptions`**
- `sceneStyle: { backgroundColor: c.background }`
- Header:
  - `headerTitle: () => <BrandTitle />`, `headerTitleAlign: 'left'`, `headerRight: () => <SettingsButton />`
  - `headerStyle: { backgroundColor: c.background, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.divider }`, `headerShadowVisible: false`
- Tab bar:
  - `tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.divider, borderTopWidth: StyleSheet.hairlineWidth, height: 68 + insets.bottom, paddingTop: 6, paddingBottom: 6 + insets.bottom }`
  - `tabBarIconStyle: { width: 56, height: 32 }`
  - `tabBarIcon: ({ focused }) => <TabIcon name={…} focused={focused} />`
    - a 56×32 View, radius pill
    - focused: background `accent`, `SymbolView` 24 tinted `onAccent`
    - unfocused: transparent, tinted `textMuted`
  - `tabBarLabel: ({ focused, children }) => <AppText variant="caption" weight={focused ? 600 : 500} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} maxFontSizeMultiplier={1.3} style={{ color: focused ? c.text : c.textMuted }}>{children}</AppText>`
    - The explicit role line height (12/16 en, 14/20 hi) fixes the clipped descenders ("Todav"), MOBILE-11.
- Titles: `nav.today`, `nav.calendar`, `nav.muhurat`, `nav.kundli`, `nav.companion`. Icons are from §1.10.

**Header components**
- **`BrandTitle`:** `SunMark` 20 + `app.name` in `section` style at 18/24, colour `text`. Plain text, not a heading.
- **`SettingsButton`:** a `Pressable` 44×44, radius pill.
  - `accessibilityRole="link"` (it navigates; the Expo tests find it as a link), `accessibilityLabel={t('nav.settings')}`.
  - Icon `settings` in `text`.
  - `onPress={() => router.push('/settings')}`.

**Root `Stack`** (`app/_layout.tsx`)
- Registers `(tabs)` (`headerShown: false`), `settings` (`title: t('nav.settings')`) and `about` (`title: t('nav.about')`).
- `screenOptions`: `headerStyle.backgroundColor: c.background`, `headerTintColor: c.text`, `headerTitleStyle: { fontFamily: nativeTextStyle('subsection', lang).fontFamily, fontSize: 18 }`, `headerShadowVisible: false`, `contentStyle: { backgroundColor: c.background }`.
- Settings has no in-content `h1`; the header title is its heading, as today.
- About keeps its in-content heading `ui.aboutTitle`. The header stays "About", so there are never two headings with the same name.

**Companion (MOBILE-03):** add `params.profile ?? ''` to the `key` of the conversation component in `app/(tabs)/companion.tsx`. Opening it for a new profile then remounts it.

**Page titles:** tab screens show `PageHeader` (`h1`) in their content. The old "Today" header plus date `h1` duplication is gone.

### 2.6 Navigation accessibility

**Landmarks (web)**
- `header` (banner), `nav[aria-label=Main]`, `main#main[tabindex=-1]`, `footer` (contentinfo).
- The existing `nav[aria-label=ui.dateNavigation]` and `nav[aria-label=ui.monthNavigation]` stay.

**Focus order (web)**
- skip link → brand → (below 64rem: gear) → nav items → main → footer.
- Below 64rem the tab bar is drawn at the bottom but comes early in the DOM. This is intentional: it matches desktop order, and the skip link bypasses it.
- Never use a positive `tabindex`.

**Targets:** every nav target is at least 44×44. Web tab items are ≥ 62×68; native items are ≥ 64×68 (dp).

**Active state is never colour alone:** pill or underline shape, weight 600, and `aria-current` (native: `selected`).

---

## 3. Components

**Where they live**
- Web:
  - `apps/web/src/components/ui.tsx`
  - `icons.tsx`
  - `today/` (`DateNav.tsx`, `GlanceCard.tsx`, `SkyPanel.tsx`, `LimbGrid.tsx`)
- Native:
  - `apps/mobile/src/components/ui.tsx`
  - `fields.tsx`
  - `nav.tsx` (`BrandTitle`, `SettingsButton`, `TabIcon`)
  - `today/` (same file names as web)

Names and props are identical on both platforms.

| Component | Web classes | Props | States |
| --- | --- | --- | --- |
| `AppText` (native) | `.t-*` (web) | `variant: TypeRole; tone?: 'default'\|'muted'\|'onNight'\|'onNightMuted'\|'link'\|'error'\|'onAccentSoft'; weight?: 400\|500\|600\|700` | — |
| `PageHeader` | `.page-header`, `__eyebrow`, `__title`, `__lede`, `__actions` | `title; variant?: 'title'\|'display'; eyebrow?; lede?; actions?` | — |
| `Section` | `.section`, `__head`, `__title`, `__desc`, `__body` | `id; title; description?; actions?; children` | — |
| `Card` | `.card`, `--quiet`, `--flush`, `--raised` | `variant?: 'default'\|'quiet'\|'raised'; padding?: 'md'\|'flush'` | — |
| `Button` | `.button` (secondary), `--primary`, `--tertiary`, `--danger` | `variant; icon?; label; busy?` | hover, pressed, focus-visible, disabled, busy |
| `IconButton` | `.icon-button` | `icon; label` (required, becomes the accessible name) | hover, pressed, focus, current |
| `QualityBadge` / `NowBadge` / `ScoreBadge` / `Badge` | `.badge .badge--{auspicious\|neutral\|inauspicious\|now\|plain}` | `quality` / — / `score` / `children` | — |
| `TimeRange` | `.time-range`, `.time-range__marker` | `start; end; referenceDate; timeZone` | — |
| `ResponsiveTable` (CSS pattern) | `.rtable-wrap > table.rtable` + `--list` / `--cards` / `--hora` | cells carry `data-col`, optional `data-label` | `.is-now` |
| `SegmentedControl` | `fieldset.segmented`, `__track`, `__option`, `__input` | `legend; hideLegend?; name; value; options: {value,label}[]; onChange` | selected, focus, disabled |
| `DayNightTabs` (native `SegmentedTabs`) | `.segmented.segmented--tabs` | `label; initial: 'day'\|'night'; day; night; captions: {day; night}` | selected, focus |
| `ChipCheckbox` / `ChipGroup` (native: existing `ToggleChip` / `ChipGroup`) | `.chip`, `.chip__input`, `.chip__check`, `fieldset.chip-group` | `label; checked; onChange` | checked, focus, disabled |
| `ChoiceList` (native: existing `Choice`) | `fieldset.choice-list` | `label; hint?; value; options: {value,label,description?}[]; onChange` | selected, focus |
| `SectionDisclosure` (native: existing `Disclosure`) | `details.disclosure`, `__summary`, `__title`, `__sub`, `__chevron`, `__body` | `title; summary?; badge?; defaultOpen?` | open, focus |
| `MethodPanel` | `details.method-panel` (+ the same `__*` parts) | `summary: string; lines: ReactNode[]; coords: string` | open |
| `Notice` | `.notice .notice--info\|--attention\|--error` | `tone; title?; action?` | — |
| `EmptyState` | `.empty-state` | `icon; title; body; action?` | — |
| `Skeleton` | `.skeleton`, `--text`, `--block`, `--night` | `shape; lines?; height?` | static |
| `ListRow` | `.list-row`, `__icon`, `__title`, `__desc`, `__trailing` | `href\|onPress; icon?; title; description?; trailing?` | hover, pressed, focus |
| `DateNav` | `nav.date-nav` | `date; today; onGo` | — |
| `GlanceCard` | `section.glance`, `__group`, `__label`, `__item`, `__meta` | `p; nowMs; prev?` | today / other date / polar |
| `SkyPanel` | `section.sky`, `__times`, `__time`, `__signs` | `p` | — |
| `LimbGrid` | `dl.limbs`, `.limb`, `__term`, `__value`, `__until`, `__more` | `p` | — |
| `MoonGlyph` | `svg.moon-glyph` | `kind: 'purnima'\|'amavasya'\|'ekadashi'; size = 10` | — |
| `BrandTitle`, `SettingsButton`, `TabIcon` (native) | `.brand`, `.header-settings`, `.app-nav__icon` | — | focused |

### 3.1 `PageHeader`

- Web: a `header.page-header` inside `main` (not a landmark).
- Contents:
  - eyebrow: `p.page-header__eyebrow.t-body-sm`, `textMuted`, with a 16px icon
  - `h1` (`t-title`, or `t-display` for `variant="display"`)
  - lede: `t-body-lg`, `textMuted`, `max-width: 44rem`
- Layout: at ≥ 64rem, `actions` sit right-aligned (`display: grid; grid-template-columns: 1fr auto; align-items: end; column-gap: 32px`). Below that they go under the title with a 16px gap.
- Native: `AppText variant="title"` with `role="heading"` and `aria-level={1}`.

### 3.2 `Section` and `Card`

**`Section`**
- `<section class="section" id aria-labelledby>`.
- The `h2.t-section` sits **on the page background, outside the card**. The content goes in a `Card` below it.
- Optional description: `t-body-sm`, `textMuted`, max 60ch. `actions` sit right of the title.
- `.section + .section { margin-top: section gap (§1.2) }`.

**`Card`**
- default: `surface`, 1px `divider`, radius 16, `--ag-shadow-1`, padding 20 / 24
- quiet: `surfaceSunken`, no border or shadow
- flush: padding 0, `overflow: hidden`; child rows carry their own padding
- raised: `surfaceRaised` + `--ag-shadow-2`
- The 3:1 `border` token is no longer used on cards.

**Native:** `Section` (title `AppText variant="section" role="heading" aria-level={2}`) and `Card` (`variant`, `padding`) with the same values. `boxShadow` is e1 in light only.

### 3.3 `Button`, `IconButton`

**All buttons**
- `min-height: 44px; border-radius: 10px; padding: 0 16px; gap: 8px`; Inter 16/500.
- Text wraps (`white-space: normal; text-align: center`) for long Hindi labels.

**Variants**
- secondary (default): `surface` + 1px `border` + `text`. Hover `surfaceSunken`; pressed `divider` background.
- primary: `accent` / `onAccent`, weight 600. Hover `filter: brightness(1.06)`; pressed `brightness(.94)`.
- tertiary: transparent, no border, `link` colour, underline on hover, `padding: 0 8px`.
- danger: transparent, 1px `inauspicious` border, `inauspicious` text.

**States**
- **Disabled** (all variants) **[B]:**
  - background `surface`, 1px `border`, text `textMuted`, `cursor: not-allowed`
  - **no opacity**
  - plus `disabled` / `aria-disabled`
- **Busy** (Find times, Ask): disabled. The label stays, and a `progress` element or status text sits next to it. Never a spinner alone.

**`IconButton`:** 44×44, radius pill, transparent, icon 20. Hover `surfaceSunken`. `label` becomes `aria-label` (native: `accessibilityLabel`).

### 3.4 Badges

**Base `.badge`:** `display: inline-flex; align-items: center; gap: 4px; padding: 2px 10px; border-radius: pill; white-space: nowrap`; `badge` role; glyph 14px.

**Variants**
- Quality:
  - `--auspicious`: `auspiciousSoft` / `auspicious` + `Check`
  - `--neutral`: `neutralSoft` / `neutral` + `Dot`
  - `--inauspicious`: `inauspiciousSoft` / `inauspicious` + `Minus`
  - Text from `quality.*`, unchanged.
- `--now`: `accent` / `onAccent`, weight 700, with a 6px `onAccent` dot before the text (decorative). Text is `ui.now`, or `kundli.current` in the dasha.
- `--plain`: `surfaceSunken` / `text`. Used for "Retrograde", which is neither good nor bad.
- `ScoreBadge`: keep the current logic (score > 0 → auspicious pair, else neutral pair). Text `muhurat.score`.

### 3.5 `TimeRange` (no line break inside a time)

**i18n helper** (`packages/i18n`): add

```ts
formatRangePartsOnDay(startIso, endIso, referenceDate, opts): {
  start: string; end: string; startMarker: string; endMarker: string; sharedMarker: string }
```

- The markers follow today's logic. When both ends fall on the same other day, there is only `sharedMarker`. Otherwise `startMarker` and `endMarker` are set individually.
- Reimplement `formatRangeOnDay` as the join of these parts.
- **Unit test:** the joined string equals the current output character for character, for the existing fixtures and for Nishita ("11:40 pm – 12:33 am (next day)").

**Web render**
- Split the `common.range` template on `{{start}}` and `{{end}}` so Hindi word order is kept.
- `<span class="time-range"><time datetime>6:45 am</time> – <time datetime>8:05 am</time><span class="time-range__marker"> (next day)</span></span>`
- The marker goes after the `time` it belongs to, or after the whole range when it is shared.
- CSS: `.time-range time, .time-range__marker { white-space: nowrap } .time-range { font-variant-numeric: tabular-nums }`.
- Breaks can fall only after the en dash or before the marker. Text content is unchanged.

**Native render**
- One `Text`. Spaces inside each time and inside the marker become U+00A0, and the marker is joined to its time with U+00A0. The spaces around the en dash stay normal.
- Apply this to clock times only, never to date ranges.

**Hooks:** `useRangeParts(timeZone, referenceDate)` next to `useRangeFormatter` in both apps' `lib/i18n.ts`.

### 3.6 `ResponsiveTable` (`.rtable`)

**Markup**
- Keep `<table>` and add explicit roles: `role="table|rowgroup|row|columnheader|rowheader|cell"`. Some browsers drop table semantics when `display` changes.
- If lint flags the redundant roles, disable the rule locally with that reason in a comment.
- Cells carry `data-col`. Cells that need an in-cell label also carry `data-label={columnHeaderText}`.
- The wrapper is `.rtable-wrap { container-type: inline-size }`.

**Table mode** (wide container)
- Cells: `padding: 12px 16px; border-bottom: 1px solid divider; vertical-align: top; overflow-wrap: break-word`.
- `thead th`: `eyebrow` role, `textMuted`. `tbody th`: weight 600. The last row has no border.
- Periods / choghadiya column widths: name 30%, time 40%, badge 30%.

**Now row (every width)**
- `tr.is-now > * { background: accentSoft; color: onAccentSoft }`. This includes the `th`, which fixes MOBILE-06.
- `tr.is-now > :first-child { box-shadow: inset 3px 0 0 accent }`.
- A `NowBadge` in every now row:
  - periods and choghadiya: in the badge cell
  - hora: after the graha name in the `th`

**`rtable--list`** (`@container (max-width: 28rem)`): periods, choghadiya, antardashas.

```css
.rtable--list thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.rtable--list, .rtable--list tbody { display: block; }
.rtable--list tr { display: grid; grid-template-columns: minmax(0,1fr) auto; grid-template-areas: "name badge" "time badge";
  column-gap: 12px; row-gap: 2px; padding: 12px 20px; border-bottom: 1px solid var(--ag-color-divider); }
.rtable--list tr > * { display: block; padding: 0; border: 0; background: transparent; }
.rtable--list [data-col=name] { grid-area: name; }
.rtable--list [data-col=time] { grid-area: time; }            /* .t-data */
.rtable--list [data-col=badge] { grid-area: badge; display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
.rtable--list tr.is-now { background: var(--ag-color-accent-soft); box-shadow: inset 3px 0 0 var(--ag-color-accent); }
```

- A period note (`periodNote.*`) stays inside the name cell as a `t-body-sm` line.
- Antardasha areas: `"name name" "from until"`. The From and Until cells show `data-label` via `::before`.

**`rtable--hora`** (same threshold): areas `"num name" "num time"`. The `num` column is `2rem`, in the `data` role, `textMuted`.

**`rtable--cards`:** Kundli positions at `max-width: 40rem`, houses at `max-width: 30rem`. Areas are in §4.4.

```css
.rtable--cards td[data-label]::before {
  content: attr(data-label); content: attr(data-label) / "";    /* not read twice: the column header already is */
  display: block; font: 600 .75rem/1rem var(--ag-font-sans); letter-spacing: .06em; text-transform: uppercase;
  color: var(--ag-color-text-muted); margin-bottom: 2px; }
html:lang(hi) .rtable--cards td[data-label]::before { text-transform: none; letter-spacing: 0; font-size: .875rem; line-height: 1.375rem; }
```

Generated content is not in `textContent`, so the existing `toHaveText` cell assertions keep passing.

**Native:** `PeriodRow` keeps its `accessible` label (name, note, time, Now). It is restyled as:
- line 1: name (`body` 600) + badges right (quality, then `NowBadge` below)
- line 2: `TimeRange` (`data`)
- now row: `accentSoft` background + 3px `accent` left bar

### 3.7 `SegmentedControl` and `DayNightTabs`

**`SegmentedControl`** (radio semantics)
- Markup: `fieldset.segmented` > `legend.t-label` (or `.visually-hidden` with `hideLegend`) > `.segmented__track`.
- Track: `display: flex; flex-wrap: wrap; padding: 4px; gap: 4px; background: surfaceSunken; border-radius: 10px`.
- Option: `label.segmented__option { position: relative; flex: 1 1 0; min-width: min(7rem, 100%); min-height: 40px; border-radius: 6px; display: grid; place-items: center; padding: 8px 12px; text-align: center; color: text }`.
- **Input:** `input[type=radio].segmented__input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer }`.
  - The input covers its label. Clicks, touch and Playwright `.check()` land on the input itself.
  - Do not use the 1px clip technique here.
- **Selected** (`:has(input:checked)`): `accentSoft` background, `box-shadow: inset 0 0 0 1px accent`, `onAccentSoft` text, weight 600.
- **Focus:** `:has(input:focus-visible)` draws the focus outline.
- **Under `@container (max-width: 22rem)`:** `flex-direction: column` (long Hindi labels at 320).

**`DayNightTabs`** (ARIA tabs, same look)
- `div[role=tablist][aria-label]` with two `button[role=tab]`: `aria-selected`, `aria-controls`, roving `tabindex`, Left/Right/Home/End keys.
- Panels: `div[role=tabpanel][aria-labelledby]`; the hidden panel gets `hidden`.
- Caption under the tabs (`t-body-sm`, `textMuted`): Day = `TimeRange(sunrise, sunset)`; Night = `TimeRange(sunset, nextSunrise)`.
- **Initial tab:** the part containing `nowMs` when the date is today. Otherwise `day`. Before sunrise, `night`.

**Native**
- `SegmentedControl`: `role="radiogroup"`, items `role="radio"` + `aria-checked`, accessible name = label text. The Expo tests use `getByRole('radio', { name: 'हिन्दी' })` and `'गहरी'`.
- `SegmentedTabs`: `role="tablist"`, items `role="tab"` + `accessibilityState={{ selected }}`.
- Same metrics as web.

### 3.8 `ChipCheckbox`, `ChoiceList`, forms

**`ChipCheckbox`**
- `label.chip` containing `input[type=checkbox].chip__input` (the same cover technique as the segmented input), `Icon check.chip__check` (shown only when checked) and the text.
- `position: relative; min-height: 44px; padding: 0 14px; border-radius: pill`; `badge` role at weight 400.
- Unchecked: `surface` + 1px `border` + `text`.
- Checked: the selected state from §1.6.
- Focus: `:has(:focus-visible)`.
- `fieldset.chip-group`: `legend.t-label`, chips in `flex-wrap` with gap 8.

**`ChoiceList`:** visible native radios with `accent-color: accent`, 20px, rows `min-height: 48px`, optional description (`t-body-sm`, `textMuted`).

**Global control rules**
- `input[type=checkbox], input[type=radio] { accent-color: var(--ag-color-accent); width: 20px; height: 20px }`.
- Inputs, selects and textareas: `min-height: 48px; padding: 0 14px` (textarea `12px 14px`), radius 10, `surface`, 1px `border`, 16px text.
- `select`: `appearance: none`, an SVG chevron in `textMuted` as `background-image`, `padding-inline-end: 40px`.
- Invalid: 2px `inauspicious` border, `aria-invalid`, and `.field__error` (`t-body-sm`, `inauspicious`, `Minus` icon) linked by `aria-describedby`.
- `fieldset.group` has **no box border**: a `legend.t-label` only, with 24px between groups.

### 3.9 `SectionDisclosure` and `MethodPanel`

**`SectionDisclosure`**
- `details.disclosure > summary.disclosure__summary`:
  - `display: grid; grid-template-columns: 1fr auto; align-items: center; min-height: 56px; padding: 16px 20px; cursor: pointer; list-style: none`
  - hide `::-webkit-details-marker`
- Summary contents:
  - `__title`: `subsection`, colour `text`, **no longer link-blue**
  - optional `__sub`: `t-body-sm`, `textMuted`, on its own line
  - `__chevron`: 20px `textMuted`, rotated 180° when open
- `__body`: `padding: 0 20px 20px`.
- When it stands alone, put it in a `Card padding="flush"`. A closed disclosure is then one 56-72px row, not an empty-looking card.

**`MethodPanel`**
- `details.method-panel`: same anatomy, in a `Card padding="flush"`.
- **Use `method-panel`, not `disclosure`.** `a11y.spec` clicks the only `details.disclosure > summary` on the Muhurat page.
- Title: `common.showMethod`.
- Visible `__sub`: `t('method.summary', { system: 'Lahiri', zone })` → "Lahiri ayanamsa · Asia/Kolkata".
  - Do **not** repeat the `method.ayanamsa` line. `today.spec` matches `/Ayanamsa: Lahiri/` strictly.
- Body:
  - the existing list, unchanged
  - the existing coordinates line
  - a `ListRow` link "How Astro Guru calculates" (`ui.aboutTitle`) → `/about`
- Closed by default everywhere. The About page keeps its own always-visible method text.
- Native: the existing `Disclosure` with title, `__sub` and chevron. The body is not rendered while closed.

### 3.10 `Notice`, `EmptyState`, `Skeleton`, `ListRow`

**`Notice`**
- `display: grid; grid-template-columns: auto 1fr; gap: 12px; padding: 12px 16px; border-radius: 10px`; icon 20.
- Tones:
  - info: `surfaceSunken` / `text`, `Info` icon in `textMuted`, `role="note"`
  - attention: `accentSoft` / `onAccentSoft` + 3px `accent` inline-start bar. Used for polar days, skipped days and blocked notifications.
  - error: `inauspiciousSoft`, title in `inauspicious`, body in `text`, `role="alert"`, optional `common.retry` action

**`EmptyState`**
- A quiet card, centred, `padding: 40px 24px`.
- Icon 28 in a 56px `surface` circle.
- Title `subsection`; body `body` in `textMuted`, max 40ch; optional action; gap 12.

**`Skeleton`**
- Static `surfaceSunken` blocks, radius 6. The `--night` variant uses `nightDeep`.
- The container has `aria-busy="true"` plus a visually hidden `role=status` with `common.loading`.

**`ListRow`**
- `display: grid; grid-template-columns: auto 1fr auto; gap: 12px; align-items: center; min-height: 56px; padding: 12px 20px`.
- Icon 20 `textMuted`; title `body` 600; description `t-body-sm` `textMuted`; trailing `ChevronRight` `textMuted`.
- Rows are separated by `divider`. Hover `surfaceSunken`.
- Web `<a>`; native `accessibilityRole="link"`.

---

## 4. Screens

### 4.1 Today

#### Data: new pure helper `packages/domain/src/glance.ts` (exported from the index)

```ts
import type { Panchang, Quality, TimedPeriod } from '@astro-guru/astrology-engine';
export interface GlanceItem { kind: 'period' | 'choghadiya' | 'hora'; key: string; /* PeriodKey | ChoghadiyaKey | Graha (hora lord) */
  quality?: Quality; start: string; end: string; note?: string }
export type GlanceEvent =
  | { kind: 'period' | 'choghadiya' | 'tithi' | 'nakshatra'; edge: 'begins' | 'ends'; key: string; quality?: Quality; paksha?: 'shukla' | 'krishna' }
  | { kind: 'sunrise' | 'sunset' };
export interface Glance { now: GlanceItem[]; next: { at: string; events: GlanceEvent[] } | null; keyTimes: TimedPeriod[] }
export function glance(p: Panchang, nowMs: number | null, prev?: Panchang | null): Glance;
```

**Rules** (select and sort engine output only; no calculation)

- **`keyTimes`:** `p.periods` with key `rahu-kaal` or `abhijit-muhurta`, in engine order. Always filled.
- **`nowMs === null`:** `now = []` and `next = null`.
- **Before sunrise** **[B]:** if `prev` is given and `nowMs < p.sun.sunrise`:
  - choghadiya and hora come from `prev` (its night parts run until this sunrise)
  - periods come from `prev` and `p` together (`prev` first; deduplicate by key + start)
  - the caller passes `prev = computePanchang(addDays(date, -1))` **only** when the date is today and `nowMs < sunrise`
- **`now`:**
  1. periods with `start ≤ now < end`, in engine order
  2. then the choghadiya containing now
  3. then the hora containing now
- **`next.at`:** the earliest instant strictly after now and ≤ `p.sun.nextSunrise`. Candidates:
  - period starts (`begins`) and ends (`ends`)
  - choghadiya starts (`begins`, with quality)
  - tithi and nakshatra span ends, reported as the following span `begins`, with `paksha` for tithi
  - `p.sun.sunrise` (pre-sunrise case), `p.sun.sunset`, `p.sun.nextSunrise`
  - Hora changes are **not** candidates.
- **`next.events`:** all candidates within 60 s of `next.at`.
  - Order: `ends` before `begins`; then period, choghadiya, tithi, nakshatra, sun.
- **No sunrise** (`p.warnings`): `now` and `next` as above but from limbs only. `keyTimes` is empty.
- **Unit tests** (Varanasi, 2026-01-15):
  - 07:00 IST: `now` = [Yamaganda, Shubh, current hora]; `next` = 8:05 am [Yamaganda ends, Rog begins]
  - 12:30 IST
  - 23:00 IST
  - 02:00 IST on 2026-01-16 with `prev`: the night choghadiya and hora come from the 15th
  - a polar case

Also add `pakshaDayNumber(tithiNumber: number): number` (`n > 15 ? n − 15 : n`) in `packages/domain/src/calendar.ts`. It replaces `pakshaDay()` in the mobile calendar.

#### `PageHeader` (Today, `variant="display"`)

- **Eyebrow:** `MapPin` 16 + place (`"Varanasi, Uttar Pradesh"`, exactly once on the page) + " · " + a "Change place" link.
  - Web: `/settings#place`. Native: `router.push('/settings')`.
- **`h1`:** the formatted date (unchanged string).
- **Subline** (`t-body-lg`, `textMuted`):
  - paksha + tithi of `p.tithi[0]` (udaya tithi)
  - " · " (`term.adhika` if adhika +) the month name + " (" + `term.purnimanta|amanta` + ")"
  - " · " `term.vikramSamvat` + number
- **`actions` = `DateNav`:**
  - ≥ 64rem: secondary buttons "‹ Previous", "Next ›", the date input, and "Today" (only when the date is not today).
  - < 64rem: on its own row under the header: `[IconButton ‹ "Previous"] [date input, flex 1] [IconButton › "Next"]`. "Today" wraps onto the row when shown. The labels are visually hidden, so the accessible names stay "Previous" / "Next".
  - Native: the same row without the date input. The date text sits between the icon buttons; no picker (MOBILE-12).

#### `GlanceCard`

**Structure:** `section.glance.card` with `aria-labelledby="glance-title"` and a visually hidden `h2#glance-title` `glance.title` ("At a glance"). Native: `View role="region" aria-label={t('glance.title')}`.

1. **Now** (today only, when `now` is non-empty): `h3.t-eyebrow` `ui.now`, then a `ul[aria-live=polite]`.
   - Each period or choghadiya item:
     - name (`subsection`; choghadiya uses `glance.choghadiyaName`)
     - `QualityBadge`
     - `common.until` + time (`data`)
     - the period note (`t-body-sm`) when present
   - The hora item is smaller (`body`): `glance.horaName` + until.
   - The list contains no relative times, so it only announces at real boundaries.
2. **Next** (today only, when present): `h3.t-eyebrow` `glance.next`.
   - The time (`dataLg`), then ` · ` and `glance.in` + `formatDuration` (minimum 1 min, `textMuted`).
   - Up to 3 event lines (`body`): `glance.ends` / `glance.begins` + the name. `begins` events for periods and choghadiya get a `QualityBadge`. Sun events use `term.sunrise` / `term.sunset`.
3. **Key times** (always): `h3.t-eyebrow` `glance.keyTimes`.
   - Rows for Rahu Kaal and Abhijit Muhurta: name (`body` 600), `TimeRange` (`data`), `QualityBadge`, plus the Wednesday note when present.
   - On other dates this is the only group.

- Groups are separated by a `divider` with 16px spacing.
- Polar day or night: an attention `Notice` at the top of the card, with one `panchangWarning.*` note per engine warning (these replaced `ui.noSunriseWarning` in the calculation fix CALC-2).
- **Never repeat the sunrise or sunset time here.** The `today.spec` definition and the Expo `getByText(/^6:45 am$/)` checks must each still find exactly one element.

#### `SkyPanel`

- `section.sky` with `aria-labelledby="sec-sun"`.
  - Background `linear-gradient(180deg, var(--ag-color-night-deep), var(--ag-color-night))`.
  - Radius 16, padding 24, colour `onNight`.
  - Sets `--ag-focus-ring: var(--ag-color-focus-on-night)`.
  - Links are `onNight` + underline.
- `h2#sec-sun.t-section` `ui.sunAndMoon`.
- **`dl.sky__times`:** a 2×2 grid, gap 16 / 24.
  - `dt`: `eyebrow` in `onNightMuted` + a 16px icon.
  - `dd`: `dataLg` in `onNight`, containing **only the time**. A missing moon event shows `ui.noMoonEvent` in `bodySm`.
  - Order: Sunrise, Sunset, Moonrise, Moonset.
- A hairline (`onNight` at 18% opacity), then `dl.sky__signs`:
  - Moon sign (existing `SpanList`), Sun sign.
  - `dt` is 8rem wide at ≥ 30rem container; stacked below that.
- **Native:** `View` radius 16, `overflow: 'hidden'`.
  - An absolute-fill react-native-svg `Svg` with a vertical `LinearGradient` `nightDeep` → `night`.
  - Build the gradient id with `useId()`.
  - The content sits on top.
- The arc and star field are optional (§11).

#### `LimbGrid`

- `dl.limbs` inside `Card padding="flush"`: `display: grid; gap: 1px; background: divider`.
- Each `div.limb` has `background: surface; padding: 16px 20px`.
- Row 1, full width: Weekday (`term.vara` → "Thursday (Guruvar)").
- Then 2×2 (1 column under a 34rem container): Tithi, Nakshatra, Yoga, Karana.
  - `dt.limb__term`: `eyebrow` `textMuted`.
  - `dd`, first span: name (`subsection`) + extra (paksha; `body`, `textMuted`), then a new line with `common.until` + time (`data`, `textMuted`, nowrap).
  - Following spans (`.limb__more`, 8px apart): name 500 + until, in `body`.
- Strings and the `inDay` filtering are unchanged.

#### Layout: desktop (≥ 64rem)

```
PageHeader display (eyebrow · h1 · subline)                         [DateNav right]
.today-top   grid: minmax(0,7fr) minmax(0,5fr), gap 32, align-items stretch
  [GlanceCard]                                   [SkyPanel]
Section "Panchang" (#sec-limbs)   grid: minmax(0,2fr) minmax(0,1fr), gap 32
  [LimbGrid]                                     [card--quiet: h3 "Hindu calendar" + dl (eyebrow terms, stacked)]
.layout-split  grid: 1fr 1fr, gap 32
  Section "Auspicious and inauspicious times" (#sec-periods)   |  Section "Choghadiya" (#sec-chog)
  [Card flush > rtable rtable--list: Period | Time | Traditional guidance]  |  [DayNightTabs → rtable--list]
SectionDisclosure "Hora" (#sec-hora), sub = ui.horaSummary, body = DayNightTabs → rtable--hora    (full width)
MethodPanel (#sec-method)                                                                          (full width)
ListRow card--quiet: MessagesSquare + "Ask the companion about this day" › (link to /companion?date=)
p.t-body-sm.muted  disclaimer.observance
```

#### Layout: tablet

The hero is full width. Glance and Sky sit side by side (`1fr 1fr`). Limbs and Hindu calendar are stacked. Periods and choghadiya are stacked at full width (table mode, because the container is wider than 28rem).

#### Layout: phone, and the native order

1. `PageHeader`
2. `DateNav`
3. `GlanceCard`
4. `SkyPanel`
5. Section Panchang: `LimbGrid`, then the Hindu calendar quiet card (`dl` 2 columns `minmax(8rem, 40%) 1fr` at ≥ 360px, stacked below)
6. Periods (`rtable--list`)
7. Choghadiya (`DayNightTabs`)
8. Hora disclosure
9. `MethodPanel`
10. Companion `ListRow`
11. Observance note

**Acceptance:** at 412×915 (web and Expo), the first viewport above the tab bar shows the date, place, the "Now" group and the next change. Rahu Kaal (Key times) and the sunrise/sunset row are reached within one more screen.

### 4.2 Calendar

**Header:** `PageHeader`.
- Eyebrow: place + "Change place".
- `h1.t-title` "January 2026".
- Lede: the lunar months line ("Pausha – Magha (Purnimanta)").
- `actions`: `nav[aria-label=ui.monthNavigation]` with **buttons** "‹ Previous month", "This month" (only when not the current month), "Next month ›".
- Below 40rem the two step buttons become `IconButton`s whose accessible names stay "Previous month" / "Next month".
- Below the header: `ui.calendarLede` + `ui.markers` (`t-body-sm`, `textMuted`).

**Month grid** (`<table class="month">`, all hooks kept)
- Wrapped in `Card padding="flush"`; `border-collapse: separate; border-spacing: 0`.
- Grid lines: 1px `divider`.
- Weekday heads: `eyebrow`, centred, `abbr { text-decoration: none }`.
- **The accessible name is unchanged:** keep the visually hidden `{formatDate}: ` plus `.month__tithi`. Every added visual element is `aria-hidden`.

**Desktop cell** (> 52rem container)
- `min-height: 104px; padding: 10px 12px`; column flex, gap 2.
- `.month__day`: 32×32 inline-grid, Inter 600 18, tabular.
- `.month__tithi`: `t-body-sm` 500 `text`.
- `.month__marker` at `margin-top: auto`: a pill in `accentSoft` / `onAccentSoft`, 12/600, `padding: 2px 8px`, `MoonGlyph` + the name.
- **Today:** `.month__today .month__day { background: accent; color: onAccent; border-radius: pill }`, plus `aria-current="date"`. This replaces the 2px box.
- Hover `surfaceSunken`. Focus: an inset outline (`outline-offset: -3px`).

**Phone cell** (`@container (max-width: 52rem)`: phones and tablets up to about 880px wide)
- Raised from 34rem. A full cell needs about 115px a column: the widest unbreakable content is the "Amavasya" marker pill (90.5px) or "Chaturdashi," (85.3px), plus 24px padding and the 1px rule, so seven columns fit from about 50.5rem. With 34rem, tithi names and marker pills spilled into the next day between 641px and about 880px (measured with the bundled fonts, en and hi, every month of 2026 and 2027).
- As a safety net for user text spacing, `.month__tithi` and the marker label have `overflow-wrap: anywhere`; the threshold keeps it unused (`calendar.spec.ts` measures with it switched off).
- `min-height: 56px`; centred column.
- Day number (16/600; `.month__day` still contains **only** the number).
- New `span.month__paksha-day` (`aria-hidden`; 12px `caption` `textMuted`): `pakshaDayNumber(d.tithis[0].number)`.
- The `.month__marker` label text is `display: none`, leaving only an 8px `MoonGlyph`. The marker stays in the DOM.
- **`.month__tithi` is visually hidden with the clip technique, never `display: none`.** The link's accessible name depends on it. This fixes MOBILE-09.

**`MoonGlyph`** (`aria-hidden`, `accent`)
- purnima: a 10px ring with a 2px stroke
- amavasya: a 10px filled disc
- ekadashi: a ring with the left half filled

**Observance days (web, new)**
- `Section` `ui.observanceDays` below the grid at every width. The desktop side aside is optional (§11).
- `Card padding="flush"` of `ListRow`s:
  - `MoonGlyph`
  - title = tithi text ("Krishna Paksha Ekadashi")
  - description = long date
  - link to `/?date=`
- Then the existing `disclaimer.observance` note.

**Export**
- `Section` `ui.exportTitle` + lede, in a `Card`: the days `select` (kept), two `ChipGroup`s (Observance days | Daily times), side by side at a ≥ 40rem container.
- Primary "Download calendar file" (full width below 40rem).
- The `role=status` result stays the only status on the page.

**Native**
- Cells use `minHeight: 56` instead of `aspectRatio`; accessibility labels are unchanged.
- The today circle and `MoonGlyph` match web.
- The existing observance list gets the `ListRow` look, with `accessibilityRole="link"`.

### 4.3 Muhurat planner

**Header:** `PageHeader` (title, place eyebrow + "Change place", lede `muhurat.lede`).

**Desktop (≥ 64rem):** `.muhurat-layout { display: grid; grid-template-columns: minmax(22rem, 5fr) 7fr; gap: 32px; align-items: start }`. The form card is on the left; the results column is on the right. A sticky form is optional (§11).

**Form** (card `h2` `muhurat.formHeading`), in this order:

1. `.fields`, 2 columns (`minmax(min(11rem,100%),1fr)`): "Starting on" date input and "Search over" **select**, both kept. The tests use `getByLabel` / `selectOption`.
2. "Time of day": `SegmentedControl` (Any time | Only between set times). With "between": From and To in 2 columns, plus the hint.
3. "Avoid these periods": a `ChipGroup` of 4 `ChipCheckbox`es. Native: `ToggleChip`s replace the `SwitchRow`s.
4. "Choghadiya": `ChoiceList`, wording unchanged.
5. "Skip Rikta tithis…": a single checkbox row (48px). Native keeps its `SwitchRow`.
6. "More filters": `details.disclosure` inside the card. **This must be the only `details.disclosure` on the page before a search.** It contains:
   - "Raise the score for" chips
   - "Shortest time to show" select
   - weekday chips
   - nakshatra chips
7. Primary "Find times" (`button[type=submit]`, the only submit button). Full width below 64rem and in the desktop form column.
   - While searching: a `progress` bar below it (height 6, radius pill, track `surfaceSunken`, value `accent`).
   - The existing `p[role=status]` stays mounted and visible at all times. It is the page's only status region.

**Results column**
- Before the first search: `EmptyState` (icon `Clock`, `muhurat.emptyTitle`, `muhurat.emptyBody` with `{button: t('muhurat.search')}`).
- Header row: `h2#muhurat-results-title` (focused after a search, as today) and the "Order" **select**, right-aligned and kept. Then `muhurat.scoreHelp` (`t-body-sm`, `textMuted`).
- Skipped days → attention `Notice`. No results → info `Notice` with `muhurat.noResults`.
- **`li.card.muhurat-window`** (the class is kept):
  - `h3`: `span.muhurat-window__date.t-eyebrow` (medium date) + `span.visually-hidden " · "` **[B]** + `span.muhurat-window__time.t-data-lg` (`TimeRange`). The text content stays "Thu, 15 Jan, 2026 · 12:07 pm – 1:27 pm".
  - `ScoreBadge` on the right. It is **the only `.badge` in the card.**
  - `p.muhurat-window__meta` (`t-body-sm`, `textMuted`): the existing "1 h 21 min · Tithi: … · Nakshatra: …" text, unchanged. No duration chip.
  - Parts list (`aria-label` `muhurat.parts`): each `li` has `padding-inline-start: 12px; border-inline-start: 2px solid divider`. The text is **unchanged**, including "(Favourable)" and "· Score 2". Times are wrapped in `TimeRange` spans.
- "Show more" (secondary), the `MethodPanel`, and `muhurat.activityNote` (`t-body-sm`).

**Phone / tablet:** a single column (form card, then results). The existing scroll-and-focus to results is unchanged.

**Native**
- Same structure.
- The result heading View has `role="heading"` and `aria-label={`${date} · ${range}`}`, so the Expo heading name is unchanged.

### 4.4 Kundli

**Empty state and form** (all widths, `max-width: 44rem`)
- `PageHeader` (title "Kundli", lede `kundli.lede`).
- `Card` with `h2` "Add a profile":
  - info `Notice` with a `Lock` icon: `kundli.privacyNote`
  - `.fields`: Name, Relation
  - Date of birth
  - "How sure is the time?" as a `SegmentedControl` with the existing option labels ("Exact (from a record)", …)
  - Time of birth (visibility logic unchanged)
  - Place of birth (`PlacePicker`)
  - Row: primary "Save profile", tertiary "Cancel"
- Then `kundli.disclaimer` (`t-body-sm`).

**With a profile**
- `PageHeader` `actions` = **`ProfileBar`**:
  - the existing "Chart for" select (only when there is more than one profile)
  - secondary "Edit profile" (`Pencil`) and "Add a profile" (`Plus`)
- **Summary card:**
  - `h2.t-section` name
  - born line (`body`)
  - offset note (`t-body-sm`, `textMuted`)
  - warnings as attention `Notice`s
- **Charts:**
  - Header row: "Chart style" `SegmentedControl` (North Indian | South Indian; radios kept).
  - `.charts { grid-template-columns: repeat(auto-fit, minmax(min(18rem,100%),1fr)); gap: 32px }`. Each `figure` has `max-width: 28rem`.
  - **D1 and D9 are both always shown.**
  - Styling: frame and lines 1.25px in `border`; first-house fill `accentSoft`; house numbers `textMuted`; figcaption `t-body-sm` `textMuted`.
  - Below: a **link** styled as a tertiary button: `MessagesSquare` + "Ask the companion about this chart".
- **Positions:** `Section` + `Card padding="flush"` + `table.rtable.rtable--cards`.
  - The 7 columns and DOM order are unchanged.
  - Switches at a 40rem container. Areas: `"graha motion" "sign degree" "nakshatra house" "navamsa navamsa"`, `grid-template-columns: 1fr 1fr; gap: 8px 16px; padding: 14px 20px`.
  - Graha `th` (`body` 600): exact text only, no label.
  - Motion cell: "Retrograde" as `Badge--plain`; "Direct" as `textMuted` text; "—" for Lagna. No label; `justify-self: end`.
  - Other cells show `data-label`.
  - Fixes MOBILE-05.
- **Houses:** `rtable--cards` at a 30rem container. Areas: `"house sign" "lord lord" "grahas grahas"`.
  - House `th`: number in a 28px `surfaceSunken` circle (`data` 600).
  - Sign: `body` 600.
  - Lord and Grahas carry labels. "Empty" is `textMuted`.
- **Vimshottari dasha:**
  - Lede and balance line unchanged.
  - Each mahadasha is a `details.disclosure`. The current one is `open`; **all others stay closed.** The summary holds:
    - lord (`body` 600, **`text`**, not link-blue)
    - " · " + date range (`data`, `textMuted`)
    - `NowBadge` `kundli.current`
  - Below 40rem: name + badge on line 1, dates on line 2.
  - Body: the antardasha table as `rtable--list`. The visually hidden caption is unchanged. The `is-now` row's `NowBadge` stays **inside the rowheader `th`**.
- **Page end:** `MethodPanel` (summary zone = birth place zone), `kundli.disclaimer`, then tertiary-danger "Delete profile" (`Trash`). The dialog is unchanged.

**Native**
- Same order and styling.
- **Position rows keep their current text composition:** line 2 "Simha (Leo) · 10°21′59.17″" and line 3 "Rohini (2) · House 10 · Navamsa: …". Only typography and the plain Retrograde badge change. The Expo tests match these strings.
- Dasha `Disclosure` accessible names are unchanged ("Jupiter (Guru) · Mon, 14 Sept, 2020 – Sun, 14 Sept, 2036…").

### 4.5 Companion

**Desktop**
- `PageHeader` (title, lede).
- `.companion-layout { display: grid; grid-template-columns: minmax(0, 8fr) minmax(16rem, 4fr); gap: 32px; align-items: start }`.
- **Aside (right), `position: sticky; top: 88px`:**
  - `h2.t-subsection` `companion.asking`
  - "Birth chart to include" select + `chartNote`
  - "What the companion sees" `SectionDisclosure` (the `pre` in a `surfaceSunken` block, `max-height: 24rem`, the existing focusable region)
- **Main column** (max 44rem):
  - Empty conversation: `h2.t-section` "Try asking" + `.companion__suggestions`. Secondary buttons, pill radius, `text-align: start`, wrapping.
  - Turns: keep the existing `section[aria-label=companion.conversation]` region and the `.companion__*` classes.
    - **User:** `.companion__message--user`, right-aligned bubble, `max-width: 85%`, `accentSoft` / `text`, `padding: 12px 16px`, `border-radius: 16px 16px 4px 16px`. The "You" speaker label is visually hidden.
    - **Companion:** full width, no bubble. An eyebrow row with `SunMark` 14 + "Companion" (`eyebrow`, `textMuted`). Text in `body`, `pre-wrap`.
    - Meta (`t-caption`, `textMuted`): "Answered by …" + tertiary "Report reply" (`Flag`). The report form opens inline as a quiet card.
    - Streaming: the static "…" plus the existing hidden status texts, and a secondary "Stop".
  - **Composer** (`Card`):
    - visible label "Your question"
    - textarea `min-height: 96px` (auto-grow to 240 optional)
    - row: tertiary "New conversation" left, primary "Ask" right
    - Enter-to-send unchanged
  - Under the composer, always visible and with unchanged wording: `companion.aiNote` and the privacy note (`t-body-sm`, `textMuted`).

**Phone / tablet order**
1. Context card (asking + chart select + note)
2. Conversation
3. Composer
4. Notes
5. "What the companion sees"

**States**
- Consent: existing texts in a `Card`; primary "I understand, continue"; secondary "Not now"; the declined text as an info `Notice`.
- Checking: `Skeleton` (3 lines) + `companion.checking`.
- Unavailable, sign-in, paused, budget, quota: an info `Notice` with the existing message + `companion.unavailableLede`.
- Errors: an error `Notice` with the existing `companion.error.*` text + `common.retry` where a retry makes sense.
- **Offline (new):**
  - Web: `navigator.onLine === false`, listening to the `online` / `offline` events.
  - Native: the last request failed with a network error.
  - Shows an attention `Notice`: `companion.offline` + `companion.unavailableLede`. "Ask" stays disabled until back online.

**Native:** a tab with the same order. The `key` includes the profile (§2.5).

### 4.6 Settings

**Layout**
- `PageHeader` (title, `ui.settingsLede`).
- Single column, `max-width: 44rem`. The desktop side index is optional (§11).
- Each group is a `Section` (Fraunces `h2`, keeping the existing ids `#place`, `#display`, `#calculation`, `#reminders`, `#data`).
- Each `Section` holds a `Card padding="flush"` with rows separated by `divider` (`.group-list__row { padding: 16px 20px }`).

**Groups**
- **Place:** current place (`body`), `PlacePicker`, "Use my location" (secondary, `MapPin`).
- **Display:**
  - Language: **`select` on web** (kept for `selectOption`); `SegmentedControl` "English | हिन्दी" on native.
  - Theme: `SegmentedControl` (Match my device | Light | Dark).
  - Time format: `SegmentedControl` (12-hour (7:15 pm) | 24-hour (19:15)).
  - All labels unchanged.
- **Calculation:** Lunar month system `SegmentedControl` + the existing hint; Sunrise definition `ChoiceList`.
- **Reminders:** lede; blocked or unsupported as an attention `Notice`; rule rows (checkbox + inline selects); quiet hours (checkbox + From / Until). Function is unchanged.
- **Your data:** secondary "Download my data" and "Import data from a file", a divider, then danger "Delete all my data from this device". The dialog is unchanged.
- **About** (new last group): `ListRow` (`Info`) `ui.aboutTitle` → `/about`. On native it is a `ListRow` with `accessibilityRole="link"` and the same name.

### 4.7 About

- `PageHeader` (title `ui.aboutTitle`, lede), then an article at `max-width: 44rem` with **no cards**.
- Sections are separated by a 1px `divider` and 40px spacing. Headings are `h2.t-section`; prose is `t-body-lg`.
- Keep the section ids (`#about-method` … `#about-glossary`).
- Accuracy items get a decorative `Check` (16, `auspicious`).
- "What Astro Guru does not show yet" goes in an info `Notice`.
- Glossary: `dl.glossary`, 2 columns (`12rem 1fr`) at ≥ 40rem, stacked below, pairs separated by `divider`.
- Native: a stack screen with the same order.

### 4.8 Footer (web)

- `border-top: 1px solid divider; margin-top: 64px`; `t-body-sm`, `textMuted`.
- Left-aligned at ≥ 64rem, centred below.
- Content unchanged.

---

## 5. Global states

| State | Treatment |
| --- | --- |
| Hydrating / loading | Screen-shaped static skeletons with `aria-busy` + a hidden status `common.loading`. Today: eyebrow 40%, title 70% × 34px, subline 50%, glance 180px, sky 240px (`--night`). Calendar: 35 cells. Others: a title bar + 2 blocks. Never a bare "Loading…" card. Native: the same blocks, replacing `ActivityIndicator` |
| No place (Today, Calendar, Muhurat, Companion) | Centred `Card` (max 32rem): `SunMark` in a 56px `surfaceSunken` circle, `h1` `ui.choosePlaceTitle`, lede, `PlacePicker` (autofocus as today), "Use my location" |
| Calculation error | Error `Notice` with the existing message; `DateNav` stays usable |
| Polar day or night | Attention `Notice` in the glance card, one note per missing day boundary. Only the periods, choghadiya and hora that need a missing boundary are absent (CALC-2); where only the day or the night part exists, it is shown without the Day/Night tabs |
| Offline | Only Companion (§4.5). Everything else is computed on the device |
| Empty lists | Muhurat before a search → `EmptyState`; no results → info `Notice` |
| Busy | Primary button disabled + `progress` + the existing status text |

---

## 6. Accessibility and i18n constraints

**Automated checks**
- axe (WCAG 2.2 AA) passes on every route in the existing matrix: light and dark × en and hi, desktop and Pixel 7.
- **New Playwright project `narrow`:** 320×640, `grep: /@mobile/`. Also a test asserting `document.documentElement.scrollWidth <= 320` on Today, Calendar, Muhurat results, Kundli with a profile, and Settings.

**Reflow and zoom**
- Container-query lists, `min()` grids, and no fixed width over 288px.
- Sticky and fixed bars become static at `max-height: 30rem`.
- No fixed heights on text containers (use `min-height`). No truncation or ellipsis anywhere.

**Focus**
- A visible 3px ring everywhere; `focusOnNight` in the sky panel.
- Chips and segments use `:has(:focus-visible)`.
- `scroll-padding-top` (desktop sticky header) and `scroll-padding-bottom` (tab bar) keep the focused element visible.

**Targets:** ≥ 44×44. Inline text links are exempt but get `padding-block: 2px`.

**Not by colour alone**
- Badges: glyph + text.
- Now: badge + bar.
- Nav: pill or underline + weight + `aria-current`.
- Calendar today: circle + `aria-current`.
- Observances: glyph shape + hidden text + the list.
- Selection: 1px `accent` ring + weight + check icon.
- Chart first house: "Asc" label.

**Screen readers**
- Decorative SVGs and icons are `aria-hidden`. The unknown-time Kundli test counts exactly one `img`.
- Times are in `<time datetime>`.
- The glance "Now" list is the only new live region.
- Tabs follow the ARIA pattern.
- `::before` labels use `/ ""` alt text.

**Forced colours** (`@media (forced-colors: active)`, in `apps/web/src/styles/forced-colors.css`, imported last so it wins over rules of the same specificity)
- Badges, chips and the selected segment get `border: 1px solid CanvasText`. So do notices (attention: a 3px inline-start edge), the user's companion bubble and the progress bar.
- The nav pill and underline use `Highlight`. The Settings gear on `/settings` gets a 2px `Highlight` outline.
- Calendar today: `Highlight` circle with `HighlightText` number and `forced-color-adjust: none` (otherwise Chromium paints its Canvas backplate over the number). The selected combobox option does the same.
- The now row: the 3px bar is a box-shadow, which forced colours drop, so the row gets `outline: 2px solid Highlight; outline-offset: -2px` in table and list modes. The Now badge stays.
- `SunMark` and `MoonGlyph` use `CanvasText`.
- `.sky` background becomes `Canvas`.
- Focus uses `Highlight`.
- `a11y.spec.ts` checks the pill, underline, today circle and now row with `emulateMedia({ forcedColors: 'active' })`.

**Reduced motion:** nothing animates in core.

**Hindi**
- Display roles use Noto Sans Devanagari 600.
- Taller line heights; no uppercase or tracking.
- Devanagari text is ≥ 14px. Tab labels are 14/20 and never wrap; measured widths are 25-42px.
- Segmented controls stack under 22rem.
- Digits stay Latin (as `Intl` produces today).

**Strings and privacy**
- Every new string is in both `en.ts` and `hi.ts` with identical placeholders; the parity test enforces this.
- No concatenated sentences: word order lives in templates.
- Privacy is unchanged: no birth details in URLs, titles or logs.

---

## 7. What NOT to change

**Calculation output**
- Engine values, rounding, ordering, zones and the "(next day)" rules do not change.
- `formatRangeOnDay` output stays byte-identical (enforced by a test).
- `glance` and `pakshaDayNumber` only select existing output.

**Existing string text**
- No existing string in `en.ts` / `hi.ts` changes its text. This includes `quality.*`, `periodNote.*`, `disclaimer.*`, `muhurat.*`, `kundli.*`, `companion.*`, `about.*` and `glossary.*`.

**Method and transparency**
- Every method line stays.
- Panels start collapsed, show `method.summary`, and link to About.
- About is reachable within two activations from every screen.

**Respectful tone**
- No red rows, alarm icons or urgency copy.

**Chart geometry:** unchanged. Only strokes and colours change in core.

**Behaviour:** local-first storage, the companion flow, reminders, export/import, URLs and query parameters.

**Test hooks to preserve**
- `.muhurat-window` (with a single `.badge`)
- `table.month`, `a.month__cell`, `.month__day` (number only), `.month__marker`, `[aria-current=date]`
- `.chart__*`, `data-rashi`
- `.badge--now`, `tr.is-now`
- `details[open] > summary` (only the current dasha)
- `details.disclosure` (only "More filters" on Muhurat before a search)
- the web Language `select`, the "Search over" and "Order" selects, and the "Chart for" select
- radios for theme, time format, chart style and time accuracy
- link roles for "Ask the companion about this day/chart"
- `region "Conversation"`, `.companion__text`, `.companion__context`
- `#data`, `#about-glossary`
- the only `role=status` on Muhurat and Calendar

**No new runtime dependencies. No remote fonts.**

---

## 8. New i18n keys (add to both `en.ts` and `hi.ts`; Hindi needs native-speaker review before release)

| Key | en | hi | Used by |
| --- | --- | --- | --- |
| `glance.title` | At a glance | एक नज़र में | core |
| `glance.next` | Next | आगे | core |
| `glance.keyTimes` | Key times | मुख्य समय | core |
| `glance.begins` | {{name}} begins | {{name}} आरंभ | core |
| `glance.ends` | {{name}} ends | {{name}} समाप्त | core |
| `glance.in` | in {{duration}} | {{duration}} में | core |
| `glance.choghadiyaName` | {{name}} Choghadiya | {{name}} चौघड़िया | core |
| `glance.horaName` | Hora of {{graha}} | {{graha}} की होरा | core |
| `ui.horaSummary` | 12 day and 12 night planetary hours | दिन और रात की 12-12 होरा | core |
| `method.summary` | {{system}} ayanamsa · {{zone}} | {{system}} अयनांश · {{zone}} | core |
| `muhurat.emptyTitle` | Matching times will appear here | मेल खाते समय यहाँ दिखेंगे | core |
| `muhurat.emptyBody` | Choose what to look for, then select “{{button}}”. | क्या खोजना है चुनें, फिर “{{button}}” चुनें। | core |
| `companion.offline` | You are offline. The companion needs an internet connection. | आप ऑफ़लाइन हैं। सहायक के लिए इंटरनेट कनेक्शन चाहिए। | core |
| `ui.onThisPage` | On this page | इस पृष्ठ पर | optional (§11) |
| `ui.settingsSections` | Settings sections | सेटिंग्स के भाग | optional (§11) |
| `muhurat.changeSearch` | Change search | खोज बदलें | optional (§11) |
| `kundli.keyPlacements` | Key placements | मुख्य स्थितियाँ | optional (§11) |

Add all 17 keys in the shared step, optional ones included, so parity never depends on which optional items ship.

**Reused, not new:**
- `ui.now`, `ui.changePlace`, `ui.sunAndMoon`, `ui.observanceDays`, `ui.aboutTitle`, `ui.mainNav`
- `nav.*`, `common.until`, `common.previous`, `common.next`, `common.today`, `common.retry`, `common.loading`, `common.showMethod`, `common.range`
- `term.*`, `companion.askAboutDay`, `companion.askAboutChart`, `companion.unavailableLede`, `kundli.current`

---

## 9. Work plan, file map and test impact

### Step 0: shared packages (the web engineer lands this first, as one small PR; the mobile engineer starts at M1 in parallel)

1. `packages/design-tokens`: everything in §1.3-§1.5, plus tests. Regenerate `apps/web/src/app/tokens.css`.
2. `packages/i18n`:
   - the §8 keys (en + hi)
   - `formatRangePartsOnDay`
   - a `formatRangeOnDay` identity test
3. `packages/domain`:
   - `glance.ts` + tests (§4.1)
   - `calendar.ts` `pakshaDayNumber` + test
   - export both from the index

### Web engineer

- **W1 Shell**
  - `layout.tsx`: `viewportFit: 'cover'`; import `src/styles/{base,layout,components,screens}.css` after `tokens.css`, moving `globals.css` content into them.
  - `AppShell.tsx` (§2.2-§2.4), `icons.tsx` (with `SunMark`).
- **W2 Components:** `components/ui.tsx` (§3) and `lib/i18n.ts` `useRangeParts`.
- **W3 Today:** `components/today/*`; refactor `PanchangView.tsx` and `TodayView.tsx`; pass `prev` only when today and before sunrise.
- **W4** Calendar, Muhurat, Kundli.
- **W5** Companion, Settings, About, footer.

### Mobile engineer

- **M1 Foundations**
  - font loading in `app/_layout.tsx`
  - `useType` / `AppText` / `useElevation` in `lib/theme.ts` and `components/ui.tsx`
  - root Stack with `settings` and `about`
  - move the two files
- **M2 Navigation**
  - `(tabs)/_layout.tsx` with `expo-router/js-tabs`, `backBehavior="history"`, Companion tab
  - `components/nav.tsx`
  - the companion `key` fix
- **M3 Components:** `SegmentedControl`, `SegmentedTabs`, `ListRow`, `Notice`, `EmptyState`, `Skeleton`, `MoonGlyph`; restyled `Button` (radius md, disabled without opacity), `PeriodRow`, `Disclosure`, `ToggleChip`, `Choice`; content `maxWidth: 720` at ≥ 700dp.
- **M4 Today:** `components/today/*`, `PanchangView.tsx`, `(tabs)/index.tsx`.
- **M5** Calendar, Muhurat, Kundli, Companion, Settings, About.
- Run `cd apps/mobile && npx @expo/agent-cli typecheck && npx @expo/agent-cli lint`.

### E2E changes (intended)

**`tests/e2e/today.spec.ts`:** replace `main.getByText(/^Now:\s*Yamaganda/)` with `main.getByRole('region', { name: 'At a glance' }).getByText('Yamaganda', { exact: true })`. The other assertions stay:
- the row "Yamaganda" + "Now"
- the sunrise definition `/^6:45 am$/`
- the Next and Today buttons
- the method text after clicking "How this is calculated"

**`tests/e2e/calendar.spec.ts`:** the new observance list adds a second link to the same date. Scope lines 14 and 16 to the grid:
- `page.locator('table.month a[href="/?date=2026-01-14"]')`
- `page.locator('table.month').getByRole('link', { name: /14 January 2026/ })`

**`tests/e2e/a11y.spec.ts` / `playwright.config.ts`:** add the `narrow` project and the `scrollWidth` test (§6).

**`tests/e2e/expo/mobile-app.spec.ts`**
- Line 18: the same region-scoped "Yamaganda" assertion as web.
- Rename "About opens from Settings (five tabs fit a phone)" to "About opens from Settings in the header". The body is unchanged: the gear is a link, so `openTab(page, /Settings/)` still works.

**`tests/e2e/expo/companion.spec.ts`:** lines 13-14 now expect `page.getByRole('tab', { name: /Companion/ }).or(page.getByRole('link', { name: /^Companion$/ })).first()` to be visible.

**New Expo test (MOBILE-03):** seed two charted profiles. Open Companion via "Ask the companion about this chart" for profile A, go back, open it for profile B, and expect `getByRole('radio', { name: 'B' })` to be checked.

**Expected unchanged:**
- `muhurat.spec`, `settings.spec`, `kundli.spec`, `companion.spec` (web), `companion-live.spec`
- the remaining Expo assertions
- If one of these fails, the implementation broke a §7 hook. Fix the implementation, not the test.

**Visual and gallery**
- Regenerate all baselines: `npm run test:e2e -- visual --update-snapshots`. Review every image.
- Add phone baselines for calendar, Kundli with a profile, and Today in Hindi on Expo.
- Capture `docs/screenshots/after/*.png` with `gallery.spec.ts`, using the same set as `before/`.

### Docs (same commit as the work)

- `PROJECT_STATUS.md`: remove the "nav wraps" gap; add "Hindi strings for task 16 need native-speaker review".
- `docs/FEATURE_REGISTER.md`:
  - **UI-03** Navigation IA: web header + phone tab bar + native 5 tabs + Settings gear
  - **UI-04** "Quiet Sky" visual system: tokens, type roles, components
- `docs/AUDIT_PHASE2.md`: mark PROD-11, MOBILE-02, 03, 05, 06, 08, 09, 10 and 11 as fixed, with test evidence.
- Commit this file as `docs/DESIGN.md`.

---

## 10. Acceptance checklist

- [ ] Web below 64rem: the header is ≤ 56px, the nav is one bottom row of 5, with no wrapping or truncation at 320 / 360 / 375 / 412 and no horizontal page scroll at 320.
- [ ] Web ≥ 64rem: brand, 5 primary items, Settings and About in one 64px row; the active item has a saffron underline.
- [ ] Native: 5 tabs with Companion. The Settings gear is on every tab, as a link. Settings and About are stack screens with back. Android back from Companion returns to the originating tab. Tab labels are not clipped in en or hi.
- [ ] Today at 412×915: date, place, the Now group and the next change are in the first viewport. Key times and sunrise/sunset come within one more screen. Before sunrise, the glance shows the previous night's choghadiya and hora.
- [ ] No time range breaks inside a time at any width. Spot-check Nishita "11:40 pm – 12:33 am (next day)".
- [ ] The now row tints the name cell too, with the 3px bar and the Now badge (periods, choghadiya, hora).
- [ ] Hora and method render as single summary rows with a chevron and a summary line; there are no empty cards.
- [ ] Kundli positions show all 7 fields at 320 without horizontal scroll. D1 and D9 are both visible.
- [ ] Calendar phone cells show the day, paksha-day and glyph without overflow. The accessible names are unchanged. The observance list is below the grid.
- [ ] axe passes on every route × light / dark × en / hi, plus at 320px. Focus is visible everywhere, including in the sky panel.
- [ ] Only the §1.6 saffron uses appear, with one primary button per view. Disabled controls are not faded by opacity.
- [ ] Token, i18n-parity, `formatRangeOnDay`-identity, `glance` and `pakshaDayNumber` tests pass. The calculation suites are untouched and green. No existing string changed.

---

## 11. Optional polish (only after §10 is green; listed by value)

1. **`SkyArc` + `Starfield`** in `SkyPanel`, both `aria-hidden`, with no animation.
   - Arc: SVG `viewBox 0 0 320 100`; horizon line y = 84 (`onNight` at 25%); arc `M24 84 Q160 -20 296 84` in `onNightMuted`, 1.5px, `stroke-dasharray 2 6`.
   - Sun marker: when today and `sunrise ≤ now < sunset`, a disc r = 7 in `accentOnNight` plus a halo r = 14 at 18%, at the Bézier t = (now − sunrise) / (sunset − sunrise).
   - Stars: 16 fixed coordinates in `sky-stars.ts`, r 0.6-1.2, opacity 0.35-0.7 (dark: 0.25-0.5).
2. **Muhurat `FilterSummary`** below 40rem after a search.
   - The form fields collapse. The status paragraph stays visible as the summary, with a secondary `muhurat.changeSearch` that re-expands the form and focuses "Starting on".
   - Sticky desktop form column: `top: 88px` under `(min-width: 64rem) and (min-height: 45rem)`.
3. **In-page navigation**
   - On Today below 40rem, `nav[aria-label=ui.onThisPage]` chips linking to `#sec-limbs`, `#sec-periods`, `#sec-chog`, `#sec-hora`, `#sec-method`. If added, label the method chip differently from `common.showMethod` or place it after the panel; `today.spec` clicks the first "How this is calculated".
   - About: a sticky TOC at ≥ 64rem (`.article-layout { grid-template-columns: 14rem minmax(0,44rem); gap: 48px }`).
   - Settings: a sticky `nav[aria-label=ui.settingsSections]` at ≥ 64rem.
4. **Kundli extras**
   - Key placements tiles (Ascendant, Moon sign, Nakshatra; `kundli.keyPlacements`).
   - Chart labels 15 units and inset 8 units from the frame, as a layout constant in `packages/domain`.
   - Dasha timeline nodes (past disc, current `accent` disc with an `accentSoft` halo, future ring) on a 2px `divider` rail.
5. **Calendar:** on desktop, the observance list as an aside next to the grid (grid cols 1-8, list cols 9-12).
6. **Fonts and zones**
   - Web Fraunces optical sizes: import `@fontsource-variable/fraunces/opsz.css` (it carries the wght axis too) and set `font-optical-sizing: auto` on the display roles.
   - When the device zone differs from the place zone, append the short zone name (`Intl`, `timeZoneName: 'short'`) to the Today eyebrow. Formatting only.
7. **Relative times and motion**
   - "ends in {{duration}}" on Now items (new key at that time), in the non-live part of the card.
   - Skeleton shimmer and companion "replying" dots, only under `prefers-reduced-motion: no-preference`.
   - Composer auto-grow.
8. **Small fixes**
   - Hide the fixed tab bar while a text field has focus below 64rem (`body:has(:is(input:not([type=checkbox],[type=radio]),textarea,select):focus) .app-nav { display: none }`).
   - `keyboardAppearance={scheme}` on native `TextInput`s.
   - On Expo web, the `Switch` `activeThumbColor`.

---

## Appendix: measurements behind the numbers

**Contrast:** every ratio in §1.4 was recomputed with `contrastRatio` from `packages/design-tokens`.

**Text widths:** measured in Chromium with the bundled fonts.

| Text | Font | Width |
| --- | --- | --- |
| "Thursday, 15 January 2026" | Fraunces 600, 28px | 367px (fits a 380px phone content width) |
| same | Fraunces 600, 34px | 446px (wraps at 412) |
| same | Fraunces 600, 44px | 577px |
| "Companion" | Inter 12/600 | 66.6px (hence `minmax(max-content, 1fr)` in the tab bar) |
| "Calendar" | Inter 12/600 | 52.5px |
| Hindi tab labels | Noto Sans Devanagari 14/600 | 25-42px |
| "11:40 pm – 12:33 am (next day)" | Inter 16/500 | 235px |
| "Usually avoided" badge text | Inter 14/600 | 107.5px |
| "प्रायः वर्जित" | Noto Sans Devanagari 14/600 | 58.8px |

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform, StyleSheet, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { computeKundli, localDateOf, parseCivilDate } from '@astro-guru/astrology-engine';
import { kundliInputFor, type Place, type Profile } from '@astro-guru/domain';
import {
  buildCompanionContext,
  chartContextFromKundli,
  COMPANION_CONSENT_VERSION,
  COMPANION_LIMITS,
  CompanionRequestError,
  conversationFor,
  REPORT_REASONS,
  reportCompanionReply,
  streamCompanion,
  type ChartContext,
  type CompanionExchange,
  type CompanionRequestInput,
  type ReportReason,
} from '@astro-guru/ai';
import { TextField } from '@/components/fields';
import { SunMark } from '@/components/icons';
import { ChoosePlace } from '@/components/PlacePicker';
import { AppText, Button, Card, Choice, Disclosure, headingProps, Notice, PageHeader, Screen, ScreenSkeleton, Skeleton, visuallyHidden } from '@/components/ui';
import { API_URL } from '@/lib/api';
import { useDateFormatter, useLocale, useT } from '@/lib/i18n';
import { useActions, useAppStore } from '@/lib/store';
import { radius, space, useColors } from '@/lib/theme';
import { useNow } from '@/lib/useNow';

type Status =
  | { kind: 'checking' }
  | { kind: 'failed' }
  | { kind: 'ready'; available: boolean; signInRequired: boolean; provider: string | null };
type TurnState = 'streaming' | 'done' | 'length' | 'stopped' | 'refused' | 'error';
interface Turn {
  id: number;
  question: string;
  answer: string;
  state: TurnState;
  error?: { key: string; params?: Record<string, string | number> };
  model?: string;
  /** The server's signature: only signed replies can be sent back as context or reported. */
  signature?: string | null;
}

/** The browser build sends the session cookie; native apps would send a bearer token once sign-in exists. */
const CREDENTIALS: RequestCredentials | undefined = Platform.OS === 'web' ? 'include' : undefined;
const placeText = (p: Place) => [p.name, p.region].filter(Boolean).join(', ');
const exchangesOf = (turns: Turn[]): CompanionExchange[] =>
  turns
    .filter((t) => (t.state === 'done' || t.state === 'length') && t.signature)
    .map((t) => ({ question: t.question, answer: t.answer, signature: t.signature! }));

function isSupportedDate(s: string | undefined): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s) || s < '1900-01-01' || s > '2100-12-31') return false;
  try {
    parseCivilDate(s);
    return true;
  } catch {
    return false;
  }
}

export default function CompanionScreen() {
  const t = useT();
  const params = useLocalSearchParams<{ date?: string; profile?: string }>();
  const hydrated = useAppStore((s) => s.hydrated);
  const place = useAppStore((s) => s.preferences.place);
  const consent = useAppStore((s) => s.preferences.companionConsent);
  const actions = useActions();
  const [declined, setDeclined] = useState(false);
  const nowMs = useNow();
  const [status, setStatus] = useState<Status>({ kind: 'checking' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ac = new AbortController();
    fetch(`${API_URL}/v1/companion`, { signal: ac.signal, credentials: CREDENTIALS })
      .then((r) =>
        r.ok
          ? (r.json() as Promise<{ available: boolean; signInRequired: boolean; provider?: string | null }>)
          : Promise.reject(new Error(String(r.status))),
      )
      .then((s) => setStatus({ kind: 'ready', available: s.available, signInRequired: s.signInRequired, provider: s.provider ?? null }))
      .catch(() => !ac.signal.aborted && setStatus({ kind: 'failed' }));
    return () => ac.abort();
  }, [attempt]);

  if (!hydrated) {
    return (
      <Screen>
        <ScreenSkeleton />
      </Screen>
    );
  }

  const header = <PageHeader title={t('companion.title')} lede={t('companion.lede')} />;

  if (!place) {
    return (
      <Screen>
        {header}
        <ChoosePlace lede={t('companion.needPlace')} onSelect={(pl) => actions.setPreferences({ place: pl })} />
      </Screen>
    );
  }

  const date = isSupportedDate(params.date) ? params.date : localDateOf(nowMs, place.timeZone);
  const retry = () => {
    setStatus({ kind: 'checking' });
    setAttempt((n) => n + 1);
  };

  return (
    <Screen>
      {header}
      {status.kind === 'checking' ? (
        <View style={{ gap: space[3] }}>
          <Skeleton blocks={[{ height: 18, width: '80%' }, { height: 18, width: '65%' }, { height: 18, width: '40%' }]} />
          <AppText variant="body" tone="muted" aria-live="polite">
            {t('companion.checking')}
          </AppText>
        </View>
      ) : status.kind === 'failed' ? (
        <Notice tone="error" action={<Button label={t('common.retry')} onPress={retry} style={{ alignSelf: 'flex-start' }} />}>
          {t('companion.error.network')}
        </Notice>
      ) : !status.available || status.signInRequired ? (
        <Notice>{`${t(status.available ? 'companion.error.sign-in' : 'companion.error.unavailable')} ${t('companion.unavailableLede')}`}</Notice>
      ) : status.provider === 'anthropic' && consent !== COMPANION_CONSENT_VERSION ? (
        // Questions go to a third-party AI model only after the person has read what is shared.
        <Card>
          <AppText variant="section" {...headingProps(2)}>
            {t('companion.consent.heading')}
          </AppText>
          <AppText variant="body">{t('companion.consent.text')}</AppText>
          <AppText variant="body">{t('companion.consent.retention')}</AppText>
          <View style={styles.row}>
            <Button
              label={t('companion.consent.accept')}
              variant="primary"
              onPress={() => actions.setPreferences({ companionConsent: COMPANION_CONSENT_VERSION })}
            />
            <Button label={t('companion.consent.later')} onPress={() => setDeclined(true)} />
          </View>
          {declined ? (
            <View accessibilityLiveRegion="polite">
              <Notice>{t('companion.consent.declined')}</Notice>
            </View>
          ) : null}
        </Card>
      ) : (
        <Conversation
          // A new profile (e.g. "Ask the companion about this chart" for another person) starts a new conversation.
          key={`${date}|${place.timeZone}|${place.latitude},${place.longitude}|${params.profile ?? ''}`}
          place={place}
          date={date}
          nowMs={nowMs}
          initialProfile={params.profile}
          aiProvider={status.provider === 'anthropic'}
        />
      )}
    </Screen>
  );
}

function ErrorText({ children }: { children: string }) {
  return <Notice tone="error">{children}</Notice>;
}

function Conversation({
  place,
  date,
  nowMs,
  initialProfile,
  aiProvider,
}: {
  place: Place;
  date: string;
  nowMs: number;
  initialProfile?: string;
  aiProvider: boolean;
}) {
  const t = useT();
  const c = useColors();
  const locale = useLocale();
  const formatDate = useDateFormatter();
  const profiles = useAppStore((s) => s.profiles);
  const lunarMonthSystem = useAppStore((s) => s.preferences.lunarMonthSystem);
  const riseSet = useAppStore((s) => s.preferences.riseSet);
  const nodeType = useAppStore((s) => s.preferences.nodeType);
  const charted = profiles.filter((p): p is Profile & { birth: NonNullable<Profile['birth']> } => !!p.birth);
  const [profileId, setProfileId] = useState(() => (charted.some((p) => p.id === initialProfile) ? initialProfile! : ''));
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const offline = useOffline();
  const abort = useRef<AbortController | null>(null);
  const nextId = useRef(1);
  const streaming = turns.some((x) => x.state === 'streaming');

  const profile = charted.find((p) => p.id === profileId) ?? null;
  const chart: ChartContext | null = useMemo(
    () => (profile ? chartContextFromKundli(computeKundli(kundliInputFor(profile.birth, { nodeType })), nowMs) : null),
    // The current dasha only needs the day, so the 30-second clock does not recompute the chart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [profile, nodeType, date],
  );
  const settings = useMemo(() => ({ lunarMonthSystem, riseSet }), [lunarMonthSystem, riseSet]);

  useEffect(() => () => abort.current?.abort(), []);

  const update = useCallback((id: number, patch: Partial<Turn>) => {
    setTurns((all) => all.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  }, []);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || streaming || offline.value) return;
    const id = nextId.current++;
    const request: CompanionRequestInput = { locale, date, place, settings, chart, messages: conversationFor(exchangesOf(turns), q) };
    const ac = new AbortController();
    abort.current = ac;
    setTurns((all) => [...all, { id, question: q, answer: '', state: 'streaming' }]);
    setDraft('');
    setAnnouncement(t('companion.replying'));
    let answer = '';
    let ended = false;
    try {
      for await (const event of streamCompanion(request, { baseUrl: API_URL, signal: ac.signal, credentials: CREDENTIALS })) {
        if (event.type === 'text') {
          answer += event.text;
          update(id, { answer });
        } else if (event.type === 'done') {
          ended = true;
          // A refusal can arrive after some text; that partial text is discarded.
          if (event.stop === 'refusal') update(id, { answer: '', state: 'refused' });
          else update(id, { state: event.stop === 'length' ? 'length' : 'done', model: event.model, signature: event.signature });
        } else {
          ended = true;
          update(id, { answer: '', state: 'error', error: { key: `companion.error.${event.error}` } });
        }
      }
      if (!ended) update(id, { state: 'stopped' });
    } catch (err) {
      const failure = err instanceof CompanionRequestError ? err.failure : 'network';
      if (failure === 'network') offline.set(true);
      const minutes = err instanceof CompanionRequestError && err.retryAfter ? Math.max(1, Math.ceil(err.retryAfter / 60)) : 1;
      update(id, { answer: '', state: 'error', error: { key: `companion.error.${failure}`, params: { minutes } } });
    } finally {
      if (abort.current === ac) abort.current = null;
      setAnnouncement(t('companion.replied'));
    }
  }

  const suggestions = ['tithi', 'timings', 'ekadashi', 'method', ...(chart?.dasha ? (['dasha'] as const) : [])] as const;

  return (
    <>
      <Card>
        <AppText variant="subsection">{t('companion.asking', { date: formatDate(date), place: placeText(place) })}</AppText>
        {charted.length > 0 ? (
          <Choice
            label={t('companion.chartLabel')}
            hint={t('companion.chartNote')}
            value={profileId}
            options={[{ value: '', label: t('companion.chartNone') }, ...charted.map((p) => ({ value: p.id, label: p.name }))]}
            onChange={(v) => !streaming && setProfileId(v)}
          />
        ) : null}
      </Card>

      {offline.value ? (
        <Notice
          tone="attention"
          action={<Button label={t('common.retry')} onPress={offline.recheck} busy={offline.checking} style={{ alignSelf: 'flex-start' }} />}
        >
          <AppText variant="body" tone="onAccentSoft">
            {`${t('companion.offline')} ${t('companion.unavailableLede')}`}
          </AppText>
          {/* Always mounted so each check is announced. Seen while checking; afterwards the
              repeated offline message is for screen readers only (the text above says it). */}
          <AppText
            variant="bodySm"
            tone="onAccentSoft"
            aria-live="polite"
            accessibilityLiveRegion="polite"
            style={offline.checking ? undefined : visuallyHidden}
          >
            {offline.note}
          </AppText>
        </Notice>
      ) : null}

      <View role="region" accessibilityLabel={t('companion.conversation')} style={{ gap: space[4] }}>
        {turns.length === 0 ? (
          <View style={{ gap: space[3] }}>
            <AppText variant="section" {...headingProps(2)}>
              {t('companion.suggestionsHeading')}
            </AppText>
            {suggestions.map((s) => (
              <Button
                key={s}
                label={t(`companion.suggestion.${s}`)}
                onPress={() => void ask(t(`companion.suggestion.${s}`))}
                disabled={offline.value}
                align="start"
                style={styles.suggestion}
              />
            ))}
          </View>
        ) : (
          turns.map((turn) => (
            <View key={turn.id} style={{ gap: space[3] }}>
              <View style={[styles.bubble, { backgroundColor: c.accentSoft }]}>
                <AppText variant="body" style={visuallyHidden}>
                  {t('companion.you')}
                </AppText>
                <AppText variant="body" selectable>
                  {turn.question}
                </AppText>
              </View>
              <View style={{ gap: space[2] }}>
                <View style={styles.speaker}>
                  <SunMark size={14} />
                  <AppText variant="eyebrow" tone="muted">
                    {t('companion.companion')}
                  </AppText>
                </View>
                {turn.answer ? (
                  <AppText variant="body" selectable>
                    {turn.answer}
                  </AppText>
                ) : null}
                {turn.state === 'streaming' && !turn.answer ? (
                  <AppText variant="body" tone="muted" aria-hidden>
                    …
                  </AppText>
                ) : null}
                {turn.state === 'refused' ? <AppText variant="body">{t('companion.refused')}</AppText> : null}
                {turn.state === 'error' && turn.error ? <ErrorText>{t(turn.error.key, turn.error.params)}</ErrorText> : null}
                {turn.state === 'stopped' ? (
                  <AppText variant="body" tone="muted">
                    {t('companion.stopped')}
                  </AppText>
                ) : null}
                {turn.state === 'length' ? (
                  <AppText variant="body" tone="muted">
                    {t('companion.lengthNote')}
                  </AppText>
                ) : null}
                <View style={styles.meta}>
                  {turn.model ? (
                    <AppText variant="caption" tone="muted">
                      {t('companion.answeredBy', { model: turn.model === 'offline' ? t('companion.offlineModel') : turn.model })}
                    </AppText>
                  ) : null}
                  {turn.signature && !streaming ? <ReportReply turn={turn} /> : null}
                </View>
              </View>
            </View>
          ))
        )}
        {/* Screen readers hear "Replying…" / "Reply complete"; the "…" under the question shows it visually. */}
        <AppText variant="bodySm" aria-live="polite" accessibilityLiveRegion="polite" style={visuallyHidden}>
          {streaming ? announcement : ''}
        </AppText>
      </View>

      <Card>
        <TextField
          label={t('companion.questionLabel')}
          value={draft}
          onChange={setDraft}
          multiline
          maxLength={COMPANION_LIMITS.maxUserChars}
        />
        <View style={styles.composerRow}>
          {turns.length > 0 && !streaming ? <Button label={t('companion.newConversation')} variant="tertiary" onPress={() => setTurns([])} /> : <View />}
          {streaming ? (
            <Button label={t('companion.stop')} onPress={() => abort.current?.abort()} />
          ) : (
            <Button label={t('companion.send')} variant="primary" disabled={!draft.trim() || offline.value} onPress={() => void ask(draft)} />
          )}
        </View>
      </Card>
      <View style={{ gap: space[2] }}>
        <AppText variant="bodySm" tone="muted">
          {t('companion.aiNote')}
        </AppText>
        <AppText variant="bodySm" tone="muted">
          {t(aiProvider ? 'companion.privacyNoteAi' : 'companion.privacyNote')}
        </AppText>
      </View>

      <Card padding="flush">
        <Disclosure title={t('companion.seesHeading')}>
          <AppText variant="bodySm" tone="muted">
            {t('companion.seesLede')}
          </AppText>
          <AppText variant="bodySm" tone="muted">
            {t('companion.seesLanguage')}
          </AppText>
          <SeenData date={date} place={place} settings={settings} chart={chart} nowMs={nowMs} />
        </Disclosure>
      </Card>
    </>
  );
}

/**
 * Offline state for the companion (the only feature that needs the network).
 * Native: set after a request fails with a network error, cleared when a
 * status check reaches the server ("Try again", or the app coming back to the
 * foreground). Web: also follows the browser's online/offline events.
 * `note` is what the notice's live region says: "Checking…" while a check
 * runs, then the offline message again when the server is still unreachable,
 * so pressing "Try again" is never silent.
 */
function useOffline() {
  const t = useT();
  const [value, setValue] = useState(() => Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.onLine === false);
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const on = () => setValue(false);
    const off = () => setValue(true);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  const recheck = useCallback(() => {
    setChecking(true);
    setNote(t('companion.checking'));
    // Any answer from the server means the device is online again; only a failed request is offline.
    fetch(`${API_URL}/v1/companion`, { credentials: CREDENTIALS })
      .then(() => {
        setValue(false);
        setNote('');
      })
      .catch(() => setNote(t('companion.offline')))
      .finally(() => setChecking(false));
  }, [t]);
  useEffect(() => {
    if (Platform.OS === 'web' || !value) return;
    const sub = AppState.addEventListener('change', (state) => state === 'active' && recheck());
    return () => sub.remove();
  }, [value, recheck]);
  const set = useCallback((v: boolean) => {
    setValue(v);
    setNote('');
  }, []);
  return { value, set, recheck, checking, note };
}

/** Mounted only while the disclosure is open, so the 15-day summary is computed on demand. */
function SeenData(props: { date: string; place: Place; settings: CompanionRequestInput['settings']; chart: ChartContext | null; nowMs: number }) {
  const c = useColors();
  const { date, place, settings, chart, nowMs } = props;
  const text = useMemo(
    () => {
      const grounding = buildCompanionContext({ date, place, settings, chart }, nowMs);
      return `${grounding.text}\n\n${grounding.turnNote}`;
    },
    // The 30-second clock does not recompute the 15-day summary.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [date, place, settings, chart],
  );
  return (
    <View style={[styles.context, { backgroundColor: c.surfaceSunken }]}>
      <AppText variant="bodySm" selectable style={styles.mono}>
        {text}
      </AppText>
    </View>
  );
}

/** In-app reporting of a reply (required by Google Play for AI-generated content). */
function ReportReply({ turn }: { turn: Turn }) {
  const t = useT();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason>('frightening');
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');

  if (state === 'sent') {
    return (
      <AppText variant="bodySm" tone="muted" accessibilityLiveRegion="polite">
        {t('companion.report.sent')}
      </AppText>
    );
  }
  if (!open) {
    return <Button label={t('companion.report.open')} variant="tertiary" icon="report" onPress={() => setOpen(true)} />;
  }
  const send = async () => {
    setState('sending');
    try {
      await reportCompanionReply(
        { reason, note, question: turn.question, reply: turn.answer, signature: turn.signature!, model: turn.model ?? '', locale },
        { baseUrl: API_URL, credentials: CREDENTIALS },
      );
      setState('sent');
    } catch {
      setState('failed');
    }
  };
  return (
    <Card variant="quiet" style={{ width: '100%' }}>
      <AppText variant="subsection" {...headingProps(3)}>
        {t('companion.report.heading')}
      </AppText>
      <AppText variant="bodySm" tone="muted">
        {t('companion.report.lede')}
      </AppText>
      <Choice
        label={t('companion.report.reasonLabel')}
        value={reason}
        options={REPORT_REASONS.map((r) => ({ value: r, label: t(`companion.report.reason.${r}`) }))}
        onChange={setReason}
      />
      <TextField label={t('companion.report.noteLabel')} value={note} onChange={setNote} multiline maxLength={500} />
      <AppText variant="bodySm" tone="muted">
        {t('companion.report.privacy')}
      </AppText>
      {state === 'failed' ? <ErrorText>{t('companion.report.failed')}</ErrorText> : null}
      <View style={styles.row}>
        <Button label={t('companion.report.send')} disabled={state === 'sending'} onPress={() => void send()} />
        <Button
          label={t('companion.report.cancel')}
          variant="tertiary"
          onPress={() => {
            setOpen(false);
            setState('idle');
          }}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[3] },
  suggestion: { borderRadius: radius.pill, justifyContent: 'flex-start', paddingHorizontal: space[5] },
  bubble: { alignSelf: 'flex-end', maxWidth: '85%', paddingVertical: space[3], paddingHorizontal: space[4], borderTopLeftRadius: 16, borderTopRightRadius: 16, borderBottomRightRadius: 4, borderBottomLeftRadius: 16 },
  speaker: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space[3], rowGap: space[2] },
  composerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[3] },
  context: { borderRadius: radius.md, padding: space[3] },
  mono: { fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }) },
});

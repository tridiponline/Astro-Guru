import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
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
import { Disclosure } from '@/components/fields';
import { PlacePicker } from '@/components/PlacePicker';
import { Body, Button, Card, Choice, Heading, Notice, Screen } from '@/components/ui';
import { API_URL } from '@/lib/api';
import { useDateFormatter, useLocale, useT } from '@/lib/i18n';
import { useActions, useAppStore } from '@/lib/store';
import { font, minTouchTarget, radius, space, useColors } from '@/lib/theme';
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
        <ActivityIndicator accessibilityLabel={t('common.loading')} />
      </Screen>
    );
  }

  const header = (
    <View>
      <Heading>{t('companion.title')}</Heading>
      <Body muted>{t('companion.lede')}</Body>
    </View>
  );

  if (!place) {
    return (
      <Screen>
        {header}
        <Card title={t('ui.choosePlaceTitle')}>
          <Body muted>{t('companion.needPlace')}</Body>
          <PlacePicker onSelect={(pl) => actions.setPreferences({ place: pl })} />
        </Card>
      </Screen>
    );
  }

  const date = isSupportedDate(params.date) ? params.date : localDateOf(nowMs, place.timeZone);

  return (
    <Screen>
      {header}
      {status.kind === 'checking' ? (
        <Body accessibilityRole="text" aria-live="polite">
          {t('companion.checking')}
        </Body>
      ) : status.kind === 'failed' ? (
        <Card>
          <ErrorText>{t('companion.error.network')}</ErrorText>
          <Button
            label={t('common.retry')}
            onPress={() => {
              setStatus({ kind: 'checking' });
              setAttempt((n) => n + 1);
            }}
          />
        </Card>
      ) : !status.available || status.signInRequired ? (
        <Notice>
          {t(status.available ? 'companion.error.sign-in' : 'companion.error.unavailable')} {t('companion.unavailableLede')}
        </Notice>
      ) : status.provider === 'anthropic' && consent !== COMPANION_CONSENT_VERSION ? (
        // Questions go to a third-party AI model only after the person has read what is shared.
        <Card title={t('companion.consent.heading')}>
          <Body>{t('companion.consent.text')}</Body>
          <Body>{t('companion.consent.retention')}</Body>
          <View style={styles.row}>
            <Button
              label={t('companion.consent.accept')}
              variant="primary"
              onPress={() => actions.setPreferences({ companionConsent: COMPANION_CONSENT_VERSION })}
            />
            <Button label={t('companion.consent.later')} onPress={() => setDeclined(true)} />
          </View>
          {declined ? (
            <Body muted accessibilityLiveRegion="polite">
              {t('companion.consent.declined')}
            </Body>
          ) : null}
        </Card>
      ) : (
        <Conversation
          key={`${date}|${place.timeZone}|${place.latitude},${place.longitude}`}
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
  const c = useColors();
  return (
    <Text accessibilityRole="alert" style={{ color: c.inauspicious, fontSize: font.size.md }}>
      {children}
    </Text>
  );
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
    if (!q || streaming) return;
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
        <Body style={{ fontWeight: '700' }}>{t('companion.asking', { date: formatDate(date), place: placeText(place) })}</Body>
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

      <Card title={t('companion.conversation')}>
        {turns.length === 0 ? (
          <View style={{ gap: space[2] }}>
            <Heading level={3}>{t('companion.suggestionsHeading')}</Heading>
            {suggestions.map((s) => (
              <Button key={s} label={t(`companion.suggestion.${s}`)} onPress={() => void ask(t(`companion.suggestion.${s}`))} />
            ))}
          </View>
        ) : (
          <View style={{ gap: space[4] }}>
            {turns.map((turn) => (
              <View key={turn.id} style={{ gap: space[2] }}>
                <View style={[styles.message, { borderLeftColor: c.border }]}>
                  <Text style={[styles.speaker, { color: c.textMuted }]}>{t('companion.you')}</Text>
                  <Body selectable>{turn.question}</Body>
                </View>
                <View style={[styles.message, { borderLeftColor: c.accent }]}>
                  <Text style={[styles.speaker, { color: c.textMuted }]}>{t('companion.companion')}</Text>
                  {turn.answer ? <Body selectable>{turn.answer}</Body> : null}
                  {turn.state === 'streaming' && !turn.answer ? <ActivityIndicator accessibilityElementsHidden importantForAccessibility="no-hide-descendants" /> : null}
                  {turn.state === 'refused' ? <Body>{t('companion.refused')}</Body> : null}
                  {turn.state === 'error' && turn.error ? <ErrorText>{t(turn.error.key, turn.error.params)}</ErrorText> : null}
                  {turn.state === 'stopped' ? <Body muted>{t('companion.stopped')}</Body> : null}
                  {turn.state === 'length' ? <Body muted>{t('companion.lengthNote')}</Body> : null}
                  {turn.model ? (
                    <Text style={{ color: c.textMuted, fontSize: font.size.sm }}>
                      {t('companion.answeredBy', { model: turn.model === 'offline' ? t('companion.offlineModel') : turn.model })}
                    </Text>
                  ) : null}
                  {turn.signature && !streaming ? <ReportReply turn={turn} /> : null}
                </View>
              </View>
            ))}
          </View>
        )}

        <Text aria-live="polite" accessibilityLiveRegion="polite" style={{ color: c.textMuted, fontSize: font.size.sm }}>
          {streaming ? announcement : ''}
        </Text>

        <View style={{ gap: space[1] }}>
          <Text style={{ color: c.text, fontWeight: '600' }}>{t('companion.questionLabel')}</Text>
          <TextInput
            accessibilityLabel={t('companion.questionLabel')}
            value={draft}
            onChangeText={setDraft}
            multiline
            maxLength={COMPANION_LIMITS.maxUserChars}
            placeholderTextColor={c.textMuted}
            style={[styles.input, { borderColor: c.border, color: c.text, backgroundColor: c.surface }]}
          />
        </View>
        <View style={styles.row}>
          {streaming ? (
            <Button label={t('companion.stop')} onPress={() => abort.current?.abort()} />
          ) : (
            <Button label={t('companion.send')} variant="primary" disabled={!draft.trim()} onPress={() => void ask(draft)} />
          )}
          {turns.length > 0 && !streaming ? <Button label={t('companion.newConversation')} onPress={() => setTurns([])} /> : null}
        </View>
        <Body muted>{t('companion.aiNote')}</Body>
        <Body muted>{t(aiProvider ? 'companion.privacyNoteAi' : 'companion.privacyNote')}</Body>
      </Card>

      <Card>
        <Disclosure title={t('companion.seesHeading')}>
          <Body muted>{t('companion.seesLede')}</Body>
          <Body muted>{t('companion.seesLanguage')}</Body>
          <SeenData date={date} place={place} settings={settings} chart={chart} nowMs={nowMs} />
        </Disclosure>
      </Card>
    </>
  );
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
    <Text selectable style={[styles.context, { color: c.text, borderColor: c.border, backgroundColor: c.background }]}>
      {text}
    </Text>
  );
}

/** In-app reporting of a reply (required by Google Play for AI-generated content). */
function ReportReply({ turn }: { turn: Turn }) {
  const t = useT();
  const c = useColors();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason>('frightening');
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');

  if (state === 'sent') {
    return (
      <Body muted accessibilityLiveRegion="polite">
        {t('companion.report.sent')}
      </Body>
    );
  }
  if (!open) {
    return (
      <View style={styles.row}>
        <Button label={t('companion.report.open')} onPress={() => setOpen(true)} />
      </View>
    );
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
    <View style={[styles.report, { borderColor: c.border, backgroundColor: c.background }]}>
      <Heading level={3}>{t('companion.report.heading')}</Heading>
      <Body muted>{t('companion.report.lede')}</Body>
      <Choice
        label={t('companion.report.reasonLabel')}
        value={reason}
        options={REPORT_REASONS.map((r) => ({ value: r, label: t(`companion.report.reason.${r}`) }))}
        onChange={setReason}
      />
      <View style={{ gap: space[1] }}>
        <Text style={{ color: c.text, fontWeight: '600' }}>{t('companion.report.noteLabel')}</Text>
        <TextInput
          accessibilityLabel={t('companion.report.noteLabel')}
          value={note}
          onChangeText={setNote}
          multiline
          maxLength={500}
          style={[styles.input, { borderColor: c.border, color: c.text, backgroundColor: c.surface }]}
        />
      </View>
      <Body muted>{t('companion.report.privacy')}</Body>
      {state === 'failed' ? <ErrorText>{t('companion.report.failed')}</ErrorText> : null}
      <View style={styles.row}>
        <Button label={t('companion.report.send')} variant="primary" disabled={state === 'sending'} onPress={() => void send()} />
        <Button
          label={t('companion.report.cancel')}
          onPress={() => {
            setOpen(false);
            setState('idle');
          }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  report: { gap: space[2], borderWidth: 1, borderRadius: radius.md, padding: space[3], marginTop: space[2] },
  message: { borderLeftWidth: 3, paddingLeft: space[3], gap: 2 },
  speaker: { fontSize: font.size.sm, fontWeight: '600' },
  input: { minHeight: minTouchTarget * 2, borderWidth: 1, borderRadius: radius.md, padding: space[3], fontSize: font.size.md, textAlignVertical: 'top' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  context: { fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }), fontSize: font.size.sm, borderWidth: 1, borderRadius: radius.md, padding: space[3] },
});

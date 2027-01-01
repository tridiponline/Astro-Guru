'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { computeKundli, localDateOf } from '@astro-guru/astrology-engine';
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
import { API_URL } from '@/lib/api';
import { isSupportedDate } from '@/lib/dates';
import { useActions, useAppStore } from '@/lib/store';
import { useDateFormatter, useLocale, useT } from '@/lib/i18n';
import { useNow } from '@/lib/useNow';
import { useOnline } from '@/lib/useOnline';
import { Icon, SunMark } from './icons';
import { Button, Card, ChoiceList, ChoosePlace, ListRow, Notice, PageHeader, PageSkeleton, Skeleton } from './ui';
import { PlacePicker } from './PlacePicker';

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
  /** i18n key and params for an error. */
  error?: { key: string; params?: Record<string, string | number> };
  model?: string;
  /** The server's signature: only signed replies can be sent back as context or reported. */
  signature?: string | null;
}

const placeText = (p: Place) => [p.name, p.region].filter(Boolean).join(', ');

/** Completed answers are sent back as context; refused, failed and stopped ones are not. */
const exchangesOf = (turns: Turn[]): CompanionExchange[] =>
  turns
    .filter((t) => (t.state === 'done' || t.state === 'length') && t.signature)
    .map((t) => ({ question: t.question, answer: t.answer, signature: t.signature! }));

export function CompanionView() {
  const t = useT();
  const params = useSearchParams();
  const hydrated = useAppStore((s) => s.hydrated);
  const place = useAppStore((s) => s.preferences.place);
  const consent = useAppStore((s) => s.preferences.companionConsent);
  const actions = useActions();
  const [declined, setDeclined] = useState(false);
  const nowMs = useNow();
  const online = useOnline();
  const [status, setStatus] = useState<Status>({ kind: 'checking' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ac = new AbortController();
    fetch(`${API_URL}/v1/companion`, { signal: ac.signal, credentials: 'include' })
      .then((r) =>
        r.ok
          ? (r.json() as Promise<{ available: boolean; signInRequired: boolean; provider?: string | null }>)
          : Promise.reject(new Error(String(r.status))),
      )
      .then((s) => setStatus({ kind: 'ready', available: s.available, signInRequired: s.signInRequired, provider: s.provider ?? null }))
      .catch(() => !ac.signal.aborted && setStatus({ kind: 'failed' }));
    return () => ac.abort();
  }, [attempt]);

  const retry = useCallback(() => {
    setStatus({ kind: 'checking' });
    setAttempt((n) => n + 1);
  }, []);

  // A check that failed while offline is repeated once the connection returns.
  useEffect(() => {
    if (status.kind !== 'failed') return;
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [status.kind, retry]);

  if (!hydrated || nowMs === null) return <PageSkeleton />;

  if (!place) {
    return (
      <ChoosePlace lede={t('companion.needPlace')}>
        <PlacePicker autoFocus onSelect={(pl) => actions.setPreferences({ place: pl })} />
      </ChoosePlace>
    );
  }

  const requested = params.get('date');
  const date = isSupportedDate(requested) ? requested : localDateOf(nowMs, place.timeZone);

  let body: ReactNode;
  if (status.kind === 'checking') {
    body = (
      <Card className="companion-state" aria-busy>
        <div className="companion-state__lines">
          <Skeleton width="70%" />
          <Skeleton width="55%" />
          <Skeleton width="40%" />
        </div>
        <p role="status" className="t-body-sm muted">
          {t('companion.checking')}
        </p>
      </Card>
    );
  } else if (status.kind === 'failed') {
    body = online ? (
      <Notice
        tone="error"
        action={
          <Button onClick={retry}>{t('common.retry')}</Button>
        }
      >
        <p>{t('companion.error.network')}</p>
      </Notice>
    ) : (
      <OfflineNotice />
    );
  } else if (!status.available || status.signInRequired) {
    body = (
      <Notice tone="info">
        <p>{t(status.available ? 'companion.error.sign-in' : 'companion.error.unavailable')}</p>
        <p>{t('companion.unavailableLede')}</p>
      </Notice>
    );
  } else if (status.provider === 'anthropic' && consent !== COMPANION_CONSENT_VERSION) {
    // Questions go to a third-party AI model only after the person has read what is shared.
    body = (
      <Card as="section" className="companion-consent" aria-labelledby="companion-consent">
        <h2 id="companion-consent" className="t-section">
          {t('companion.consent.heading')}
        </h2>
        <p>{t('companion.consent.text')}</p>
        <p>{t('companion.consent.retention')}</p>
        <div className="button-row">
          <Button variant="primary" onClick={() => actions.setPreferences({ companionConsent: COMPANION_CONSENT_VERSION })}>
            {t('companion.consent.accept')}
          </Button>
          <Button onClick={() => setDeclined(true)}>{t('companion.consent.later')}</Button>
        </div>
        {declined && (
          <Notice tone="info" live>
            <p>{t('companion.consent.declined')}</p>
          </Notice>
        )}
      </Card>
    );
  } else {
    body = (
      <Conversation
        key={`${date}|${place.timeZone}|${place.latitude},${place.longitude}`}
        place={place}
        date={date}
        nowMs={nowMs}
        online={online}
        aiProvider={status.provider === 'anthropic'}
      />
    );
  }

  return (
    <>
      <PageHeader title={t('companion.title')} lede={t('companion.lede')} />
      <div className="companion-page">{body}</div>
    </>
  );
}

function OfflineNotice() {
  const t = useT();
  return (
    <Notice tone="attention" live>
      <p>{t('companion.offline')}</p>
      <p>{t('companion.unavailableLede')}</p>
    </Notice>
  );
}

function Conversation({
  place,
  date,
  nowMs,
  online,
  aiProvider,
}: {
  place: Place;
  date: string;
  nowMs: number;
  online: boolean;
  aiProvider: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const formatDate = useDateFormatter();
  const params = useSearchParams();
  const profiles = useAppStore((s) => s.profiles);
  const lunarMonthSystem = useAppStore((s) => s.preferences.lunarMonthSystem);
  const riseSet = useAppStore((s) => s.preferences.riseSet);
  const nodeType = useAppStore((s) => s.preferences.nodeType);
  const charted = profiles.filter((p): p is Profile & { birth: NonNullable<Profile['birth']> } => !!p.birth);
  const wanted = params.get('profile');
  const [profileId, setProfileId] = useState(() => (charted.some((p) => p.id === wanted) ? wanted! : ''));
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [showContext, setShowContext] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const nextId = useRef(1);
  const input = useRef<HTMLTextAreaElement>(null);
  const ids = { asking: useId(), question: useId(), chart: useId(), chartNote: useId(), sees: useId(), start: useId() };
  const streaming = turns.some((x) => x.state === 'streaming');

  const profile = charted.find((p) => p.id === profileId) ?? null;
  const chart: ChartContext | null = useMemo(
    () => (profile ? chartContextFromKundli(computeKundli(kundliInputFor(profile.birth, { nodeType })), nowMs) : null),
    // The chart's current dasha only needs the day, so the 30-second clock does not recompute it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [profile, nodeType, date],
  );
  const settings = useMemo(() => ({ lunarMonthSystem, riseSet }), [lunarMonthSystem, riseSet]);
  const contextText = useMemo(() => {
    if (!showContext) return '';
    const grounding = buildCompanionContext({ date, place, settings, chart }, nowMs);
    return `${grounding.text}\n\n${grounding.turnNote}`;
  },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [showContext, date, place, settings, chart],
  );

  useEffect(() => () => abort.current?.abort(), []);

  const update = useCallback((id: number, patch: Partial<Turn> | ((t: Turn) => Partial<Turn>)) => {
    setTurns((all) => all.map((x) => (x.id === id ? { ...x, ...(typeof patch === 'function' ? patch(x) : patch) } : x)));
  }, []);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || streaming || !online) return;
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
      for await (const event of streamCompanion(request, { baseUrl: API_URL, signal: ac.signal, credentials: 'include' })) {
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

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void ask(draft);
    input.current?.focus();
  };

  const suggestions = ['tithi', 'timings', 'ekadashi', 'method', ...(chart?.dasha ? (['dasha'] as const) : [])] as const;

  return (
    <div className="companion-layout">
      <Card as="section" className="companion-context" aria-labelledby={ids.asking}>
        <h2 id={ids.asking} className="t-subsection">
          {t('companion.asking', { date: formatDate(date), place: placeText(place) })}
        </h2>
        {charted.length > 0 && (
          <div className="field">
            <label htmlFor={ids.chart}>{t('companion.chartLabel')}</label>
            <select id={ids.chart} value={profileId} aria-describedby={ids.chartNote} disabled={streaming} onChange={(e) => setProfileId(e.target.value)}>
              <option value="">{t('companion.chartNone')}</option>
              {charted.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <p id={ids.chartNote} className="field__hint">
              {t('companion.chartNote')}
            </p>
          </div>
        )}
      </Card>

      <section className="companion-main" aria-label={t('companion.conversation')}>
        {!online && <OfflineNotice />}
        {turns.length === 0 ? (
          <div className="companion__start">
            <h2 id={ids.start} className="t-section">
              {t('companion.suggestionsHeading')}
            </h2>
            <ul className="companion__suggestions" aria-labelledby={ids.start}>
              {suggestions.map((s) => (
                <li key={s}>
                  <button type="button" className="button companion__suggestion" disabled={!online} onClick={() => void ask(t(`companion.suggestion.${s}`))}>
                    {t(`companion.suggestion.${s}`)}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <ol className="companion__turns">
            {turns.map((turn) => (
              <li key={turn.id} className="companion__turn">
                <div className="companion__message companion__message--user">
                  <p className="companion__speaker visually-hidden">{t('companion.you')}</p>
                  <p className="companion__text">{turn.question}</p>
                </div>
                <div className="companion__message companion__message--reply">
                  <p className="companion__speaker t-eyebrow">
                    <SunMark size={14} />
                    {t('companion.companion')}
                  </p>
                  {turn.answer && <p className="companion__text">{turn.answer}</p>}
                  {turn.state === 'streaming' && !turn.answer && (
                    <p className="companion__pending muted" aria-hidden="true">
                      …
                    </p>
                  )}
                  {turn.state === 'refused' && <p className="companion__text">{t('companion.refused')}</p>}
                  {turn.state === 'error' && turn.error && (
                    <Notice tone="error">
                      <p>{t(turn.error.key, turn.error.params)}</p>
                    </Notice>
                  )}
                  {turn.state === 'stopped' && <p className="t-body-sm muted">{t('companion.stopped')}</p>}
                  {turn.state === 'length' && <p className="t-body-sm muted">{t('companion.lengthNote')}</p>}
                  {(turn.model || (turn.signature && !streaming)) && (
                    <div className="companion__meta">
                      {turn.model && (
                        <p className="companion__model t-caption">
                          {t('companion.answeredBy', { model: turn.model === 'offline' ? t('companion.offlineModel') : turn.model })}
                        </p>
                      )}
                      {turn.signature && !streaming && <ReportReply turn={turn} />}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}

        <p role="status" className="visually-hidden">
          {announcement}
        </p>

        <form className="card companion__composer" onSubmit={submit}>
          <div className="field">
            <label htmlFor={ids.question}>{t('companion.questionLabel')}</label>
            <textarea
              id={ids.question}
              ref={input}
              rows={3}
              value={draft}
              maxLength={COMPANION_LIMITS.maxUserChars}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
            />
          </div>
          <div className="companion__actions">
            {turns.length > 0 && !streaming && (
              <Button variant="tertiary" onClick={() => setTurns([])}>
                {t('companion.newConversation')}
              </Button>
            )}
            {streaming ? (
              <Button className="companion__send" onClick={() => abort.current?.abort()}>
                {t('companion.stop')}
              </Button>
            ) : (
              <Button type="submit" variant="primary" className="companion__send" disabled={!draft.trim() || !online}>
                {t('companion.send')}
              </Button>
            )}
          </div>
        </form>
        <div className="companion__notes t-body-sm">
          <p>{t('companion.aiNote')}</p>
          <p>{t(aiProvider ? 'companion.privacyNoteAi' : 'companion.privacyNote')}</p>
        </div>
      </section>

      <Card padding="flush" className="companion-sees">
        <details className="disclosure" onToggle={(e) => setShowContext(e.currentTarget.open)}>
          <summary className="disclosure__summary" id={ids.sees}>
            <span className="disclosure__heading">
              <span className="disclosure__title">{t('companion.seesHeading')}</span>
            </span>
            <Icon name="chevronDown" className="disclosure__chevron" />
          </summary>
          <div className="disclosure__body companion-sees__body">
            <p className="t-body-sm muted">{t('companion.seesLede')}</p>
            <p className="t-body-sm muted">{t('companion.seesLanguage')}</p>
            {showContext && (
              <div className="companion__context" role="region" aria-labelledby={ids.sees} tabIndex={0}>
                <pre>{contextText}</pre>
              </div>
            )}
          </div>
          <ListRow href="/about" icon="about" title={t('method.title')} />
        </details>
      </Card>
    </div>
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
  const ids = { heading: useId(), note: useId() };

  if (state === 'sent') {
    return (
      <p role="status" className="t-caption muted">
        {t('companion.report.sent')}
      </p>
    );
  }
  if (!open) {
    return (
      <Button variant="tertiary" icon="report" className="companion__report-open" onClick={() => setOpen(true)}>
        {t('companion.report.open')}
      </Button>
    );
  }
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setState('sending');
    try {
      await reportCompanionReply(
        { reason, note, question: turn.question, reply: turn.answer, signature: turn.signature!, model: turn.model ?? '', locale },
        { baseUrl: API_URL, credentials: 'include' },
      );
      setState('sent');
    } catch {
      setState('failed');
    }
  };
  return (
    <form className="card card--quiet companion__report" aria-labelledby={ids.heading} onSubmit={send}>
      <h3 id={ids.heading} className="t-subsection">
        {t('companion.report.heading')}
      </h3>
      <p className="t-body-sm muted">{t('companion.report.lede')}</p>
      <ChoiceList
        label={t('companion.report.reasonLabel')}
        name={`reason-${turn.id}`}
        value={reason}
        options={REPORT_REASONS.map((r) => ({ value: r, label: t(`companion.report.reason.${r}`) }))}
        onChange={setReason}
      />
      <div className="field">
        <label htmlFor={ids.note}>{t('companion.report.noteLabel')}</label>
        <textarea id={ids.note} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <p className="t-body-sm muted">{t('companion.report.privacy')}</p>
      {state === 'failed' && (
        <Notice tone="error">
          <p>{t('companion.report.failed')}</p>
        </Notice>
      )}
      <div className="button-row">
        {/* Secondary: "Ask" stays the only primary action on the page (§1.6). */}
        <Button type="submit" disabled={state === 'sending'}>
          {t('companion.report.send')}
        </Button>
        <Button
          variant="tertiary"
          onClick={() => {
            setOpen(false);
            setState('idle');
          }}
        >
          {t('companion.report.cancel')}
        </Button>
      </div>
    </form>
  );
}

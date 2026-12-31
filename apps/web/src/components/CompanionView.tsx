'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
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

  if (!hydrated || nowMs === null) return <div className="card skeleton" aria-busy="true">{t('common.loading')}</div>;

  const header = (
    <div>
      <h1>{t('companion.title')}</h1>
      <p className="lede">{t('companion.lede')}</p>
    </div>
  );

  if (!place) {
    return (
      <div className="stack">
        {header}
        <section className="card" aria-labelledby="companion-place">
          <h2 id="companion-place">{t('ui.choosePlaceTitle')}</h2>
          <p className="lede">{t('companion.needPlace')}</p>
          <PlacePicker onSelect={(pl) => actions.setPreferences({ place: pl })} />
        </section>
      </div>
    );
  }

  const requested = params.get('date');
  const date = isSupportedDate(requested) ? requested : localDateOf(nowMs, place.timeZone);

  let body: ReactNode;
  if (status.kind === 'checking') {
    body = (
      <p role="status" className="card">
        {t('companion.checking')}
      </p>
    );
  } else if (status.kind === 'failed') {
    body = (
      <div className="card stack">
        <p role="alert" className="error-text">
          {t('companion.error.network')}
        </p>
        <div className="row">
          <button
            type="button"
            className="button"
            onClick={() => {
              setStatus({ kind: 'checking' });
              setAttempt((n) => n + 1);
            }}
          >
            {t('common.retry')}
          </button>
        </div>
      </div>
    );
  } else if (!status.available || status.signInRequired) {
    body = (
      <div className="notice stack">
        <p>{t(status.available ? 'companion.error.sign-in' : 'companion.error.unavailable')}</p>
        <p>{t('companion.unavailableLede')}</p>
      </div>
    );
  } else if (status.provider === 'anthropic' && consent !== COMPANION_CONSENT_VERSION) {
    // Questions go to a third-party AI model only after the person has read what is shared.
    body = (
      <section className="card stack" aria-labelledby="companion-consent">
        <h2 id="companion-consent">{t('companion.consent.heading')}</h2>
        <p>{t('companion.consent.text')}</p>
        <p>{t('companion.consent.retention')}</p>
        <div className="row">
          <button type="button" className="button button--primary" onClick={() => actions.setPreferences({ companionConsent: COMPANION_CONSENT_VERSION })}>
            {t('companion.consent.accept')}
          </button>
          <button type="button" className="button" onClick={() => setDeclined(true)}>
            {t('companion.consent.later')}
          </button>
        </div>
        {declined && (
          <p role="status" className="muted">
            {t('companion.consent.declined')}
          </p>
        )}
      </section>
    );
  } else {
    body = (
      <Conversation
        key={`${date}|${place.timeZone}|${place.latitude},${place.longitude}`}
        place={place}
        date={date}
        nowMs={nowMs}
        aiProvider={status.provider === 'anthropic'}
      />
    );
  }

  return (
    <div className="stack">
      {header}
      {body}
    </div>
  );
}

function Conversation({ place, date, nowMs, aiProvider }: { place: Place; date: string; nowMs: number; aiProvider: boolean }) {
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
  const ids = { question: useId(), chart: useId(), chartNote: useId(), sees: useId() };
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
    <>
      <section className="card stack" aria-label={t('companion.conversation')}>
        <p>
          <strong>{t('companion.asking', { date: formatDate(date), place: placeText(place) })}</strong>
        </p>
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

        {turns.length === 0 ? (
          <div className="stack">
            <h2 className="companion__subhead">{t('companion.suggestionsHeading')}</h2>
            <ul className="plain-list companion__suggestions">
              {suggestions.map((s) => (
                <li key={s}>
                  <button type="button" className="button" onClick={() => void ask(t(`companion.suggestion.${s}`))}>
                    {t(`companion.suggestion.${s}`)}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <ol className="plain-list companion__turns">
            {turns.map((turn) => (
              <li key={turn.id} className="stack">
                <div className="companion__message companion__message--user">
                  <p className="companion__speaker">{t('companion.you')}</p>
                  <p className="companion__text">{turn.question}</p>
                </div>
                <div className="companion__message">
                  <p className="companion__speaker">{t('companion.companion')}</p>
                  {turn.answer && <p className="companion__text">{turn.answer}</p>}
                  {turn.state === 'streaming' && !turn.answer && (
                    <p className="muted" aria-hidden="true">
                      …
                    </p>
                  )}
                  {turn.state === 'refused' && <p>{t('companion.refused')}</p>}
                  {turn.state === 'error' && turn.error && (
                    <p className="error-text" role="alert">
                      {t(turn.error.key, turn.error.params)}
                    </p>
                  )}
                  {turn.state === 'stopped' && <p className="muted">{t('companion.stopped')}</p>}
                  {turn.state === 'length' && <p className="muted">{t('companion.lengthNote')}</p>}
                  {turn.model && (
                    <p className="muted companion__model">
                      {t('companion.answeredBy', { model: turn.model === 'offline' ? t('companion.offlineModel') : turn.model })}
                    </p>
                  )}
                  {turn.signature && !streaming && <ReportReply turn={turn} />}
                </div>
              </li>
            ))}
          </ol>
        )}

        <p role="status" className="visually-hidden">
          {announcement}
        </p>

        <form className="stack" onSubmit={submit}>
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
          <div className="row">
            {streaming ? (
              <button type="button" className="button" onClick={() => abort.current?.abort()}>
                {t('companion.stop')}
              </button>
            ) : (
              <button type="submit" className="button button--primary" disabled={!draft.trim()}>
                {t('companion.send')}
              </button>
            )}
            {turns.length > 0 && !streaming && (
              <button type="button" className="button" onClick={() => setTurns([])}>
                {t('companion.newConversation')}
              </button>
            )}
          </div>
        </form>
        <p className="muted">{t('companion.aiNote')}</p>
        <p className="muted">{t(aiProvider ? 'companion.privacyNoteAi' : 'companion.privacyNote')}</p>
      </section>

      <details className="card disclosure" onToggle={(e) => setShowContext(e.currentTarget.open)}>
        <summary id={ids.sees}>{t('companion.seesHeading')}</summary>
        <div className="stack">
          <p className="muted">{t('companion.seesLede')}</p>
          <p className="muted">{t('companion.seesLanguage')}</p>
          {showContext && (
            <div className="companion__context" role="region" aria-labelledby={ids.sees} tabIndex={0}>
              <pre>{contextText}</pre>
            </div>
          )}
          <p>
            <Link href="/about">{t('method.title')}</Link>
          </p>
        </div>
      </details>
    </>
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
  const opener = useRef<HTMLButtonElement>(null);

  if (state === 'sent') {
    return (
      <p role="status" className="muted">
        {t('companion.report.sent')}
      </p>
    );
  }
  if (!open) {
    return (
      <div className="row">
        <button type="button" ref={opener} className="button" onClick={() => setOpen(true)}>
          {t('companion.report.open')}
        </button>
      </div>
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
    <form className="card stack companion__report" aria-labelledby={ids.heading} onSubmit={send}>
      <h3 id={ids.heading}>{t('companion.report.heading')}</h3>
      <p className="muted">{t('companion.report.lede')}</p>
      <fieldset className="stack">
        <legend>{t('companion.report.reasonLabel')}</legend>
        {REPORT_REASONS.map((r) => (
          <label key={r} className="check">
            <input type="radio" name={`reason-${turn.id}`} value={r} checked={reason === r} onChange={() => setReason(r)} />
            {t(`companion.report.reason.${r}`)}
          </label>
        ))}
      </fieldset>
      <div className="field">
        <label htmlFor={ids.note}>{t('companion.report.noteLabel')}</label>
        <textarea id={ids.note} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <p className="muted">{t('companion.report.privacy')}</p>
      {state === 'failed' && (
        <p role="alert" className="error-text">
          {t('companion.report.failed')}
        </p>
      )}
      <div className="row">
        <button type="submit" className="button button--primary" disabled={state === 'sending'}>
          {t('companion.report.send')}
        </button>
        <button
          type="button"
          className="button"
          onClick={() => {
            setOpen(false);
            setState('idle');
          }}
        >
          {t('companion.report.cancel')}
        </button>
      </div>
    </form>
  );
}

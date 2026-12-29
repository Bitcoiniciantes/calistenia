import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ExerciseMedia } from '../components/ExerciseMedia'
import { pub } from '../media'
import {
  completeSet,
  currentExerciseId,
  isFinished,
  restRemainingMs,
  skipItem,
  startSessionWithEntries,
  substitute,
} from '../repo/activeSession'
import type { Repository } from '../repo/Repository'
import type { ActiveSession, Session } from '../repo/types'
import { exerciseById } from '../data/exercises'

interface RunScreenProps {
  session: Session
  repo: Repository
}

function formatCountdown(ms: number): string {
  const s = Math.ceil(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** Anel de progresso do cronômetro (série e hold): compacto (108px) para caber em 100dvh. */
function TimerRing({
  total,
  left,
  label,
}: {
  total: number
  left: number
  label: string
}) {
  const c = 2 * Math.PI * 46
  const safeTotal = Math.max(1, total)
  return (
    <svg
      viewBox="0 0 108 108"
      width="108"
      height="108"
      role="progressbar"
      aria-valuenow={safeTotal - Math.max(0, left)}
      aria-valuemin={0}
      aria-valuemax={safeTotal}
      aria-label={label}
    >
      <circle
        cx="54"
        cy="54"
        r="46"
        fill="none"
        stroke="var(--surface-2)"
        strokeWidth="9"
      />
      <circle
        cx="54"
        cy="54"
        r="46"
        fill="none"
        stroke="var(--green)"
        strokeWidth="9"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (Math.max(0, left) / safeTotal)}
        transform="rotate(-90 54 54)"
      />
      <text
        x="54"
        y="54"
        textAnchor="middle"
        dominantBaseline="central"
        fill="var(--text)"
        fontSize="26"
        fontWeight="800"
        style={{ fontVariantNumeric: 'tabular-nums' }}
      >
        {Math.max(0, left)}s
      </text>
    </svg>
  )
}

/** Janela padrão da série de repetições (s): ao zerar, avança sozinho. */
const DEFAULT_SERIES_SEC = 30
/** Hold padrão (s) quando o exercício substituído vira hold sem holdSec no item. */
const DEFAULT_HOLD_SEC = 30

let sharedCtx: AudioContext | undefined

function audioCtx(): AudioContext | undefined {
  try {
    const w = window as unknown as {
      AudioContext?: typeof AudioContext
      webkitAudioContext?: typeof AudioContext
    }
    const Ctx = w.AudioContext ?? w.webkitAudioContext
    if (!Ctx) return undefined
    sharedCtx ??= new Ctx()
    return sharedCtx
  } catch {
    return undefined
  }
}

/** Tenta liberar o áudio; chamar dentro de toques (gesto do usuário). */
function unlockAudio() {
  try {
    void audioCtx()?.resume?.()?.catch?.(() => undefined)
  } catch {
    /* sem som */
  }
}

async function beep(durationSec = 0.22): Promise<void> {
  try {
    const ctx = audioCtx()
    if (!ctx) return
    await ctx.resume()
    const osc = ctx.createOscillator()
    osc.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + durationSec)
  } catch {
    /* sem som */
  }
}

function countDoneSets(active: ActiveSession): number {
  return active.entries.reduce(
    (acc, e) => acc + e.sets.filter((s) => s.done).length,
    0,
  )
}

export function RunScreen({ session, repo }: RunScreenProps) {
  const [active, setActive] = useState<ActiveSession | null>(null)
  const [resumeOffer, setResumeOffer] = useState<ActiveSession | null>(null)
  const [loadError, setLoadError] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const [holdDeadline, setHoldDeadline] = useState<number | null>(null)
  const [seriesDeadline, setSeriesDeadline] = useState<number | null>(null)
  const [seriesSec, setSeriesSec] = useState(DEFAULT_SERIES_SEC)
  const [restOverride, setRestOverride] = useState<number | undefined>()
  const [done, setDone] = useState(false)
  const [soundOn, setSoundOn] = useState(false)
  const [profileReady, setProfileReady] = useState(false)
  const wasResting = useRef(false)
  const autoStarted = useRef(false)
  const completedTokenRef = useRef<string | null>(null)

  // Wake Lock: tela não apaga durante o treino (quando suportado).
  useEffect(() => {
    let lock: { release?: () => void } | undefined
    const nav = navigator as Navigator & {
      wakeLock?: { request: (t: string) => Promise<unknown> }
    }
    nav.wakeLock?.request('screen').then(
      (l) => {
        lock = l as { release?: () => void }
      },
      () => undefined,
    )
    return () => lock?.release?.()
  }, [])

  // Carrega sessão salva e perfil com tratamento de erro.
  useEffect(() => {
    let cancelled = false
    void repo
      .getActiveSession()
      .then((stored) => {
        if (cancelled) return
        if (
          stored &&
          stored.sessionId === session.id &&
          !isFinished(stored, session)
        ) {
          setResumeOffer(stored)
        } else {
          setActive(startSessionWithEntries(session))
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError('Não foi possível abrir o treino salvo.')
          setActive(startSessionWithEntries(session))
        }
      })
    void repo
      .getProfile()
      .then((p) => {
        if (cancelled) return
        setSoundOn(p?.soundOn === true)
        if (p?.seriesSec) setSeriesSec(p.seriesSec)
        setRestOverride(p?.restSecOverride)
        setProfileReady(true)
      })
      .catch(() => {
        if (!cancelled) setProfileReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [repo, session])

  // Persiste a cada mudança (sobrevive a fechar/recarregar).
  useEffect(() => {
    if (active && !done) {
      void repo.saveActiveSession(active).catch(() => undefined)
    }
  }, [active, done, repo])

  // Tique global de 250 ms para manter countdowns baseados em deadline precisos.
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(t)
  }, [])

  const exerciseId = active ? currentExerciseId(active, session) : undefined
  const exercise = exerciseId ? exerciseById[exerciseId] : undefined
  const item = active ? session.items[active.currentItemIndex] : undefined
  const finished = active ? isFinished(active, session) : false
  const restMs = active ? restRemainingMs(active, now) : 0
  const resting = restMs > 0 && !finished

  const holdTargetSec = item?.holdSec ?? DEFAULT_HOLD_SEC
  const holdLeft =
    holdDeadline === null
      ? null
      : Math.max(0, Math.ceil((holdDeadline - now) / 1000))
  const seriesLeft =
    seriesDeadline === null
      ? null
      : Math.max(0, Math.ceil((seriesDeadline - now) / 1000))

  const startCurrentTimer = useCallback(
    (exType: string | undefined, holdSec: number) => {
      const ts = Date.now()
      setNow(ts)
      if (exType === 'hold') {
        setSeriesDeadline(null)
        setHoldDeadline(ts + holdSec * 1000)
      } else {
        setHoldDeadline(null)
        setSeriesDeadline(ts + seriesSec * 1000)
      }
    },
    [seriesSec],
  )

  const handleComplete = useCallback(() => {
    if (!active || finished) return
    const token = `${active.sessionId}:${active.currentItemIndex}:${active.currentSet}`
    if (completedTokenRef.current === token) return
    completedTokenRef.current = token

    setSeriesDeadline(null)
    setHoldDeadline(null)
    if (soundOn) {
      unlockAudio()
      void beep()
    }

    // Último exercício: sem descanso. Demais: usa override do perfil ou item.restSec do programa.
    const lastItem = active.currentItemIndex === session.items.length - 1
    const next = completeSet(
      active,
      session,
      new Date().toISOString(),
      lastItem ? 0 : restOverride,
    )
    setActive(next)

    if (isFinished(next, session)) {
      const doneSets = countDoneSets(next)
      const durationSec = Math.max(
        0,
        Math.round((Date.now() - Date.parse(next.startedAt)) / 1000),
      )
      const persist =
        doneSets > 0
          ? repo
              .addLog({
                id: `${next.sessionId}-${next.startedAt}`,
                date: next.startedAt,
                sessionId: next.sessionId,
                entries: next.entries,
                durationSec,
              })
              .then(() => repo.clearActiveSession())
          : repo.clearActiveSession()
      void persist.catch(() => undefined)
      setDone(true)
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(200)
        } catch {
          /* sem vibração */
        }
      }
    } else if (lastItem) {
      const nextEx = exerciseById[currentExerciseId(next, session) ?? '']
      const nextHold = session.items[next.currentItemIndex]?.holdSec ?? DEFAULT_HOLD_SEC
      window.setTimeout(() => startCurrentTimer(nextEx?.type, nextHold), 0)
    }
  }, [active, finished, repo, session, restOverride, soundOn, startCurrentTimer])

  // Libera trava de conclusão quando avança de série/exercício.
  useEffect(() => {
    if (!active) return
    const currentToken = `${active.sessionId}:${active.currentItemIndex}:${active.currentSet}`
    if (completedTokenRef.current !== currentToken) {
      completedTokenRef.current = null
    }
  }, [active])

  // Fim do descanso: bipe (se ativado) + vibração + auto-início da próxima série.
  useEffect(() => {
    if (wasResting.current && !resting && !finished && active && !done) {
      if (soundOn) void beep()
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(200)
        } catch {
          /* sem vibração */
        }
      }
      const t = window.setTimeout(() => {
        startCurrentTimer(exercise?.type, holdTargetSec)
      }, 0)
      wasResting.current = resting
      return () => window.clearTimeout(t)
    }
    wasResting.current = resting
  }, [resting, finished, active, done, soundOn, exercise?.type, holdTargetSec, startCurrentTimer])

  // Entrada no treino: 1ª série começa sozinha uma única vez por montagem.
  useEffect(() => {
    if (autoStarted.current) return
    if (!active || !profileReady || finished || resting || done) return
    if (holdDeadline !== null || seriesDeadline !== null) return
    autoStarted.current = true
    const t = window.setTimeout(() => {
      startCurrentTimer(exercise?.type, holdTargetSec)
    }, 0)
    return () => window.clearTimeout(t)
  }, [
    active,
    profileReady,
    finished,
    resting,
    done,
    holdDeadline,
    seriesDeadline,
    exercise?.type,
    holdTargetSec,
    startCurrentTimer,
  ])

  // Conclusão disparada em efeito puro quando o deadline é atingido (StrictMode-safe).
  useEffect(() => {
    if (resting || finished || done) return
    if (seriesDeadline !== null && now >= seriesDeadline) {
      const t = window.setTimeout(handleComplete, 0)
      return () => window.clearTimeout(t)
    }
    if (holdDeadline !== null && now >= holdDeadline) {
      const t = window.setTimeout(handleComplete, 0)
      return () => window.clearTimeout(t)
    }
  }, [now, seriesDeadline, holdDeadline, resting, finished, done, handleComplete])

  async function toggleSound() {
    const next = !soundOn
    setSoundOn(next)
    if (next) {
      unlockAudio()
      void beep(0.12)
    }
    const profile = (await repo.getProfile()) ?? {
      startingPoints: {},
      equipment: [] as string[],
      daysPerWeek: 3,
      goal: 'strength',
    }
    await repo.saveProfile({ ...profile, soundOn: next })
  }

  // Durante o descanso, `completeSet` já avançou `active` para o próximo exercício/série.
  const nextPreview = useMemo(() => {
    if (!active || finished || !exercise || !item) return undefined
    return `${exercise.namePt} · Série ${active.currentSet}/${item.sets}`
  }, [active, finished, exercise, item])

  const nextThumb = useMemo(() => {
    if (!active || finished || !exercise) return undefined
    return exercise.media.frames?.[0]
  }, [active, finished, exercise])

  function handleSubstitute(toExerciseId: string) {
    if (!active) return
    setSeriesDeadline(null)
    setHoldDeadline(null)
    setActive(substitute(active, session, toExerciseId))
  }

  function handleSkipExercise() {
    if (!active) return
    const ok =
      typeof window === 'undefined' ||
      typeof window.confirm !== 'function' ||
      window.confirm('Pular este exercício?')
    if (!ok) return
    setHoldDeadline(null)
    setSeriesDeadline(null)
    const next = skipItem(active, session)
    setActive(next)
    if (isFinished(next, session)) {
      const doneSets = countDoneSets(next)
      if (doneSets > 0) {
        const durationSec = Math.max(
          0,
          Math.round((Date.now() - Date.parse(next.startedAt)) / 1000),
        )
        void repo
          .addLog({
            id: `${next.sessionId}-${next.startedAt}`,
            date: next.startedAt,
            sessionId: next.sessionId,
            entries: next.entries,
            durationSec,
          })
          .then(() => repo.clearActiveSession())
          .catch(() => undefined)
      } else {
        void repo.clearActiveSession().catch(() => undefined)
      }
      setDone(true)
    }
  }

  if (resumeOffer && !active) {
    return (
      <div className="app-shell items-center justify-center gap-4 p-6 text-center">
        <h1 className="text-xl font-bold">Retomar treino?</h1>
        <p className="text-sm">
          Exercício {resumeOffer.currentItemIndex + 1} de {session.items.length},
          série {resumeOffer.currentSet}.
        </p>
        <button
          type="button"
          className="btn-primary w-full"
          style={{ color: 'var(--on-green)' }}
          onClick={() => {
            setActive(resumeOffer)
            setResumeOffer(null)
          }}
        >
          Retomar treino
        </button>
        <button
          type="button"
          className="btn-secondary w-full"
          onClick={() => {
            setActive(startSessionWithEntries(session))
            setResumeOffer(null)
          }}
        >
          Recomeçar
        </button>
        <Link to="/" className="touch-target text-sm underline opacity-80">
          Voltar ao início
        </Link>
      </div>
    )
  }

  if (done || (active && finished)) {
    const totalSets = active ? countDoneSets(active) : 0
    return (
      <div className="app-shell items-center justify-center gap-4 p-6 text-center">
        <h1 className="screen-title">
          {totalSets > 0 ? 'Parabéns! Treino concluído!' : 'Treino encerrado'}
        </h1>
        <p className="tnum text-sm opacity-80">
          {totalSets > 0
            ? `${totalSets} séries registradas no histórico local.`
            : 'Nenhuma série concluída — não foi registrado no histórico.'}
        </p>
        <Link
          to="/"
          className="btn-primary w-full"
          style={{ color: 'var(--on-green)' }}
        >
          Voltar ao início
        </Link>
      </div>
    )
  }

  if (!active || !item || !exercise) {
    return (
      <div className="app-shell items-center justify-center gap-3 p-6 text-center">
        <p>{loadError || 'Carregando treino…'}</p>
        <Link to="/" className="text-sm underline opacity-80">
          Voltar ao início
        </Link>
      </div>
    )
  }

  const easier = exercise.prevId ? exerciseById[exercise.prevId] : undefined
  const harder = exercise.nextId ? exerciseById[exercise.nextId] : undefined
  const target =
    exercise.type === 'hold'
      ? `Segure ${holdTargetSec}s`
      : `${item.reps ?? 10} repetições`

  return (
    <div className="run-screen app-shell">
      <div className="run-media">
        <ExerciseMedia
          key={exercise.id}
          frames={exercise.media.frames}
          alt={`Demonstração de ${exercise.namePt}`}
          exerciseName={exercise.namePt}
          cues={exercise.cues}
        />
      </div>

      <div className="run-body">
        {loadError && (
          <p role="alert" className="text-center text-xs" style={{ color: 'var(--orange)' }}>
            {loadError}
          </p>
        )}

        <div>
          <div className="run-title-row">
            <Link
              to="/"
              title="Sair (o treino fica salvo e dá para retomar)"
              className="run-exit-link"
            >
              ‹ Sair
            </Link>
            <h1 className="run-title">{exercise.namePt}</h1>
            <button
              type="button"
              onClick={() => void toggleSound()}
              aria-pressed={soundOn}
              aria-label={soundOn ? 'Som ligado' : 'Som desligado'}
              title={soundOn ? 'Som ligado' : 'Som desligado'}
              className={`run-bell-btn ${soundOn ? 'run-bell-btn--on' : ''}`}
            >
              <svg
                viewBox="0 0 24 24"
                width="19"
                height="19"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                {!soundOn && (
                  <path d="M3.5 3.5 20.5 20.5" stroke="#ef4444" strokeWidth={2.4} />
                )}
              </svg>
            </button>
          </div>
          <div className="mt-1.5 flex flex-wrap justify-center gap-1.5">
            <span
              className="tnum rounded-full px-2.5 py-0.5 text-xs font-bold"
              style={{ background: 'var(--surface-2)' }}
            >
              {active.currentItemIndex + 1}/{session.items.length}
            </span>
            <span
              className="tnum rounded-full px-2.5 py-0.5 text-xs font-bold"
              style={{ background: 'var(--green)', color: 'var(--on-green)' }}
            >
              Série {active.currentSet}/{item.sets}
            </span>
            <span
              className="rounded-full px-2.5 py-0.5 text-xs font-semibold opacity-80"
              style={{ background: 'var(--surface-2)' }}
            >
              {target}
            </span>
          </div>
        </div>

        <div className="flex flex-col items-center justify-center">
          {resting ? (
            <div
              className="card flex w-full flex-col items-center gap-1.5 p-3 text-center"
              data-testid="rest-panel"
            >
              <p className="text-sm font-bold">Descanse…</p>
              <p className="tnum text-4xl leading-none font-bold" data-testid="rest-countdown">
                {formatCountdown(restMs)}
              </p>
              {(nextPreview ?? nextThumb) && (
                <p className="flex items-center gap-2 text-xs">
                  {nextThumb && (
                    <img
                      src={pub(nextThumb)}
                      alt=""
                      aria-hidden="true"
                      className="h-10 w-10 rounded-lg object-cover"
                    />
                  )}
                  <span className="opacity-80">
                    Próximo: {nextPreview ?? 'próxima série'}
                  </span>
                </p>
              )}
              <div className="mt-1 flex w-full gap-2">
                <button
                  type="button"
                  className="btn-primary flex-1 !min-h-[42px] text-sm"
                  style={{ color: 'var(--on-green)' }}
                  onClick={() =>
                    setActive((prev) =>
                      prev?.restEndsAt ? { ...prev, restEndsAt: undefined } : prev,
                    )
                  }
                >
                  Pular descanso
                </button>
                <button
                  type="button"
                  className="btn-secondary !min-h-[42px] px-3 text-sm"
                  onClick={() =>
                    setActive((prev) =>
                      prev?.restEndsAt
                        ? {
                            ...prev,
                            restEndsAt: new Date(
                              Date.parse(prev.restEndsAt) + 15000,
                            ).toISOString(),
                          }
                        : prev,
                    )
                  }
                >
                  +15 s
                </button>
              </div>
            </div>
          ) : exercise.type === 'hold' ? (
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                aria-label={
                  holdLeft === null
                    ? `Iniciar ${holdTargetSec}s`
                    : `${holdLeft}s… (concluir)`
                }
                className="rounded-full"
                onClick={() => {
                  if (holdLeft === null) {
                    if (soundOn) unlockAudio()
                    startCurrentTimer('hold', holdTargetSec)
                  } else {
                    handleComplete()
                  }
                }}
              >
                <TimerRing
                  total={holdTargetSec}
                  left={holdLeft ?? holdTargetSec}
                  label={
                    holdLeft === null
                      ? `Segure ${holdTargetSec}s`
                      : `Faltam ${holdLeft}s`
                  }
                />
              </button>
              <div className="flex items-center gap-2">
                {holdLeft !== null ? (
                  <>
                    <button
                      type="button"
                      className="h-9 rounded-xl px-4 text-xs font-bold"
                      style={{ background: 'var(--surface-2)' }}
                      onClick={() => setHoldDeadline(null)}
                    >
                      Parar
                    </button>
                    <button
                      type="button"
                      className="h-9 rounded-xl px-4 text-xs font-bold"
                      style={{ background: 'var(--green)', color: 'var(--on-green)' }}
                      onClick={handleComplete}
                    >
                      Concluir
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="h-9 rounded-xl px-5 text-xs font-bold"
                    style={{ background: 'var(--green)', color: 'var(--on-green)' }}
                    onClick={() => {
                      if (soundOn) unlockAudio()
                      startCurrentTimer('hold', holdTargetSec)
                    }}
                  >
                    Iniciar
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                aria-label={
                  seriesLeft === null
                    ? `Iniciar a série (${seriesSec}s)`
                    : `${seriesLeft}s… (concluir)`
                }
                className="rounded-full"
                onClick={() => {
                  if (seriesLeft === null) {
                    if (soundOn) unlockAudio()
                    startCurrentTimer('reps', holdTargetSec)
                  } else {
                    handleComplete()
                  }
                }}
              >
                <TimerRing
                  total={seriesSec}
                  left={seriesLeft ?? seriesSec}
                  label={
                    seriesLeft === null
                      ? `Série de ${seriesSec} segundos`
                      : `Faltam ${seriesLeft}s`
                  }
                />
              </button>
              <div className="flex items-center gap-2">
                {seriesLeft !== null ? (
                  <>
                    <button
                      type="button"
                      className="h-9 rounded-xl px-4 text-xs font-bold"
                      style={{ background: 'var(--surface-2)' }}
                      onClick={() => setSeriesDeadline(null)}
                    >
                      Parar
                    </button>
                    <button
                      type="button"
                      className="h-9 rounded-xl px-4 text-xs font-bold"
                      style={{ background: 'var(--green)', color: 'var(--on-green)' }}
                      onClick={handleComplete}
                    >
                      Concluir série
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="h-9 rounded-xl px-5 text-xs font-bold"
                    style={{ background: 'var(--green)', color: 'var(--on-green)' }}
                    onClick={() => {
                      if (soundOn) unlockAudio()
                      startCurrentTimer('reps', holdTargetSec)
                    }}
                  >
                    Iniciar série
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <div className="run-footer-actions">
            <button
              type="button"
              disabled={!easier}
              title={
                easier
                  ? `Trocar por ${easier.namePt}`
                  : 'Sem regressão: já é o mais fácil'
              }
              className="run-footer-btn"
              onClick={() => easier && handleSubstitute(easier.id)}
            >
              Mais fácil
            </button>
            <button
              type="button"
              disabled={!harder}
              title={
                harder
                  ? `Trocar por ${harder.namePt}`
                  : 'Sem progressão: já é o mais difícil'
              }
              className="run-footer-btn"
              onClick={() => harder && handleSubstitute(harder.id)}
            >
              Mais difícil
            </button>
            <button
              type="button"
              className="run-footer-btn"
              onClick={handleSkipExercise}
            >
              Pular
            </button>
          </div>
          <details className="text-center">
            <summary className="cursor-pointer text-xs font-medium opacity-75">
              Dicas e erros comuns
            </summary>
            <div className="mt-1.5 max-h-24 overflow-y-auto text-left text-xs opacity-85">
              <ul className="list-disc pl-5">
                {exercise.cues.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
              <ul className="mt-1 list-disc pl-5">
                {exercise.commonMistakes.map((m) => (
                  <li key={m}>Evite: {m}</li>
                ))}
              </ul>
            </div>
          </details>
        </div>
      </div>
    </div>
  )
}

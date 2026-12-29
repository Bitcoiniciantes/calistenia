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

/** Anel de progresso do cronômetro (série e hold): segundos grandes no centro. */
function TimerRing({
  total,
  left,
  label,
}: {
  total: number
  left: number
  label: string
}) {
  const c = 2 * Math.PI * 52
  const safeTotal = Math.max(1, total)
  return (
    <svg
      viewBox="0 0 120 120"
      width="148"
      height="148"
      role="progressbar"
      aria-valuenow={safeTotal - Math.max(0, left)}
      aria-valuemin={0}
      aria-valuemax={safeTotal}
      aria-label={label}
    >
      <circle
        cx="60"
        cy="60"
        r="52"
        fill="none"
        stroke="var(--surface-2)"
        strokeWidth="10"
      />
      <circle
        cx="60"
        cy="60"
        r="52"
        fill="none"
        stroke="var(--green)"
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (Math.max(0, left) / safeTotal)}
        transform="rotate(-90 60 60)"
      />
      <text
        x="60"
        y="60"
        textAnchor="middle"
        dominantBaseline="central"
        fill="var(--text)"
        fontSize="30"
        fontWeight="700"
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
      <div className="flex items-center justify-between px-4 pt-2">
        <Link
          to="/"
          title="Sair (o treino fica salvo e dá para retomar)"
          className="touch-target text-sm font-semibold underline opacity-80"
        >
          ‹ Sair
        </Link>
        <button
          type="button"
          onClick={() => void toggleSound()}
          aria-pressed={soundOn}
          className="touch-target rounded-xl px-3 text-xs font-semibold"
          style={{ background: 'var(--surface-2)' }}
        >
          Som: {soundOn ? 'ligado' : 'desligado'}
        </button>
      </div>
      <div className="run-media">
        <ExerciseMedia
          key={exercise.id}
          frames={exercise.media.frames}
          alt={`Demonstração de ${exercise.namePt}`}
          exerciseName={exercise.namePt}
          cues={exercise.cues}
        />
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        {loadError && (
          <p role="alert" className="text-xs" style={{ color: 'var(--orange)' }}>
            {loadError}
          </p>
        )}
        <div>
          <h1 className="text-[22px] leading-tight font-bold">
            {exercise.namePt}
          </h1>
          <div className="mt-1.5 flex gap-1.5">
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

        {resting ? (
          <div
            className="card flex flex-col items-center gap-1 p-4 text-center"
            data-testid="rest-panel"
          >
            <p className="text-lg font-bold">Descanse…</p>
            <p className="tnum text-5xl font-bold" data-testid="rest-countdown">
              {formatCountdown(restMs)}
            </p>
            <p className="caption">respire e prepare a próxima</p>
            {(nextPreview ?? nextThumb) && (
              <p className="mt-1 flex items-center gap-2 text-sm">
                {nextThumb && (
                  <img
                    src={pub(nextThumb)}
                    alt=""
                    aria-hidden="true"
                    className="h-12 w-12 rounded-xl object-cover"
                  />
                )}
                <span className="opacity-80">
                  Próximo: {nextPreview ?? 'próxima série'}
                </span>
              </p>
            )}
            <div className="mt-2 flex w-full gap-2">
              <button
                type="button"
                className="btn-primary flex-1"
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
                className="btn-secondary px-4"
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
          <div className="flex flex-col items-center gap-1">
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
            <p className="text-sm font-semibold opacity-80">
              {holdLeft === null
                ? `Iniciar ${holdTargetSec}s`
                : `${holdLeft}s… (concluir)`}
            </p>
            {holdLeft !== null && (
              <button
                type="button"
                className="touch-target rounded-xl px-4 text-sm font-semibold"
                style={{ background: 'var(--surface-2)' }}
                onClick={() => setHoldDeadline(null)}
              >
                Parar
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-1">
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
            <p className="text-sm font-semibold opacity-80">
              {seriesLeft === null
                ? `Iniciar a série (${seriesSec}s)`
                : `${seriesLeft}s… (concluir)`}
            </p>
            {seriesLeft !== null && (
              <button
                type="button"
                className="touch-target rounded-xl px-4 text-sm font-semibold"
                style={{ background: 'var(--surface-2)' }}
                onClick={() => setSeriesDeadline(null)}
              >
                Parar
              </button>
            )}
          </div>
        )}

        <div className="flex gap-2">
          <button
            type="button"
            disabled={!easier}
            title={
              easier
                ? `Trocar por ${easier.namePt}`
                : 'Sem regressão: já é o mais fácil'
            }
            className="touch-target min-w-0 flex-1 rounded-xl px-2 text-sm font-semibold disabled:opacity-40"
            style={{ background: 'var(--surface-2)' }}
            onClick={() => easier && handleSubstitute(easier.id)}
          >
            {easier
              ? `Mais fácil: ${easier.namePt}`
              : 'Mais fácil (já é o mais fácil)'}
          </button>
          <button
            type="button"
            disabled={!harder}
            title={
              harder
                ? `Trocar por ${harder.namePt}`
                : 'Sem progressão: já é o mais difícil'
            }
            className="touch-target min-w-0 flex-1 rounded-xl px-2 text-sm font-semibold disabled:opacity-40"
            style={{ background: 'var(--surface-2)' }}
            onClick={() => harder && handleSubstitute(harder.id)}
          >
            {harder
              ? `Mais difícil: ${harder.namePt}`
              : 'Mais difícil (já é o mais difícil)'}
          </button>
          <button
            type="button"
            className="touch-target rounded-xl px-3 text-sm font-semibold"
            style={{ background: 'var(--surface-2)' }}
            onClick={handleSkipExercise}
          >
            Pular exercício
          </button>
        </div>

        <details>
          <summary className="touch-target text-sm font-medium">
            Dicas e erros comuns
          </summary>
          <ul className="list-disc pl-5 text-sm">
            {exercise.cues.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <ul className="list-disc pl-5 text-sm">
            {exercise.commonMistakes.map((m) => (
              <li key={m}>Evite: {m}</li>
            ))}
          </ul>
        </details>
      </div>
    </div>
  )
}

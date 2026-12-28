import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { exerciseById } from '../data/exercises'
import { programById } from '../data/programs'
import { pub } from '../media'
import type { Repository } from '../repo/Repository'
import type {
  ActiveSession,
  Exercise,
  Session,
  UserProfile,
  WorkoutLog,
} from '../repo/types'
import { calcStreak, getNextProgramSession } from '../repo/training'

const DOW = ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB', 'DOM']

const LEVELS = [
  {
    id: 'novato',
    label: 'Novato',
    subtitle: 'Estou começando',
    programId: 'desafio-28d',
    image: '/media/wall-pushup-1.webp',
  },
  {
    id: 'iniciante',
    label: 'Iniciante',
    subtitle: 'Já me mexo um pouco',
    programId: 'iniciante-3d',
    image: '/media/pushup-1.webp',
  },
  {
    id: 'intermediario',
    label: 'Intermediário',
    subtitle: 'Treino com frequência',
    programId: 'intermediario-4d',
    image: '/media/pike-pushup-1.webp',
  },
  {
    id: 'avancado',
    label: 'Avançado',
    subtitle: 'Quero desafio',
    programId: 'avancado-6d',
    image: '/media/archer-pushup-1.webp',
  },
] as const

const PILLAR_PT: Record<string, string> = {
  push: 'Empurrar',
  pull: 'Puxar',
  legs: 'Pernas',
  core: 'Core',
  skill: 'Habilidade',
  mobility: 'Mobilidade',
}

interface WeekDay {
  dow: string
  day: number
  trained: boolean
  isToday: boolean
  isFuture: boolean
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

function cleanName(name: string): string {
  return name.replace(/\s*>\s*$/, '')
}

function sessionTitlePt(title: string): string {
  return title
    .replace(/^Full body\b/i, 'Corpo inteiro')
    .replace(/^Push\b/i, 'Empurrar')
    .replace(/^Pull\b/i, 'Puxar')
}

function formatMuscles(ex: Exercise): string {
  if (ex.muscles.length === 0) return PILLAR_PT[ex.pillar] ?? ex.pillar
  const joined = ex.muscles.slice(0, 2).join(' e ')
  return joined.charAt(0).toUpperCase() + joined.slice(1)
}

function estimateMinutes(session: Session): number {
  const sec = session.items.reduce((acc, item) => {
    const work = item.holdSec ?? 35
    return acc + item.sets * (work + item.restSec)
  }, 0)
  return Math.max(1, Math.round(sec / 60))
}

function findSessionTitle(sessionId: string): string {
  for (const p of Object.values(programById)) {
    const found = p.sessions.find((s) => s.id === sessionId)
    if (found) return sessionTitlePt(found.title)
  }
  return sessionId
}

function pickTodaySession(
  programId: string,
  logs: { sessionId: string }[] = [],
): Session {
  const prog = programById[programId] ?? programById['iniciante-3d']!
  return getNextProgramSession(prog, logs)
}

function levelLabelForProgram(programId: string): string {
  return LEVELS.find((l) => l.programId === programId)?.label ?? 'Iniciante'
}

/** Hoje: saudação, streak, semana, escolha de nível, card de destaque e lista. */
export function Hoje({ repo }: { repo: Repository }) {
  const [profile, setProfile] = useState<UserProfile | undefined>()
  const [logs, setLogs] = useState<WorkoutLog[]>([])
  const [activeSession, setActiveSession] = useState<ActiveSession | undefined>()
  const [streak, setStreak] = useState(0)
  const [week, setWeek] = useState<WeekDay[]>([])
  const [loadError, setLoadError] = useState('')
  const [programId, setProgramId] = useState<string>('iniciante-3d')
  const workoutCardRef = useRef<HTMLElement>(null)
  const [session, setSession] = useState<Session>(() =>
    pickTodaySession('iniciante-3d'),
  )

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const [loadedProfile, loadedLogs, loadedActive] = await Promise.all([
          repo.getProfile(),
          repo.listLogs(),
          repo.getActiveSession(),
        ])
        if (cancelled) return
        const pid =
          loadedProfile?.activeProgramId &&
          programById[loadedProfile.activeProgramId]
            ? loadedProfile.activeProgramId
            : 'iniciante-3d'
        setProfile(loadedProfile)
        setLogs(loadedLogs)
        setActiveSession(loadedActive)
        setProgramId(pid)
        setSession(pickTodaySession(pid, loadedLogs))
        setStreak(calcStreak(loadedLogs.map((l) => l.date)))

        const trainedDays = new Set(
          loadedLogs.map((l) => new Date(l.date).toDateString()),
        )
        const now = new Date()
        const monday = new Date(now)
        monday.setDate(now.getDate() - ((now.getDay() + 6) % 7))
        const days: WeekDay[] = []
        for (let k = 0; k < 7; k += 1) {
          const d = new Date(monday)
          d.setDate(monday.getDate() + k)
          days.push({
            dow: DOW[k]!,
            day: d.getDate(),
            trained: trainedDays.has(d.toDateString()),
            isToday: sameDay(d, now),
            isFuture: d > now && !sameDay(d, now),
          })
        }
        setWeek(days)
      } catch {
        if (!cancelled) {
          setLoadError('Não foi possível carregar seu histórico local.')
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [repo])

  async function selectLevel(nextProgramId: string) {
    setProgramId(nextProgramId)
    setSession(pickTodaySession(nextProgramId, logs))
    requestAnimationFrame(() => {
      workoutCardRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      })
    })
    const nextProfile: UserProfile = {
      ...(profile ?? {
        startingPoints: {},
        equipment: [],
        daysPerWeek: 3,
        goal: 'strength',
      }),
      activeProgramId: nextProgramId,
    }
    setProfile(nextProfile)
    try {
      await repo.saveProfile(nextProfile)
    } catch {
      /* mantém estado local se storage falhar */
    }
  }

  const todayLog = logs.find(
    (l) =>
      l.sessionId === session.id && sameDay(new Date(l.date), new Date()),
  )
  const isInProgress = activeSession?.sessionId === session.id
  const otherActiveSession =
    activeSession && activeSession.sessionId !== session.id
      ? activeSession
      : undefined
  const totalSets = session.items.reduce((acc, i) => acc + i.sets, 0)
  const estMin = estimateMinutes(session)
  const doneSets =
    todayLog?.entries.reduce(
      (acc, e) => acc + e.sets.filter((s) => s.done).length,
      0,
    ) ?? 0
  const doneMin = todayLog ? Math.max(1, Math.round(todayLog.durationSec / 60)) : 0
  const levelLabel = levelLabelForProgram(programId)
  const todayLong = new Date().toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })

  const streakText =
    streak === 1 ? '1 dia seguido' : `${streak} dias seguidos`
  const ctaLabel = isInProgress
    ? 'Continuar treino'
    : todayLog
      ? 'Refazer treino'
      : 'Começar treino'

  return (
    <>
      <main className="hoje-shell">
        <section className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-2xl leading-tight font-extrabold tracking-tight">
              Bora treinar!
            </h1>
            <p className="caption mt-0.5">{todayLong}</p>
          </div>
          <span
            data-testid="streak"
            className={`hoje-streak tnum ${
              streak > 0 ? 'hoje-streak--active' : 'hoje-streak--zero'
            }`}
            title={streakText}
          >
            {streak > 0 && (
              <svg
                viewBox="0 0 24 24"
                width="13"
                height="13"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M12 2.5c-2.7 4.2-5.5 6.3-5.5 10.5a5.5 5.5 0 0 0 11 0c0-1.5-.5-2.8-1.2-4-.4 1-1 1.9-2 2.6.3-2.9-.6-6.3-2.3-9.1Z" />
              </svg>
            )}
            {streakText}
          </span>
        </section>

        <section className="hoje-week" aria-label="Semana">
          {week.map((d) => (
            <span
              key={d.dow}
              title={
                d.trained ? 'Treinou' : d.isFuture ? 'Dia futuro' : 'Sem treino'
              }
              className={`hoje-day ${d.trained ? 'hoje-day--done' : ''} ${
                d.isToday ? 'hoje-day--today' : ''
              } ${d.isFuture ? 'hoje-day--future' : ''}`}
            >
              <span className="hoje-day-dow">{d.dow}</span>
              <span className="hoje-day-num tnum">
                {d.trained ? (
                  <svg
                    viewBox="0 0 24 24"
                    width="15"
                    height="15"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={3}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-label="Treinou"
                    role="img"
                  >
                    <path d="M4.5 12.5 10 18 19.5 6.5" />
                  </svg>
                ) : (
                  d.day
                )}
              </span>
            </span>
          ))}
        </section>

        {loadError && (
          <p role="alert" className="card p-3 text-sm" style={{ color: 'var(--orange)' }}>
            {loadError}
          </p>
        )}

        {otherActiveSession && (
          <div
            role="status"
            className="card flex items-center justify-between gap-3 p-3"
            style={{ borderColor: 'rgba(255, 138, 31, 0.45)' }}
          >
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase" style={{ color: 'var(--orange)' }}>
                Treino em andamento
              </p>
              <p className="truncate text-sm font-semibold">
                {findSessionTitle(otherActiveSession.sessionId)}
              </p>
            </div>
            <Link
              to={`/execucao/${otherActiveSession.sessionId}`}
              className="touch-target shrink-0 rounded-xl px-3 flex items-center text-xs font-bold"
              style={{ background: 'var(--green)', color: 'var(--on-green)' }}
            >
              Retomar
            </Link>
          </div>
        )}

        <section className="flex flex-col gap-2">
          <h2 className="text-base font-bold">Escolha seu nível</h2>
          <div
            className="hoje-levels"
            role="group"
            aria-label="Escolha seu nível"
          >
            {LEVELS.map((lvl) => {
              const active = programId === lvl.programId
              return (
                <button
                  key={lvl.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => void selectLevel(lvl.programId)}
                  className="hoje-level-card"
                >
                  <div className="hoje-level-thumb">
                    <img src={pub(lvl.image)} alt="" loading="lazy" />
                    {active && (
                      <span className="hoje-level-badge">ATIVO</span>
                    )}
                  </div>
                  <div className="hoje-level-body">
                    <span className="hoje-level-title">{lvl.label}</span>
                    <span className="hoje-level-sub">{lvl.subtitle}</span>
                  </div>
                </button>
              )
            })}
          </div>
        </section>

        <section
          ref={workoutCardRef}
          className="hoje-hero"
          aria-label="Treino de hoje"
        >
          <span className="hoje-hero-kicker">
            Treino de hoje · {levelLabel}
          </span>
          <h2 className="hoje-hero-title">{sessionTitlePt(session.title)}</h2>
          <p className="hoje-hero-meta tnum">
            {session.items.length} exercícios · {totalSets} séries · ~{estMin}{' '}
            min
          </p>
          {isInProgress && (
            <span className="hoje-hero-status hoje-hero-status--progress">
              Treino em andamento
            </span>
          )}
          {!isInProgress && todayLog && (
            <span className="hoje-hero-status hoje-hero-status--done tnum">
              ✓ Concluído hoje ({doneSets} séries · {doneMin} min)
            </span>
          )}
        </section>

        <section className="flex flex-col gap-2.5">
          <h2 className="text-base font-bold">
            Exercícios do treino ({session.items.length})
          </h2>
          <ul className="hoje-exercise-list">
            {session.items.map((item, idx) => {
              const ex = exerciseById[item.exerciseId]
              if (!ex) return null
              const thumb = ex.media.thumb ?? ex.media.frames?.[0] ?? '/media/placeholder.svg'
              const prescription =
                item.holdSec !== undefined
                  ? `${item.sets} séries · ${item.holdSec} s`
                  : `${item.sets} séries · ${item.reps ?? 0} repetições`
              return (
                <li key={`${item.exerciseId}-${idx}`}>
                  <Link
                    to={`/exercicio/${ex.id}`}
                    className="hoje-exercise-card"
                  >
                    <div className="hoje-exercise-thumb">
                      <img
                        src={pub(thumb)}
                        alt={cleanName(ex.namePt)}
                        loading="lazy"
                      />
                      <span className="hoje-exercise-num tnum">
                        {idx + 1}
                      </span>
                    </div>
                    <div className="hoje-exercise-info">
                      <p className="hoje-exercise-name">
                        {cleanName(ex.namePt)}
                      </p>
                      <p className="hoje-exercise-meta tnum">{prescription}</p>
                      <span className="hoje-exercise-pill">
                        {formatMuscles(ex)}
                      </span>
                    </div>
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>
      </main>

      <div className="hoje-cta-wrap">
        <Link to={`/execucao/${session.id}`} className="hoje-cta-btn">
          <svg
            viewBox="0 0 24 24"
            width="17"
            height="17"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M7 4.8v14.4c0 .8.9 1.3 1.6.9l11.3-7.2c.6-.4.6-1.4 0-1.8L8.6 3.9c-.7-.4-1.6.1-1.6.9Z" />
          </svg>
          {ctaLabel}
        </Link>
      </div>
    </>
  )
}

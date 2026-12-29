import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { exerciseById } from '../data/exercises'
import { programById, programs } from '../data/programs'
import { pub } from '../media'
import type { Repository } from '../repo/Repository'
import { challengeUnlocked } from '../repo/training'
import type { UserProfile } from '../repo/types'

const PROGRAM_META: Record<string, { badge: string; image: string; unit: string }> = {
  'desafio-28d': {
    badge: 'Novato',
    image: '/media/wall-pushup-1.webp',
    unit: 'sessões',
  },
  'iniciante-3d': {
    badge: 'Iniciante',
    image: '/media/pushup-1.webp',
    unit: 'fichas',
  },
  'intermediario-4d': {
    badge: 'Intermediário',
    image: '/media/pike-pushup-1.webp',
    unit: 'fichas',
  },
  'avancado-6d': {
    badge: 'Avançado',
    image: '/media/archer-pushup-1.webp',
    unit: 'fichas',
  },
}

export function Programas({ repo }: { repo: Repository }) {
  const [activeId, setActiveId] = useState<string | undefined>()
  const [sessionIds, setSessionIds] = useState<string[]>([])

  useEffect(() => {
    void repo.getProfile().then((p) => setActiveId(p?.activeProgramId))
    void repo.listLogs().then((logs) => setSessionIds(logs.map((l) => l.sessionId)))
  }, [repo])

  return (
    <div className="app-shell gap-3 p-4">
      <h1 className="screen-title">Programas</h1>
      <ul className="flex flex-col gap-3">
        {programs.map((p) => {
          const meta = PROGRAM_META[p.id] ?? {
            badge: `Nível ${p.level}`,
            image: '/media/placeholder.svg',
            unit: 'fichas',
          }
          const active = activeId === p.id
          const isChallenge = p.id === 'desafio-28d'
          const unlocked = isChallenge
            ? challengeUnlocked(
                p.id,
                sessionIds.map((sessionId) => ({ sessionId })),
                p.sessions.length,
              )
            : 0
          const doneCount = isChallenge
            ? p.sessions.filter((s) => sessionIds.includes(s.id)).length
            : 0

          return (
            <li
              key={p.id}
              className="card overflow-hidden"
              style={
                active
                  ? { border: '2px solid var(--green)' }
                  : undefined
              }
            >
              <Link to={`/programas/${p.id}`} className="flex flex-col gap-2.5 p-3">
                <div className="flex items-center gap-3">
                  <div
                    className="h-16 w-16 shrink-0 overflow-hidden rounded-xl"
                    style={{ background: '#161a20' }}
                  >
                    <img
                      src={pub(meta.image)}
                      alt=""
                      loading="lazy"
                      className="h-full w-full object-cover object-top"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                        style={{
                          background: 'var(--surface-2)',
                          color: 'var(--text-2)',
                        }}
                      >
                        {meta.badge}
                      </span>
                      {active && (
                        <span
                          className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                          style={{
                            background: 'var(--green)',
                            color: 'var(--on-green)',
                          }}
                        >
                          Ativo
                        </span>
                      )}
                    </div>
                    <p className="card-title mt-1 truncate">{p.namePt}</p>
                    <p className="caption tnum">
                      {p.daysPerWeek}d/sem · {p.sessions.length} {meta.unit}
                    </p>
                  </div>
                  <svg
                    viewBox="0 0 24 24"
                    width="18"
                    height="18"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2.2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className="shrink-0 opacity-45"
                  >
                    <path d="m9.5 6.5 5.5 5.5-5.5 5.5" />
                  </svg>
                </div>

                {isChallenge && active && (
                  <div className="flex items-center gap-2">
                    <span className="caption tnum shrink-0 font-semibold">
                      Dia {unlocked} de {p.sessions.length}
                    </span>
                    <span
                      className="h-2 flex-1 overflow-hidden rounded-full"
                      role="progressbar"
                      aria-valuenow={doneCount}
                      aria-valuemin={0}
                      aria-valuemax={p.sessions.length}
                      aria-label={`Progresso do desafio: ${doneCount} de ${p.sessions.length}`}
                      style={{ background: 'var(--surface-2)' }}
                    >
                      <span
                        className="block h-full rounded-full"
                        style={{
                          width: `${(doneCount / Math.max(1, p.sessions.length)) * 100}%`,
                          background: 'var(--green)',
                        }}
                      />
                    </span>
                  </div>
                )}
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export function DetalhePrograma({ repo }: { repo: Repository }) {
  const { id = '' } = useParams()
  const program = programById[id]
  const [profile, setProfile] = useState<UserProfile | undefined>()
  const [doneCount, setDoneCount] = useState(0)
  const [doneIds, setDoneIds] = useState<Set<string>>(new Set())

  useEffect(() => {
    void repo.getProfile().then(setProfile)
    void repo.listLogs().then((logs) => {
      const ids = new Set(logs.map((l) => l.sessionId))
      setDoneIds(ids)
      setDoneCount(
        program ? program.sessions.filter((s) => ids.has(s.id)).length : 0,
      )
    })
  }, [repo, program])

  if (!program) {
    return (
      <div className="app-shell gap-4 p-4">
        <p>Programa não encontrado.</p>
        <Link to="/programas" className="underline">
          Voltar
        </Link>
      </div>
    )
  }
  const isChallenge = program.id === 'desafio-28d'
  const unlocked = challengeUnlocked(
    program.id,
    [...doneIds].map((sessionId) => ({ sessionId })),
    program.sessions.length,
  )
  const active = profile?.activeProgramId === program.id

  async function activate() {
    const p: UserProfile = {
      startingPoints: {},
      equipment: ['bar'],
      daysPerWeek: program.daysPerWeek,
      goal: program.goal,
      ...(profile ?? {}),
      activeProgramId: program.id,
    }
    await repo.saveProfile(p)
    setProfile(p)
  }

  return (
    <div className="app-shell gap-3 p-4">
      <Link
        to="/programas"
        className="touch-target inline-flex items-center self-start text-sm font-semibold underline opacity-80"
      >
        ← Programas
      </Link>
      <h1 className="screen-title">{program.namePt}</h1>
      {isChallenge && (
        <p className="caption tnum font-medium" data-testid="challenge-progress">
          {doneCount} de 28 dias
        </p>
      )}
      {active ? (
        <span
          className="inline-flex self-start items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold"
          style={{
            background: 'rgba(29, 185, 84, 0.16)',
            color: 'var(--green)',
          }}
        >
          ✓ Programa ativo
        </span>
      ) : (
        <button
          type="button"
          onClick={() => void activate()}
          className="btn-primary"
          style={{ color: 'var(--on-green)' }}
        >
          Ativar programa
        </button>
      )}
      <ul className="flex flex-col gap-2">
        {program.sessions.map((s, i) => {
          const locked = isChallenge && i + 1 > unlocked
          const done = doneIds.has(s.id)
          return (
            <li key={s.id} className="card p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold">
                  {s.title} {done ? '✓' : ''} {locked ? '🔒' : ''}
                </p>
                {!locked && (
                  <Link
                    to={`/execucao/${s.id}`}
                    className="touch-target flex items-center rounded-xl px-3 text-xs font-bold"
                    style={{
                      background: 'var(--green)',
                      color: 'var(--on-green)',
                    }}
                  >
                    {done ? 'Refazer' : 'Iniciar'}
                  </Link>
                )}
              </div>
              <ul className="mt-1 text-sm opacity-80">
                {s.items.map((item) => (
                  <li key={item.exerciseId}>
                    {exerciseById[item.exerciseId]?.namePt ?? item.exerciseId} ·{' '}
                    {item.sets}x{item.reps ?? `${item.holdSec}s`}
                  </li>
                ))}
              </ul>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

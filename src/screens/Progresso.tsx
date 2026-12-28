import { useEffect, useMemo, useState } from 'react'
import { exerciseById } from '../data/exercises'
import { gateSession } from '../data/gateSession'
import { programs } from '../data/programs'
import type { Repository } from '../repo/Repository'
import type { WorkoutLog } from '../repo/types'
import { calcStreak } from '../repo/training'

const DOW_SHORT = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']

const SESSION_TITLE: Record<string, string> = Object.fromEntries([
  ...programs.flatMap((p) => p.sessions.map((s) => [s.id, s.title] as const)),
  [gateSession.id, gateSession.title],
])

function formatSessionTitle(sessionId: string): string {
  const raw = SESSION_TITLE[sessionId] ?? sessionId
  return raw
    .replace(/^Full body A$/i, 'Corpo inteiro A')
    .replace(/^Full body B$/i, 'Corpo inteiro B')
    .replace(/^Full body\b/i, 'Corpo inteiro')
}

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function dayLabel(date: Date, today: Date): string {
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  const t = new Date(today)
  t.setHours(0, 0, 0, 0)
  const diff = Math.round((t.getTime() - d.getTime()) / 86400000)
  if (diff <= 0) return 'Hoje'
  if (diff === 1) return 'Ontem'
  return date.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })
}

function countLogSets(log: WorkoutLog): number {
  return log.entries.reduce(
    (acc, e) => acc + e.sets.filter((s) => s.done).length,
    0,
  )
}

/** Progresso: KPIs, gráfico de volume (7d/30d), consistência 28d, recordes e histórico. */
export function Progresso({ repo }: { repo: Repository }) {
  const [logs, setLogs] = useState<WorkoutLog[]>([])
  const [range, setRange] = useState<7 | 30>(7)

  useEffect(() => {
    void repo.listLogs().then(setLogs)
  }, [repo])

  const today = useMemo(() => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    return d
  }, [])
  const todayKey = dayKey(today)

  // Séries concluídas por dia (chave YYYY-MM-DD).
  const setsByDay = useMemo(() => {
    const map = new Map<string, number>()
    for (const log of logs) {
      const key = dayKey(new Date(log.date))
      map.set(key, (map.get(key) ?? 0) + countLogSets(log))
    }
    return map
  }, [logs])

  const activeDayKeys = useMemo(() => {
    const set = new Set<string>()
    for (const log of logs) {
      set.add(dayKey(new Date(log.date)))
    }
    return set
  }, [logs])

  // KPIs do topo.
  const weekCutoff = new Date(today)
  weekCutoff.setDate(today.getDate() - 6)
  const weekDays = new Set(
    logs
      .filter((l) => {
        const d = new Date(l.date)
        d.setHours(0, 0, 0, 0)
        return d >= weekCutoff
      })
      .map((l) => dayKey(new Date(l.date))),
  )
  const totalSets = useMemo(
    () => logs.reduce((acc, l) => acc + countLogSets(l), 0),
    [logs],
  )
  const streak = useMemo(() => calcStreak(logs.map((l) => l.date)), [logs])

  // Série diária para o gráfico 7d / 30d.
  const chartDays = useMemo(() => {
    const days: { key: string; label: string; sets: number; isToday: boolean }[] = []
    for (let i = range - 1; i >= 0; i -= 1) {
      const d = new Date(today)
      d.setDate(today.getDate() - i)
      const key = dayKey(d)
      days.push({
        key,
        label: range === 7 ? DOW_SHORT[d.getDay()]! : String(d.getDate()),
        sets: setsByDay.get(key) ?? 0,
        isToday: key === todayKey,
      })
    }
    return days
  }, [range, today, todayKey, setsByDay])

  const periodTotalSets = chartDays.reduce((acc, d) => acc + d.sets, 0)
  const maxBarSets = Math.max(1, ...chartDays.map((d) => d.sets))

  // Grade de consistência 4x7 (últimos 28 dias).
  const heatmapDays = useMemo(() => {
    const cells: { key: string; day: number; active: boolean; isToday: boolean }[] = []
    for (let i = 27; i >= 0; i -= 1) {
      const d = new Date(today)
      d.setDate(today.getDate() - i)
      const key = dayKey(d)
      cells.push({
        key,
        day: d.getDate(),
        active: activeDayKeys.has(key),
        isToday: key === todayKey,
      })
    }
    return cells
  }, [today, todayKey, activeDayKeys])
  const active28 = heatmapDays.filter((c) => c.active).length

  // Recordes pessoais: apenas exercícios com valor válido (> 0), ordenados do maior para o menor.
  const validPrs = useMemo(() => {
    const map = new Map<string, { reps?: number; holdSec?: number }>()
    for (const log of logs) {
      for (const entry of log.entries) {
        for (const s of entry.sets) {
          if (!s.done) continue
          const cur = map.get(entry.exerciseId) ?? {}
          if (s.reps !== undefined && s.reps > 0) {
            cur.reps = Math.max(cur.reps ?? 0, s.reps)
          }
          if (s.holdSec !== undefined && s.holdSec > 0) {
            cur.holdSec = Math.max(cur.holdSec ?? 0, s.holdSec)
          }
          if (cur.reps !== undefined || cur.holdSec !== undefined) {
            map.set(entry.exerciseId, cur)
          }
        }
      }
    }
    return [...map.entries()]
      .map(([id, pr]) => ({
        id,
        name: exerciseById[id]?.namePt ?? id,
        value: pr.reps ?? pr.holdSec ?? 0,
        unit: pr.reps !== undefined ? 'reps' : 's',
      }))
      .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'pt-BR'))
  }, [logs])

  // Histórico agrupado por dia.
  const groups = useMemo(() => {
    const ordered = [...logs].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
    )
    const map = new Map<string, { label: string; items: WorkoutLog[] }>()
    for (const l of ordered.slice(0, 30)) {
      const d = new Date(l.date)
      const key = dayKey(d)
      const g = map.get(key) ?? { label: dayLabel(d, today), items: [] }
      g.items.push(l)
      map.set(key, g)
    }
    return [...map.values()]
  }, [logs, today])

  async function handleDelete(log: WorkoutLog) {
    const title = formatSessionTitle(log.sessionId)
    const ok =
      typeof window === 'undefined' ||
      typeof window.confirm !== 'function' ||
      window.confirm(`Remover "${title}" do histórico?`)
    if (!ok) return
    if (repo.deleteLog) {
      await repo.deleteLog(log.id)
    }
    setLogs((prev) => prev.filter((item) => item.id !== log.id))
  }

  return (
    <div className="app-shell gap-4 p-4">
      <h1 className="screen-title">Progresso</h1>

      <div className="grid grid-cols-3 gap-2">
        <div
          className={`card prog-kpi ${weekDays.size > 0 ? 'prog-kpi--active' : ''}`}
        >
          <span className="prog-kpi-icon" aria-hidden="true">
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
              <path d="M3.5 9.7h17M8 3v3.6M16 3v3.6" />
            </svg>
          </span>
          <p className="tnum prog-kpi-value">{weekDays.size}</p>
          <p className="caption leading-tight">Treinos (7d)</p>
        </div>

        <div className={`card prog-kpi ${streak > 0 ? 'prog-kpi--active' : ''}`}>
          <span className="prog-kpi-icon" aria-hidden="true">
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="currentColor"
            >
              <path d="M12 2.5c-2.7 4.2-5.5 6.3-5.5 10.5a5.5 5.5 0 0 0 11 0c0-1.5-.5-2.8-1.2-4-.4 1-1 1.9-2 2.6.3-2.9-.6-6.3-2.3-9.1Z" />
            </svg>
          </span>
          <p className="tnum prog-kpi-value">{streak}</p>
          <p className="caption leading-tight">Sequência</p>
        </div>

        <div
          className={`card prog-kpi ${totalSets > 0 ? 'prog-kpi--active' : ''}`}
        >
          <span className="prog-kpi-icon" aria-hidden="true">
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4.5 12.5 10 18 19.5 6.5" />
            </svg>
          </span>
          <p className="tnum prog-kpi-value">{totalSets}</p>
          <p className="caption leading-tight">Séries</p>
        </div>
      </div>

      <section aria-label="Volume de séries" className="card p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="card-title">Volume de séries</h2>
            <p className="caption tnum mt-0.5">
              {periodTotalSets > 0
                ? `Total no período: ${periodTotalSets} séries`
                : `Nenhum treino nos últimos ${range} dias`}
            </p>
          </div>
          <div className="prog-toggle" role="group" aria-label="Período">
            <button
              type="button"
              className="prog-toggle-btn"
              aria-pressed={range === 7}
              onClick={() => setRange(7)}
            >
              7d
            </button>
            <button
              type="button"
              className="prog-toggle-btn"
              aria-pressed={range === 30}
              onClick={() => setRange(30)}
            >
              30d
            </button>
          </div>
        </div>

        <div
          className={`prog-bars ${range === 7 ? 'prog-bars--7' : 'prog-bars--30'}`}
          role="img"
          aria-label={`Gráfico de barras de séries nos últimos ${range} dias. Total: ${periodTotalSets} séries.`}
        >
          {chartDays.map((d, idx) => {
            const pct =
              d.sets > 0 ? Math.max(12, Math.round((d.sets / maxBarSets) * 100)) : 0
            const showLabel =
              range === 7 || idx === 0 || idx === 29 || (idx + 1) % 7 === 0
            return (
              <div key={d.key} className="prog-bar-col">
                <span className="prog-bar-val tnum">
                  {range === 7 && d.sets > 0 ? d.sets : ''}
                </span>
                <div className="prog-bar-track">
                  <div
                    className={`prog-bar-fill ${d.sets === 0 ? 'prog-bar-fill--zero' : ''}`}
                    style={d.sets > 0 ? { height: `${pct}%` } : undefined}
                    title={`${d.key}: ${d.sets} séries`}
                  />
                </div>
                <span
                  className={`prog-bar-lbl tnum ${d.isToday ? 'prog-bar-lbl--today' : ''}`}
                >
                  {showLabel ? d.label : ''}
                </span>
              </div>
            )
          })}
        </div>
      </section>

      <section aria-label="Consistência 28 dias" className="card p-4">
        <h2 className="card-title">Consistência (28 dias)</h2>
        <p className="caption tnum mt-0.5">
          {active28 === 1
            ? '1 dia ativo nos últimos 28 dias'
            : `${active28} dias ativos nos últimos 28 dias`}
        </p>
        <div
          className="prog-heatmap"
          role="img"
          aria-label={`${active28} dias com treino nos últimos 28 dias`}
        >
          {heatmapDays.map((cell) => (
            <span
              key={cell.key}
              title={cell.active ? `${cell.key}: treinou` : `${cell.key}: sem treino`}
              className={`prog-heat-cell tnum ${cell.active ? 'prog-heat-cell--active' : ''} ${cell.isToday ? 'prog-heat-cell--today' : ''}`}
            >
              {cell.day}
            </span>
          ))}
        </div>
      </section>

      <section aria-label="Recordes pessoais" className="card p-4">
        <h2 className="card-title">Recordes</h2>
        {validPrs.length === 0 ? (
          <p className="caption mt-1">
            Conclua um treino para registrar seus primeiros recordes.
          </p>
        ) : (
          <ul className="row-divide mt-2 text-sm">
            {validPrs.map((pr) => (
              <li
                key={pr.id}
                className="flex items-center justify-between gap-2 py-2"
              >
                <span className="truncate font-medium">{pr.name}</span>
                <span className="prog-pr-badge tnum">
                  {pr.value} {pr.unit}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Histórico">
        <h2 className="card-title">Histórico</h2>
        {logs.length === 0 && (
          <p className="caption mt-1">
            Nada por aqui ainda. Conclua um treino para começar o histórico.
          </p>
        )}
        <div className="mt-2 flex flex-col gap-3">
          {groups.map((g) => (
            <div key={g.label}>
              <p className="caption mb-1">{g.label}</p>
              <ul className="flex flex-col gap-1.5">
                {g.items.map((l) => {
                  const sets = countLogSets(l)
                  const min = Math.round(l.durationSec / 60)
                  const title = formatSessionTitle(l.sessionId)
                  return (
                    <li
                      key={l.id}
                      className="card flex items-center gap-2.5 p-3"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        width="18"
                        height="18"
                        fill="none"
                        stroke="var(--green)"
                        strokeWidth={2.4}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                        className="shrink-0"
                      >
                        <path d="M4.5 12.5 10 18 19.5 6.5" />
                      </svg>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">
                          {title}
                        </p>
                        <p className="tnum caption">
                          {min} min
                          {sets > 0 ? ` · ${sets} séries` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDelete(l)}
                        aria-label={`Excluir ${title} do histórico`}
                        title="Excluir registro"
                        className="prog-del-btn"
                      >
                        <svg
                          viewBox="0 0 24 24"
                          width="16"
                          height="16"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={1.9}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
                        </svg>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

import type { Program, Session } from '../repo/types'

function s(id: string, title: string, items: Session['items']): Session {
  return { id, title, items }
}

const A = s('gate-fullbody', 'Corpo inteiro A', [
  { exerciseId: 'pushup', sets: 3, reps: 8, restSec: 60 },
  { exerciseId: 'inverted-row', sets: 3, reps: 6, restSec: 60 },
  { exerciseId: 'bodyweight-squat', sets: 3, reps: 10, restSec: 60 },
  { exerciseId: 'plank', sets: 3, holdSec: 20, restSec: 60 },
])

const B = s('inic-b', 'Corpo inteiro B', [
  { exerciseId: 'knee-pushup', sets: 3, reps: 10, restSec: 60 },
  { exerciseId: 'dead-hang', sets: 3, holdSec: 15, restSec: 60 },
  { exerciseId: 'reverse-lunge', sets: 3, reps: 8, restSec: 60 },
  { exerciseId: 'glute-bridge', sets: 3, reps: 12, restSec: 60 },
])

const PUSH = s('inter-push', 'Empurrar', [
  { exerciseId: 'pushup-wide', sets: 4, reps: 8, restSec: 90 },
  { exerciseId: 'diamond-pushup', sets: 3, reps: 8, restSec: 90 },
  { exerciseId: 'dips-parallettes', sets: 3, reps: 6, restSec: 90 },
  { exerciseId: 'pike-pushup', sets: 3, reps: 8, restSec: 90 },
])

const PULL = s('inter-pull', 'Puxar', [
  { exerciseId: 'inverted-row', sets: 3, reps: 8, restSec: 90 },
  { exerciseId: 'negative-pullup', sets: 3, reps: 5, restSec: 90 },
  { exerciseId: 'pullup', sets: 3, reps: 5, restSec: 90 },
  { exerciseId: 'dead-hang', sets: 2, holdSec: 20, restSec: 60 },
])

const LEGS = s('inter-legs', 'Pernas', [
  { exerciseId: 'bodyweight-squat', sets: 4, reps: 15, restSec: 90 },
  { exerciseId: 'bulgarian-split', sets: 3, reps: 8, restSec: 90 },
  { exerciseId: 'reverse-lunge', sets: 3, reps: 10, restSec: 90 },
  { exerciseId: 'calf-raises', sets: 3, reps: 15, restSec: 60 },
])

const CORE_SKILLS = s('inter-core', 'Core e habilidades', [
  { exerciseId: 'plank', sets: 3, holdSec: 40, restSec: 60 },
  { exerciseId: 'hollow-hold', sets: 3, holdSec: 20, restSec: 60 },
  { exerciseId: 'knee-raises', sets: 3, reps: 8, restSec: 60 },
  { exerciseId: 'handstand-wall', sets: 3, holdSec: 15, restSec: 90 },
])

const PPL_PUSH = s('ppl-push', 'Empurrar', [
  { exerciseId: 'archer-pushup', sets: 4, reps: 6, restSec: 90 },
  { exerciseId: 'dips-parallettes', sets: 4, reps: 8, restSec: 90 },
  { exerciseId: 'pike-pushup', sets: 4, reps: 8, restSec: 90 },
  { exerciseId: 'diamond-pushup', sets: 3, reps: 10, restSec: 75 },
])
const PPL_PULL = s('ppl-pull', 'Puxar', [
  { exerciseId: 'wide-pullup', sets: 4, reps: 6, restSec: 90 },
  { exerciseId: 'pullup', sets: 4, reps: 8, restSec: 90 },
  { exerciseId: 'chinup', sets: 3, reps: 8, restSec: 90 },
  { exerciseId: 'tuck-front-lever', sets: 3, holdSec: 15, restSec: 90 },
])
const PPL_LEGS = s('ppl-legs', 'Pernas', [
  { exerciseId: 'pistol', sets: 4, reps: 5, restSec: 90 },
  { exerciseId: 'bulgarian-split', sets: 4, reps: 10, restSec: 90 },
  { exerciseId: 'assisted-pistol', sets: 3, reps: 8, restSec: 90 },
  { exerciseId: 'leg-raises', sets: 3, reps: 12, restSec: 60 },
])
const PPL_PUSH2 = s('ppl-push2', 'Empurrar 2', [
  { exerciseId: 'pseudo-planche', sets: 4, reps: 6, restSec: 90 },
  { exerciseId: 'archer-pushup', sets: 3, reps: 6, restSec: 90 },
  { exerciseId: 'dips-parallettes', sets: 4, reps: 10, restSec: 90 },
  { exerciseId: 'diamond-pushup', sets: 3, reps: 12, restSec: 75 },
])
const PPL_PULL2 = s('ppl-pull2', 'Puxar 2', [
  { exerciseId: 'muscleup-prog', sets: 4, reps: 4, restSec: 120 },
  { exerciseId: 'wide-pullup', sets: 4, reps: 6, restSec: 90 },
  { exerciseId: 'inverted-row-elevated', sets: 4, reps: 10, restSec: 90 },
  { exerciseId: 'tuck-front-lever', sets: 3, holdSec: 20, restSec: 90 },
])
const PPL_LEGS2 = s('ppl-legs2', 'Pernas 2', [
  { exerciseId: 'pistol', sets: 3, reps: 6, restSec: 90 },
  { exerciseId: 'bulgarian-split', sets: 4, reps: 10, restSec: 90 },
  { exerciseId: 'l-sit', sets: 4, holdSec: 15, restSec: 90 },
  { exerciseId: 'hollow-rocks', sets: 3, reps: 15, restSec: 60 },
])

/**
 * Desafio de 28 dias (Novato): 100% em casa, sem barra fixa.
 * Semanas 1–2 usam volume base; semanas 3–4 sobem ~20% em reps/segundos.
 */
function challenge28(): Session[] {
  const base: Session['items'][] = [
    [
      { exerciseId: 'wall-pushup', sets: 2, reps: 10, restSec: 45 },
      { exerciseId: 'chair-squat', sets: 2, reps: 10, restSec: 45 },
      { exerciseId: 'plank', sets: 2, holdSec: 15, restSec: 45 },
    ],
    [
      { exerciseId: 'knee-pushup', sets: 2, reps: 8, restSec: 45 },
      { exerciseId: 'glute-bridge', sets: 2, reps: 10, restSec: 45 },
      { exerciseId: 'arm-circles', sets: 2, reps: 12, restSec: 45 },
    ],
    [
      { exerciseId: 'pushup', sets: 3, reps: 6, restSec: 60 },
      { exerciseId: 'bodyweight-squat', sets: 3, reps: 12, restSec: 60 },
      { exerciseId: 'hollow-hold', sets: 2, holdSec: 15, restSec: 60 },
    ],
    [
      { exerciseId: 'incline-pushup', sets: 3, reps: 8, restSec: 60 },
      { exerciseId: 'reverse-lunge', sets: 3, reps: 8, restSec: 60 },
      { exerciseId: 'side-plank', sets: 2, holdSec: 15, restSec: 60 },
    ],
  ]
  return Array.from({ length: 28 }, (_, i) => {
    const template = base[i % base.length] ?? base[0] ?? []
    const scale = i >= 14 ? 1.2 : 1
    const items = template.map((item) => ({
      ...item,
      ...(item.reps !== undefined
        ? { reps: Math.ceil(item.reps * scale) }
        : {}),
      ...(item.holdSec !== undefined
        ? { holdSec: Math.ceil(item.holdSec * scale) }
        : {}),
    }))
    return {
      id: `desafio-dia-${i + 1}`,
      title: `Dia ${i + 1} de 28`,
      items,
    }
  })
}

export const programs: Program[] = [
  { id: 'desafio-28d', namePt: 'Novato · Desafio 28 dias', level: 1, daysPerWeek: 7, goal: 'fatloss', sessions: challenge28() },
  { id: 'iniciante-3d', namePt: 'Iniciante · 3 dias', level: 1, daysPerWeek: 3, goal: 'strength', sessions: [A, B] },
  { id: 'intermediario-4d', namePt: 'Intermediário · 4 dias', level: 2, daysPerWeek: 4, goal: 'strength', sessions: [PUSH, PULL, LEGS, CORE_SKILLS] },
  { id: 'avancado-6d', namePt: 'Avançado · 6 dias', level: 3, daysPerWeek: 6, goal: 'muscle', sessions: [PPL_PUSH, PPL_PULL, PPL_LEGS, PPL_PUSH2, PPL_PULL2, PPL_LEGS2] },
]

export const programById: Record<string, Program> = Object.fromEntries(
  programs.map((p) => [p.id, p]),
)

export { gateSession } from './gateSession'

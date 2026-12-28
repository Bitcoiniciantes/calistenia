// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { exerciseById, exercises } from '../../data/exercises'
import { programById } from '../../data/programs'
import { completeSet, startSessionWithEntries } from '../activeSession'
import { challengeUnlocked, getNextProgramSession } from '../training'
import type { Repository } from '../Repository'
import type { Session, UserProfile } from '../types'
import { Onboarding } from '../../screens/Onboarding'
import { RunScreen } from '../../screens/RunScreen'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('Bloco 1 auditoria', () => {
  it('nenhum exercício em exercises.ts termina com " >"', () => {
    expect(exercises).toHaveLength(40)
    const marked = exercises.filter((e) => /\s*>$/.test(e.namePt))
    expect(marked).toHaveLength(0)
  })

  it('restSec do programa é respeitado quando não há override no perfil', () => {
    const session: Session = {
      id: 'rest-check',
      title: 'Teste descanso',
      items: [
        { exerciseId: 'pushup', sets: 2, reps: 8, restSec: 90 },
        { exerciseId: 'plank', sets: 1, holdSec: 30, restSec: 45 },
      ],
    }
    const start = '2026-12-28T12:00:00.000Z'
    const active = startSessionWithEntries(session, start)
    const next = completeSet(active, session, start, undefined)
    expect(next.restEndsAt).toBe('2026-12-28T12:01:30.000Z')
  })

  it('timer de hold no RunScreen não dispara conclusão dupla', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    })
    const session: Session = {
      id: 'single-fire',
      title: 'Hold único',
      items: [{ exerciseId: 'dead-hang', sets: 1, holdSec: 5, restSec: 60 }],
    }
    let logs = 0
    const repo: Repository = {
      getProfile: () => Promise.resolve(undefined),
      saveProfile: () => Promise.resolve(),
      listLogs: () => Promise.resolve([]),
      addLog: () => {
        logs += 1
        return Promise.resolve()
      },
      getActiveSession: () => Promise.resolve(undefined),
      saveActiveSession: () => Promise.resolve(),
      clearActiveSession: () => Promise.resolve(),
    }
    await act(async () => {
      render(
        <MemoryRouter>
          <RunScreen session={session} repo={repo} />
        </MemoryRouter>,
      )
    })
    act(() => {
      vi.runOnlyPendingTimers()
    })
    act(() => {
      vi.advanceTimersByTime(10_000)
    })
    act(() => {
      vi.runOnlyPendingTimers()
    })
    expect(logs).toBe(1)
    expect(screen.getByText('Parabéns! Treino concluído!')).toBeTruthy()
  })

  it('bloqueio sequencial do Desafio 28 dias libera apenas em ordem', () => {
    const desafio = programById['desafio-28d']!
    expect(challengeUnlocked('desafio-28d', [], 28)).toBe(1)
    expect(getNextProgramSession(desafio, []).id).toBe('desafio-dia-1')

    const logs = [{ sessionId: 'desafio-dia-1' }, { sessionId: 'desafio-dia-3' }]
    expect(challengeUnlocked('desafio-28d', logs, 28)).toBe(2)
    expect(getNextProgramSession(desafio, logs).id).toBe('desafio-dia-2')

    const logsSeq = [{ sessionId: 'desafio-dia-1' }, { sessionId: 'desafio-dia-2' }]
    expect(challengeUnlocked('desafio-28d', logsSeq, 28)).toBe(3)
    expect(getNextProgramSession(desafio, logsSeq).id).toBe('desafio-dia-3')
  })

  it('Onboarding preserva configurações existentes no merge ao salvar perfil', async () => {
    let saved: UserProfile | undefined
    const existing: UserProfile = {
      startingPoints: { 'push-1': 'knee-pushup' },
      equipment: ['bar'],
      daysPerWeek: 4,
      goal: 'muscle',
      reminderTime: '07:30',
      soundOn: false,
      seriesSec: 45,
      restSecOverride: 75,
      alongamentoSec: 20,
    }
    const repo: Repository = {
      getProfile: () => Promise.resolve(existing),
      saveProfile: (p) => {
        saved = p
        return Promise.resolve()
      },
      listLogs: () => Promise.resolve([]),
      addLog: () => Promise.resolve(),
      getActiveSession: () => Promise.resolve(undefined),
      saveActiveSession: () => Promise.resolve(),
      clearActiveSession: () => Promise.resolve(),
    }
    render(
      <MemoryRouter>
        <Onboarding repo={repo} />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Salvar e começar' }))
    })
    expect(saved?.reminderTime).toBe('07:30')
    expect(saved?.soundOn).toBe(false)
    expect(saved?.seriesSec).toBe(45)
    expect(saved?.restSecOverride).toBe(75)
    expect(saved?.alongamentoSec).toBe(20)
  })

  it('negative-pullup é nível 2 e tuck-front-lever usa frontlever-3 como capa', () => {
    expect(exerciseById['negative-pullup']?.level).toBe(2)
    expect(exerciseById['tuck-front-lever']?.media.frames?.[0]).toBe(
      '/media/frontlever-3.webp',
    )
  })

  it('avancado-6d inclui todos os exercícios nível 4, remove nível 1/2 e difere do intermediario-4d', () => {
    const avancado = programById['avancado-6d']!
    const intermediario = programById['intermediario-4d']!
    const usedIds = new Set(
      avancado.sessions.flatMap((s) => s.items.map((i) => i.exerciseId)),
    )
    const level4Ids = [
      'archer-pushup',
      'pseudo-planche',
      'wide-pullup',
      'muscleup-prog',
      'pistol',
      'l-sit',
    ]
    for (const id of level4Ids) {
      expect(usedIds.has(id)).toBe(true)
    }
    const level1Or2InAvancado = [...usedIds].filter((id) => {
      const lvl = exerciseById[id]?.level
      return lvl === 1 || lvl === 2
    })
    expect(level1Or2InAvancado).toEqual([])
    expect(usedIds.has('negative-pullup')).toBe(false)

    const sig = (items: Session['items']) =>
      items.map((i) => `${i.exerciseId}:${i.sets}x${i.reps ?? `${i.holdSec}s`}`).join('|')
    const interSigs = new Set(intermediario.sessions.map((s) => sig(s.items)))
    for (const s of avancado.sessions) {
      expect(interSigs.has(sig(s.items))).toBe(false)
    }
  })

  it('prévia do descanso no RunScreen mostra o próximo exercício e série', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    })
    const session: Session = {
      id: 'rest-preview-check',
      title: 'Prévia descanso',
      items: [
        { exerciseId: 'pushup', sets: 1, reps: 8, restSec: 60 },
        { exerciseId: 'plank', sets: 2, holdSec: 20, restSec: 45 },
      ],
    }
    const repo: Repository = {
      getProfile: () => Promise.resolve(undefined),
      saveProfile: () => Promise.resolve(),
      listLogs: () => Promise.resolve([]),
      addLog: () => Promise.resolve(),
      getActiveSession: () => Promise.resolve(undefined),
      saveActiveSession: () => Promise.resolve(),
      clearActiveSession: () => Promise.resolve(),
    }
    await act(async () => {
      render(
        <MemoryRouter>
          <RunScreen session={session} repo={repo} />
        </MemoryRouter>,
      )
    })
    act(() => {
      vi.runOnlyPendingTimers()
    })
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: /concluir/i }))
    })
    expect(screen.getByTestId('rest-panel')).toBeTruthy()
    expect(screen.getByText(/Próximo: Prancha · Série 1\/2/)).toBeTruthy()
  })
})

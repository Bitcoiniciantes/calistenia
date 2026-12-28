// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { exercises } from '../../data/exercises'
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
})

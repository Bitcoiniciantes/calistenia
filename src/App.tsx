import { Component, useEffect, useMemo, useState } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import {
  HashRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useParams,
} from 'react-router-dom'
import { gateSession } from './data/gateSession'
import { programById, programs } from './data/programs'
import { DexieRepository } from './repo/dexieRepo'
import type { Repository } from './repo/Repository'
import { challengeUnlocked } from './repo/training'
import { BottomNav } from './components/BottomNav'
import { AppHeader } from './components/AppHeader'
import { Ajustes } from './screens/Ajustes'
import { Alongamentos } from './screens/Alongamentos'
import { Biblioteca } from './screens/Biblioteca'
import { DetalheExercicio } from './screens/DetalheExercicio'
import { Hoje } from './screens/Hoje'
import { Onboarding } from './screens/Onboarding'
import { DetalhePrograma, Programas } from './screens/Programas'
import { Progresso } from './screens/Progresso'
import { RunScreen } from './screens/RunScreen'

class ErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Erro na interface:', error, info)
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="app-shell items-center justify-center gap-4 p-6 text-center">
          <h1 className="screen-title">Algo deu errado</h1>
          <p className="caption">Recarregue a tela para continuar treinando.</p>
          <button
            type="button"
            className="btn-primary w-full"
            style={{ color: 'var(--on-green)' }}
            onClick={() => window.location.reload()}
          >
            Recarregar
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

function ExecucaoPorId({ repo }: { repo: Repository }) {
  const { sessionId = '' } = useParams()
  const [unlockedDay, setUnlockedDay] = useState<number | null>(null)
  const challengeMatch = /^desafio-dia-(\d+)$/.exec(sessionId)
  const challengeDay = challengeMatch ? Number(challengeMatch[1]) : null
  const challengeProg = programById['desafio-28d']

  useEffect(() => {
    if (challengeDay === null || !challengeProg) return
    let cancelled = false
    void repo
      .listLogs()
      .then((logs) => {
        if (cancelled) return
        setUnlockedDay(
          challengeUnlocked(
            'desafio-28d',
            logs,
            challengeProg.sessions.length,
          ),
        )
      })
      .catch(() => {
        if (!cancelled) setUnlockedDay(1)
      })
    return () => {
      cancelled = true
    }
  }, [repo, challengeDay, challengeProg])

  const session =
    programs
      .flatMap((p) => p.sessions)
      .find((s) => s.id === sessionId) ??
    (sessionId === gateSession.id ? gateSession : undefined)

  if (!session) {
    return (
      <div className="app-shell gap-4 p-4">
        <p>Sessão não encontrada.</p>
        <Link to="/" className="underline">
          Voltar ao início
        </Link>
      </div>
    )
  }

  if (challengeDay !== null) {
    if (unlockedDay === null) {
      return (
        <div className="app-shell items-center justify-center p-6">
          <p>Carregando treino…</p>
        </div>
      )
    }
    if (challengeDay > unlockedDay) {
      return (
        <div className="app-shell items-center justify-center gap-4 p-6 text-center">
          <h1 className="text-xl font-bold">Dia bloqueado 🔒</h1>
          <p className="caption">
            Conclua o Dia {unlockedDay} primeiro para desbloquear este treino.
          </p>
          <Link
            to="/programas/desafio-28d"
            className="btn-primary w-full"
            style={{ color: 'var(--on-green)' }}
          >
            Ver Desafio 28 dias
          </Link>
        </div>
      )
    }
  }

  return <RunScreen key={session.id} session={session} repo={repo} />
}

function TreinoDoPortao({ repo }: { repo: Repository }) {
  return <RunScreen session={gateSession} repo={repo} />
}

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior })
    document
      .querySelectorAll<HTMLElement>('main, .app-shell')
      .forEach((el) => {
        el.scrollTop = 0
      })
  }, [pathname])
  return null
}

function Shell({ repo }: { repo: Repository }) {
  const { pathname } = useLocation()
  const semNav =
    pathname.startsWith('/execucao') || pathname.startsWith('/onboarding')
  return (
    <>
      {!semNav && <AppHeader />}
      <Routes>
        <Route path="/" element={<Hoje repo={repo} />} />
        <Route path="/execucao" element={<TreinoDoPortao repo={repo} />} />
        <Route
          path="/execucao/:sessionId"
          element={<ExecucaoPorId repo={repo} />}
        />
        <Route path="/biblioteca" element={<Biblioteca />} />
        <Route path="/exercicio/:id" element={<DetalheExercicio />} />
        <Route path="/programas" element={<Programas repo={repo} />} />
        <Route path="/programas/:id" element={<DetalhePrograma repo={repo} />} />
        <Route path="/progresso" element={<Progresso repo={repo} />} />
        <Route path="/ajustes" element={<Ajustes repo={repo} />} />
        <Route
          path="/alongamentos"
          element={<Alongamentos repo={repo} />}
        />
        <Route path="/onboarding" element={<Onboarding repo={repo} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {!semNav && <BottomNav />}
    </>
  )
}

export default function App() {
  const repo = useMemo(() => new DexieRepository(), [])

  useEffect(() => {
    try {
      const saved = localStorage.getItem('calistenia-theme')
      document.documentElement.dataset['theme'] =
        saved === 'light' ? 'light' : 'dark'
    } catch {
      /* sem storage */
    }
  }, [])

  return (
    <ErrorBoundary>
      <HashRouter>
        <ScrollToTop />
        <Shell repo={repo} />
      </HashRouter>
    </ErrorBoundary>
  )
}

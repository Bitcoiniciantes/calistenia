import { useEffect, useRef, useState } from 'react'
import { pub } from '../media'

interface ExerciseMediaProps {
  /** 0, 1, 2 ou 3 frames locais. 3 frames = início/meio/pico em ping-pong. */
  frames?: string[]
  /**
   * Os frames mostram etapas coerentes do mesmo movimento?
   * Omitido = coerente. `false` exibe lado a lado, sem animação.
   */
  coherent?: boolean
  alt: string
  exerciseName: string
  /** Dicas curtas exibidas no placeholder quando não há imagem. */
  cues?: string[]
  /** Vídeo próprio (GIF/WebM/MP4 local). Prioritário sobre `frames`. */
  video?: { src: string; poster?: string }
  /** Pausa em cada posição (padrão: 500 ms com 3 frames = loop 2 s; 1200 ms com 2). */
  rhythmMs?: number
}

/**
 * Demonstração visual do exercício (regra de decisão):
 * - vídeo próprio -> player (muted, loop, playsInline) com poster inicial;
 *   com prefers-reduced-motion, só o quadro estático + botão Play.
 * - 3 frames coerentes -> crossfade ping-pong (1→2→3→2→1, loop ~2 s) com
 *   play/pause e indicadores 1/2/3 clicáveis.
 * - 2 frames coerentes -> crossfade com play/pause.
 * - frames incoerentes -> lado a lado, estáticos.
 * - 1 frame (hold) -> imagem estática.
 * - Sem frames, ou qualquer imagem com erro -> placeholder identificado
 *   (nome + instruções). Nunca área preta com ícone quebrado.
 * O botão Pausar/Reproduzir existe SOMENTE com animação de múltiplos frames.
 * Respeita `prefers-reduced-motion` (começa pausado) e exige `alt`.
 * SVGs sempre via <img>, nunca inline.
 */
export function ExerciseMedia({
  frames,
  coherent = true,
  alt,
  exerciseName,
  cues = [],
  video,
  rhythmMs,
}: ExerciseMediaProps) {
  const [step, setStep] = useState(0)
  // Respeita prefers-reduced-motion desde a primeira renderização (sem efeito).
  const [reducedMotion] = useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  const [playing, setPlaying] = useState(!reducedMotion)
  const [videoOn, setVideoOn] = useState(!reducedMotion)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  // Arquivo que falhou ao carregar. Derivado do src (não de efeito), então
  // trocar de exercício/frames limpa o erro automaticamente.
  const [failedSrc, setFailedSrc] = useState('')
  const [failedVideoSrc, setFailedVideoSrc] = useState('')
  const frameCount = frames?.length ?? 0
  const hasSequence = frameCount >= 2
  const single = frameCount === 1
  const isTriple = frameCount === 3
  // Ping-pong 1→2→3→2→1 (4 passos × 500 ms = 2,0 s por repetição completa).
  const sequence = isTriple
    ? [0, 1, 2, 1]
    : Array.from({ length: frameCount }, (_, i) => i)
  const activeIndex = hasSequence ? (sequence[step % sequence.length] ?? 0) : 0
  const effectiveRhythmMs = rhythmMs ?? (isTriple ? 500 : 1200)
  const failed = failedSrc !== '' && (frames?.includes(failedSrc) ?? false)
  const failedVideo =
    video !== undefined && failedVideoSrc !== '' && failedVideoSrc === video.src
  const animate = hasSequence && coherent && !failed

  useEffect(() => {
    if (!animate || !playing) return
    const timer = window.setInterval(
      () => setStep((s) => (s + 1) % sequence.length),
      effectiveRhythmMs,
    )
    return () => window.clearInterval(timer)
  }, [animate, playing, effectiveRhythmMs, sequence.length])

  function toggleVideo() {
    const el = videoRef.current
    if (videoOn) {
      try {
        el?.pause()
      } catch {
        /* sem reprodução */
      }
      setVideoOn(false)
    } else {
      setVideoOn(true)
      try {
        const r = el?.play() as unknown as
          | { catch?: (fn: () => void) => void }
          | undefined
        r?.catch?.(() => undefined)
      } catch {
        /* sem reprodução */
      }
    }
  }

  // Vídeo próprio tem prioridade sobre os frames do Commons (reserva).
  if (video && !failedVideo) {
    return (
      <div className="exercise-video" data-testid="exercise-video">
        <video
          ref={videoRef}
          src={video.src}
          poster={video.poster}
          muted
          loop
          playsInline
          preload="metadata"
          autoPlay={!reducedMotion}
          data-testid="exercise-video-el"
          aria-label={alt}
          onError={() => setFailedVideoSrc(video.src)}
        />
        <button
          type="button"
          onClick={toggleVideo}
          aria-label={videoOn ? 'Pausar vídeo' : 'Reproduzir vídeo'}
          className="touch-target absolute bottom-2 right-2 rounded bg-black/60 px-3 text-sm text-white"
        >
          {videoOn ? 'Pausar' : 'Reproduzir'}
        </button>
      </div>
    )
  }

  if (failed || failedVideo || (!hasSequence && !single)) {
    return (
      <div
        className="exercise-placeholder"
        data-testid="exercise-placeholder"
        role="img"
        aria-label={alt}
      >
        <img src={pub('/media/placeholder.svg')} alt={alt} />
        <p className="text-sm font-medium">{exerciseName}</p>
        {cues.length > 0 ? (
          <ul className="list-disc pl-5 text-left text-xs opacity-90">
            {cues.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        ) : (
          <p className="text-xs opacity-70">Demonstração pendente de licença</p>
        )}
      </div>
    )
  }

  if (single) {
    return (
      <div className="exercise-static" data-testid="exercise-static">
        <img
          src={pub((frames as string[])[0] ?? '')}
          alt={alt}
          onError={() => setFailedSrc((frames as string[])[0] ?? '')}
        />
      </div>
    )
  }

  if (!animate) {
    return (
      <div
        className="exercise-side-by-side"
        data-count={frameCount}
        data-testid="exercise-side-by-side"
      >
        {(frames as string[]).map((src, i) => (
          <img
            key={src}
            src={pub(src)}
            alt={i === 0 ? alt : `${alt} (posição final)`}
            onError={() => setFailedSrc(src)}
          />
        ))}
      </div>
    )
  }

  return (
    <div className="exercise-media" data-testid="exercise-media">
      {(frames as string[]).map((src, i) => (
        <img
          key={src}
          src={pub(src)}
          alt={i === 0 ? alt : ''}
          aria-hidden={i === 0 ? undefined : true}
          data-active={i === activeIndex}
          data-testid={i === activeIndex ? 'exercise-frame-active' : 'exercise-frame'}
          onError={() => setFailedSrc(src)}
        />
      ))}
      {isTriple && (
        <div
          className="exercise-steps"
          role="group"
          aria-label="Etapas do movimento"
        >
          {(frames as string[]).map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => {
                setPlaying(false)
                setStep(i)
              }}
              aria-label={`Ver etapa ${i + 1} de 3`}
              aria-pressed={activeIndex === i}
              className="exercise-step-dot"
              data-active={activeIndex === i}
            >
              {i + 1}
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={() => setPlaying((p) => !p)}
        aria-label={playing ? 'Pausar animação' : 'Reproduzir animação'}
        className="touch-target absolute bottom-2 right-2 rounded bg-black/60 px-3 text-sm text-white"
      >
        {playing ? 'Pausar' : 'Reproduzir'}
      </button>
    </div>
  )
}

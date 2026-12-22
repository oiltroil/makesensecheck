import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { motion, useScroll, useTransform, useInView } from 'motion/react'
import Actions from '@/components/Actions'

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

interface GrassWave {
  id: number
  d: string
  skew: number[]
  duration: number
  delay: number
  tipColor: string
  midColor: string
}

const GRASS_PALETTE = [
  { mid: '#43491e', tip: '#837d40' },
  { mid: '#4e5225', tip: '#948a48' },
  { mid: '#383e19', tip: '#767239' },
  { mid: '#545628', tip: '#9d914e' },
] as const

const GRASS_WAVES: readonly GrassWave[] = Array.from({ length: 4 }, (_, w) => {
  const paths: string[] = []
  for (let k = 0; k < 2; k++) {
    const cluster = w + k * 4
    for (let j = 0; j < 11; j++) {
      const x = 18 + cluster * 72 + ((j * 31 + cluster * 17) % 68)
      const normX = Math.min(1, Math.max(0, x / 600))
      const slopeBoost = normX * 22
      const h = 24 + slopeBoost + ((cluster * 29 + j * 19) % 34)
      const lean = 4 + ((j * 13 + cluster * 7) % 19) - 7
      const halfW = 0.72 + ((j + cluster) % 3) * 0.22
      const baseY = 102
      const tipX = x + lean
      const tipY = baseY - h
      const cx = x + lean * 0.34
      const cy = baseY - h * 0.56
      paths.push(
        `M${(x - halfW).toFixed(1)} ${baseY} Q${(cx - halfW * 0.42).toFixed(1)} ${cy.toFixed(1)} ${tipX.toFixed(1)} ${tipY.toFixed(1)} Q${(cx + halfW * 0.42).toFixed(1)} ${cy.toFixed(1)} ${(x + halfW).toFixed(1)} ${baseY} Z`
      )
    }
  }
  const palette = GRASS_PALETTE[w]
  return {
    id: w,
    d: paths.join(' '),
    skew: [-1.4, 2.2, -0.6, 2.8, -1.4],
    duration: 7.4 + (w % 3) * 1.15,
    delay: w * 0.45,
    midColor: palette.mid,
    tipColor: palette.tip,
  }
})

const EASE_EDITORIAL: readonly [number, number, number, number] = [0.19, 1, 0.22, 1]
const EASE_ARC: readonly [number, number, number, number] = [0.22, 1, 0.36, 1]

const MASCOT_SPRING = {
  type: 'spring' as const,
  stiffness: 130,
  damping: 16,
  mass: 1.05,
}

const SWAP_O_OFFSET = '0.8091em'
const SWAP_K_OFFSET = '-0.9141em'

function Grass() {
  return (
    <div className="grass" aria-hidden="true">
      {GRASS_WAVES.map((wave) => (
        <motion.div
          key={wave.id}
          className="grass-wave"
          style={{ transformOrigin: '50% 100%' }}
          animate={{ skewX: wave.skew }}
          transition={{
            duration: wave.duration,
            repeat: Infinity,
            ease: 'easeInOut',
            delay: wave.delay,
          }}
        >
          <svg viewBox="0 0 600 100" preserveAspectRatio="none">
            <defs>
              <linearGradient id={`grass-blade-${wave.id}`} x1="0" y1="1" x2="0" y2="0">
                <stop offset="0%" stopColor="#1e230e" stopOpacity="0.92" />
                <stop offset="48%" stopColor={wave.midColor} stopOpacity="0.88" />
                <stop offset="86%" stopColor={wave.tipColor} stopOpacity="0.72" />
                <stop offset="100%" stopColor={wave.tipColor} stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d={wave.d} fill={`url(#grass-blade-${wave.id})`} />
          </svg>
        </motion.div>
      ))}
    </div>
  )
}

interface HeroProps {
  quiet: boolean
}

export default function Hero({ quiet }: HeroProps) {
  const section = useRef<HTMLElement>(null)
  const visible = useInView(section)
  const [phase, setPhase] = useState<'pre' | 'typo' | 'underline' | 'spot' | 'fixed'>('pre')

  useIsomorphicLayoutEffect(() => {
    if (quiet) {
      setPhase('fixed')
      return
    }
    setPhase('typo')
    const lineTimer = setTimeout(() => setPhase('underline'), 580)
    const spotTimer = setTimeout(() => setPhase('spot'), 1120)
    const fixTimer = setTimeout(() => setPhase('fixed'), 1460)
    return () => {
      clearTimeout(lineTimer)
      clearTimeout(spotTimer)
      clearTimeout(fixTimer)
    }
  }, [quiet])

  const { scrollYProgress } = useScroll({
    target: section,
    offset: ['start start', 'end start'],
  })
  const depth = useTransform(
    scrollYProgress,
    [0, 1],
    ['translate3d(0, 0%, 0)', 'translate3d(0, 8%, 0)']
  )

  const isPre = phase === 'pre'
  const isFixed = quiet || phase === 'fixed'
  const showLine = !quiet && (phase === 'underline' || phase === 'spot')
  const isSpotted = !quiet && phase === 'spot'

  return (
    <section className="hero" id="top" ref={section}>
      <div className="meadow absolute inset-0 overflow-hidden pointer-events-none">
        <motion.img
          className="w-full h-full object-cover"
          alt=""
          width={1881}
          height={836}
          fetchPriority="high"
          decoding="sync"
          src="./assets/guinea-field-1881.webp"
          sizes="100vw"
          srcSet="./assets/guinea-field-1881.webp 1881w, ./assets/guinea-field-3840.webp 3840w"
          style={{ transform: quiet ? 'none' : depth }}
        />
        {!quiet && visible && <Grass />}
      </div>
      <div className="container hero-grid">
        <div className="hero-copy">
          <h1 className="hero-title" aria-label="Поле правок">
            <span className="hero-line">
              ПОЛЕ
              <a
                className="title-mascot inline-block"
                href="#mascot"
                aria-label="Что означают эмоции свинки"
              >
                <motion.img
                  alt=""
                  width={256}
                  height={256}
                  decoding="sync"
                  src="./assets/mascots/idle.png"
                  initial={false}
                  animate={
                    quiet
                      ? { rotate: 0, scale: 1, y: 0 }
                      : isSpotted
                        ? { rotate: 12, scale: 1.09, y: -2 }
                        : { rotate: 0, scale: 1, y: 0 }
                  }
                  whileHover={quiet ? undefined : { rotate: 10, scale: 1.08 }}
                  whileTap={quiet ? undefined : { scale: 0.94 }}
                  transition={MASCOT_SPRING}
                />
              </a>
            </span>
            <span className="hero-line hero-word" aria-hidden="true">
              ПРАВ
              <span className="hero-swap-pair" data-typo={isPre ? 'pre' : 'live'}>
                <motion.span
                  className="hero-swap-letter hero-letter-o"
                  initial={false}
                  animate={
                    isPre
                      ? undefined
                      : quiet
                        ? { x: '0em', y: '0em', rotate: 0 }
                        : isFixed
                          ? {
                              x: '0em',
                              y: ['0em', '-0.15em', '0em'],
                              rotate: [0, -6, 0],
                            }
                          : { x: SWAP_O_OFFSET, y: '0em', rotate: 0 }
                  }
                  transition={
                    quiet || !isFixed
                      ? { duration: 0 }
                      : {
                          x: { duration: 0.92, ease: EASE_ARC },
                          y: { duration: 0.92, times: [0, 0.45, 1], ease: 'easeInOut' },
                          rotate: { duration: 0.92, times: [0, 0.45, 1], ease: 'easeInOut' },
                        }
                  }
                >
                  О
                </motion.span>
                <motion.span
                  className="hero-swap-letter hero-letter-k"
                  initial={false}
                  animate={
                    isPre
                      ? undefined
                      : quiet
                        ? { x: '0em', y: '0em', rotate: 0 }
                        : isFixed
                          ? {
                              x: '0em',
                              y: ['0em', '0.11em', '0em'],
                              rotate: [0, 5, 0],
                            }
                          : { x: SWAP_K_OFFSET, y: '0em', rotate: 0 }
                  }
                  transition={
                    quiet || !isFixed
                      ? { duration: 0 }
                      : {
                          x: { duration: 0.92, ease: EASE_ARC },
                          y: { duration: 0.92, times: [0, 0.45, 1], ease: 'easeInOut' },
                          rotate: { duration: 0.92, times: [0, 0.45, 1], ease: 'easeInOut' },
                        }
                  }
                >
                  К
                </motion.span>
                {!quiet && (
                  <motion.span
                    className="hero-typo-line"
                    aria-hidden="true"
                    initial={{ scaleX: 0, opacity: 0 }}
                    animate={
                      showLine
                        ? { scaleX: 1, opacity: 1 }
                        : { scaleX: 0, opacity: 0 }
                    }
                    style={{ transformOrigin: showLine ? '0% 50%' : '100% 50%' }}
                    transition={{
                      duration: showLine ? 0.56 : 0.48,
                      ease: EASE_EDITORIAL,
                    }}
                  />
                )}
              </span>
            </span>
          </h1>
          <p className="hero-subtitle">
            <strong>Куда я жмал…</strong> MakeSenseCheck ловит опечатки и пропущенные запятые в поле
            ввода. А если натугосерили с подачей, лучше не мучиться с правками, а переписать с нуля.
            ИИ вам в помощь
          </p>
          <Actions quiet={quiet} />
        </div>
      </div>
    </section>
  )
}

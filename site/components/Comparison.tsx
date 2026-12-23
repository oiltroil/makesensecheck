import { useEffect, useRef, useState } from 'react'
import { animate, motion, useInView, useMotionValue, useTransform } from 'motion/react'
import { EASE_FIELD, SPRING_SNAPPY, VIEWPORT_ONCE } from '@/lib/motion'

const benchmarkBase = 'https://github.com/oiltroil/makesensecheck/blob/main/benchmark'
const totalErroneous = 500
const totalClean = 500

type MetricView = 'fixed' | 'damaged'

interface ProgramResult {
  readonly name: string
  readonly fixed: number
  readonly fixedPct: number
  readonly damaged: number
  readonly noteFixed: string
  readonly noteDamaged: string
  readonly primary?: boolean
}

const results: readonly ProgramResult[] = [
  {
    name: 'MakeSenseCheck 2.9.1',
    fixed: 389,
    fixedPct: 78,
    damaged: 0,
    noteFixed: 'офлайн · F1 84,0 % · 0 из 500 чистых испорчено',
    noteDamaged: 'ни одного лишнего исправления',
    primary: true,
  },
  {
    name: 'LanguageTool 6.6',
    fixed: 210,
    fixedPct: 42,
    damaged: 46,
    noteFixed: 'локальный · F1 47,2 % · 46 из 500 чистых изменено',
    noteDamaged: '9,2 % чистых текстов затронуто',
  },
  {
    name: 'Яндекс.Спеллер',
    fixed: 204,
    fixedPct: 41,
    damaged: 14,
    noteFixed: 'онлайн, только орфография · F1 58,1 % · 14 чистых изменено',
    noteDamaged: '2,8 % чистых текстов затронуто',
  },
  {
    name: 'Словарь nspell 2.1.5',
    fixed: 108,
    fixedPct: 22,
    damaged: 78,
    noteFixed: 'офлайн, только слова · F1 26,7 % · 78 чистых изменено',
    noteDamaged: '15,6 % чистых текстов затронуто',
  },
]

const editSegments = [
  { id: 'spelling', label: 'Орфография и формы', count: 382, share: 71.8 },
  { id: 'punctuation', label: 'Пунктуация', count: 93, share: 17.5 },
  { id: 'logic', label: 'Числа и логика', count: 37, share: 7.0 },
  { id: 'style', label: 'Стиль и плеоназмы', count: 20, share: 3.8 },
] as const

function AnimatedNumber({ target, quiet }: { target: number; quiet: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true, amount: 0.4 })
  const mv = useMotionValue(quiet ? target : 0)
  const rounded = useTransform(mv, (v) => String(Math.round(v)))

  useEffect(() => {
    if (quiet) {
      mv.set(target)
      return
    }
    if (!inView) return
    const controls = animate(mv, target, { duration: 0.72, ease: EASE_FIELD })
    return () => controls.stop()
  }, [inView, mv, quiet, target])

  return <motion.span ref={ref}>{quiet ? target : rounded}</motion.span>
}

interface ComparisonProps {
  quiet: boolean
}

export default function Comparison({ quiet }: ComparisonProps) {
  const [view, setView] = useState<MetricView>('fixed')
  const [activeSeg, setActiveSeg] = useState<string>('spelling')
  const currentSeg = editSegments.find((s) => s.id === activeSeg) ?? editSegments[0]

  return (
    <section id="quality" className="container" aria-labelledby="quality-heading">
      <motion.div
        className="field-heading"
        initial={quiet ? false : { opacity: 0, y: 14 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={VIEWPORT_ONCE}
        transition={{ duration: 0.42, ease: EASE_FIELD }}
      >
        <h2 className="section-title" id="quality-heading">
          Ну и как свинка справилась?
        </h2>
        <p>
          Прогнали четыре программы без ИИ на 1 000 сообщений из поддержки, отчётов, деловой
          переписки и рабочих чатов: 500 с ошибками и 500 чистых
        </p>
      </motion.div>

      <div className="comparison grid items-center gap-10 min-[781px]:grid-cols-2">
        <motion.div
          className="comparison-lead"
          initial={quiet ? false : { opacity: 0, y: 14 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={VIEWPORT_ONCE}
          transition={{ duration: 0.44, ease: EASE_FIELD }}
        >
          <div className="score">
            <AnimatedNumber target={389} quiet={quiet} />{' '}
            <span className="score-total">из 500</span>
          </div>
          <p>
            Столько сообщений с ошибками MakeSenseCheck 2.9.1 исправил целиком, не испортив ни
            одного из 500 чистых. В первом прогоне 2.9.0 до разбора корпуса было 324 из 500 (11
            чистых затронуто)
          </p>
          <p className="quality-inline-facts">
            Кнопка «Исправить всё»: <strong>274 из 500</strong> (спорные правки оставляет вам) ·
            1 000 сообщений локально: <strong>~1 с</strong>
          </p>
        </motion.div>

        <figure className="comparison-figure m-0">
          <div className="comparison-figure-head">
            <figcaption>
              {view === 'fixed' ? 'Исправлено из 500 с ошибками' : 'Испорчено из 500 чистых'}
            </figcaption>
            <div className="quality-mode-switch" role="group" aria-label="Показатель графика">
              <button
                type="button"
                className="quality-mode-btn"
                aria-pressed={view === 'fixed'}
                onClick={() => setView('fixed')}
              >
                {view === 'fixed' && (
                  <motion.div
                    layoutId="quality-metric-pill"
                    className="quality-mode-pill"
                    aria-hidden="true"
                    transition={quiet ? { duration: 0 } : SPRING_SNAPPY}
                  />
                )}
                <span className="quality-mode-label">Ошибки</span>
              </button>
              <button
                type="button"
                className="quality-mode-btn"
                aria-pressed={view === 'damaged'}
                onClick={() => setView('damaged')}
              >
                {view === 'damaged' && (
                  <motion.div
                    layoutId="quality-metric-pill"
                    className="quality-mode-pill"
                    aria-hidden="true"
                    transition={quiet ? { duration: 0 } : SPRING_SNAPPY}
                  />
                )}
                <span className="quality-mode-label">Чистые</span>
              </button>
            </div>
          </div>

          <ol className="comparison-bars grid gap-6 list-none m-0 p-0">
            {results.map((item, i) => {
              const value = view === 'fixed' ? item.fixed : item.damaged
              const pct =
                view === 'fixed'
                  ? (100 * item.fixed) / totalErroneous
                  : Math.min(100, (100 * item.damaged) / 80)
              const suffix = view === 'fixed' ? ` · ${item.fixedPct} %` : ` из ${totalClean}`
              const note = view === 'fixed' ? item.noteFixed : item.noteDamaged

              return (
                <li
                  key={item.name}
                  className={item.primary ? 'is-primary' : undefined}
                  data-mode={view}
                >
                  <div className="comparison-row-head flex items-baseline justify-between gap-2">
                    <span>{item.name}</span>
                    <div className="comparison-row-nums tabular-nums">
                      <b className="tabular-nums">{value}</b>
                      <small>{suffix}</small>
                    </div>
                  </div>
                  <div className="track" aria-hidden="true">
                    <motion.div
                      className="bar h-full origin-left"
                      data-danger={view === 'damaged' && item.damaged > 0 ? 'true' : 'false'}
                      initial={false}
                      animate={{ scaleX: pct / 100 }}
                      transition={
                        quiet
                          ? { duration: 0 }
                          : {
                              duration: 0.52,
                              delay: i * 0.06,
                              ease: EASE_FIELD,
                            }
                      }
                    />
                  </div>
                  <p
                    className="comparison-safety"
                    data-safe={item.damaged === 0 ? 'clean' : 'warn'}
                  >
                    {note}
                  </p>
                </li>
              )
            })}
          </ol>
        </figure>
      </div>

      <div className="quality-reality">
        <div>
          <h3>Состав корпуса exam-2026</h3>
          <p>
            532 размеченные правки в 500 сообщениях (по 200 текстов на домен: поддержка, деловые
            письма, рабочие чаты, отчёты и бытовая переписка)
          </p>
          <div className="quality-seg-bar" role="group" aria-label="Состав 532 правок по типам">
            {editSegments.map((seg) => (
              <button
                key={seg.id}
                type="button"
                className="quality-seg-piece"
                data-seg={seg.id}
                aria-pressed={seg.id === activeSeg}
                aria-label={`${seg.label}: ${seg.count}`}
                style={{ width: `${Math.max(seg.share, 5)}%` }}
                onMouseEnter={() => setActiveSeg(seg.id)}
                onFocus={() => setActiveSeg(seg.id)}
                onClick={() => setActiveSeg(seg.id)}
              />
            ))}
          </div>
          <p className="quality-seg-caption tabular-nums" aria-live="polite">
            <strong>{currentSeg.count}</strong> · {currentSeg.label} ({currentSeg.share} % от 532
            правок: 382 орфография, 93 пунктуация, 37 логика, 20 стиль)
          </p>
        </div>
        <div>
          <h3>Честные условия</h3>
          <p>
            Яндекс.Спеллер и nspell не проверяют пунктуацию и арифметику. В отдельной лиге только
            по орфографии MakeSenseCheck 2.9.1 набирает F1 82,8 % (2.9.0 вслепую: 79,9 %) против
            71,5 % у Спеллера, 53,8 % у LanguageTool и 31,3 % у nspell
          </p>
        </div>
      </div>

      <details className="method">
        <summary>Методика замера и исходные файлы</summary>
        <p>
          За один проход применяли первую подсказку для каждого замечания и сверяли результат с
          эталоном. Кнопка «Исправить всё» работает осторожнее и полностью закрывает 274 из 500
          сообщений при 0 испорченных чистых. Релиз 2.9.1 дорабатывался после разбора системных
          промахов exam-2026, поэтому для честного «холодного» ориентира выше указан и нулевой
          прогон 2.9.0 (324 из 500, F1 74,9 %)
        </p>
        <div className="method-links flex flex-wrap gap-x-7">
          <a href={`${benchmarkBase}/exam-2026/README.md`}>Методика и корпус (exam-2026)</a>
          <a href={`${benchmarkBase}/exam-2026/rows.json`}>1 000 сообщений (rows.json)</a>
          <a href={`${benchmarkBase}/results/exam-2026-v2.9.0.json`}>
            Отчёт 4 программ (exam-2026-v2.9.0.json)
          </a>
          <a href={`${benchmarkBase}/exam-2026/eval.mjs`}>Скрипт замера (eval.mjs)</a>
        </div>
      </details>
    </section>
  )
}

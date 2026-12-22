import { useEffect, useRef, useState } from 'react'
import { animate, motion, useInView, useMotionValue, useTransform } from 'motion/react'
import { EASE_FIELD, SPRING_SNAPPY, VIEWPORT_ONCE } from '@/lib/motion'

const benchmark =
  'https://github.com/oiltroil/makesensecheck/blob/a362c627ee6a742620152fd0bcd4ecad897ddcd4/benchmark'
const totalErroneous = 519
const totalClean = 469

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
    name: 'MakeSenseCheck 2.8.1',
    fixed: 493,
    fixedPct: 95,
    damaged: 0,
    noteFixed: '0 из 469 чистых испорчено',
    noteDamaged: 'ни одного лишнего исправления',
    primary: true,
  },
  {
    name: 'LanguageTool 6.6',
    fixed: 243,
    fixedPct: 47,
    damaged: 30,
    noteFixed: '30 из 469 чистых изменено',
    noteDamaged: '6,4 % чистых текстов затронуто',
  },
  {
    name: 'Словарь nspell 2.1.5',
    fixed: 148,
    fixedPct: 29,
    damaged: 32,
    noteFixed: 'только слова · 32 из 469 чистых изменено',
    noteDamaged: '6,8 % чистых текстов затронуто',
  },
]

const editSegments = [
  { id: 'spelling', label: 'Орфография и формы', count: 386, share: 70.7 },
  { id: 'punctuation', label: 'Запятые', count: 132, share: 24.2 },
  { id: 'style', label: 'Стиль', count: 21, share: 3.8 },
  { id: 'logic', label: 'Числа и логика', count: 7, share: 1.3 },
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
          Прогнали три локальные программы без ИИ на 988 коротких русских сообщениях: 519 с ошибками
          и 469 чистых. Считали, сколько текстов стали верными целиком и сколько нормальных фраз
          программы испортили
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
            <AnimatedNumber target={493} quiet={quiet} />{' '}
            <span className="score-total">из 519</span>
          </div>
          <p>
            Столько сообщений с ошибками свинка исправила целиком, не тронув ни одного из 469 чистых
            текстов. В 26 сообщениях ошибки остались
          </p>
          <p className="quality-inline-facts">
            Кнопка «Исправить всё»: <strong>425 из 519</strong> (спорные правки оставляет вам) ·
            проверка 5 000 знаков локально: <strong>~40 мс</strong>
          </p>
        </motion.div>

        <figure className="comparison-figure m-0">
          <div className="comparison-figure-head">
            <figcaption>
              {view === 'fixed' ? 'Исправлено из 519 с ошибками' : 'Испорчено из 469 чистых'}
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
                  : Math.min(100, (100 * item.damaged) / 40)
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
          <h3>Что внутри теста</h3>
          <p>
            В 519 сообщениях 546 размеченных правок (Exact-Edit F1 94,1 %). На других локальных
            наборах без ИИ: dev (1 209 из 1 344) и blind (104 из 110), испорченных чистых
            текстов: 0
          </p>
          <div className="quality-seg-bar" role="group" aria-label="Состав 546 правок по типам">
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
            <strong>{currentSeg.count}</strong> · {currentSeg.label} ({currentSeg.share} % от 546
            правок: 386 орфография, 132 запятые, 21 стиль, 7 логика)
          </p>
        </div>
        <div>
          <h3>Где границы и подвох</h3>
          <p>
            Эти три корпуса мы видели во время разработки и используем как регрессионные тесты,
            поэтому на новых письмах доля полных исправлений может быть ниже. В 26 текстах ошибки
            остались: без контекста расширение не угадывает паронимы вроде «абонемент / абонент»,
            чтобы не портить верные слова
          </p>
        </div>
      </div>

      <p className="limits">
        Ещё 469 сообщений были без ошибок. Свинка оставила все как есть. LanguageTool изменил 30,
        nspell — 32
      </p>

      <details className="method">
        <summary>Методика замера и исходные файлы</summary>
        <p>
          За один проход применили первую подсказку для каждого замечания, включая те, что в
          интерфейсе требуют подтверждения, и сравнили итоговую строку с допустимыми ответами.
          Кнопка «Исправить всё» работает осторожнее и полностью исправляет 425 из 519 сообщений
        </p>
        <p>
          MakeSenseCheck проверяли офлайн без ИИ (версия 2.8.1, коммит a362c62). Для сравнения взяли
          сохранённые ответы локального LanguageTool 6.6 и nspell 2.1.5 с русским словарём
          dictionary-ru, который проверяет только отдельные слова. Облачные и платные сервисы в тест
          не включали
        </p>
        <div className="method-links flex flex-wrap gap-x-7">
          <a href={`${benchmark}/data/holdout.json`}>Сообщения и ответы (holdout.json)</a>
          <a href={`${benchmark.replace('/blob/', '/tree/')}/results`}>Сохранённые ответы программ</a>
          <a href={`${benchmark}/quality.mjs`}>Код замера (quality.mjs)</a>
          <a href={`${benchmark}/batch.mjs`}>Сравнение проходов (batch.mjs)</a>
        </div>
      </details>
    </section>
  )
}

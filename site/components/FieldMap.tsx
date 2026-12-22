import { useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { guide } from '@/components/guide'
import { EASE_FIELD, SPRING_SNAPPY, VIEWPORT_ONCE } from '@/lib/motion'

export function moveFocus(
  event: KeyboardEvent<HTMLButtonElement>,
  index: number,
  length: number
) {
  const moves: Record<string, number> = {
    ArrowLeft: index - 1,
    ArrowRight: index + 1,
    ArrowDown: index + 1,
    ArrowUp: index - 1,
    Home: 0,
    End: length - 1,
  }
  if (!Object.hasOwn(moves, event.key)) return
  event.preventDefault()
  const parent = event.currentTarget.parentElement
  if (!parent) return
  const target = parent.children[(moves[event.key] + length) % length] as HTMLElement | undefined
  if (!target) return
  target.focus({ preventScroll: true })
  target.click()
}

const ROUTE_PATH =
  'M 100 134 C 195 134 210 96 300 96 C 390 96 410 139 500 139 C 590 139 610 91 700 91 C 790 91 815 125 900 125'

interface FieldMapProps {
  quiet: boolean
}

export default function FieldMap({ quiet }: FieldMapProps) {
  const [active, setActive] = useState(0)
  const [direction, setDirection] = useState(1)
  const heading = useRef<HTMLHeadingElement>(null)
  const topic = guide[active]

  function selectTopic(nextIndex: number, scrollIfHidden?: HTMLElement | null) {
    const normalized = (nextIndex + guide.length) % guide.length
    setDirection(normalized >= active ? 1 : -1)
    setActive(normalized)
    if (
      scrollIfHidden &&
      heading.current &&
      heading.current.getBoundingClientRect().top > innerHeight - 130
    ) {
      scrollIfHidden.closest('.trail')?.scrollIntoView({ block: 'start' })
    }
  }

  function showPoint(event: MouseEvent<HTMLButtonElement>, i: number) {
    selectTopic(i, event.currentTarget)
  }

  return (
    <section id="features" aria-labelledby="features-heading">
      <motion.div
        className="container field-heading"
        initial={quiet ? false : { opacity: 0, y: 14 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={VIEWPORT_ONCE}
        transition={{ duration: 0.42, ease: EASE_FIELD }}
      >
        <h2 className="section-title" id="features-heading">
          Карта поля
        </h2>
        <p>
          Пять разделов, от опечаток до ручной проверки с ИИ. Нажмите на точку на линии или
          листайте стрелками
        </p>
      </motion.div>

      <div className="container">
        <div className="trail" aria-label="Схема возможностей расширения">
          <svg
            className="trail-svg"
            aria-hidden="true"
            viewBox="0 0 1000 240"
            preserveAspectRatio="none"
          >
            <g className="trail-contours" fill="none" stroke="currentColor" strokeWidth="1">
              <path d="M -20 42 C 210 10 380 86 580 50 C 760 18 880 72 1020 34" />
              <path d="M -20 198 C 180 162 340 226 560 186 C 750 152 870 214 1020 176" />
              <path d="M 140 236 C 320 178 490 210 690 168 C 830 138 920 154 1020 140" />
            </g>
            <motion.path
              className="trail-track"
              d={ROUTE_PATH}
              fill="none"
              strokeWidth="1.6"
              strokeDasharray="5 7"
              vectorEffect="non-scaling-stroke"
              initial={quiet ? false : { opacity: 0 }}
              whileInView={{ opacity: 0.55 }}
              viewport={VIEWPORT_ONCE}
              transition={{ duration: 0.6, ease: EASE_FIELD }}
            />
            <motion.path
              className="trail-progress"
              d={ROUTE_PATH}
              fill="none"
              strokeWidth="2.4"
              strokeLinecap="round"
              initial={false}
              animate={{
                pathLength: active === 0 ? 0 : topic.trailProgress,
                opacity: active === 0 ? 0 : 1,
              }}
              transition={
                quiet
                  ? { duration: 0 }
                  : { type: 'spring', visualDuration: 0.44, bounce: 0.14 }
              }
            />
          </svg>

          <div className="trail-points" role="group" aria-label="Возможности расширения">
            {guide.map((item, i) => {
              const isSelected = i === active
              const [x, y] = item.coords
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={isSelected}
                  data-passed={i <= active ? 'true' : 'false'}
                  style={{ '--x': `${x}%`, '--y': `${y}%` } as CSSProperties}
                  onClick={(event) => showPoint(event, i)}
                  onKeyDown={(event) => moveFocus(event, i, guide.length)}
                >
                  {isSelected && !quiet && (
                    <motion.i
                      layoutId="trail-active-halo"
                      className="trail-halo"
                      aria-hidden="true"
                      transition={SPRING_SNAPPY}
                    />
                  )}
                  <motion.span
                    className="trail-dot"
                    aria-hidden="true"
                    animate={
                      quiet
                        ? undefined
                        : { scale: isSelected ? 1.32 : 1 }
                    }
                    whileHover={quiet ? undefined : { scale: isSelected ? 1.38 : 1.28 }}
                    whileTap={quiet ? undefined : { scale: 0.92 }}
                    transition={SPRING_SNAPPY}
                  />
                  <span className="trail-point-label">{item.shortLabel}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="trail-guide">
          <div className="trail-stage" aria-live="polite" aria-atomic="true">
            <div className="trail-stage-lead">
              <div className="trail-stage-copy">
                <p className="trail-mode-line">{topic.mode}</p>
                <h3 ref={heading} id="trail-title">
                  {topic.title}
                </h3>
                <p className="trail-panel-summary">{topic.summary}</p>
              </div>

              <AnimatePresence mode="wait" initial={false}>
                <motion.figure
                  key={topic.id}
                  className="trail-example"
                  initial={quiet ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={quiet ? undefined : { opacity: 0, y: -4 }}
                  transition={quiet ? { duration: 0 } : { duration: 0.18, ease: EASE_FIELD }}
                >
                  <div className="trail-example-before">
                    <span className="trail-strike-wrap">
                      {topic.example.before}
                      <motion.span
                        className="trail-strike-line"
                        aria-hidden="true"
                        initial={quiet ? false : { scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={
                          quiet
                            ? { duration: 0 }
                            : { duration: 0.34, delay: 0.08, ease: EASE_FIELD }
                        }
                      />
                    </span>
                  </div>
                  <motion.div
                    className="trail-example-after"
                    initial={quiet ? false : { opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={
                      quiet
                        ? { duration: 0 }
                        : { duration: 0.24, delay: 0.16, ease: EASE_FIELD }
                    }
                  >
                    {topic.example.after}
                  </motion.div>
                  <figcaption>{topic.example.note}</figcaption>
                </motion.figure>
              </AnimatePresence>

              <div className="trail-controls">
                <motion.button
                  type="button"
                  className="trail-step-btn"
                  aria-label="Предыдущая тема"
                  whileTap={quiet ? undefined : { scale: 0.92 }}
                  transition={SPRING_SNAPPY}
                  onClick={() => selectTopic(active - 1)}
                >
                  <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12.5 5 7.5 10l5 5" />
                  </svg>
                </motion.button>
                <motion.button
                  type="button"
                  className="trail-step-btn"
                  aria-label="Следующая тема"
                  whileTap={quiet ? undefined : { scale: 0.92 }}
                  transition={SPRING_SNAPPY}
                  onClick={() => selectTopic(active + 1)}
                >
                  <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M7.5 5l5 5-5 5" />
                  </svg>
                </motion.button>
                <span className="trail-counter tabular-nums" aria-hidden="true">
                  {active + 1} из {guide.length}
                </span>
                <a className="field-link" href="./features.html">
                  Все возможности
                </a>
              </div>
            </div>

            <AnimatePresence mode="wait" initial={false}>
              <motion.ul
                key={topic.id}
                className="daily-features-list"
                initial={quiet ? false : { opacity: 0, x: direction * 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={quiet ? undefined : { opacity: 0, x: direction * -8 }}
                transition={quiet ? { duration: 0 } : { duration: 0.2, ease: EASE_FIELD }}
              >
                {topic.items.map((item, i) => (
                  <motion.li
                    key={item.name}
                    className="feature-row"
                    initial={quiet ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={
                      quiet
                        ? { duration: 0 }
                        : { duration: 0.22, delay: i * 0.04, ease: EASE_FIELD }
                    }
                  >
                    <h4>{item.name}</h4>
                    <p>{item.text}</p>
                  </motion.li>
                ))}
              </motion.ul>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </section>
  )
}

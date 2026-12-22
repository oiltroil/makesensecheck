import { useState, useRef } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { MOOD_ORDER, MOOD_DATA } from '@/components/moods'
import { moveFocus } from '@/components/FieldMap'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { EASE_FIELD, SPRING_SNAPPY, VIEWPORT_ONCE } from '@/lib/motion'

const labels: readonly (readonly [title: string, subtitle: string, short?: string])[] = [
  ['Ждёт', 'Пауза при наборе'],
  ['Проверяет', 'Надевает очки'],
  ['Нашла', 'Поднимает ушко'],
  ['Чисто', 'Замечаний нет'],
  ['Нет связи с ИИ', 'Проверка без ИИ доступна', 'Сбой ИИ'],
]

interface MascotProps {
  quiet: boolean
}

export default function Mascot({ quiet }: MascotProps) {
  const [index, select] = useState(1)
  const stage = useRef<HTMLDivElement>(null)
  const mood = MOOD_ORDER[index]
  const info = MOOD_DATA[mood]

  function change(i: number) {
    select(i)
    const stageEl = stage.current
    if (!stageEl) return
    const bounds = stageEl.getBoundingClientRect()
    if (innerWidth <= 960 && (bounds.top < 78 || bounds.bottom > innerHeight - 16)) {
      stageEl.closest('.mood-showcase')?.scrollIntoView({ block: 'start' })
    }
  }

  return (
    <section className="section" id="mascot">
      <div className="container">
        <motion.div
          className="section-head-split"
          initial={quiet ? false : { opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={VIEWPORT_ONCE}
          transition={{ duration: 0.45, ease: EASE_FIELD }}
        >
          <div className="section-head-left">
            <h2 className="section-title">Да, я люблю морских свинок. Дальше что?</h2>
            <p className="section-desc">
              У этой, кстати, есть работа. По мордочке видно, что происходит с текстом. Нажмите на
              свинку в поле ввода, чтобы узнать, что опять не так
            </p>
          </div>
          <div className="mascot-head-action">
            <Button
              variant="secondary"
              id="mood-next-btn"
              onClick={() => change((index + 1) % MOOD_ORDER.length)}
            >
              Следующий статус
            </Button>
          </div>
        </motion.div>
        <div className="mood-showcase">
          <div className="mood-list" role="tablist" aria-label="Выберите эмоцию морской свинки">
            {MOOD_ORDER.map((id, i) => {
              const [title, subtitle, short = title] = labels[i]
              const isSelected = i === index
              return (
                <button
                  type="button"
                  role="tab"
                  className="mood-tab"
                  key={id}
                  id={`mood-tab-${id}`}
                  data-mood-select={id}
                  aria-label={title}
                  aria-selected={isSelected}
                  tabIndex={isSelected ? 0 : -1}
                  aria-controls="mood-stage-panel"
                  onClick={() => change(i)}
                  onKeyDown={(e) => moveFocus(e, i, labels.length)}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="mood-active-bar"
                      className="mood-active-bar"
                      aria-hidden="true"
                      transition={quiet ? { duration: 0 } : SPRING_SNAPPY}
                    />
                  )}
                  <motion.span
                    className="mood-thumb"
                    data-mood={id}
                    aria-hidden="true"
                    whileHover={quiet ? undefined : { y: -3, rotate: -4 }}
                    transition={SPRING_SNAPPY}
                  >
                    <img src={MOOD_DATA[id].image} alt="" width={62} height={62} decoding="async" />
                  </motion.span>
                  <span className="mood-tab-body">
                    <span className="mood-tab-title">{title}</span>
                    <span className="mood-tab-sub">{subtitle}</span>
                  </span>
                  <span className="mood-tab-compact" aria-hidden="true">
                    {short}
                  </span>
                </button>
              )
            })}
          </div>
          <div
            className="mood-stage"
            id="mood-stage-panel"
            role="tabpanel"
            aria-labelledby={`mood-tab-${mood}`}
            data-mood={mood}
          >
            <div className="mood-stage-art" ref={stage}>
              <motion.img
                key={mood}
                className="mood-mascot-large"
                id="mood-mascot"
                data-mood={mood}
                initial={quiet ? false : { scale: 0.88, rotate: -6, opacity: 0.65 }}
                animate={{ scale: 1, rotate: 0, opacity: 1 }}
                transition={quiet ? { duration: 0 } : { type: 'spring', visualDuration: 0.3, bounce: 0.28 }}
                src={info.image}
                width={168}
                height={168}
                alt=""
              />
            </div>
            <div className="mood-stage-info" aria-live="polite">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={mood}
                  initial={quiet ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={quiet ? undefined : { opacity: 0, y: -6 }}
                  transition={quiet ? { duration: 0 } : { duration: 0.18, ease: EASE_FIELD }}
                >
                  <div className="mood-stage-meta">
                    <Badge>{info.trigger}</Badge>
                  </div>
                  <h3 className="mood-stage-title">{info.title}</h3>
                  <p className="mood-stage-desc">{info.desc}</p>
                  <div className="mood-badge-preview-row">
                    <span className="mood-preview-caption">В поле ввода</span>
                    <div className="live-pill-preview" id="mood-live-pill" data-mood={mood}>
                      <img src={info.image} width={26} height={26} alt="" />
                      <span className="live-pill-indicator">{info.indicator}</span>
                      <span className="live-pill-text">{info.pillText}</span>
                    </div>
                  </div>
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

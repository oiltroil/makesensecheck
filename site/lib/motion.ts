import type { Transition, Variants } from 'motion/react'

export const EASE_FIELD: readonly [number, number, number, number] = [0.22, 1, 0.36, 1]

export const SPRING_SNAPPY: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 34,
  mass: 0.7,
}

export const SPRING_GENTLE: Transition = {
  type: 'spring',
  visualDuration: 0.28,
  bounce: 0.16,
}

export const VIEWPORT_ONCE = {
  once: true,
  amount: 0.2,
} as const

export const revealUp: Variants = {
  hidden: { opacity: 0, y: 18 },
  visible: (delay = 0) => ({
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.48,
      delay,
      ease: EASE_FIELD,
    },
  }),
}

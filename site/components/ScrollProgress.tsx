import { motion, useScroll } from 'motion/react'

interface ScrollProgressProps {
  quiet: boolean
}

export default function ScrollProgress({ quiet }: ScrollProgressProps) {
  const { scrollYProgress } = useScroll()

  if (quiet) return null

  return (
    <motion.div
      className="scroll-progress-bar"
      style={{ scaleX: scrollYProgress }}
      aria-hidden="true"
    />
  )
}

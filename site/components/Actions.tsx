import { motion } from 'motion/react'
import release from '../../docs/release-meta.json'
import { cn } from '@/lib/utils'
import { buttonVariants } from '@/components/ui/button'
import { SPRING_SNAPPY } from '@/lib/motion'

interface ActionsProps {
  quiet?: boolean
}

export default function Actions({ quiet = false }: ActionsProps) {
  return (
    <>
      <div className="hero-cta">
        <motion.a
          href="https://github.com/oiltroil/makesensecheck/releases/latest/download/makesensecheck.zip"
          className={cn(buttonVariants({ variant: 'default' }))}
          id="download-btn"
          whileHover={quiet ? undefined : { y: -1 }}
          whileTap={quiet ? undefined : { scale: 0.98 }}
          transition={SPRING_SNAPPY}
        >
          <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="7 10 12 15 17 10" />
            <line x1="12" y1="15" x2="12" y2="3" />
          </svg>
          <span>Скачать бесплатно</span>
        </motion.a>

        <motion.a
          href="#demo"
          className={cn(buttonVariants({ variant: 'secondary' }), 'hero-demo-cta')}
          whileHover={quiet ? undefined : { y: -1 }}
          whileTap={quiet ? undefined : { scale: 0.98 }}
          transition={SPRING_SNAPPY}
        >
          Проверить пример
        </motion.a>

        <motion.a
          href="#install"
          className={cn(buttonVariants({ variant: 'secondary' }), 'hero-install-cta')}
          whileHover={quiet ? undefined : { y: -1 }}
          whileTap={quiet ? undefined : { scale: 0.98 }}
          transition={SPRING_SNAPPY}
        >
          Как установить
        </motion.a>
      </div>

      <p className="hero-availability">
        <span className="hero-version" data-msc-version="">
          v{release.version}
        </span>{' '}
        · <span data-msc-size="">{release.sizeFormatted}</span> · Для Chrome, Edge и Яндекс Браузера
        на компьютере
      </p>
    </>
  )
}

import { useEffect, useSyncExternalStore } from 'react'
import { motion } from 'motion/react'
import { Header, Installation, Closing, Footer } from '@/components/Chrome'
import Hero from '@/components/Hero'
import FieldMap from '@/components/FieldMap'
import Mascot from '@/components/Mascot'
import Comparison from '@/components/Comparison'
import { mountProof } from '@/components/proof'
import { mountControls } from '@/components/controls'
import { EASE_FIELD, VIEWPORT_ONCE } from '@/lib/motion'

const preference = () => matchMedia('(prefers-reduced-motion: reduce)')

function subscribe(update: () => void) {
  const media = preference()
  media.addEventListener('change', update)
  return () => media.removeEventListener('change', update)
}

export default function Home() {
  const quiet = useSyncExternalStore(
    subscribe,
    () => preference().matches,
    () => true
  )

  useEffect(() => {
    const host = document.querySelector<HTMLElement>('msc-proof-field')
    if (host && !host.shadowRoot) {
      mountProof(host)
      mountControls()
    }
  }, [])

  return (
    <>
      <Header quiet={quiet} />
      <main id="main-content">
        <Hero quiet={quiet} />
        <section className="msc-proof-section" id="demo" aria-labelledby="demo-heading">
          <motion.header
            className="field-intro"
            initial={quiet ? false : { opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={VIEWPORT_ONCE}
            transition={{ duration: 0.45, ease: EASE_FIELD }}
          >
            <h2 className="section-title" id="demo-heading">
              Проба пера
            </h2>
            <p>
              Выберите пример и нажмите на подчёркнутую фразу. Спорные правки вы принимаете сами
            </p>
          </motion.header>
          <msc-proof-field />
          <p className="offline-info">
            В расширении орфография и пунктуация на русском работают офлайн
          </p>
          <noscript>Для интерактивного примера включите JavaScript</noscript>
        </section>
        <FieldMap quiet={quiet} />
        <Mascot quiet={quiet} />
        <Comparison quiet={quiet} />
        <Installation quiet={quiet} />
        <Closing quiet={quiet} />
      </main>
      <Footer />
    </>
  )
}

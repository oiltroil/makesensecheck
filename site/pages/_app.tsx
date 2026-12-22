import type { AppProps } from 'next/app'
import { MotionConfig } from 'motion/react'
import '@/styles/tailwind.css'
import '@/styles/base.css'
import '@/styles/guide.css'
import '@/styles/landscape.css'

export default function App({ Component, pageProps }: AppProps) {
  return (
    <MotionConfig reducedMotion="user">
      <Component {...pageProps} />
    </MotionConfig>
  )
}

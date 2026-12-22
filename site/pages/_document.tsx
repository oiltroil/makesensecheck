import { Html, Head, Main, NextScript } from 'next/document'

export default function Document() {
  return (
    <Html lang="ru" className="dark">
      <Head>
        <link
          rel="preload"
          as="image"
          href="./assets/guinea-field-1881.webp"
          imageSrcSet="./assets/guinea-field-1881.webp 1881w, ./assets/guinea-field-3840.webp 3840w"
          imageSizes="100vw"
          fetchPriority="high"
        />
        <link rel="preload" as="image" href="./assets/mascots/idle.png" />
        <link rel="stylesheet" href="./assets/landing-fonts.css" />
        <link rel="stylesheet" href="./assets/field-scan.css" />
        <script
          dangerouslySetInnerHTML={{
            __html: `try {
        if (localStorage.getItem('msc_site_theme') === 'light') document.documentElement.classList.remove('dark');
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) document.documentElement.classList.add('has-motion');
      } catch {}`,
          }}
        />
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  )
}

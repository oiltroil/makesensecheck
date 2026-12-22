import Head from 'next/head'
import { motion } from 'motion/react'
import release from '../../docs/release-meta.json'
import { buttonVariants } from '@/components/ui/button'
import ScrollProgress from '@/components/ScrollProgress'
import { EASE_FIELD, SPRING_SNAPPY, VIEWPORT_ONCE } from '@/lib/motion'

interface QuietProps {
  quiet?: boolean
}

export function Header({ quiet = false }: QuietProps) {
  return (
    <>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>MakeSenseCheck — бесплатная проверка русского текста в браузере</title>
        <meta
          name="description"
          content="Исправляйте опечатки и запятые прямо в письмах и чатах. Меняйте раскладку целой фразы и проверяйте текст перед отправкой. Бесплатно, офлайн, без регистрации."
        />
        <link rel="icon" href="./assets/icons/icon.svg" />
        <meta property="og:type" content="website" />
        <meta property="og:url" content="https://oiltroil.github.io/makesensecheck/" />
        <meta property="og:site_name" content="MakeSenseCheck" />
        <meta property="og:locale" content="ru_RU" />
        <meta
          property="og:title"
          content="MakeSenseCheck — бесплатная проверка русского текста в браузере"
        />
        <meta
          property="og:description"
          content="Исправляйте опечатки и запятые прямо в письмах и чатах. Меняйте раскладку целой фразы и проверяйте текст перед отправкой. Бесплатно, офлайн, без регистрации."
        />
        <meta
          property="og:image"
          content="https://oiltroil.github.io/makesensecheck/assets/og-preview.png"
        />
        <meta property="og:image:width" content="1280" />
        <meta property="og:image:height" content="640" />
        <meta
          property="og:image:alt"
          content="Поле правок — морская свинка на стопке рукописей с красным карандашом"
        />
        <meta name="twitter:card" content="summary_large_image" />
        <meta
          name="twitter:title"
          content="MakeSenseCheck — бесплатная проверка русского текста в браузере"
        />
        <meta
          name="twitter:description"
          content="Исправляйте опечатки и запятые прямо в письмах и чатах. Меняйте раскладку целой фразы и проверяйте текст перед отправкой. Бесплатно, офлайн, без регистрации."
        />
        <meta
          name="twitter:image"
          content="https://oiltroil.github.io/makesensecheck/assets/og-preview.png"
        />
      </Head>
      <a href="#main-content" className="skip-link">
        Перейти к содержимому
      </a>

      <header className="site-header landing-header">
        <div className="container header-inner">
          <a href="#top" className="brand" aria-label="MakeSenseCheck, к началу страницы">
            <span className="brand-name">
              MakeSense<span>/</span>Check
            </span>
          </a>

          <nav className="nav" aria-label="Основная навигация">
            <a href="#demo" className="nav-link">
              Пример
            </a>
            <a href="#features" className="nav-link">
              Карта поля
            </a>
            <a href="#mascot" className="nav-link">
              Маскот
            </a>
            <a href="#quality" className="nav-link">
              Сравнение
            </a>
            <a href="#install" className="nav-link">
              Установка
            </a>
            <a href="#faq" className="nav-link">
              Вопросы
            </a>
          </nav>

          <div className="header-actions">
            <button
              type="button"
              id="theme-toggle"
              className="icon-btn"
              aria-label="Переключить светлую или тёмную тему"
              title="Переключить тему"
            >
              <svg
                className="icon-sun"
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
              </svg>
              <svg
                className="icon-moon"
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
              </svg>
            </button>

            <a
              href="https://github.com/oiltroil/makesensecheck"
              target="_blank"
              rel="noopener noreferrer"
              className="github-btn"
              aria-label="Исходный код на GitHub"
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
                <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
              </svg>
              <span>GitHub</span>
            </a>
            <button
              type="button"
              id="menu-switch"
              className="icon-btn"
              aria-expanded="false"
              aria-label="Меню"
              aria-controls="mobile-links"
            >
              <svg
                width="22"
                height="22"
                viewBox="0 0 22 22"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                aria-hidden="true"
              >
                <path d="M2 7h18M2 15h18" />
              </svg>
            </button>
          </div>
        </div>

        <nav id="mobile-links" className="nav-mobile" aria-label="Мобильная навигация">
          <div className="container nav-mobile-inner">
            <a href="#demo" className="nav-mobile-link">
              Пример
            </a>
            <a href="#features" className="nav-mobile-link">
              Карта поля
            </a>
            <a href="#mascot" className="nav-mobile-link">
              Маскот
            </a>
            <a href="#quality" className="nav-mobile-link">
              Сравнение
            </a>
            <a href="#install" className="nav-mobile-link">
              Установка
            </a>
            <a href="#faq" className="nav-mobile-link">
              Вопросы
            </a>
          </div>
        </nav>

        <ScrollProgress quiet={quiet} />
      </header>
    </>
  )
}

export function Installation({ quiet = false }: QuietProps) {
  return (
    <>
      <motion.section
        className="msc-install"
        id="install"
        initial={quiet ? false : { opacity: 0, y: 18 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={VIEWPORT_ONCE}
        transition={{ duration: 0.48, ease: EASE_FIELD }}
      >
        <div>
          <h2>Установка на ПК</h2>
          <a
            className="button"
            href="https://github.com/oiltroil/makesensecheck/releases/latest/download/makesensecheck.zip"
          >
            <svg
              viewBox="0 0 24 24"
              width="21"
              height="21"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <path d="M12 3v12m-5-5 5 5 5-5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" />
            </svg>{' '}
            Скачать .zip
          </a>
          <p className="version">
            <span data-msc-version="">v{release.version}</span> ·{' '}
            <span data-msc-size="">{release.sizeFormatted}</span> · Бесплатно
            <br />
            Орфография и пунктуация без регистрации
          </p>
        </div>
        <div>
          <div className="browser-picker">
            <label htmlFor="browser">Браузер</label>
            <select id="browser">
              <option value="chrome://extensions">Chrome</option>
              <option value="edge://extensions">Edge</option>
              <option value="browser://extensions">Яндекс Браузер</option>
            </select>
          </div>
          <ol className="steps">
            <motion.li
              initial={quiet ? false : { opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={VIEWPORT_ONCE}
              transition={{ duration: 0.38, delay: 0, ease: EASE_FIELD }}
            >
              <h3>Распакуйте архив</h3>
              <p>
                Выберите постоянную папку для MakeSenseCheck. Браузер будет загружать расширение из
                неё
              </p>
            </motion.li>
            <motion.li
              initial={quiet ? false : { opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={VIEWPORT_ONCE}
              transition={{ duration: 0.38, delay: 0.08, ease: EASE_FIELD }}
            >
              <h3>Включите режим разработчика</h3>
              <p>
                Вставьте этот адрес в строку браузера и включите «Режим разработчика» на открывшейся
                странице
              </p>
              <div className="install-copy">
                <code id="ext-url-code">chrome://extensions</code>
                <button type="button" id="copy-ext-url">
                  Скопировать
                </button>
              </div>
            </motion.li>
            <motion.li
              initial={quiet ? false : { opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={VIEWPORT_ONCE}
              transition={{ duration: 0.38, delay: 0.16, ease: EASE_FIELD }}
            >
              <h3>Загрузите папку</h3>
              <p>
                Нажмите «Загрузить распакованное расширение» и выберите папку с файлом
                manifest.json. Обновите открытую вкладку с почтой или чатом
              </p>
            </motion.li>
          </ol>
        </div>
      </motion.section>

      <section className="section" id="faq">
        <div className="container faq-grid">
          <motion.div
            className="faq-lead"
            initial={quiet ? false : { opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={VIEWPORT_ONCE}
            transition={{ duration: 0.44, ease: EASE_FIELD }}
          >
            <h2 className="section-title">Эти вопросы с нами в одной комнате?</h2>
          </motion.div>

          <div className="faq-list">
            <details className="faq-item" open>
              <summary>
                Сколько стоит проверка?
                <span className="faq-marker" aria-hidden="true" />
              </summary>
              <div className="faq-body">
                Само расширение, проверка в браузере и локальная Ollama бесплатны. Если подключить
                облачный ИИ, за запросы вы платите выбранному сервису по своему ключу
              </div>
            </details>

            <details className="faq-item">
              <summary>
                Нужен ли интернет и куда уходят тексты?
                <span className="faq-marker" aria-hidden="true" />
              </summary>
              <div className="faq-body">
                По умолчанию работает режим «Только офлайн», так что тексты не покидают браузер и
                фоновых запросов нет. Для облачного ИИ нужно отдельно включить разрешение, и тогда
                текст получит выбранный сервис (или резервный, если настроено переключение). С
                локальной Ollama всё остаётся на вашем компьютере. Обновления проверяются только по
                кнопке в настройках
              </div>
            </details>

            <details className="faq-item">
              <summary>
                Как быстро исправить текст, набранный не в той раскладке?
                <span className="faq-marker" aria-hidden="true" />
              </summary>
              <div className="faq-body">
                Выделите фразу вроде «Ghbdtn» и нажмите Alt + L. Раскладка сменится сама, и
                перепечатывать текст заново не придётся. Это сочетание не мешает системному Alt +
                Shift
              </div>
            </details>

            <details className="faq-item">
              <summary>
                Где работает проверка, если на сайте нет встроенной свинки?
                <span className="faq-marker" aria-hidden="true" />
              </summary>
              <div className="faq-body">
                Нажмите на значок расширения и вставьте текст в окно быстрой проверки, либо откройте
                боковую панель для длинного документа. Выделенный фрагмент на любой странице
                проверяется по Ctrl + Shift + Y, а на ненужных сайтах проверку можно выключить
              </div>
            </details>

            <details className="faq-item">
              <summary>
                Что умеет ИИ: глубокая проверка, тон и перефразирование?
                <span className="faq-marker" aria-hidden="true" />
              </summary>
              <div className="faq-body">
                По Ctrl + Shift + E модель разбирает сложный контекст и логику. Через панель
                выделения можно подобрать синоним, сократить абзац, убрать штампы, смягчить тон или
                переписать фразу с нуля. Для каждого сайта можно задать свой тон, от делового до
                дружелюбного
              </div>
            </details>

            <details className="faq-item">
              <summary>
                Как перенести словарь и правила команды в другой браузер?
                <span className="faq-marker" aria-hidden="true" />
              </summary>
              <div className="faq-body">
                Выгрузите личный словарь, стоп-слова, правила «вы / Вы» и настройки сайтов в JSON, а
                потом загрузите этот файл в другом браузере или соберите командный пакет. Ключи API
                туда не попадают, но перед отправкой коллегам лучше проверить список сайтов
              </div>
            </details>

            <details className="faq-item">
              <summary>
                Какие браузеры подходят и как обновлять расширение из архива?
                <span className="faq-marker" aria-hidden="true" />
              </summary>
              <div className="faq-body">
                Расширение работает на компьютере в Chrome, Edge, Яндекс Браузере и других браузерах
                на Chromium с Manifest V3. Для обновления проверьте версию в настройках, распакуйте
                свежий архив в ту же папку с заменой файлов и нажмите «Обновить» на странице
                расширений
              </div>
            </details>
          </div>
        </div>
      </section>
    </>
  )
}

export function Closing({ quiet = false }: QuietProps) {
  return (
    <section className="endplate" aria-label="Скачать MakeSenseCheck">
      <motion.div
        className="container"
        initial={quiet ? false : { opacity: 0, y: 18 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={VIEWPORT_ONCE}
        transition={{ duration: 0.48, ease: EASE_FIELD }}
      >
        <h2>
          Морской свинке нужна компания,
          <br /> а&nbsp;тексту — второй&nbsp;взгляд
        </h2>
        <motion.a
          href="https://github.com/oiltroil/makesensecheck/releases/latest/download/makesensecheck.zip"
          className={buttonVariants({ variant: 'default' })}
          whileHover={quiet ? undefined : { y: -1 }}
          whileTap={quiet ? undefined : { scale: 0.98 }}
          transition={SPRING_SNAPPY}
        >
          <span className="endplate-download-desktop">Скачать бесплатно ↓</span>
          <span className="endplate-download-mobile">Скачать ZIP для компьютера ↓</span>
        </motion.a>
      </motion.div>
      <div className="endplate-media">
        <img
          src="./assets/dusk-field.webp"
          srcSet="./assets/dusk-field.webp 2172w, ./assets/dusk-3840.webp 3840w"
          sizes="100vw"
          width={2172}
          height={724}
          alt=""
          loading="lazy"
          decoding="async"
        />
      </div>
    </section>
  )
}

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="container footer-inner">
        <div className="footer-brand">
          <img src="./assets/icons/icon.svg" alt="" width={24} height={24} />
          <span className="footer-title">MakeSenseCheck</span>
          <a
            href={`https://github.com/oiltroil/makesensecheck/releases/tag/v${release.version}`}
            className="footer-ver"
            data-msc-version=""
          >
            v{release.version}
          </a>
        </div>

        <div className="footer-links">
          <a
            href="https://github.com/oiltroil/makesensecheck"
            target="_blank"
            rel="noopener noreferrer"
          >
            GitHub
          </a>
          <span aria-hidden="true">·</span>
          <a
            href="https://github.com/oiltroil/makesensecheck/releases"
            target="_blank"
            rel="noopener noreferrer"
          >
            Релизы
          </a>
          <span aria-hidden="true">·</span>
          <a href="./stats.html">Статистика</a>
          <span aria-hidden="true">·</span>
          <a href="./privacy.html">Приватность</a>
          <span aria-hidden="true">·</span>
          <a
            href="https://github.com/oiltroil/makesensecheck/blob/main/LICENSE"
            target="_blank"
            rel="noopener noreferrer"
          >
            Лицензия
          </a>
        </div>
      </div>
    </footer>
  )
}

export function mountControls(): void {
  const navigation = [...document.querySelectorAll<HTMLAnchorElement>('.nav-link, .nav-mobile-link')]
  const sections = [...document.querySelectorAll<HTMLElement>('main section[id]')]
  let currentSection: HTMLElement | undefined
  let rafId = 0

  function markSection() {
    rafId = 0
    const edge = Math.min(innerHeight * 0.35, 200)
    const current = sections.filter((section) => section.getBoundingClientRect().top <= edge).pop()
    if (current === currentSection) return
    currentSection = current
    for (const link of navigation) {
      if (current && link.hash === `#${current.id}`) link.setAttribute('aria-current', 'location')
      else link.removeAttribute('aria-current')
    }
  }

  function scheduleMarkSection() {
    if (!rafId) rafId = requestAnimationFrame(markSection)
  }

  window.addEventListener('scroll', scheduleMarkSection, { passive: true })
  window.addEventListener('resize', scheduleMarkSection, { passive: true })
  window.addEventListener('load', markSection)
  markSection()

  const anchor = sections.find((section) => `#${section.id}` === location.hash)
  if (anchor) {
    document.fonts.ready.then(() => {
      if (`#${anchor.id}` === location.hash) anchor.scrollIntoView({ behavior: 'instant' })
    })
  }

  const themeToggle = document.getElementById('theme-toggle')
  if (themeToggle) {
    themeToggle.setAttribute('aria-pressed', String(document.documentElement.classList.contains('dark')))
    themeToggle.addEventListener('click', () => {
      const nextDark = !document.documentElement.classList.contains('dark')
      document.documentElement.classList.toggle('dark', nextDark)
      themeToggle.setAttribute('aria-pressed', String(nextDark))
      try {
        localStorage.setItem('msc_site_theme', nextDark ? 'dark' : 'light')
      } catch {
        // Ignore storage errors in private mode
      }
    })
  }

  const copyBtn = document.getElementById('copy-ext-url') as HTMLButtonElement | null
  const browserPicker = document.getElementById('browser') as HTMLSelectElement | null
  const extensionsAddress = document.getElementById('ext-url-code')

  if (browserPicker && extensionsAddress) {
    const ua = navigator.userAgent
    browserPicker.selectedIndex = /Edg[A-Za-z]*\//.test(ua)
      ? 1
      : /YaBrowser\//.test(ua)
        ? 2
        : 0
    const syncAddress = () => {
      extensionsAddress.textContent = browserPicker.value
    }
    browserPicker.addEventListener('change', syncAddress)
    syncAddress()

    const pickerLabel = browserPicker.parentElement?.querySelector('label')
    const choices = [...browserPicker.options]
    if (pickerLabel && choices.length) {
      const picker = document.createElement('div')
      picker.className = 'install-picker'
      const trigger = document.createElement('button')
      trigger.type = 'button'
      trigger.id = 'install-browser-select'
      trigger.className = 'install-picker-trigger'
      trigger.setAttribute('role', 'combobox')
      trigger.setAttribute('aria-haspopup', 'listbox')
      trigger.setAttribute('aria-controls', 'install-browser-list')
      trigger.setAttribute('aria-expanded', 'false')
      const value = document.createElement('span')
      value.className = 'install-picker-value'
      const chevron = document.createElement('span')
      chevron.className = 'install-picker-chevron'
      chevron.setAttribute('aria-hidden', 'true')
      trigger.append(value, chevron)

      const list = document.createElement('div')
      list.id = 'install-browser-list'
      list.className = 'install-picker-list'
      list.setAttribute('role', 'listbox')
      list.hidden = true
      pickerLabel.id = 'install-browser-label'
      trigger.setAttribute('aria-labelledby', pickerLabel.id)
      list.setAttribute('aria-labelledby', pickerLabel.id)

      const rows = choices.map((choice, index) => {
        const row = document.createElement('div')
        row.className = 'install-picker-option'
        row.id = `install-browser-option-${index}`
        row.setAttribute('role', 'option')
        row.textContent = choice.label
        list.append(row)
        return row
      })

      let active = -1
      function syncPicker() {
        value.textContent = choices[browserPicker!.selectedIndex].label
        rows.forEach((row, i) =>
          row.setAttribute('aria-selected', String(i === browserPicker!.selectedIndex))
        )
      }
      function focusOption(index: number) {
        active = Math.max(0, Math.min(rows.length - 1, index))
        rows.forEach((row, i) => row.classList.toggle('is-active', i === active))
        trigger.setAttribute('aria-activedescendant', rows[active].id)
      }
      function openPicker() {
        list.hidden = false
        trigger.setAttribute('aria-expanded', 'true')
        focusOption(browserPicker!.selectedIndex)
      }
      function closePicker() {
        if (list.hidden) return
        list.hidden = true
        trigger.setAttribute('aria-expanded', 'false')
        trigger.removeAttribute('aria-activedescendant')
      }
      function choose(index: number) {
        if (index !== browserPicker!.selectedIndex) {
          browserPicker!.selectedIndex = index
          browserPicker!.dispatchEvent(new Event('change', { bubbles: true }))
        }
        closePicker()
      }

      trigger.addEventListener('click', () => (list.hidden ? openPicker() : closePicker()))
      trigger.addEventListener('keydown', (event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return
        const { key } = event
        if (key === 'Tab') {
          closePicker()
          return
        }
        if (key === 'Escape') {
          if (!list.hidden) {
            event.preventDefault()
            event.stopPropagation()
            closePicker()
          }
          return
        }
        if (key === 'Enter' || key === ' ') {
          event.preventDefault()
          if (list.hidden) openPicker()
          else choose(active)
          return
        }
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) {
          event.preventDefault()
          if (list.hidden) {
            openPicker()
            if (key === 'Home') focusOption(0)
            if (key === 'End') focusOption(rows.length - 1)
            return
          }
          focusOption(
            key === 'Home'
              ? 0
              : key === 'End'
                ? rows.length - 1
                : active + (key === 'ArrowDown' ? 1 : -1)
          )
          return
        }
        if (key.length === 1) {
          const index = choices.findIndex((item) =>
            item.label.toLowerCase().startsWith(key.toLowerCase())
          )
          if (index < 0) return
          event.preventDefault()
          if (list.hidden) openPicker()
          focusOption(index)
        }
      })

      rows.forEach((row, i) => {
        row.addEventListener('mousedown', (event) => event.preventDefault())
        row.addEventListener('click', () => {
          choose(i)
          trigger.focus({ preventScroll: true })
        })
      })
      document.addEventListener('pointerdown', (event) => {
        const target = event.target as Node | null
        if (target && !picker.contains(target) && target !== pickerLabel) closePicker()
      })
      trigger.addEventListener('blur', closePicker)
      browserPicker.addEventListener('change', syncPicker)
      syncPicker()
      picker.append(trigger, list)
      browserPicker.after(picker)
      browserPicker.hidden = true
      pickerLabel.htmlFor = trigger.id
    }
  }

  if (copyBtn && extensionsAddress) {
    const status = document.createElement('span')
    status.className = 'install-copy-status'
    status.setAttribute('role', 'status')
    copyBtn.after(status)
    let feedbackTimer: ReturnType<typeof setTimeout> | undefined
    let copying = false

    function clearCopyFeedback() {
      if (feedbackTimer) clearTimeout(feedbackTimer)
      status.textContent = ''
      delete status.dataset.result
      copyBtn!.classList.remove('is-copied')
    }

    browserPicker?.addEventListener('change', clearCopyFeedback)
    copyBtn.addEventListener('click', async () => {
      if (copying) return
      clearCopyFeedback()
      const target = extensionsAddress.textContent ?? ''
      let copied = false
      copying = true
      try {
        await navigator.clipboard.writeText(target)
        copied = true
      } catch {
        const tmp = document.createElement('input')
        tmp.value = target
        tmp.readOnly = true
        tmp.style.cssText = 'position:fixed;inset:0 auto auto 0;opacity:0;pointer-events:none'
        document.body.appendChild(tmp)
        tmp.select()
        try {
          copied = document.execCommand('copy')
        } catch {
          // Fallback failed
        } finally {
          if (document.activeElement === tmp) copyBtn.focus({ preventScroll: true })
          tmp.remove()
        }
      } finally {
        copying = false
      }

      if (extensionsAddress.textContent !== target) return
      const selection = window.getSelection()
      if (!copied && selection) {
        const range = document.createRange()
        range.selectNodeContents(extensionsAddress)
        selection.removeAllRanges()
        selection.addRange(range)
      }
      status.textContent = copied ? 'Адрес скопирован' : 'Выделен адрес. Скопируйте его вручную.'
      status.dataset.result = copied ? 'done' : 'manual'
      copyBtn.classList.toggle('is-copied', copied)
      if (copied) feedbackTimer = setTimeout(clearCopyFeedback, 3000)
    })
  }

  if (location.protocol !== 'file:') {
    fetch('./release-meta.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((meta: { version?: string; sizeFormatted?: string; zipSizeKb?: number } | null) => {
        if (!meta) return
        const version = String(meta.version ?? '')
          .trim()
          .replace(/^v/i, '')
        if (/^\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/.test(version)) {
          document.querySelectorAll<HTMLElement>('[data-msc-version]').forEach((el) => {
            el.textContent = `v${version}`
            if (el instanceof HTMLAnchorElement && el.matches('a.footer-ver')) {
              el.href = `https://github.com/oiltroil/makesensecheck/releases/tag/v${encodeURIComponent(version)}`
            }
          })
        }
        if (meta.sizeFormatted || meta.zipSizeKb) {
          document.querySelectorAll<HTMLElement>('[data-msc-size]').forEach((el) => {
            el.textContent = (meta.sizeFormatted || `${meta.zipSizeKb} КБ`).replace(/МБ/g, 'MB')
          })
        }
      })
      .catch(() => {})
  }

  const open = document.querySelector<HTMLButtonElement>('#menu-switch')
  const nav = document.querySelector<HTMLElement>('#mobile-links')
  if (open && nav) {
    const toggle = (state: boolean) => {
      open.setAttribute('aria-expanded', String(state))
      nav.classList.toggle('expanded', state)
    }
    open.onclick = () => toggle(!nav.classList.contains('expanded'))
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && nav.classList.contains('expanded')) {
        toggle(false)
        open.focus()
      }
    })
    document.addEventListener('click', (e) => {
      const target = e.target as Node | null
      if (target && !open.contains(target)) toggle(false)
    })
    document.addEventListener('focusin', (e) => {
      const target = e.target as Node | null
      if (target && !nav.contains(target) && !open.contains(target)) toggle(false)
    })
    matchMedia('(max-width: 960px)').addEventListener('change', () => toggle(false))
  }
}

(() => {
  'use strict';

  // A small engraved relief for the release label.
  const mesh = document.querySelector('.mesh');
  if (mesh) {
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    const project = (x, y) => {
      const z = 29 * Math.exp(-((x - 12) ** 2 + (y - 10) ** 2) / 38)
              + 16 * Math.exp(-((x - 22) ** 2 + (y - 6) ** 2) / 26);
      return (5 + x * 3.45 + y * 1.42).toFixed(1) + ' ' + (38 + y * 1.04 - x * .49 - z).toFixed(1);
    };
    let d = '';
    for (let y = 0; y <= 18; y++) {
      for (let x = 0; x <= 27; x++) d += (x ? 'L' : 'M') + project(x, y);
    }
    for (let x = 0; x <= 27; x++) {
      for (let y = 0; y <= 18; y++) d += (y ? 'L' : 'M') + project(x, y);
    }
    line.setAttribute('d', d);
    mesh.appendChild(line);
  }

  function revealChange(element) {
    if (!element || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    element.animate?.([{opacity: .45, translate: '0 4px'}, {opacity: 1, translate: '0 0'}],
      {duration: 210, easing: 'ease-out'});
  }

  // Match both navigation bars to the section below the sticky header.
  const navigation = [...document.querySelectorAll('.nav-link, .nav-mobile-link')];
  const sections = [...document.querySelectorAll('main section[id]')];
  let currentSection;
  function markSection() {
    const edge = Math.min(innerHeight * 0.35, 200);
    const current = sections.filter(section => section.getBoundingClientRect().top <= edge).pop();
    if (current === currentSection) return;
    currentSection = current;
    for (const link of navigation) {
      if (current && link.hash === '#' + current.id) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
  }
  window.addEventListener('scroll', markSection, { passive: true });
  window.addEventListener('resize', markSection);
  window.addEventListener('load', markSection);
  markSection();

  // --- 1. Theme Toggle (auto system preference by default, persisted in localStorage) ---
  const themeToggle = document.getElementById('theme-toggle');
  if (themeToggle) {
    themeToggle.setAttribute('aria-pressed', String(document.documentElement.classList.contains('dark')));
    themeToggle.addEventListener('click', () => {
      const nextDark = !document.documentElement.classList.contains('dark');
      document.documentElement.classList.toggle('dark', nextDark);
      themeToggle.setAttribute('aria-pressed', String(nextDark));
      try {
        localStorage.setItem('msc_site_theme', nextDark ? 'dark' : 'light');
      } catch (_) {}
    });
  }

  // --- 2. Copy chrome://extensions button ---
  const copyBtn = document.getElementById('copy-ext-url');
  const browserPicker = document.getElementById('browser');
  const extensionsAddress = document.getElementById('ext-url-code');
  if (browserPicker && extensionsAddress) {
    const ua = navigator.userAgent;
    browserPicker.selectedIndex = /Edg[A-Za-z]*\//.test(ua) ? 1 : /YaBrowser\//.test(ua) ? 2 : 0;
    const syncAddress = () => { extensionsAddress.textContent = browserPicker.value; };
    browserPicker.addEventListener('change', syncAddress);
    syncAddress();

    // Keep the select as the source of truth and expose it when scripting is unavailable.
    const pickerLabel = browserPicker.parentElement.querySelector('label');
    const choices = [...browserPicker.options];
    if (pickerLabel && choices.length) {
      const picker = document.createElement('div');
      picker.className = 'install-picker';
      const trigger = document.createElement('button');
      trigger.type = 'button';
      trigger.id = 'install-browser-select';
      trigger.className = 'install-picker-trigger';
      trigger.setAttribute('role', 'combobox');
      trigger.setAttribute('aria-haspopup', 'listbox');
      trigger.setAttribute('aria-controls', 'install-browser-list');
      trigger.setAttribute('aria-expanded', 'false');
      const value = document.createElement('span');
      value.className = 'install-picker-value';
      const chevron = document.createElement('span');
      chevron.className = 'install-picker-chevron';
      chevron.setAttribute('aria-hidden', 'true');
      trigger.append(value, chevron);
      const list = document.createElement('div');
      list.id = 'install-browser-list';
      list.className = 'install-picker-list';
      list.setAttribute('role', 'listbox');
      list.hidden = true;
      pickerLabel.id = 'install-browser-label';
      trigger.setAttribute('aria-labelledby', pickerLabel.id);
      list.setAttribute('aria-labelledby', pickerLabel.id);

      const rows = choices.map((choice, index) => {
        const row = document.createElement('div');
        row.className = 'install-picker-option';
        row.id = 'install-browser-option-' + index;
        row.setAttribute('role', 'option');
        row.textContent = choice.label;
        list.append(row);
        return row;
      });
      let active = -1;
      function syncPicker() {
        value.textContent = choices[browserPicker.selectedIndex].label;
        rows.forEach((row, i) => row.setAttribute('aria-selected', String(i === browserPicker.selectedIndex)));
      }
      function focusOption(index) {
        active = Math.max(0, Math.min(rows.length - 1, index));
        rows.forEach((row, i) => row.classList.toggle('is-active', i === active));
        trigger.setAttribute('aria-activedescendant', rows[active].id);
      }
      function openPicker() {
        list.hidden = false;
        trigger.setAttribute('aria-expanded', 'true');
        focusOption(browserPicker.selectedIndex);
      }
      function closePicker() {
        if (list.hidden) return;
        list.hidden = true;
        trigger.setAttribute('aria-expanded', 'false');
        trigger.removeAttribute('aria-activedescendant');
      }
      function choose(index) {
        if (index !== browserPicker.selectedIndex) {
          browserPicker.selectedIndex = index;
          browserPicker.dispatchEvent(new Event('change', { bubbles: true }));
        }
        closePicker();
      }

      trigger.addEventListener('click', () => list.hidden ? openPicker() : closePicker());
      trigger.addEventListener('keydown', event => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const { key } = event;
        if (key === 'Tab') {
          closePicker();
          return;
        }
        if (key === 'Escape') {
          if (!list.hidden) {
            event.preventDefault();
            event.stopPropagation();
            closePicker();
          }
          return;
        }
        if (key === 'Enter' || key === ' ') {
          event.preventDefault();
          if (list.hidden) openPicker();
          else choose(active);
          return;
        }
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) {
          event.preventDefault();
          if (list.hidden) {
            openPicker();
            if (key === 'Home') focusOption(0);
            if (key === 'End') focusOption(rows.length - 1);
            return;
          }
          focusOption(key === 'Home' ? 0 : key === 'End' ? rows.length - 1 :
            active + (key === 'ArrowDown' ? 1 : -1));
          return;
        }
        if (key.length === 1) {
          const index = choices.findIndex(item => item.label.toLowerCase().startsWith(key.toLowerCase()));
          if (index < 0) return;
          event.preventDefault();
          if (list.hidden) openPicker();
          focusOption(index);
        }
      });
      rows.forEach((row, i) => {
        // Retain focus on the combobox; the highlighted option is announced separately.
        row.addEventListener('mousedown', event => event.preventDefault());
        row.addEventListener('click', () => {
          choose(i);
          trigger.focus({ preventScroll: true });
        });
      });
      document.addEventListener('pointerdown', event => {
        if (!picker.contains(event.target) && event.target !== pickerLabel) closePicker();
      });
      trigger.addEventListener('blur', closePicker);
      browserPicker.addEventListener('change', syncPicker);
      syncPicker();
      picker.append(trigger, list);
      browserPicker.after(picker);
      browserPicker.hidden = true;
      pickerLabel.htmlFor = trigger.id;
    }
  }
  if (copyBtn && extensionsAddress) {
    const status = document.createElement('span');
    status.className = 'install-copy-status';
    status.setAttribute('role', 'status');
    copyBtn.after(status);
    let feedbackTimer;
    let copying = false;

    function clearCopyFeedback() {
      clearTimeout(feedbackTimer);
      status.textContent = '';
      delete status.dataset.result;
      copyBtn.classList.remove('is-copied');
    }

    browserPicker?.addEventListener('change', clearCopyFeedback);
    copyBtn.addEventListener('click', async () => {
      if (copying) return;
      clearCopyFeedback();
      const target = extensionsAddress.textContent;
      let copied = false;
      copying = true;
      try {
        await navigator.clipboard.writeText(target);
        copied = true;
      } catch (_) {
        const tmp = document.createElement('input');
        tmp.value = target;
        tmp.readOnly = true;
        tmp.style.cssText = 'position:fixed;inset:0 auto auto 0;opacity:0;pointer-events:none';
        document.body.appendChild(tmp);
        tmp.select();
        try { copied = document.execCommand('copy'); }
        catch (_) {}
        finally {
          if (document.activeElement === tmp) copyBtn.focus({ preventScroll: true });
          tmp.remove();
        }
      } finally {
        copying = false;
      }

      if (extensionsAddress.textContent !== target) return;
      const selection = window.getSelection();
      if (!copied && selection) {
        const range = document.createRange();
        range.selectNodeContents(extensionsAddress);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      status.textContent = copied ? 'Адрес скопирован' : 'Выделен адрес. Скопируйте его вручную.';
      status.dataset.result = copied ? 'done' : 'manual';
      copyBtn.classList.toggle('is-copied', copied);
      if (copied) feedbackTimer = setTimeout(clearCopyFeedback, 3000);
    });
  }

  // --- 4. Interactive Guinea Pig Mood Showcase (all 5 real extension moods) ---
  const MOOD_ORDER = ['idle', 'thinking', 'alert', 'happy', 'error'];
  const MOOD_DATA = {
    idle: {
      trigger: 'Поле пустое или пауза',
      title: 'Ждёт ввода',
      desc: 'Когда поле пустое, свинка остаётся в углу без счётчика.',
      indicator: '•',
      pillText: 'Готова',
    },
    thinking: {
      trigger: 'Глубокая проверка ИИ',
      title: 'ИИ проверяет текст',
      desc: 'Пока свинка в очках, можно продолжать писать. Когда проверка закончится, рядом появится число замечаний или зелёная галочка.',
      indicator: '...',
      pillText: 'Проверяю',
    },
    alert: {
      trigger: 'Найдены ошибки или правки',
      title: 'Есть замечания',
      desc: 'Нажмите на счётчик, чтобы посмотреть все замечания. Выберите одно из них, и расширение покажет его в тексте.',
      indicator: '6',
      pillText: '6 замечаний',
    },
    happy: {
      trigger: 'Ошибок нет',
      title: 'Замечаний нет',
      desc: 'Зелёная галочка означает, что включённые проверки не нашли ошибок.',
      indicator: '✓',
      pillText: 'Текст чист',
    },
    error: {
      trigger: 'Провайдер ИИ недоступен',
      title: 'Нет связи с ИИ',
      desc: 'Офлайн-проверка продолжает работать. Если вы настроили запасную модель, можно переключиться на неё.',
      indicator: '!',
      pillText: 'Нет связи с ИИ',
    },
  };

  function buildThumbSvg(mood) {
    const uid = `thumb-gp-${mood}`;
    return `
      <svg viewBox="10 16 108 96" width="32" height="29" fill="none" aria-hidden="true">
        <defs>
          <clipPath id="${uid}">
            <path d="M64 25C84 25 99 42 102 65C105 88 89 104 64 104C39 104 23 88 26 65C29 42 44 25 64 25Z"/>
          </clipPath>
        </defs>
        <ellipse cx="26" cy="59" rx="11.5" ry="17" transform="rotate(24 26 59)" fill="#835834"/>
        <ellipse cx="27" cy="61" rx="6.5" ry="10.5" transform="rotate(24 27 61)" fill="#513421"/>
        <g class="gp-ear-right-group">
          <ellipse cx="102" cy="59" rx="11.5" ry="17" transform="rotate(-24 102 59)" fill="#835834"/>
          <ellipse cx="101" cy="61" rx="6.5" ry="10.5" transform="rotate(-24 101 61)" fill="#513421"/>
        </g>
        <path d="M64 25C84 25 99 42 102 65C105 88 89 104 64 104C39 104 23 88 26 65C29 42 44 25 64 25Z" fill="#F6F0D8"/>
        <g clip-path="url(#${uid})">
          <ellipse cx="32" cy="48" rx="26" ry="30" fill="#B6834A"/>
          <ellipse cx="96" cy="48" rx="26" ry="30" fill="#B6834A"/>
          <ellipse cx="64" cy="106" rx="34" ry="10" fill="#EAE3D7"/>
        </g>
        <path d="M64 25C84 25 99 42 102 65C105 88 89 104 64 104C39 104 23 88 26 65C29 42 44 25 64 25Z" stroke="#111816" stroke-width="2.5" stroke-opacity="0.22"/>
        <g class="gp-eyes-open">
          <circle cx="45.5" cy="61" r="6.2" fill="#111816"/>
          <circle cx="43.6" cy="58.8" r="2.1" fill="#FFFFFF"/>
          <circle cx="82.5" cy="61" r="6.2" fill="#111816"/>
          <circle cx="80.6" cy="58.8" r="2.1" fill="#FFFFFF"/>
        </g>
        <g class="gp-eyes-happy">
          <path d="M39 62C41.2 57.5 49.8 57.5 52 62" stroke="#111816" stroke-width="4.4" stroke-linecap="round"/>
          <path d="M76 62C78.2 57.5 86.8 57.5 89 62" stroke="#111816" stroke-width="4.4" stroke-linecap="round"/>
        </g>
        <g class="gp-glasses" stroke="#535E32" stroke-width="3.6" fill="none">
          <circle cx="45.5" cy="61" r="11.5"/>
          <circle cx="82.5" cy="61" r="11.5"/>
          <path d="M57 61H71" stroke-linecap="round"/>
        </g>
        <g class="gp-brows-error" stroke="#3B2B26" stroke-width="3.6" fill="none" stroke-linecap="round">
          <path d="M39 50L50 53"/>
          <path d="M89 50L78 53"/>
        </g>
        <ellipse cx="64" cy="72.5" rx="6.2" ry="4.4" fill="#9D553F"/>
        <path class="gp-mouth-smile" d="M64 76.5V82.5M64 82.5C61.5 85 57.5 85 55.5 83M64 82.5C66.5 85 70.5 85 72.5 83" stroke="#3B2B26" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
        <path class="gp-mouth-error" d="M58 84C60.5 81 67.5 81 70 84" stroke="#3B2B26" stroke-width="3" stroke-linecap="round"/>
      </svg>`;
  }

  document.querySelectorAll('.mood-thumb[data-mood]').forEach((el) => {
    const mood = el.getAttribute('data-mood');
    if (mood && MOOD_DATA[mood]) {
      el.innerHTML = buildThumbSvg(mood);
    }
  });

  const moodStagePanel = document.getElementById('mood-stage-panel');
  const moodMascotSvg = document.getElementById('mood-mascot-svg');
  const moodLivePill = document.getElementById('mood-live-pill');
  const moodStageTrigger = document.getElementById('mood-stage-trigger');
  const moodStageTitle = document.getElementById('mood-stage-title');
  const moodStageDesc = document.getElementById('mood-stage-desc');
  const moodPillIndicator = document.getElementById('mood-pill-indicator');
  const moodPillText = document.getElementById('mood-pill-text');
  const moodNextBtn = document.getElementById('mood-next-btn');
  const moodTabs = Array.from(document.querySelectorAll('.mood-tab[data-mood-select]'));

  let activeMood = 'thinking';

  function selectMood(mood, focusTab = false) {
    const info = MOOD_DATA[mood];
    if (!info) return;
    if (activeMood !== mood) revealChange(moodMascotSvg);
    activeMood = mood;

    if (moodStagePanel) {
      moodStagePanel.setAttribute('data-mood', mood);
      moodStagePanel.setAttribute('aria-labelledby', `mood-tab-${mood}`);
    }
    if (moodMascotSvg) moodMascotSvg.setAttribute('data-mood', mood);
    if (moodLivePill) moodLivePill.setAttribute('data-mood', mood);
    if (moodStageTrigger) moodStageTrigger.textContent = info.trigger;
    if (moodStageTitle) moodStageTitle.textContent = info.title;
    if (moodStageDesc) moodStageDesc.textContent = info.desc;
    if (moodPillIndicator) moodPillIndicator.textContent = info.indicator;
    if (moodPillText) moodPillText.textContent = info.pillText;

    moodTabs.forEach((tab) => {
      const isSelected = tab.getAttribute('data-mood-select') === mood;
      tab.classList.toggle('is-active', isSelected);
      tab.setAttribute('aria-selected', String(isSelected));
      tab.setAttribute('tabindex', isSelected ? '0' : '-1');
      if (isSelected && focusTab) {
        tab.focus({ preventScroll: true });
        revealMood();
      }
    });
  }

  function revealMood() {
    if (!matchMedia('(max-width: 960px)').matches) return;
    const rect = moodStagePanel.querySelector('.mood-stage-art').getBoundingClientRect();
    if (rect.top < 78 || rect.bottom > innerHeight - 16) {
      moodStagePanel.closest('.mood-showcase').scrollIntoView({ block: 'start' });
    }
  }

  moodTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const mood = tab.getAttribute('data-mood-select');
      if (mood) selectMood(mood);
      revealMood();
    });

    tab.addEventListener('keydown', (e) => {
      const idx = MOOD_ORDER.indexOf(activeMood);
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
        e.preventDefault();
        selectMood(MOOD_ORDER[(idx + 1) % MOOD_ORDER.length], true);
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
        e.preventDefault();
        selectMood(MOOD_ORDER[(idx - 1 + MOOD_ORDER.length) % MOOD_ORDER.length], true);
      } else if (e.key === 'Home') {
        e.preventDefault();
        selectMood(MOOD_ORDER[0], true);
      } else if (e.key === 'End') {
        e.preventDefault();
        selectMood(MOOD_ORDER[MOOD_ORDER.length - 1], true);
      }
    });
  });

  if (moodNextBtn) {
    moodNextBtn.addEventListener('click', () => {
      const idx = MOOD_ORDER.indexOf(activeMood);
      selectMood(MOOD_ORDER[(idx + 1) % MOOD_ORDER.length]);
      revealMood();
    });
  }

  selectMood('thinking');

  // --- 5. Progressive One-Shot Scroll Reveal (MOTION 2, respects prefers-reduced-motion) ---
  const prefersReducedMotion =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const revealEls = Array.from(document.querySelectorAll('.reveal-section'));
  if (!prefersReducedMotion && 'IntersectionObserver' in window && revealEls.length > 0) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08 }
    );

    revealEls.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.92) {
        el.classList.add('is-visible');
      } else {
        el.classList.add('is-reveal-ready');
        observer.observe(el);
      }
    });
  }

  // --- 6. Sync release-meta.json if served over HTTP ---
  fetch('./release-meta.json')
    .then((r) => (r.ok ? r.json() : null))
    .then((meta) => {
      if (!meta) return;
      const version = String(meta.version ?? '').trim().replace(/^v/i, '');
      if (/^\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/.test(version)) {
        document.querySelectorAll('[data-msc-version]').forEach((el) => {
          el.textContent = `v${version}`;
          if (el.matches('a.footer-ver')) {
            el.href = 'https://github.com/oiltroil/makesensecheck/releases/tag/v' + encodeURIComponent(version);
          }
        });
      }
      if (meta.sizeFormatted || meta.zipSizeKb) {
        document.querySelectorAll('[data-msc-size]').forEach((el) => {
          el.textContent = (meta.sizeFormatted || `${meta.zipSizeKb} КБ`).replace(/МБ/g, 'MB');
        });
      }
    })
    .catch(() => {});
})();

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
    themeToggle.addEventListener('click', () => {
      const nextDark = !document.documentElement.classList.contains('dark');
      document.documentElement.classList.toggle('dark', nextDark);
      try {
        localStorage.setItem('msc_site_theme', nextDark ? 'dark' : 'light');
      } catch (_) {}
    });
  }

  // --- 2. Copy chrome://extensions button ---
  const copyBtn = document.getElementById('copy-ext-url');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const target = 'chrome://extensions';
      try {
        await navigator.clipboard.writeText(target);
      } catch (_) {
        const tmp = document.createElement('input');
        tmp.value = target;
        document.body.appendChild(tmp);
        tmp.select();
        document.execCommand('copy');
        tmp.remove();
      }
      copyBtn.textContent = 'Скопировано!';
      copyBtn.classList.add('is-copied');
      setTimeout(() => {
        copyBtn.textContent = 'Скопировать';
        copyBtn.classList.remove('is-copied');
      }, 1800);
    });
  }

  // --- 3. Interactive MakeSenseCheck Live Demo (2 real Russian scenarios, 4 categories) ---
  const CATEGORY_META = {
    spelling: { label: 'Орфография и опечатки', color: '#DC2626' },
    punctuation: { label: 'Пунктуация и грамматика', color: '#EA580C' },
    logic: { label: 'Логика и «Главред»', color: '#2563EB' },
    style: { label: 'Стилистика и тавтология', color: '#7C3AED' },
  };

  const SCENARIOS = {
    support: [
      { type: 'text', text: 'Здравствуйте, Анна! ' },
      {
        type: 'issue',
        id: 'demo-punct',
        category: 'punctuation',
        source: 'ИИ',
        original: 'Мы к сожалению',
        replacements: ['Мы, к сожалению,'],
        explanation: 'Вводное сочетание «к сожалению» выделяется запятыми с двух сторон (нормы Розенталя).',
        state: 'open',
        applied: null,
      },
      { type: 'text', text: ' не успели ' },
      {
        type: 'issue',
        id: 'demo-spell',
        category: 'spelling',
        source: 'Офлайн',
        original: 'разобратся',
        replacements: ['разобраться'],
        explanation: 'Глагол отвечает на вопрос «что сделать?», поэтому в инфинитиве нужен мягкий знак.',
        state: 'open',
        applied: null,
      },
      { type: 'text', text: ' с заказом. Сегодня смогу ' },
      {
        type: 'issue',
        id: 'demo-logic-1',
        category: 'logic',
        source: 'Офлайн',
        original: 'осуществить проверку адреса',
        replacements: ['проверить адрес'],
        explanation: 'Канцеляризм: вместо двух слов лучше использовать один глагол.',
        state: 'open',
        applied: null,
      },
      { type: 'text', text: ' и ответить вам.' },
    ],
    chat: [
      {
        type: 'issue',
        id: 'chat-layout',
        category: 'spelling',
        source: 'Офлайн',
        original: 'Ghbdtn',
        replacements: ['Привет'],
        explanation: 'Слово «Привет» набрано в английской раскладке.',
        state: 'open',
        applied: null,
      },
      { type: 'text', text: ', коллеги! ' },
      {
        type: 'issue',
        id: 'chat-glavred',
        category: 'logic',
        source: 'Офлайн',
        original: 'В настоящее время',
        replacements: ['Сейчас'],
        explanation: 'Канцеляризм: в живом чате короче и яснее «Сейчас».',
        state: 'open',
        applied: null,
      },
      { type: 'text', text: ' ' },
      {
        type: 'issue',
        id: 'chat-passive',
        category: 'style',
        source: 'Офлайн',
        original: 'было принято решение',
        replacements: ['мы решили', 'мы приняли решение'],
        explanation: 'Страдательный залог прячет исполнителя: лучше прямо назвать, кто принял решение.',
        state: 'open',
        applied: null,
      },
      { type: 'text', text: ' перенести ' },
      {
        type: 'issue',
        id: 'chat-punct',
        category: 'punctuation',
        source: 'ИИ',
        original: 'релиз хотя',
        replacements: ['релиз, хотя'],
        explanation: 'Перед подчинительным союзом «хотя» ставится запятая (нормы Розенталя).',
        state: 'open',
        applied: null,
      },
      { type: 'text', text: ' тесты почти готовы.' },
    ],
  };

  let currentScenario = 'support';
  let segments = cloneSegments(SCENARIOS[currentScenario]);
  let historyStack = [];
  let activeIssueId = null;

  const shellEl = document.getElementById('demo-shell');
  const editorEl = document.getElementById('demo-editor');
  const counterEl = document.getElementById('demo-badge-counter');
  const statsEl = document.getElementById('demo-stats');
  const fixAllBtn = document.getElementById('demo-fix-all');
  const undoBtn = document.getElementById('demo-undo');
  const resetBtn = document.getElementById('demo-reset');
  const badgeBtn = document.getElementById('demo-badge');
  const scenarioTabs = Array.from(document.querySelectorAll('.scenario-tab'));

  const popoverEl = document.getElementById('demo-popover');
  const popAccent = document.getElementById('popover-accent');
  const popDot = document.getElementById('popover-dot');
  const popCatLabel = document.getElementById('popover-cat-label');
  const popSource = document.getElementById('popover-source');
  const popOld = document.getElementById('popover-old');
  const popNew = document.getElementById('popover-new');
  const popExp = document.getElementById('popover-explanation');
  const popChips = document.getElementById('popover-chips');
  const popClose = document.getElementById('popover-close');
  const popIgnore = document.getElementById('popover-ignore');

  function cloneSegments(list) {
    return list.map((s) => (s.type === 'issue' ? { ...s, replacements: [...s.replacements] } : { ...s }));
  }

  function getOpenIssues() {
    return segments.filter((s) => s.type === 'issue' && s.state === 'open');
  }

  function hidePopover(restoreFocus = false) {
    if (restoreFocus) editorEl?.querySelector(".demo-issue.is-active")?.focus();
    activeIssueId = null;
    if (popoverEl) popoverEl.hidden = true;
    editorEl?.querySelectorAll('.demo-issue.is-active').forEach((n) => n.classList.remove('is-active'));
  }

  function pushHistory() {
    historyStack.push(cloneSegments(segments));
    if (historyStack.length > 8) historyStack.shift();
  }

  function applyIssueFix(issueId, replacement) {
    const target = segments.find((s) => s.type === 'issue' && s.id === issueId);
    if (!target || target.state !== 'open') return;
    pushHistory();
    target.state = 'fixed';
    target.applied = replacement;
    hidePopover();
    renderDemo();
    (editorEl.querySelector(".demo-issue") || undoBtn)?.focus();
  }

  function ignoreIssue(issueId) {
    const target = segments.find((s) => s.type === 'issue' && s.id === issueId);
    if (!target || target.state !== 'open') return;
    pushHistory();
    target.state = 'ignored';
    hidePopover();
    renderDemo();
    (editorEl.querySelector(".demo-issue") || undoBtn)?.focus();
  }

  function openPopover(issue, anchorEl) {
    if (!popoverEl || !shellEl) return;
    activeIssueId = issue.id;

    editorEl.querySelectorAll('.demo-issue.is-active').forEach((n) => n.classList.remove('is-active'));
    anchorEl.classList.add('is-active');

    const meta = CATEGORY_META[issue.category];
    popAccent.style.backgroundColor = meta.color;
    popDot.style.backgroundColor = meta.color;
    popCatLabel.textContent = meta.label;
    popSource.textContent = issue.source;
    popOld.textContent = issue.original;
    popNew.textContent = issue.replacements[0] || '';
    popExp.textContent = issue.explanation;

    popChips.innerHTML = '';
    issue.replacements.forEach((rep, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = idx === 0 ? 'demo-chip is-primary' : 'demo-chip';
      btn.textContent = rep;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        applyIssueFix(issue.id, rep);
      });
      popChips.appendChild(btn);
    });

    popoverEl.hidden = false;

    positionPopover(anchorEl);
    popChips.firstElementChild?.focus({ preventScroll: true });
    popoverEl.scrollIntoView({ block: "nearest" });
  }

  window.addEventListener('resize', () => {
    const anchor = editorEl?.querySelector('.demo-issue.is-active');
    if (anchor && !popoverEl.hidden) positionPopover(anchor);
  });

  function positionPopover(anchorEl) {
    if (matchMedia('(max-width: 900px)').matches) {
      popoverEl.style.removeProperty('left');
      popoverEl.style.removeProperty('top');
      return;
    }
    const shellRect = shellEl.getBoundingClientRect();
    const anchorRect = anchorEl.getBoundingClientRect();
    const popWidth = popoverEl.offsetWidth || 340;
    let left = anchorRect.left - shellRect.left;
    if (left + popWidth > shellRect.width - 8) {
      left = Math.max(8, shellRect.width - popWidth - 8);
    }
    if (left < 8) left = 8;
    const top = anchorRect.bottom - shellRect.top + 8;

    popoverEl.style.left = `${Math.round(left)}px`;
    popoverEl.style.top = `${Math.round(top)}px`;
  }

  function renderDemo() {
    if (!editorEl) return;
    editorEl.innerHTML = '';

    for (const seg of segments) {
      if (seg.type === 'text') {
        editorEl.appendChild(document.createTextNode(seg.text));
      } else if (seg.state === 'open') {
        const span = document.createElement('span');
        span.className = `demo-issue demo-issue--${seg.category}`;
        span.textContent = seg.original;
        span.setAttribute('role', 'button');
        span.setAttribute('tabindex', '0');
        span.setAttribute('data-issue-id', seg.id);

        span.addEventListener('click', (e) => {
          e.stopPropagation();
          openPopover(seg, span);
        });
        span.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openPopover(seg, span);
          }
        });
        editorEl.appendChild(span);
      } else if (seg.state === 'fixed') {
        const span = document.createElement('span');
        span.className = 'demo-fixed';
        span.textContent = seg.applied;
        if (historyStack.at(-1)?.some(old => old.id === seg.id && old.state === 'open')) span.classList.add('just-fixed');
        editorEl.appendChild(span);
      } else {
        editorEl.appendChild(document.createTextNode(seg.original));
      }
    }

    const open = getOpenIssues();
    const count = open.length;
    const mood = count === 0 ? 'happy' : 'alert';

    if (counterEl) {
      if (count === 0) {
        counterEl.textContent = '✓';
        counterEl.style.background = '';
        counterEl.classList.add('is-clean');
      } else {
        counterEl.textContent = String(count);
        counterEl.classList.remove('is-clean');
        const priorityColor = open.some((i) => i.category === 'spelling')
          ? '#DC2626'
          : open.some((i) => i.category === 'punctuation')
            ? '#EA580C'
            : open.some((i) => i.category === 'logic')
              ? '#2563EB'
              : '#7C3AED';
        counterEl.style.background = priorityColor;
      }
    }

    if (badgeBtn) {
      badgeBtn.setAttribute('data-mood', mood);
      badgeBtn.disabled = count === 0;
      badgeBtn.title = count ? 'Открыть первое замечание в примере' : 'Замечаний нет';
      badgeBtn.setAttribute('aria-label', badgeBtn.title);
    }

    if (fixAllBtn) {
      fixAllBtn.disabled = count === 0;
      fixAllBtn.textContent = count > 0 ? `Исправить всё (${count})` : 'Готово ✓';
    }

    if (undoBtn) {
      undoBtn.hidden = historyStack.length === 0;
    }

    if (statsEl) {
      statsEl.textContent = count ? 'Осталось ' + count + ' из ' + segments.filter(s => s.type === 'issue').length : '';
      statsEl.classList.toggle('is-clean', count === 0);
    }
  }

  scenarioTabs.forEach((tab, index) => {
    tab.tabIndex = tab.classList.contains('is-active') ? 0 : -1;
    tab.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      const step = event.key === 'ArrowRight' ? 1 : -1;
      const next = scenarioTabs[(index + step + scenarioTabs.length) % scenarioTabs.length];
      next.focus();
      next.click();
    });
    tab.addEventListener('click', () => {
      const next = tab.getAttribute('data-scenario');
      if (!next || !SCENARIOS[next] || next === currentScenario) return;
      currentScenario = next;
      revealChange(editorEl);
      segments = cloneSegments(SCENARIOS[currentScenario]);
      historyStack = [];
      hidePopover();
      scenarioTabs.forEach((t) => {
        const active = t === tab;
        t.classList.toggle('is-active', active);
        t.tabIndex = active ? 0 : -1;
        t.setAttribute('aria-selected', String(active));
      });
      renderDemo();
    });
  });

  if (fixAllBtn) {
    fixAllBtn.addEventListener('click', () => {
      const open = getOpenIssues();
      if (open.length === 0) return;
      pushHistory();
      for (const iss of open) {
        iss.state = 'fixed';
        iss.applied = iss.replacements[0];
      }
      hidePopover();
      renderDemo();
    });
  }

  if (badgeBtn) {
    badgeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = getOpenIssues();
      if (open.length === 0) return;
      const firstSpan = editorEl?.querySelector(`.demo-issue[data-issue-id="${open[0].id}"]`);
      if (firstSpan) {
        openPopover(open[0], firstSpan);
      }
    });
  }

  if (undoBtn) {
    undoBtn.addEventListener('click', () => {
      if (historyStack.length === 0) return;
      segments = historyStack.pop();
      hidePopover();
      renderDemo();
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      segments = cloneSegments(SCENARIOS[currentScenario]);
      historyStack = [];
      hidePopover();
      renderDemo();
    });
  }

  if (popClose) {
    popClose.addEventListener('click', (e) => {
      e.stopPropagation();
      hidePopover(true);
    });
  }

  if (popIgnore) {
    popIgnore.addEventListener('click', (e) => {
      e.stopPropagation();
      if (activeIssueId) ignoreIssue(activeIssueId);
    });
  }

  document.addEventListener('click', (e) => {
    if (!popoverEl || popoverEl.hidden) return;
    if (!popoverEl.contains(e.target) && !(e.target instanceof Element && e.target.closest('.demo-issue'))) {
      hidePopover();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hidePopover(true);
  });

  renderDemo();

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
      if (meta.version) {
        document.querySelectorAll('[data-msc-version]').forEach((el) => {
          el.textContent = `v${meta.version}`;
        });
      }
      if (meta.sizeFormatted || meta.zipSizeKb) {
        document.querySelectorAll('[data-msc-size]').forEach((el) => {
          el.textContent = meta.sizeFormatted || `${meta.zipSizeKb} КБ`;
        });
      }
    })
    .catch(() => {});
})();

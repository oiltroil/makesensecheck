(() => {
  'use strict';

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

  // --- 3. Interactive MakeSenseCheck Live Demo (all 4 error categories) ---
  const CATEGORY_META = {
    spelling: { label: 'Орфография и опечатки', color: '#DC2626' },
    punctuation: { label: 'Пунктуация и грамматика', color: '#EA580C' },
    logic: { label: 'Логика и «Главред»', color: '#2563EB' },
    style: { label: 'Стилистика и тавтология', color: '#7C3AED' },
  };

  const INITIAL_SEGMENTS = [
    {
      type: 'issue',
      id: 'demo-punct',
      category: 'punctuation',
      source: 'ИИ',
      original: 'Мы к сожалению',
      replacements: ['Мы, к сожалению,'],
      explanation: 'Вводное слово «к сожалению» выделяется запятыми с двух сторон (нормы Розенталя).',
      state: 'open',
      applied: null,
    },
    { type: 'text', text: ' не успели сразу ' },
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
    { type: 'text', text: ' с вашим заказом. Сейчас нужно ' },
    {
      type: 'issue',
      id: 'demo-logic-1',
      category: 'logic',
      source: 'Офлайн',
      original: 'осуществить проверку статуса',
      replacements: ['проверить статус'],
      explanation: 'Канцеляризм: вместо двух слов лучше использовать один глагол.',
      state: 'open',
      applied: null,
    },
    { type: 'text', text: ' заказа ' },
    {
      type: 'issue',
      id: 'demo-logic-2',
      category: 'logic',
      source: 'Офлайн',
      original: 'более подробнее',
      replacements: ['подробнее', 'более подробно'],
      explanation: 'Двойная сравнительная степень: выберите один грамотный вариант.',
      state: 'open',
      applied: null,
    },
    { type: 'text', text: ', чтобы по вашему ' },
    {
      type: 'issue',
      id: 'demo-style',
      category: 'style',
      source: 'ИИ',
      original: 'заказу',
      replacements: ['обращению', 'покупке', 'заявке'],
      explanation: 'Тавтология: слово «заказ» повторяется 3 раза рядом. Замените точным синонимом в дательном падеже.',
      state: 'open',
      applied: null,
    },
    { type: 'text', text: ' ' },
    {
      type: 'issue',
      id: 'demo-passive',
      category: 'style',
      source: 'Офлайн',
      original: 'бонусы начислились',
      replacements: ['мы начислили бонусы', 'бонусы пришли'],
      explanation: 'Страдательный залог прячет исполнителя (частый ИИ-шаблон): лучше прямо назвать, кто начислил бонусы, или написать «бонусы пришли».',
      state: 'open',
      applied: null,
    },
    { type: 'text', text: ' без задержки.' },
  ];

  let segments = cloneSegments(INITIAL_SEGMENTS);
  let historyStack = [];
  let activeIssueId = null;

  const shellEl = document.getElementById('demo-shell');
  const editorEl = document.getElementById('demo-editor');
  const counterEl = document.getElementById('demo-badge-counter');
  const statsEl = document.getElementById('demo-stats');
  const mascotEl = document.getElementById('demo-mascot');
  const mascotNoteEl = document.getElementById('demo-mascot-note');
  const fixAllBtn = document.getElementById('demo-fix-all');
  const undoBtn = document.getElementById('demo-undo');
  const resetBtn = document.getElementById('demo-reset');
  const badgeBtn = document.getElementById('demo-badge');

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

  function hidePopover() {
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
  }

  function ignoreIssue(issueId) {
    const target = segments.find((s) => s.type === 'issue' && s.id === issueId);
    if (!target || target.state !== 'open') return;
    pushHistory();
    target.state = 'ignored';
    hidePopover();
    renderDemo();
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
        span.addEventListener('mouseenter', () => {
          if (window.matchMedia('(hover: hover)').matches) {
            openPopover(seg, span);
          }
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
        editorEl.appendChild(span);
      } else {
        editorEl.appendChild(document.createTextNode(seg.original));
      }
    }

    const open = getOpenIssues();
    const count = open.length;

    if (counterEl) {
      if (count === 0) {
        counterEl.textContent = '✓';
        counterEl.style.background = '';
        counterEl.classList.add('is-clean');
      } else {
        counterEl.textContent = String(count);
        counterEl.classList.remove('is-clean');
        const priorityColor = open.some((i) => i.category === 'spelling')
          ? '#EF4444'
          : open.some((i) => i.category === 'punctuation')
            ? '#F97316'
            : open.some((i) => i.category === 'logic')
              ? '#3B82F6'
              : '#8B5CF6';
        counterEl.style.background = priorityColor;
      }
    }

    if (fixAllBtn) {
      fixAllBtn.disabled = count === 0;
      fixAllBtn.textContent = count > 0 ? `Исправить всё (${count})` : 'Текст чист ✓';
    }

    if (undoBtn) {
      undoBtn.hidden = historyStack.length === 0;
    }

    if (statsEl) {
      const score = Math.min(10, 10 - count * 0.72).toFixed(1);
      statsEl.textContent = count === 0 ? 'Чистота: 10.0/10 · Замечаний нет' : `Чистота: ${score}/10 · Замечаний: ${count}`;
      statsEl.classList.toggle('is-clean', count === 0);
    }

    if (mascotEl) {
      mascotEl.setAttribute('data-mood', count === 0 ? 'happy' : 'alert');
    }

    if (mascotNoteEl) {
      if (count === 0) {
        mascotNoteEl.textContent = 'Текст чист, можно отправлять.';
      } else {
        const word = count === 1 ? 'замечание' : count < 5 ? 'замечания' : 'замечаний';
        mascotNoteEl.textContent = `Нашла ${count} ${word}: нажмите на подчёркнутое слово.`;
      }
    }
  }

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
      segments = cloneSegments(INITIAL_SEGMENTS);
      historyStack = [];
      hidePopover();
      renderDemo();
    });
  }

  if (popClose) {
    popClose.addEventListener('click', (e) => {
      e.stopPropagation();
      hidePopover();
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
    if (e.key === 'Escape') hidePopover();
  });

  renderDemo();

  // --- 4. Sync release-meta.json if served over HTTP ---
  fetch('./release-meta.json')
    .then((r) => (r.ok ? r.json() : null))
    .then((meta) => {
      if (!meta) return;
      if (meta.version) {
        document.querySelectorAll('[data-msc-version]').forEach((el) => {
          el.textContent = `v${meta.version}`;
        });
      }
      if (meta.sizeFormatted) {
        document.querySelectorAll('[data-msc-size]').forEach((el) => {
          el.textContent = meta.sizeFormatted;
        });
      }
    })
    .catch(() => {});
})();

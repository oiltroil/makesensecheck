const template = String.raw`<style>:host {
  --bg: var(--proof-band, #f6f5eb);
  --surface: #fffef9;
  --light: #e8ebd9;
  --border: #2f391f35;
  --ink: #252b19;
  --olive: #47552d;
  --accent: var(--olive);
  --surface-alt: var(--light);
  --surface-soft: var(--light);
  --text-muted: #5b614d;
  --red: #cf4024;
  --spelling: #bf3827;
  --punctuation: #b65a15;
  --logic: #386eac;
  --style: #70468b;
  --accent-ink: #fffff5;
  --page: min(91%, 1550px);
  --nav-height: clamp(72px, 5.85vw, 94px);
}
:host([data-theme="dark"]) {
  color-scheme: dark;
  --bg: var(--proof-band, #181e12);
  --ink: #f6f5e5;
  --olive: #d3dd9f;
  --accent: var(--olive);
  --surface-alt: var(--light);
  --text-muted: #c4c6b7;
  --border: #ecefd940;
  --surface: #2a3221;
  --light: #222b18;
  --red: #ff7555;
  --spelling: #fa7e64;
  --punctuation: #f1b553;
  --logic: #a4c7e4;
  --style: #d4acd7;
  --accent-ink: #19220e;
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
button, select { font: inherit; color: inherit; cursor: pointer; }
button { border: 0; background: none; padding: 0; }
a { color: inherit; text-decoration: none; }
svg, img { display: block; }
h1,h2,h3,p,figure { margin: 0; }
:focus-visible { outline: 2px solid var(--red); outline-offset: 4px; }
.demo-shell {
  --bench-paper: color-mix(in srgb, var(--surface) 36%, var(--bg));
  --bench-chrome: color-mix(in srgb, var(--light) 44%, var(--bg));
  position: relative;
  border: 1px solid var(--border-strong, #71755a);
  border-radius: 12px;
  background: var(--bench-paper);
}
.demo-top,.demo-scenarios,.demo-badge,.scenario-tab,.demo-controls,.demo-actions,.demo-tools,.suggestion-head {
  display: flex;
  align-items: center;
}
.demo-top {
  justify-content: space-between;
  gap: 8px;
  padding: 5px var(--demo-inset);
  border-block-end: 1px solid var(--border);
  border-radius: 11px 11px 0 0;
  background: var(--bench-chrome);
}
.demo-scenarios { flex-wrap: wrap; gap: 2px clamp(4px,1vw,12px); min-width: 0; }
.scenario-tab {
  gap: 6px;
  min-height: 44px;
  padding-inline: clamp(8px,1.05vw,14px);
  border-radius: 5px;
  color: var(--text-muted);
  font-size: clamp(14px,1.04vw,16px);
  white-space: nowrap;
}
.scenario-tab:first-child { margin-inline-start: calc(-1 * clamp(8px,1.05vw,14px)); }
.scenario-tab svg { flex: none; width: 16px; fill: none; stroke: currentColor; stroke-width: 1.6; }
.scenario-tab:is(:hover,.is-active) { background: var(--light); color: var(--ink); }
.scenario-tab.is-active { box-shadow: inset 0 -2px var(--olive); }
.demo-badge { flex: none; min-height: 44px; gap: 5px; }
.demo-badge-label { color: var(--text-muted); font-size: 13px; }
@media(max-width: 520px) { .demo-badge-label { display:none; } }
@media(max-width: 360px) {
  .scenario-tab { gap: 4px; }
  .scenario-tab svg { display: none; }
}
[data-category="spelling"] { --mark: var(--spelling); }
[data-category="punctuation"] { --mark: var(--punctuation); }
[data-category="logic"] { --mark: var(--logic); }
[data-category="style"] { --mark: var(--style); }
.legend {
  position: absolute;
  right: 0;
  bottom: calc(100% + 6px);
  z-index: 4;
  background: var(--surface);
  color: var(--text-muted);
  font-size: 13px;
  padding: 14px 16px;
  width: max-content;
  max-width: min(250px, 100vw - 46px);
  display: grid;
  grid-template-columns: auto auto;
  gap: 8px 18px;
  border: 1px solid var(--border);
}
#legend-toggle { display: grid; place-items: center; }
#legend-toggle:hover svg { scale: 1.1; }
.legend span, #popover-cat-label { display: inline-flex; gap: 5px; align-items: center; }
.legend span::before, #popover-cat-label::before {
  content: '';
  width: .56em;
  height: .56em;
  background: var(--mark);
  border-radius: 50%;
}
.demo-badge-counter {
  border-radius: 50%;
  min-width: 18px;
  background: var(--mark);
  color: var(--accent-ink);
  font: 600 12px/18px "Golos Text",sans-serif;
}
.demo-badge-counter.is-clean { background: var(--olive); }
.demo-badge-counter.is-reviewed { background: var(--light); color: var(--ink); }
.demo-document { padding: clamp(22px,3vw,40px) var(--demo-inset) clamp(26px,3.8vw,48px); }
.demo-editor {
  max-width: 66ch;
  min-block-size: 3lh;
  font-size: clamp(19px,2.4vw,25px);
  line-height: 1.53;
  letter-spacing: -.019em;
  text-wrap: pretty;
  overflow-wrap: anywhere;
}
@media(min-width: 960px) { .demo-editor { font-size: clamp(25px,1.92vw,32px); } }
@media(max-width: 520px) {
  .demo-editor { min-block-size: 4lh; font-size: clamp(18px,4.7vw,21px); line-height: 1.55; }
}
.demo-issue {
  cursor: pointer;
  padding: .08em .06em;
  border-bottom: 2px solid var(--mark);
  background: color-mix(in srgb, var(--mark) 12%, transparent);
  box-decoration-break: clone;
  -webkit-box-decoration-break: clone;
  transition: background-color .15s, box-shadow .15s;
}
.demo-issue { overflow-wrap: anywhere; }
.demo-issue:is(:hover,:focus-visible,.is-active) {
  background: color-mix(in srgb, var(--mark) 22%, transparent);
  box-shadow: inset 0 -1px var(--mark);
  outline-color: var(--mark);
}
.demo-fixed { color: var(--olive); }
.demo-editor:not([data-outcome="clean"]) .demo-fixed { color: var(--text-muted); }
.demo-controls {
  min-height: 66px;
  justify-content: space-between;
  gap: 8px 14px;
  padding: 7px var(--demo-inset);
  border-top: 1px solid var(--border);
  border-radius: 0 0 11px 11px;
  background: var(--bench-chrome);
  font-size: clamp(13px,1.04vw,16px);
}
.demo-actions { min-width: 0; gap: clamp(7px,1vw,14px); }
.demo-actions button { min-height: 44px; }
.demo-progress {
  flex: 1 1 200px;
  min-width: 0;
  color: var(--text-muted);
  text-align: right;
  font-size: clamp(13px,1vw,15px);
  font-variant-numeric: tabular-nums;
  text-wrap: pretty;
}
.demo-tools { position: relative; flex: none; }
.demo-tools button { flex: none; width: 44px; min-height: 44px; }
#demo-fix-all {
  display: inline-flex;
  align-items: center;
  font-weight: 570;
  gap: 7px;
  min-width: 0;
  text-align: left;
  line-height: 1.25;
}
#demo-fix-all:enabled {
  padding: 4px clamp(9px,1.05vw,15px);
  border-radius: 5px;
  color: var(--accent-ink);
  background: var(--olive);
}
#demo-fix-all[data-action="clean"] { color: var(--olive); }
#demo-fix-all[data-action="reviewed"] { color: var(--text-muted); }
#demo-fix-all:is([data-action="batch"], [data-action="clean"])::before {
  content: '';
  flex: none;
  width: 12px;
  height: 6px;
  border: solid currentColor;
  border-width: 0 0 1.7px 1.7px;
  transform: translateY(-2px) rotate(-45deg);
}
#demo-undo { flex: none; color: var(--olive); padding-inline: 5px; }
@media(max-width: 720px) {
  .demo-controls { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:2px 6px; }
  .demo-progress { grid-column:1; grid-row:2; text-align:left; }
  .demo-tools { grid-column:2; grid-row:1 / span 2; justify-self:end; }
}
@media(max-width: 440px) {
  .demo-actions { grid-column:1 / -1; }
  .demo-tools { grid-row:2; }
}
.demo-chip { border-radius: 30px; padding: .67em 1.16em; font-weight: 500; background: var(--light); color: var(--olive); }
.demo-chip:hover,.demo-chip.is-primary { background:var(--olive); color:var(--accent-ink); }
#demo-reset { display: grid; place-items: center; }
#demo-reset:enabled:hover svg { rotate: -45deg; }
#demo-reset:disabled { opacity: .38; }
#demo-reset svg { transition: rotate .2s; }
#demo-undo:hover,#popover-ignore:hover,#demo-fix-all:enabled:hover { text-decoration: underline; text-underline-offset: 4px; }
.demo-popover {
  position: absolute;
  inset: 100% 0 auto auto;
  width: max(100%, 304px);
  scroll-margin-bottom: 20px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 14px 18px 12px;
  box-shadow: 0 12px 30px #33361212, 0 6px 12px #2426160c;
  font-size: 15px;
  line-height: 1.4;
}
.demo-shell:not([data-category]) { --mark: var(--olive); }
#popover-chips.issue-list { display: grid; margin: 0; }
.issue-row { display:flex; align-items:center; gap: .6em; padding: 10px 0; text-align:left; font-size:14px; }
.issue-row::before { content:""; border-radius:50%; width:7px; height:7px; background:var(--mark); flex:none; }
.issue-row small { margin-left:auto; color:var(--text-muted); }
.issue-row + .issue-row { border-top:1px solid var(--border); }
.issue-row:hover { color:var(--mark); }
#popover-explanation:empty { display: none; }

.demo-shell .demo-popover { border-top: 3px solid var(--mark); }
.suggestion-head { gap: 10px; }
#popover-source { font-size: 12px; color: var(--text-muted); }
#popover-close { font-size: 24px; margin-left: auto; width: 32px; }
#popover-explanation { margin: 6px 0 14px; }
#popover-chips { display: inline-block; margin-right: 10px; }
.demo-chip + .demo-chip { margin-top: 6px; }
#popover-ignore { font-size: 14px; color: var(--text-muted); padding-block: 10px; }
button:disabled { cursor: default; }

:host{display:block;position:relative;margin:0 auto;width:100%;color:var(--ink);font:400 16px/1.48 'Golos Text',sans-serif;text-align:left; -webkit-font-smoothing:antialiased;}
*,*::after,*::before{box-sizing:border-box}
@media(prefers-reduced-motion:no-preference){.just-fixed{animation:msc-ink .36s ease-out backwards}@keyframes msc-ink{from{background:var(--light)}to{background:transparent}}}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{transition:none!important;animation:none!important}}

/* Floating correction card: a demo of the extension UI, not a second editor row. */
.demo-popover {
  --card-bg:#fffef9;--card-soft:#f2f1e7;--card-edge:#d9d9c9;
  --card-green:#435425;--card-button:#47552d;--card-button-ink:#fffff5;
  position:fixed;inset:auto;left:var(--card-x,0);top:var(--card-y,0);z-index:35;
  width:var(--card-width,min(328px,100vw - 24px));max-height:var(--card-height,calc(100dvh - 24px));
  margin:0;padding:0;overflow:auto;overscroll-behavior:contain;
  border:1px solid var(--card-edge);border-radius:13px;
  background:var(--card-bg);color:var(--ink);
  box-shadow:0 12px 32px #1f230f27,0 2px 6px #1f230f12;
  font:400 13px/1.45 "Golos Text",sans-serif;
}
:host([data-theme="dark"]) .demo-popover {
  --card-bg:#20231c;--card-soft:#292d22;--card-edge:#454a3b;
  --card-green:#c2d68c;--card-button:#d3dd9f;--card-button-ink:#19220e;
  box-shadow:0 14px 34px #090b0680,0 2px 7px #090b0655;
}
.demo-shell .demo-popover {border-top:1px solid var(--card-edge)}
.demo-popover .suggestion-head {gap:8px;padding:8px 11px 6px 13px}
.demo-popover #popover-cat-label {gap:7px;min-width:0;font:650 13px/1.2 "Golos Text",sans-serif}
.demo-popover #popover-cat-label::before {flex:none}
.demo-popover #popover-source {
  margin-inline-start:auto;border-radius:20px;padding:3px 7px;white-space:nowrap;
  background:var(--card-soft);color:var(--text-muted);font:500 10px/1.2 "Golos Text",sans-serif
}
.demo-popover #popover-close{
  display:grid;place-items:center;flex:none;margin:0;width:28px;height:28px;
  border-radius:6px;color:var(--text-muted);font:400 21px/1 "Golos Text",sans-serif
}
.demo-popover #popover-close:hover {background:var(--card-soft);color:var(--ink)}
.demo-popover .suggestion-body {padding:2px 13px 10px}
.demo-popover .suggestion-diff {
  display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 8px;padding:7px 8px;
  border:1px solid var(--card-edge);border-radius:7px;background:var(--card-soft);
  font-size:13px;overflow-wrap:anywhere
}
#popover-before{color:var(--text-muted);text-decoration-color:var(--mark);text-decoration-thickness:1.5px}
#popover-after{color:var(--card-green);font-weight:650}
.suggestion-arrow{color:var(--text-muted)}
.demo-popover #popover-explanation{margin:8px 0;color:var(--text-muted);font-size:12px;line-height:1.45}
.demo-popover #popover-chips{display:flex;flex-wrap:wrap;gap:6px;margin:0}
.demo-popover #popover-chips.issue-list{display:grid}
.demo-popover .demo-chip {
  margin:0;min-height:32px;padding:5px 10px;border:1px solid var(--card-edge);border-radius:7px;
  font-size:12px;font-weight:600;background:var(--card-soft);color:var(--ink);text-align:left;
}
.demo-popover .demo-chip.is-primary {
  background:var(--card-button);color:var(--card-button-ink);border-color:var(--card-button)
}
.demo-popover .demo-chip:hover {filter:brightness(.92)}
.demo-popover .suggestion-foot{
  display:flex;justify-content:space-between;align-items:center;gap:8px;
  padding:0 13px;border-top:1px solid var(--card-edge);font-size:10px;color:var(--text-muted)
}
.demo-popover #popover-ignore{
  min-height:34px;padding:3px 0;font-size:12px;color:var(--ink);font-weight:500;
}
.demo-popover .issue-row {gap:7px;font-size:12px;padding:8px 1px}
.demo-popover .issue-row small{white-space:nowrap;font-size:10px}
.demo-status {position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.demo-popover .issue-row {align-items:center;width:100%}
@media (pointer:coarse){
  .demo-popover #popover-close{width:44px;height:44px}
  .demo-popover .demo-chip,.demo-popover #popover-ignore,.demo-popover .issue-row{min-height:44px}
}


.demo-shell,.demo-top,.demo-controls{border-radius:4px}.demo-shell{position:relative}
.demo-shell:before,.demo-shell:after{content:"";position:absolute;width:14px;height:14px;pointer-events:none;color:var(--scan-bracket,transparent);z-index:2}
.demo-shell:before{inset:-1px auto auto -1px;border-block-start:1px solid;border-inline-start:1px solid}
.demo-shell:after{inset:auto -1px -1px auto;border-block-end:1px solid;border-inline-end:1px solid}
.demo-top,.demo-controls{padding-block:10px}
.demo-guide{font-size:15px;line-height:1.55;margin-bottom:20px}
.demo-editor{font-size:clamp(19px,1.63vw,25px);line-height:1.62;letter-spacing:-.012em}
.demo-tools{gap:6px}
@media(max-width:640px){
 .demo-guide{font-size:14px;margin-bottom:16px}
 .demo-editor{font-size:18px;line-height:1.58}
 .demo-top{padding-block:6px}
 .demo-document{padding-block:22px}
 .demo-controls{row-gap:8px}
 .demo-actions{gap:6px}
}
@media(max-width:400px){.scenario-tab svg{display:none}.scenario-tab{padding-inline:6px}.scenario-tab:first-child{margin-left:-5px}}</style><div class="demo-shell" id="demo-shell">
            <div class="demo-top">
              <div class="demo-scenarios" role="tablist" aria-label="Примеры текста">
                <button role="tab" class="scenario-tab is-active" id="tab-scenario-report" data-scenario="report" aria-selected="true" aria-controls="demo-editor">
                  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 2h8l4 4v12H4Z M11 2v5h5 M7 10h6m-6 4h5"/></svg>Отчёт
                </button>
                <button role="tab" class="scenario-tab" id="tab-scenario-chat" data-scenario="chat" aria-selected="false" aria-controls="demo-editor">
                  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 3h10q3 0 3 3v6q0 3-3 3H8l-5 3v-4q-1-1-1-3V6q0-3 3-3Z"/></svg>Чат
                </button>
                <button role="tab" class="scenario-tab" id="tab-scenario-support" data-scenario="support" aria-selected="false" aria-controls="demo-editor">
                  <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="1.5" y="3.5" width="17" height="13" rx="2"/><path d="m2 5 8 6 8-6"/></svg>Письмо
                </button>
              </div>
              <button
                    type="button"
                    class="demo-badge"
                    id="demo-badge"
                    data-mood="alert"
                    title="Все замечания в примере"
                    aria-label="Все замечания в примере"
                  >
                    <img src="./assets/mascots/found.png" width="26" height="26" alt="" />
                    <span class="demo-badge-label" aria-hidden="true">Подсказки</span>
                    <span class="demo-badge-counter" id="demo-badge-counter" aria-hidden="true">4</span>
                  </button>
            </div>
            <div class="demo-document">
              <div id="demo-editor" class="demo-editor" role="tabpanel" aria-labelledby="tab-scenario-report"></div>
            </div>
            <span class="demo-status" id="demo-status" role="status" aria-atomic="true"></span>
            <div class="demo-controls demo-composer-footer">
              <div class="demo-actions">
                <button id="demo-fix-all">Исправить всё</button>
                <button id="demo-undo" hidden>Отменить</button>
              </div>
              <p class="demo-progress" id="demo-progress">Осталось 4</p>
              <div class="demo-tools">
                <button id="legend-toggle" aria-label="Что означают цвета?" aria-controls="legend" aria-expanded="false" title="Что означают цвета?">
                  <svg width="35" height="8" viewBox="0 0 35 8" aria-hidden="true">
                    <circle cx="4" cy="4" r="3" fill="var(--spelling)" />
                    <circle cx="13" cy="4" r="3" fill="var(--punctuation)" />
                    <circle cx="22" cy="4" r="3" fill="var(--logic)" />
                    <circle cx="31" cy="4" r="3" fill="var(--style)" />
                  </svg>
                </button>
                <div id="legend" class="legend" hidden aria-label="Категории замечаний" role="group">
                  <span data-category="spelling">Орфография</span>
                  <span data-category="punctuation">Пунктуация</span>
                  <span data-category="logic">Логика</span>
                  <span data-category="style">Стиль</span>
                </div>
                <button id="demo-reset" aria-label="Сбросить пример" title="Сбросить пример">
                  <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10a9 9 0 1 1 2 8M3 4v6h6"/></svg>
                </button>
              </div>
            </div>
            <div class="demo-popover" id="demo-popover" role="dialog" aria-labelledby="popover-cat-label" hidden>
              <div class="suggestion-head">
                <strong id="popover-cat-label"></strong>
                <span id="popover-source"></span>
                <button type="button" id="popover-close" aria-label="Закрыть карточку">×</button>
              </div>
              <div class="suggestion-body">
                <div class="suggestion-diff" id="popover-diff">
                  <del id="popover-before"></del><span class="suggestion-arrow" aria-hidden="true">→</span><strong id="popover-after"></strong>
                </div>
                <p id="popover-explanation"></p>
                <div id="popover-chips"></div>
              </div>
              <div class="suggestion-foot" id="popover-foot">
                <button type="button" id="popover-ignore">Пропустить</button>
                <span>Демо расширения</span>
              </div>
            </div>
          </div>`

export function mountProof(host) {
  if (host.shadowRoot) return
  const root = host.attachShadow({ mode: "open" })
  root.innerHTML = template
  const theme=()=>{host.dataset.theme=document.documentElement.classList.contains("dark")?"dark":"light";}; theme(); new MutationObserver(theme).observe(document.documentElement,{attributes:true,attributeFilter:["class"]});
  function revealChange(element) {
    if (!element || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    element.animate?.([{opacity: .45, translate: '0 4px'}, {opacity: 1, translate: '0 0'}],
      {duration: 210, easing: 'ease-out'});
  }

  // Scripted examples only. No user text leaves this page.
  const categories = [...root.querySelectorAll('.legend span')];
  const labels = Object.fromEntries(categories.map(el => [el.dataset.category, el.textContent]));
  const examples = {
  "support": [
    "Здравствуйте! ",
    {
      "original": "Если вам не сложно",
      "fix": "Если вам не сложно,",
      "category": "punctuation",
      "why": "После условия с «если» нужна запятая: дальше идёт просьба"
    },
    " ",
    {
      "original": "пришлите пожалуйста чек",
      "fix": "пришлите, пожалуйста, чек",
      "category": "punctuation",
      "why": "В просьбе «пожалуйста» выделяется запятыми с двух сторон"
    },
    ". Курьер ",
    {
      "original": "свяжеться",
      "fix": "свяжется",
      "category": "spelling",
      "why": "Курьер что сделает? В этой форме глагола мягкий знак не нужен"
    },
    " с вами вечером."
  ],
  "chat": [
    {
      "original": "Восколько",
      "fix": "Во сколько",
      "category": "spelling",
      "why": "В вопросе «во сколько?» предлог «во» пишется отдельно"
    },
    " начнётся показ? На сайте пусто. ",
    {
      "original": "Если хочешь я позвоню",
      "fix": "Если хочешь, я позвоню",
      "category": "punctuation",
      "why": "Запятая отделяет условие «если хочешь» от основного предложения"
    },
    "."
  ],
  "report": [
    "В мае мы получили 120 обращений, в июне — 150. Это ",
    {
      "original": "на 20 % больше",
      "fix": "на 25 % больше",
      "category": "logic",
      "why": "Разница в 30 обращений. Считаем от мая: 30 из 120 дают 25 %, а не 20 %. Менять цифру лучше после сверки с отчётом",
      "manual": true
    },
    ", чем в мае. ",
    {
      "original": "Что бы",
      "fix": "Чтобы",
      "category": "spelling",
      "why": "Здесь можно подставить «для того чтобы»: это союз цели, он пишется слитно"
    },
    " понять, откуда взялся ",
    {
      "original": "рост мы",
      "fix": "рост, мы",
      "category": "punctuation",
      "why": "Придаточные «чтобы понять, откуда взялся рост» стоят перед основной частью «мы разобрали». На границе нужна запятая"
    },
    " разобрали все июньские обращения. Половина вопросов касалась ",
    {
      "original": "процесса доставки заказов",
      "fix": "доставки заказов",
      "category": "style",
      "why": "Если о самом процессе отдельно не говорится, слово «процесса» можно убрать",
      "manual": true
    },
    "."
  ]
};
  const editor = root.querySelector('#demo-editor');
  const badge = root.querySelector('#demo-badge');
  const counter = root.querySelector('#demo-badge-counter');
  const status = root.getElementById('demo-status');
  const progress = root.getElementById('demo-progress');
  const legend = root.getElementById('legend');
  const legendToggle = root.getElementById('legend-toggle');
  function showLegend(open) {
    legend.hidden = !open;
    legendToggle.setAttribute('aria-expanded', String(open));
  }
  legendToggle.onclick = () => showLegend(legend.hidden);
  root.addEventListener('click', event => {
    if (!legendToggle.contains(event.target) && !legend.contains(event.target)) showLegend(false);
  });
  legendToggle.onkeydown = event => {
    if (event.key === 'Escape') showLegend(false);
  };
  legendToggle.onblur = () => showLegend(false);
  const fixAll = root.querySelector('#demo-fix-all');
  const undo = root.querySelector('#demo-undo');
  const reset = root.querySelector('#demo-reset');
  const popover = root.querySelector('#demo-popover');
  const chips = root.querySelector('#popover-chips');
  const tabs = [...root.querySelectorAll('.scenario-tab')];
  let scenario = tabs[0].dataset.scenario;
  const sessions = { support: [], chat: [], report: [] };
  const diff = root.getElementById('popover-diff');
  const foot = root.getElementById('popover-foot');
  const before = root.getElementById('popover-before');
  const after = root.getElementById('popover-after');
  const shell = root.getElementById('demo-shell');
  const siteHeader = document.querySelector('.site-header');
  let anchor;
  let anchorLine = 0;
  let layoutFrame = 0;

  function positionCard() {
    layoutFrame = 0;
    if (popover.hidden || !anchor?.isConnected) return;
    const rects = [...anchor.getClientRects()];
    const target = rects[Math.min(anchorLine, rects.length - 1)];
    if (!target) { closeCard(); return; }

    const viewport = window.visualViewport;
    const viewX = viewport?.offsetLeft || 0;
    const viewY = viewport?.offsetTop || 0;
    const viewWidth = viewport?.width || document.documentElement.clientWidth;
    const viewHeight = viewport?.height || document.documentElement.clientHeight;
    const gutter = 10;
    const gap = 8;
    const header = siteHeader?.getBoundingClientRect();
    const headerBottom = header && header.top <= viewY + 2 ? header.bottom : viewY;
    const minY = Math.max(viewY + gutter, headerBottom + gutter);
    const maxY = viewY + viewHeight - gutter;
    if (target.bottom < minY || target.top > maxY) {
      // A scrolled-away fragment should not leave a floating card covering unrelated content.
      closeCard();
      return;
    }

    const bounds = shell.getBoundingClientRect();
    let minX = Math.max(viewX + gutter, bounds.left);
    let maxX = Math.min(viewX + viewWidth - gutter, bounds.right);
    if (maxX - minX < 200) {
      minX = viewX + gutter;
      maxX = viewX + viewWidth - gutter;
    }
    const width = Math.min(328, maxX - minX);
    popover.style.setProperty('--card-width', width + 'px');
    // Measure unconstrained once, then leave the content scrollable only when needed.
    popover.style.setProperty('--card-height', 'none');
    const height = popover.offsetHeight;
    const footerBounds = root.querySelector('.demo-composer-footer')?.getBoundingClientRect();
    const belowLimit =
      anchor === badge && footerBounds && footerBounds.top - target.bottom - gap >= 96
        ? Math.min(maxY, footerBounds.top - 4)
        : maxY;
    const above = Math.max(0, target.top - gap - minY);
    const below = Math.max(0, belowLimit - target.bottom - gap);
    const useAbove = height <= above || (height > below && above > below);
    const space = useAbove ? above : below;
    const maxHeight = Math.min(maxY - minY, Math.max(Math.min(96, maxY - minY), space));
    popover.style.setProperty('--card-height', maxHeight + 'px');
    const cardHeight = Math.min(height, maxHeight);
    const left = Math.max(minX, Math.min(target.left, maxX - width));
    const top = useAbove ? target.top - gap - cardHeight : target.bottom + gap;
    popover.style.setProperty('--card-x', Math.round(left) + 'px');
    popover.style.setProperty('--card-y', Math.round(Math.max(minY, Math.min(top, maxY - cardHeight))) + 'px');
    popover.dataset.placement = useAbove ? 'above' : 'below';
  }

  function queueCardLayout() {
    if (!popover.hidden && !layoutFrame) layoutFrame = requestAnimationFrame(positionCard);
  }
  window.addEventListener('scroll', queueCardLayout, {capture:true, passive:true});
  window.addEventListener('resize', queueCardLayout, {passive:true});
  window.visualViewport?.addEventListener('resize', queueCardLayout, {passive:true});
  window.visualViewport?.addEventListener('scroll', queueCardLayout, {passive:true});
  if ('ResizeObserver' in window) new ResizeObserver(queueCardLayout).observe(shell);
  function closeCard(restore = false) {
    popover.hidden = true;
    delete popover.parentElement.dataset.category;
    if (layoutFrame) cancelAnimationFrame(layoutFrame);
    layoutFrame = 0;
    anchor?.classList.remove('is-active');
    anchor?.setAttribute('aria-expanded', 'false');
    if (restore) anchor?.focus({preventScroll:true});
    anchor = null;
  }

  function openCard(node, issue, index, event) {
    showLegend(false);
    closeCard();
    anchor = node;
    anchorLine = 0;
    if (event?.detail > 0) {
      const match = [...node.getClientRects()].findIndex(rect => event.clientY >= rect.top && event.clientY <= rect.bottom);
      if (match >= 0) anchorLine = match;
    }
    anchor.classList.add('is-active');
    popover.parentElement.dataset.category = issue.category;
    root.querySelector('#popover-cat-label').textContent = labels[issue.category];
    const sourceBadge = root.querySelector('#popover-source');
    sourceBadge.textContent = issue.manual ? 'Вручную' : 'Офлайн';
    sourceBadge.title = issue.manual ? 'В демонстрации это правка на усмотрение автора' : 'Так в расширении отмечается локальная проверка. Здесь показан готовый пример.';
    diff.hidden = foot.hidden = false;
    before.textContent = issue.original;
    after.textContent = issue.fix;
    root.querySelector('#popover-ignore').hidden = false;
    chips.classList.remove('issue-list');
    popover.setAttribute('aria-describedby', 'popover-explanation');
    root.querySelector('#popover-explanation').textContent = issue.why;
    chips.replaceChildren();
    for (const fix of [issue.fix, issue.alternative].filter(Boolean)) {
      const accept = document.createElement('button');
      accept.className = chips.childElementCount ? 'demo-chip' : 'demo-chip is-primary';
      accept.type = 'button';
      accept.textContent = fix === issue.fix ? 'Заменить' : fix;
      accept.setAttribute('aria-label', 'Заменить на «' + fix + '»');
      accept.onclick = () => decide([index], fix);
      chips.append(accept);
    }
    root.querySelector('#popover-ignore').onclick = () => decide([index], null);
    showCard();
  }

  function showList() {
    showLegend(false);
    closeCard();
    anchor = badge;
    anchorLine = 0;
    diff.hidden = foot.hidden = true;
    popover.removeAttribute('aria-describedby');
    root.querySelector('#popover-cat-label').textContent = 'Замечания';
    root.querySelector('#popover-source').textContent = counter.textContent;
    root.querySelector('#popover-source').removeAttribute('title');
    root.querySelector('#popover-explanation').textContent = '';
    root.querySelector('#popover-ignore').hidden = true;
    chips.classList.add('issue-list');
    chips.replaceChildren();
    for (const word of editor.querySelectorAll('.demo-issue')) {
      const row = document.createElement('button');
      row.className = 'issue-row';
      row.dataset.category = word.dataset.category;
      row.textContent = word.textContent;
      const meta = document.createElement('small');
      meta.textContent = word.hasAttribute('data-manual') ? 'Вручную' : labels[row.dataset.category];
      row.append(meta);
      row.onclick = () => word.click();
      chips.append(row);
    }
    showCard();
  }

  function showCard() {
    // Keyboard activation may precede the end of smooth focus scrolling.
    // Bring the anchor into view before measuring the card.
    if (root.activeElement === anchor) {
      const rect = anchor.getBoundingClientRect();
      if (rect.top < (siteHeader?.getBoundingClientRect().bottom || 0) + 10 || rect.bottom > innerHeight - 10) {
        anchor.scrollIntoView({block:'center', behavior:'instant'});
      }
    }
    anchor.setAttribute('aria-expanded', 'true');
    popover.scrollTop = 0;
    popover.hidden = false;
    positionCard();
    if (popover.hidden) return;
    popover.scrollTop = 0;
    revealChange(popover);
    (chips.firstElementChild || root.getElementById('popover-close')).focus({preventScroll:true});
  }

  function announce(message) {
    status.textContent = message + ' ' + progress.textContent + '.';
  }
  function decide(indices, replacement) {
    const stack = sessions[scenario];
    const state = {...stack.at(-1)};
    indices.forEach(i => {
      state[i] = replacement === undefined ? examples[scenario][i].fix : replacement;
    });
    stack.push(state);
    render(replacement === null ? [] : indices);
    const remaining = [...editor.querySelectorAll('.demo-issue')];
    const forward = replacement !== undefined && remaining.find(word => Number(word.dataset.issueIndex) > indices[0]);
    // Start from the first unresolved mark after a batch and keep reading forward after a single decision.
    (forward || remaining[0] || undo).focus();
    const result = replacement === null ? 'Пропущено: «' + examples[scenario][indices[0]].original + '».'
      : replacement === undefined ? 'Внесено правок: ' + indices.length + '.'
      : 'Заменено на «' + replacement + '».';
    announce(result);
  }
  function render(fresh = []) {
    closeCard();
    const stack = sessions[scenario];
    const state = stack.at(-1) || {};
    const open = [];
    let fixed = 0;
    let skipped = 0;
    editor.replaceChildren();
    editor.setAttribute('aria-labelledby', 'tab-scenario-' + scenario);
    examples[scenario].forEach((issue, i) => {
      if (typeof issue === 'string') return editor.append(issue);
      if (state[i] === null) {
        skipped++;
        return editor.append(issue.original);
      }
      const word = document.createElement('span');
      if (typeof state[i] === 'string') {
        fixed++;
        word.className = 'demo-fixed';
        word.textContent = state[i];
        if (fresh.includes(i)) {
          word.classList.add('just-fixed');
          word.style.animationDelay = fresh.indexOf(i) * 90 + 'ms';
        }
      } else {
        open.push(i);
        word.className = 'demo-issue';
        word.dataset.category = issue.category;
        word.dataset.issueIndex = String(i);
        if (issue.manual) word.dataset.manual = '';
        word.setAttribute('aria-label', issue.original + ' — ' + labels[issue.category]);
        word.title = labels[issue.category] + ' · Показать правку';
        word.setAttribute('role','button');
        word.setAttribute('aria-haspopup','dialog');
        word.setAttribute('aria-controls','demo-popover');
        word.setAttribute('aria-expanded','false');
        word.tabIndex = 0;
        word.textContent = issue.original;
        word.onclick = event => openCard(word, issue, i, event);
        word.onkeydown = e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            word.click();
          }
        };
      }
      editor.append(word);
    });
    const pending = open.length;
    const done = pending === 0;
    const clean = done && skipped === 0;
    const batch = open.filter(i => !examples[scenario][i].manual);
    const manual = pending - batch.length;
    const summary = 'Исправлено ' + fixed + ', пропущено ' + skipped + (pending ? ', осталось ' + pending : '');
    progress.textContent = fixed + skipped ? summary : 'Осталось ' + pending;
    editor.dataset.outcome = clean ? 'clean' : 'open';

    const priority = categories.find(el => open.some(i => examples[scenario][i].category === el.dataset.category));
    counter.dataset.category = priority?.dataset.category || '';
    badge.disabled = fixAll.disabled = done;
    counter.textContent = clean ? '✓' : done ? '–' : pending;
    counter.classList.toggle('is-clean', clean);
    counter.classList.toggle('is-reviewed', done && !clean);
    badge.dataset.mood = clean ? 'happy' : done ? 'neutral' : 'alert';
    badge.querySelector('img').src = './assets/mascots/' + (clean ? 'clean' : done ? 'idle' : 'found') + '.png';
    badge.setAttribute('aria-label', done ? summary : 'Все замечания. Осталось ' + pending);
    badge.title = badge.getAttribute('aria-label');
    undo.hidden = !stack.length;
    reset.disabled = !stack.length;
    const label = manual ? 'Исправить явные' : 'Исправить всё';
    fixAll.dataset.action = clean ? 'clean' : done ? 'reviewed' : batch.length ? 'batch' : 'next';
    fixAll.textContent = clean ? 'Все правки внесены' : done ? 'Разбор завершён'
      : batch.length ? label + ' (' + batch.length + ')' : 'Открыть следующую подсказку';
    fixAll.onclick = done ? null : () => batch.length ? decide(batch) : editor.querySelector('.demo-issue')?.click();
  }
  tabs.forEach((tab,i) => {
    tab.tabIndex = i ? -1 : 0;
    tab.onkeydown = event => {
      if (event.altKey || event.ctrlKey || event.metaKey || !['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs.at(-1)
        : tabs[(i + (event.key === 'ArrowLeft' ? -1 : 1) + tabs.length) % tabs.length];
      next.click();
      next.focus();
    };
    tab.onclick = () => {
      if (tab.dataset.scenario === scenario) return;
      status.textContent = '';
      scenario = tab.dataset.scenario;
      tabs.forEach(t => {
        t.classList.toggle('is-active', t === tab);
        t.setAttribute('aria-selected', String(t === tab));
        t.tabIndex = t === tab ? 0 : -1;
      });
      render();
      revealChange(editor);
    };
  });
  badge.setAttribute('aria-haspopup', 'dialog');
  badge.setAttribute('aria-controls', 'demo-popover');
  badge.setAttribute('aria-expanded', 'false');
  badge.onclick = showList;

  root.getElementById('demo-shell').addEventListener('keydown', event => {
    if (!event.altKey || event.ctrlKey || event.metaKey || popover.hidden) return;
    if (event.key === 'Enter' && !popover.hidden) {
      event.preventDefault();
      chips.querySelector('.demo-chip')?.click();
    } else if (['ArrowLeft','ArrowRight'].includes(event.key)) {
      const issues = [...editor.querySelectorAll('.demo-issue')];
      if (!issues.length) return;
      event.preventDefault();
      const direction = event.key === 'ArrowRight' ? 1 : -1;
      const i = issues.indexOf(anchor || root.activeElement);
      const next = i === -1 && direction === -1 ? issues.length-1 : (i+direction+issues.length)%issues.length;
      issues[next].click();
    }
  });
  reset.onclick = () => {
    sessions[scenario] = []; render(); revealChange(editor);
    editor.querySelector('.demo-issue')?.focus({preventScroll:true});
    announce('Исходный пример восстановлен.');
  };
  undo.onclick = () => {
    sessions[scenario].pop();
    render();
    announce('Последнее действие отменено.');
    if (undo.hidden) editor.querySelector('.demo-issue')?.focus({preventScroll:true});
  };
  root.querySelector('#popover-close').onclick = () => closeCard(true);
  root.addEventListener('click', event => {
    if (anchor && !event.composedPath().some(el => el === popover || el === badge || el === fixAll || el === anchor)) closeCard();
  });
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !popover.hidden) {
      event.preventDefault();
      closeCard(true);
    }
  });
  popover.addEventListener('focusout', event => {
    if (event.relatedTarget && !popover.contains(event.relatedTarget)) closeCard();
  });
  render();


document.addEventListener('pointerdown',e=>{if(!e.composedPath().includes(host)){closeCard();showLegend(false)}});
}

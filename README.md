# MakeSenseCheck

Расширение для браузера (Manifest V3), которое проверяет русский текст прямо в полях ввода: в почте, мессенджерах и веб-редакторах.

Скачать готовый архив и посмотреть пример работы можно на [странице проекта](https://oiltroil.github.io/makesensecheck/).

## Что внутри

Проверка разделена на два уровня.

Офлайн-уровень работает локально внутри Service Worker (`nspell` + `dictionary-ru`) и не требует интернета. Во время набора он находит опечатки, случайные повторы слов, смешанную латиницу с кириллицей, ошибки раскладки QWERTY в ЙЦУКЕН, базовую типографику, канцелярит, повторы в пределах абзаца и частые ИИ-штампы. При желании в настройках включается ёфикация.

Второй уровень подключает языковую модель для проверки запятых по Розенталю, логики, стиля, подбора синонимов и перефразирования (включая режим «Очеловечить»). Поддерживаются:

- Z.ai (`glm-4.5-flash`, `glm-4.7-flash`): работает в РФ без VPN, бесплатные модели без карты, русский 4/5
- Qwen / Alibaba Cloud DashScope Intl (`qwen-plus`, `qwen-turbo`, `qwen3-32b`): работает в РФ без VPN, русский 5/5 (пробная бесплатная квота)
- Локальная Ollama (`http://localhost:11434`, `qwen2.5:7b`, `gemma3:4b`): без VPN, без интернета и без лимитов
- Google Gemini (`gemini-3.5-flash-lite`, `gemini-3.5-flash`), Groq (`openai/gpt-oss-120b`, `qwen/qwen3-32b`), GitHub Models (`openai/gpt-4.1-mini`) и OpenRouter (`:free`): бесплатные тарифы и сильный русский, но в РФ требуют VPN
- Mistral AI (`mistral-small-latest`, `mistral-large-latest`): работает без VPN, но API платный
- Любой OpenAI-совместимый API (LM Studio, DeepSeek API, SambaNova, vLLM)

Если основной провайдер возвращает `429` или не отвечает, запрос автоматически уходит на резервный.

Подсветка разделена по цветам: красный для орфографии, оранжевый для пунктуации и грамматики, синий для логики и канцелярита, фиолетовый для стилистики и повторов.

Расширение работает в `<textarea>`, `<input>` и `[contenteditable="true"]`. Проверенные предложения хранятся в LRU-кэше, устаревшие запросы отменяются через `AbortController`, а весь интерфейс изолирован в Shadow DOM (`#msc-shadow-host`) и подстраивается под светлую или тёмную тему поля.

## Установка из архива

1. Скачайте `makesensecheck.zip` со [страницы проекта](https://oiltroil.github.io/makesensecheck/) или из [раздела релизов](https://github.com/oiltroil/makesensecheck/releases/latest) и распакуйте в постоянную папку.
2. Откройте `chrome://extensions` (работает в Chrome, Edge, Яндекс.Браузере, Brave, Arc, Opera и Vivaldi).
3. Включите «Режим разработчика» справа сверху.
4. Нажмите «Загрузить распакованное расширение» и выберите распакованную папку.

После первой установки откроется страница настроек с выбором: остаться в офлайн-режиме или подключить ИИ.

## Подключение ИИ

Откройте настройки расширения через значок шестерёнки в Popup.

### Google Gemini

1. Откройте [aistudio.google.com/apikey](https://aistudio.google.com/apikey) и создайте ключ (`AQ...` или `AIza...`).
2. Выберите Google Gemini в настройках, вставьте ключ и оставьте `gemini-3.5-flash-lite` (или загрузите список доступных моделей).
3. Нажмите «Проверить подключение».

Резервным провайдером можно указать Ollama, Groq или OpenRouter (`:free`), чтобы проверка не останавливалась на лимите `429`.

### Локальная Ollama

1. Установите Ollama с [ollama.com/download](https://ollama.com/download).
2. Скачайте модель:
   ```bash
   ollama pull qwen2.5:7b
   ```
   Для машин с 8 ГБ ОЗУ подойдут `ollama pull qwen2.5:3b` или `ollama pull gemma3:4b`.
3. Разрешите запросы из расширения Chrome (иначе вернётся `403 / CORS`):
   - Windows (PowerShell):
     ```powershell
     [System.Environment]::SetEnvironmentVariable("OLLAMA_ORIGINS", "*", "User")
     ```
     Закройте Ollama в трее и запустите снова.
   - macOS:
     ```bash
     launchctl setenv OLLAMA_ORIGINS "*"
     ```
     Перезапустите Ollama.
   - Linux (systemd): добавьте `Environment="OLLAMA_ORIGINS=*"` в `ollama.service` и выполните `sudo systemctl daemon-reload && sudo systemctl restart ollama`.
4. Выберите Ollama в настройках (`http://localhost:11434`), загрузите установленные модели и нажмите «Проверить подключение».

### OpenRouter, Groq и LM Studio

- OpenRouter: ключ на [openrouter.ai/keys](https://openrouter.ai/keys), модели с суффиксом `:free` (`google/gemma-3-27b-it:free`, `qwen/qwen3-14b:free`).
- Groq: ключ на [console.groq.com/keys](https://console.groq.com/keys), модели `openai/gpt-oss-120b`, `llama-3.3-70b-versatile` или `qwen/qwen3-32b`.
- LM Studio: вкладка «Кастомный OpenAI API», адрес `http://localhost:1234/v1` при включённом Local Server.

## Управление

- `Alt + Shift + R` запускает глубокую проверку активного поля.
- Двойной клик по слову открывает подбор синонимов в нужной форме.
- Выделение предложения или абзаца открывает перефразирование (шесть вариантов, включая «Очеловечить»).
- В окне Popup есть мини-песочница для быстрой проверки и кнопки «Очеловечить».

## Сборка из исходников

Нужны Node.js 18+ и npm.

```bash
cd makesensecheck
npm install
npm run build
```

Собранное расширение лежит в `dist/`. Для сборки релизного архива `docs/makesensecheck.zip` есть команда `npm run build:release`, для юнит-тестов `npm test`.

## Приватность и лицензия

Настройки, ключи API, личный словарь и список отключённых сайтов хранятся в `chrome.storage.local`. Запросы к ИИ идут напрямую из Service Worker к выбранному провайдеру. Раз в сутки расширение проверяет `release-meta.json` на GitHub Pages, чтобы подсказать о новой версии в Popup. При работе через Ollama или LM Studio тексты не уходят с компьютера.

Авторские права © 2026 oiltroil. Все права защищены. Исходный код открыт для просмотра и личного некоммерческого использования; распространение, перепубликация и коммерческое использование без письменного разрешения автора запрещены. Подробнее в [LICENSE](./LICENSE).

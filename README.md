# MakeSenseCheck

Расширение проверяет русский текст прямо в письмах, чатах и веб-редакторах. По умолчанию текст остаётся в браузере. Морская свинка в углу поля показывает, сколько мест стоит перепроверить.

**[Скачать расширение (.zip)](https://github.com/oiltroil/makesensecheck/releases/latest/download/makesensecheck.zip)** · [Попробовать на сайте](https://oiltroil.github.io/makesensecheck/#demo) · [Установка](#установка-из-архива) · [Что нового в 2.6.0](https://github.com/oiltroil/makesensecheck/releases/tag/v2.6.0)

<a href="https://oiltroil.github.io/makesensecheck/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/screenshots/preview-dark.png">
    <img src="./assets/screenshots/preview-light.png" alt="Поле правок — сайт MakeSenseCheck с морской свинкой на стопке рукописей" width="100%">
  </picture>
</a>

## Как это работает

Нажмите на подчёркнутое слово, чтобы прочитать объяснение и выбрать замену. Клик по свинке откроет весь список замечаний. Правки можно принять по одной, применить вместе или отменить.

| В тексте | Предложение | Что заметило расширение |
| --- | --- | --- |
| Наш програмист | Наш программист | Пропущена буква |
| Мы сообщили о том что приедем | Мы сообщили о том, что приедем | Пропущена запятая |
| Ghbdtn | Привет | Включена английская раскладка |

![Демонстрация проверки письма на сайте](./assets/screenshots/demo.png)

## Где проверять текст

Откройте **быструю проверку** через значок расширения или закрепите боковую панель рядом с документом. В настройках можно пополнить словарь, отключить проверку на отдельных сайтах и выбрать режим.

<p>
  <img src="./assets/screenshots/popup.png" width="29%" alt="Быстрая проверка в окне расширения">
  <img src="./assets/screenshots/options.png" width="69%" alt="Настройки проверки и выбор режима">
</p>

**Офлайн** доступны орфография, базовая пунктуация, проверка раскладки и повторы. Подсказки по стилю включаются отдельно. Для дополнительной проверки можно выбрать локальную Ollama или разрешить отправку текста облачному сервису.

<details>
<summary>Пять состояний морской свинки</summary>

![Как свинка сообщает о ходе проверки](./assets/screenshots/preview-mascot.png)

</details>

[Контрольные выборки, результаты и ограничения проверки](benchmark/README.md) · [Приватность](https://oiltroil.github.io/makesensecheck/privacy.html)

## Установка из архива

1. Скачайте `makesensecheck.zip` со [страницы проекта](https://oiltroil.github.io/makesensecheck/) или из [последнего релиза](https://github.com/oiltroil/makesensecheck/releases/latest) и распакуйте в постоянную папку.
2. Откройте `chrome://extensions` (Chrome, Edge, Яндекс.Браузер, Brave, Arc, Opera, Vivaldi).
3. Включите «Режим разработчика» справа сверху.
4. Нажмите «Загрузить распакованное расширение» и выберите распакованную папку.

После установки расширение сразу работает в режиме **«Только офлайн»** (0 сетевых запросов). В настройках можно переключиться на локальную **Ollama**, **Pollinations**, **Google Gemini** или **свой OpenAI-совместимый API** (DeepSeek, OpenRouter, Groq, Z.AI, VseGPT, ProxyAPI, LM Studio).

### Настройка локальной Ollama

1. Установите Ollama с [ollama.com/download](https://ollama.com/download).
2. Скачайте модель:
   ```bash
   ollama pull qwen2.5:7b
   ```
   Для машин с 8 ГБ ОЗУ подойдут `ollama pull qwen2.5:3b` или `ollama pull gemma3:4b`.
3. Разрешите запросы только из расширений Chrome:
   - Windows (PowerShell):
     ```powershell
     [System.Environment]::SetEnvironmentVariable("OLLAMA_ORIGINS", "chrome-extension://*", "User")
     ```
     Перезапустите Ollama в трее.
   - macOS:
     ```bash
     launchctl setenv OLLAMA_ORIGINS "chrome-extension://*"
     ```
   - Linux (systemd): добавьте `Environment="OLLAMA_ORIGINS=chrome-extension://*"` в `ollama.service` и выполните `sudo systemctl daemon-reload && sudo systemctl restart ollama`.
4. Выберите Ollama в настройках (`http://localhost:11434`), загрузите список моделей и нажмите «Проверить подключение».

## Управление и горячие клавиши

- `Ctrl + Shift + E` (`Cmd + Shift + E` на macOS): глубокая ИИ-проверка активного поля.
- `Alt + L`: мгновенное исправление ошибочной раскладки (или переключение раскладки выделенного текста), без конфликта с `Alt + Shift`.
- `Ctrl + Shift + Y` (`Cmd + Shift + Y` на macOS): проверка выделенного текста на любой read-only странице.
- `Alt + ←` / `Alt + →`: навигация по замечаниям, `Alt + Enter`: принять первую замену, `Esc`: закрыть карточку.
- Клик по плашке с морской свинкой открывает сводку замечаний с «Исправить всё» и отменой в 1 клик.

## Сборка и тесты

В CI используются Node.js 22 и npm. Для локального архива выполните `npm run build:local`.

```bash
cd makesensecheck
npm ci
npx playwright install chromium
npm run qa:agent
```

Команда `npm run qa:agent` запускает полный цикл проверок: `typecheck`, юнит-тесты (`vitest`), строгий офлайн `eval`-гейт с held-out корпусом (`FP/1000 < 1.5`, `Top-1 >= 92%`, `5k-char < 250 ms`), продакшен-сборку (`dist/`) и матрицу E2E-тестов в реальном Chromium (`playwright`). Для сборки релизного архива `docs/makesensecheck.zip` используйте `npm run build:release`.

## Приватность и лицензия

Настройки, ключи API, личный словарь, командные стоп-слова, стиль-гайд и список отключённых сайтов хранятся локально в `chrome.storage.local`. По умолчанию расширение работает строго офлайн и не делает фоновых сетевых запросов (проверка обновлений запускается только по кнопке в настройках). Запросы к ИИ отправляются напрямую выбранному провайдеру только после вашего согласия или при выборе локальной Ollama. Полная [политика конфиденциальности](https://oiltroil.github.io/makesensecheck/privacy.html).

Авторские права © 2026 oiltroil. Все права защищены. Исходный код открыт для просмотра и личного некоммерческого использования; распространение, перепубликация и коммерческое использование без письменного разрешения автора запрещены. Подробнее в [LICENSE](./LICENSE).

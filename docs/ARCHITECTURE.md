# Карта кода

Расширение Chromium Manifest V3. Точки входа заданы в [манифесте](../public/manifest.json), сборка — в vite*.config.ts. Ниже пути относительно src/.

## От поля до замены

1. **Подключение.** content/loader.ts подгружает интерфейс по требованию. content/index.tsx монтирует React в Shadow DOM. content/bridge.ts выполняется в MAIN для взаимодействия с редакторами страницы.
2. **Текст.** content/dom/fieldAdapter.ts читает обычные поля и contenteditable, сопоставляет смещения с DOM. geometry.ts и cssHighlights.ts отвечают за положение и подсветку. content/ui/ContentApp.tsx ведёт активное поле, проверки и отмену.
3. **Проверка.** background/background.ts принимает сообщения msc:*, вызывает core/localSpellcheck.ts. Маски и границы — core/textMasking.ts и wordBoundaries.ts. Словарь и подбор — fastRussianDict.ts, russianFreqRanker.ts, spellingContext.ts, russianCompoundDecomposer.ts. Данные — core/data/.
4. **Контекст.** В core/ морфологию Az подключает russianMorphAnalyzer.ts. Формы и управление проверяют russianMorphologyRules.ts, russianGrammarRules.ts и russianSyntaxEngine.ts. Запятые — clauseBoundaries.ts и russianPunctuationRules.ts. Проценты — reportRules.ts, стиль — editorialRules.ts и дополнительные фильтры.
5. **Решение.** types/index.ts определяет TextIssue. В core/issueRanges.ts разделены фрагмент подсветки и границы замены, устранены повторные запятые, выбираются совместимые правки. isBatchFixable ограничивает общую кнопку. core/issueApplier.ts применяет изменения к строке. Для поля дополнительно нужны проверка актуальности и запись через адаптер. Карточка — content/ui/IssuePopover.tsx.

## Настройки и ИИ

- popup/PopupApp.tsx обслуживает окно расширения и боковую панель. options/OptionsApp.tsx и options/components/ — настройки. Значения по умолчанию в core/constants.ts (`offlineOnly: true`, `primaryProvider: 'ollama'`), хранение в chrome.storage.local через core/storage.ts, сессионный кэш в chrome.storage.session через core/lruCache.ts. Обмен настройками команды — core/teamPack.ts.
- core/urlSafety.ts проверяет адрес, локальность и разделяет отказы Privacy Gate (`OFFLINE_ONLY` и `CONSENT_REQUIRED`). background/background.ts валидирует `msc:switch-provider` по `PROVIDER_ORDER` и консистентно обновляет `cloudConsentGranted` и `offlineOnly` при выдаче согласия.
- core/prompts.ts формирует инструкции, providers/providerManager.ts выбирает адаптер. providers/geminiProvider.ts берёт первый не-`thought` текстовый блок из `parts`. Ответ проходит providers/jsonParser.ts (частичное восстановление валидных замечаний при одном некорректном элементе), привязку фрагментов в core/fragmentMatcher.ts и проверки core/aiReview.ts (с допуском исправления OOV-опечаток, атрибутивных причастий и снятия риторического «не просто X, а Y» в `humanize`). Правила объединения с локальными подсказками, включая приоритет более полной ИИ-пунктуации, — core/issueRanges.ts.

## Маскот

Компонент `shared/BrandLogo.tsx` подключает пять PNG из `shared/mascots/` через Vite с параметром `?inline`. Значок у поля, список замечаний и всплывающее окно передают состояние проверки. При сборке `scripts/generate-icons.mjs` копирует idle.png для размера 48 и формирует SVG из готовой иконки 128 пикселей. Иконки 16 и 128 пикселей хранятся в public/icons/.

## Сайт и сборка

В docs/index.html встроены стили, сценарии и скрипт демо. У msc-proof-field собственный Shadow DOM. Демо использует подготовленные примеры. Демо и вкладки эмоций используют docs/assets/mascots/, главная иллюстрация — docs/assets/hero-guinea-pig.webp. docs/features.html содержит полный каталог, docs/assets/styles.css используется на дополнительных страницах. stats.html и privacy.html отвечают за статистику и приватность.

Сборка создаёт dist/ и копирует лицензии зависимостей (включая `nspell.txt`) в `dist/licenses/` через vite.config.ts. Упаковка и метаданные — scripts/pack-release.mjs, проверка версии — src/core/updateChecker.ts. Модульные тесты в tests/, браузерные в e2e/, корпуса и подсчёт качества в benchmark/. [Команды проверок](../AGENTS.md).

import React, { useState } from 'react';
import { Copy, Download, Plus, Share2, Trash2, Upload } from 'lucide-react';
import type { MscSettings } from '../../types';

interface DictionarySectionProps {
  dictionary: string[];
  settings: MscSettings;
  onAddWord: (word: string) => void | Promise<void>;
  onRemoveWord: (word: string) => void | Promise<void>;
  onPersist: (next: MscSettings) => void | Promise<void>;
  onExportProfile: () => void;
  onImportProfile: (e: React.ChangeEvent<HTMLInputElement>) => void | Promise<void>;
  onCopyTeamPack: () => void | Promise<void>;
  onImportTeamPack: (packString: string) => void | Promise<void>;
  importStatus: { ok: boolean; text: string } | null;
}

export const DictionarySection: React.FC<DictionarySectionProps> = ({
  dictionary,
  settings,
  onAddWord,
  onRemoveWord,
  onPersist,
  onExportProfile,
  onImportProfile,
  onCopyTeamPack,
  onImportTeamPack,
  importStatus,
}) => {
  const [newWord, setNewWord] = useState('');
  const [newStopWord, setNewStopWord] = useState('');
  const [newStopReplacement, setNewStopReplacement] = useState('');
  const [packInput, setPackInput] = useState('');

  const handleWordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWord.trim()) return;
    await onAddWord(newWord);
    setNewWord('');
  };

  const handleAddStopWord = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newStopWord.trim().toLowerCase();
    if (cleaned.length < 2) return;
    const existing = settings.teamStopWords ?? [];
    if (existing.some((x) => x.word.toLowerCase() === cleaned)) {
      setNewStopWord('');
      setNewStopReplacement('');
      return;
    }
    void onPersist({
      ...settings,
      teamStopWords: [
        ...existing,
        { word: cleaned, replacement: newStopReplacement.trim() || undefined },
      ],
    });
    setNewStopWord('');
    setNewStopReplacement('');
  };

  const handleRemoveStopWord = (word: string) => {
    void onPersist({
      ...settings,
      teamStopWords: (settings.teamStopWords ?? []).filter((x) => x.word !== word),
    });
  };

  const stopWords = settings.teamStopWords ?? [];

  return (
    <div className="space-y-5">
      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Личный словарь ({dictionary.length})
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            Слова из этого списка не помечаются как орфографические ошибки: имена коллег, бренды и
            внутренние термины.
          </p>
        </div>

        <form onSubmit={(e) => void handleWordSubmit(e)} className="flex gap-2">
          <label htmlFor="msc-new-word" className="sr-only">
            Новое слово для личного словаря
          </label>
          <input
            id="msc-new-word"
            type="text"
            value={newWord}
            onChange={(e) => setNewWord(e.target.value)}
            placeholder="Например: скрам или нейропоиск"
            className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={!newWord.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50 dark:bg-brand-400 dark:text-[#081715] dark:hover:bg-brand-300"
          >
            <Plus aria-hidden="true" className="h-3.5 w-3.5" />
            Добавить
          </button>
        </form>

        {dictionary.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-center text-xs text-slate-600 dark:border-slate-700 dark:text-slate-400">
            Словарь пока пуст. Добавьте рабочие термины вручную или кнопкой «В словарь» прямо в
            подсказке.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {dictionary.map((word) => (
              <span
                key={word}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {word}
                <button
                  type="button"
                  aria-label={`Удалить слово ${word}`}
                  onClick={() => void onRemoveWord(word)}
                  className="text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                >
                  <Trash2 aria-hidden="true" className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Командные стоп-слова ({stopWords.length})
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            Слова или выражения, которые нужно заменять по правилам вашей команды (проверяются
            офлайн).
          </p>
        </div>

        <form onSubmit={handleAddStopWord} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <div>
            <label htmlFor="msc-stop-word" className="sr-only">
              Нежелательное слово
            </label>
            <input
              id="msc-stop-word"
              type="text"
              value={newStopWord}
              onChange={(e) => setNewStopWord(e.target.value)}
              placeholder="Слово (напр. клиент)"
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="msc-stop-rep" className="sr-only">
              Предлагаемая замена
            </label>
            <input
              id="msc-stop-rep"
              type="text"
              value={newStopReplacement}
              onChange={(e) => setNewStopReplacement(e.target.value)}
              placeholder="Замена (напр. гость)"
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <button
            type="submit"
            disabled={newStopWord.trim().length < 2}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50 dark:bg-brand-400 dark:text-[#081715] dark:hover:bg-brand-300"
          >
            <Plus aria-hidden="true" className="h-3.5 w-3.5" />
            Добавить
          </button>
        </form>

        {stopWords.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 px-4 py-4 text-center text-xs text-slate-600 dark:border-slate-700 dark:text-slate-400">
            Стоп-слова не заданы.
          </p>
        ) : (
          <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {stopWords.map((item) => (
              <li
                key={item.word}
                className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
              >
                <span className="text-slate-800 dark:text-slate-200">
                  <strong>{item.word}</strong>
                  {item.replacement ? ` -> ${item.replacement}` : ''}
                </span>
                <button
                  type="button"
                  aria-label={`Удалить стоп-слово ${item.word}`}
                  onClick={() => handleRemoveStopWord(item.word)}
                  className="text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                >
                  <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3.5 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
            <Share2 aria-hidden="true" className="h-4 w-4 text-brand-600 dark:text-brand-400" />
            Командный пакет правил (1 клик)
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            Упакуйте словарь, стоп-слова, тона по сайтам и стиль-гайд в одну компактную строку{' '}
            <code className="font-mono">msc-pack:v1:...</code> и отправьте коллеге в чат. API-ключи
            никогда не включаются.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void onCopyTeamPack()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-700 dark:bg-brand-400 dark:text-[#081715] dark:hover:bg-brand-300"
          >
            <Copy aria-hidden="true" className="h-3.5 w-3.5" />
            Скопировать пакет (msc-pack)
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!packInput.trim()) return;
            void Promise.resolve(onImportTeamPack(packInput)).then(() => setPackInput(''));
          }}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <label htmlFor="msc-team-pack-input" className="sr-only">
            Строка командного пакета msc-pack
          </label>
          <input
            id="msc-team-pack-input"
            type="text"
            value={packInput}
            onChange={(e) => setPackInput(e.target.value)}
            placeholder="Вставьте строку msc-pack:v1:..."
            className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={!packInput.trim()}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            Применить пакет
          </button>
        </form>
      </section>

      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Перенос словаря и правил (JSON)
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            Экспортирует личный словарь, стоп-слова, отключённые сайты и стиль-гайд. API-ключи в
            файл не попадают.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onExportProfile}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            <Download aria-hidden="true" className="h-3.5 w-3.5" />
            Экспортировать JSON
          </button>
          <label
            htmlFor="msc-import-json"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            <Upload aria-hidden="true" className="h-3.5 w-3.5" />
            Импортировать JSON
            <input
              id="msc-import-json"
              type="file"
              accept="application/json,.json"
              onChange={(e) => void onImportProfile(e)}
              className="sr-only"
            />
          </label>
        </div>

        {importStatus && (
          <p
            role="status"
            className={`rounded-lg border px-3 py-2 text-xs ${
              importStatus.ok
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                : 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
            }`}
          >
            {importStatus.text}
          </p>
        )}
      </section>
    </div>
  );
};

import React, { useState } from 'react';
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { MscSettings, TextTone } from '../../types';
import { TONE_LABELS } from '../../core/constants';

interface DomainsSectionProps {
  disabledDomains: string[];
  settings: MscSettings;
  onAddDomain: (domain: string) => void | Promise<void>;
  onRemoveDomain: (domain: string) => void | Promise<void>;
  onPersist: (next: MscSettings) => void | Promise<void>;
}

export const DomainsSection: React.FC<DomainsSectionProps> = ({
  disabledDomains,
  settings,
  onAddDomain,
  onRemoveDomain,
  onPersist,
}) => {
  const [newDomain, setNewDomain] = useState('');
  const [toneHost, setToneHost] = useState('');
  const [toneValue, setToneValue] = useState<TextTone>('friendly');

  const handleDomainSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDomain.trim()) return;
    await onAddDomain(newDomain);
    setNewDomain('');
  };

  const handleAddSiteTone = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = toneHost
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//i, '')
      .replace(/^www\./, '')
      .split('/')[0];
    if (!cleaned) return;
    void onPersist({
      ...settings,
      siteTones: {
        ...settings.siteTones,
        [cleaned]: toneValue,
      },
    });
    setToneHost('');
  };

  const handleRemoveSiteTone = (host: string) => {
    const next = { ...settings.siteTones };
    delete next[host];
    void onPersist({ ...settings, siteTones: next });
  };

  const siteToneEntries = Object.entries(settings.siteTones);

  return (
    <div className="space-y-5">
      <section className="msc-surface space-y-4 rounded-[12px] p-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Отключённые сайты ({disabledDomains.length})
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            На этих доменах MakeSenseCheck не показывает подчёркивания и не запускает проверки.
          </p>
        </div>

        <form onSubmit={(e) => void handleDomainSubmit(e)} className="flex gap-2">
          <label htmlFor="msc-new-domain" className="sr-only">
            Домен для отключения
          </label>
          <input
            id="msc-new-domain"
            type="text"
            value={newDomain}
            onChange={(e) => setNewDomain(e.target.value)}
            placeholder="Например: docs.google.com"
            className="flex-1 rounded-[8px] border border-line-ui bg-paper-soft px-3 py-2 text-sm text-slate-900 dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={!newDomain.trim()}
            className="msc-btn-press inline-flex items-center gap-1.5 rounded-[8px] bg-brand-600 px-3.5 py-2 text-xs font-semibold text-brand-onLight shadow-msc-cta hover:bg-brand-700 disabled:opacity-50 dark:bg-brand-400 dark:text-brand-ink dark:hover:bg-brand-300"
          >
            <Plus aria-hidden="true" className="h-3.5 w-3.5" />
            Отключить
          </button>
        </form>

        {disabledDomains.length === 0 ? (
          <p className="rounded-[8px] border border-dashed border-line-ui px-4 py-5 text-center text-xs text-slate-600 dark:border-line-darkUi dark:text-slate-300">
            Отключённых сайтов нет. Расширение работает на всех страницах.
          </p>
        ) : (
          <ul className="divide-y divide-line-subtle rounded-[8px] border border-line-card dark:divide-line-darkSubtle dark:border-line-darkCard">
            {disabledDomains.map((domain) => (
              <li
                key={domain}
                className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
              >
                <span className="font-mono text-slate-800 dark:text-slate-200">{domain}</span>
                <button
                  type="button"
                  aria-label={`Включить расширение на ${domain}`}
                  title="Включить расширение на этом сайте"
                  onClick={() => void onRemoveDomain(domain)}
                  className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-[8px] text-slate-600 hover:bg-paper-soft hover:text-brand-700 dark:text-slate-300 dark:hover:bg-paper-darkSoft dark:hover:text-brand-400"
                >
                  <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="msc-surface space-y-4 rounded-[12px] p-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Индивидуальный тон по сайтам ({siteToneEntries.length})
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            Например, «Дружелюбный» для мессенджеров и «Деловой» для рабочей почты.
          </p>
        </div>

        <form
          onSubmit={handleAddSiteTone}
          className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_auto]"
        >
          <div>
            <label htmlFor="msc-tone-host" className="sr-only">
              Домен сайта
            </label>
            <input
              id="msc-tone-host"
              type="text"
              value={toneHost}
              onChange={(e) => setToneHost(e.target.value)}
              placeholder="app.pachca.com"
              className="w-full rounded-[8px] border border-line-ui bg-paper-soft px-3 py-2 text-sm text-slate-900 dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="msc-tone-select" className="sr-only">
              Тон для сайта
            </label>
            <select
              id="msc-tone-select"
              value={toneValue}
              onChange={(e) => setToneValue(e.target.value as TextTone)}
              className="w-full rounded-[8px] border border-line-ui bg-paper-soft px-3 py-2 text-sm text-slate-900 dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-100"
            >
              {(Object.keys(TONE_LABELS) as TextTone[]).map((tone) => (
                <option key={tone} value={tone}>
                  {TONE_LABELS[tone].label}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={!toneHost.trim()}
            className="msc-btn-press inline-flex items-center justify-center gap-1.5 rounded-[8px] bg-brand-600 px-3.5 py-2 text-xs font-semibold text-brand-onLight shadow-msc-cta hover:bg-brand-700 disabled:opacity-50 dark:bg-brand-400 dark:text-brand-ink dark:hover:bg-brand-300"
          >
            <Plus aria-hidden="true" className="h-3.5 w-3.5" />
            Сохранить
          </button>
        </form>

        {siteToneEntries.length === 0 ? (
          <p className="rounded-[8px] border border-dashed border-line-ui px-4 py-4 text-center text-xs text-slate-600 dark:border-line-darkUi dark:text-slate-300">
            Для всех сайтов используется общий тон из раздела «Проверка и стиль».
          </p>
        ) : (
          <ul className="divide-y divide-line-subtle rounded-[8px] border border-line-card dark:divide-line-darkSubtle dark:border-line-darkCard">
            {siteToneEntries.map(([host, tone]) => (
              <li key={host} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                <span className="text-slate-800 dark:text-slate-200">
                  <strong className="font-mono">{host}</strong>: {TONE_LABELS[tone]?.label ?? tone}
                </span>
                <button
                  type="button"
                  aria-label={`Удалить тон для ${host}`}
                  onClick={() => handleRemoveSiteTone(host)}
                  className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-[8px] text-slate-500 hover:bg-paper-soft hover:text-msc-errText dark:text-slate-300 dark:hover:bg-paper-darkSoft dark:hover:text-msc-errDarkText"
                >
                  <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

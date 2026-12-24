import React from 'react';
import { RefreshCw } from 'lucide-react';

interface ModelPickerFieldProps {
  id: string;
  label: string;
  selectAriaLabel: string;
  value: string;
  placeholder: string;
  models: string[];
  loading: boolean;
  loadLabel: string;
  error?: string | null;
  onLoadModels: () => void;
  onChange: (value: string) => void;
}

export const ModelPickerField: React.FC<ModelPickerFieldProps> = ({
  id,
  label,
  selectAriaLabel,
  value,
  placeholder,
  models,
  loading,
  loadLabel,
  error,
  onLoadModels,
  onChange,
}) => {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <label
          htmlFor={id}
          className="text-xs font-semibold text-slate-800 dark:text-slate-200"
        >
          {label}
        </label>
        <button
          type="button"
          disabled={loading}
          onClick={onLoadModels}
          className="inline-flex min-h-7 items-center gap-1 rounded-[8px] px-1.5 text-xs font-semibold text-brand-700 hover:bg-paper-soft hover:underline disabled:opacity-60 dark:text-brand-400 dark:hover:bg-paper-darkSoft"
        >
          <RefreshCw
            aria-hidden="true"
            className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`}
          />
          {loading ? 'Загружаем...' : loadLabel}
        </button>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        {models.length > 0 && (
          <select
            aria-label={selectAriaLabel}
            value={models.includes(value) ? value : '__other__'}
            onChange={(e) => {
              if (e.target.value !== '__other__') {
                onChange(e.target.value);
              }
            }}
            className="max-w-[260px] rounded-[8px] border border-line-ui bg-paper-soft px-3 py-2 text-sm text-slate-900 dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-100"
          >
            {models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
            <option value="__other__">Другая модель…</option>
          </select>
        )}
        <input
          id={id}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="flex-1 rounded-[8px] border border-line-ui bg-paper-soft px-3 py-2 font-mono text-sm text-slate-900 dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-100"
        />
      </div>
      {error && (
        <p className="mt-1.5 text-xs text-msc-warnText dark:text-msc-warnDarkText">
          {error}
        </p>
      )}
    </div>
  );
};

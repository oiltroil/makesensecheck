import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

interface SecretInputFieldProps {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
}

export const SecretInputField: React.FC<SecretInputFieldProps> = ({
  id,
  label,
  value,
  placeholder,
  onChange,
}) => {
  const [visible, setVisible] = useState(false);

  return (
    <div>
      <label
        htmlFor={id}
        className="mb-1 block text-xs font-semibold text-slate-800 dark:text-slate-200"
      >
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full rounded-[8px] border border-line-ui bg-paper-soft px-3 py-2 pr-10 font-mono text-sm text-slate-900 dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-100"
        />
        <button
          type="button"
          aria-label={visible ? 'Скрыть ключ' : 'Показать ключ'}
          onClick={() => setVisible((v) => !v)}
          className="absolute right-1.5 top-1/2 inline-flex min-h-7 min-w-7 -translate-y-1/2 items-center justify-center rounded-[8px] text-slate-600 hover:bg-paper-surface hover:text-slate-900 dark:text-slate-300 dark:hover:bg-paper-darkSurface dark:hover:text-slate-100"
        >
          {visible ? (
            <EyeOff aria-hidden="true" className="h-4 w-4" />
          ) : (
            <Eye aria-hidden="true" className="h-4 w-4" />
          )}
        </button>
      </div>
    </div>
  );
};

import { useId, type ReactNode } from 'react';

export interface Choice<T extends string> {
  value: T;
  label: string;
  /** What choosing this means, or an example of it. */
  detail?: ReactNode;
}

/** Settings whose choices need a sentence or an example each: native radio buttons, one per row. */
export function ChoiceList<T extends string>({ legend, value, choices, className = '', onChange }: {
  legend: string;
  value: T;
  choices: readonly Choice<T>[];
  className?: string;
  onChange(value: T): void;
}) {
  const id = useId();
  return <fieldset className={`min-w-0 ${className}`}>
    <legend className="text-sm font-medium">{legend}</legend>
    <div className="mt-1.5 divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200">
      {choices.map(choice => <label key={choice.value}
        className="flex cursor-pointer items-start gap-2.5 px-3 py-2 text-sm hover:bg-slate-50 has-checked:bg-blue-50 has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-blue-600">
        <input type="radio" name={id} value={choice.value} checked={value === choice.value} className="mt-0.5 size-4 shrink-0 accent-blue-700 outline-none"
          aria-labelledby={`${id}-${choice.value}`} aria-describedby={choice.detail ? `${id}-${choice.value}-detail` : undefined}
          onChange={() => onChange(choice.value)} />
        <span className="min-w-0 flex-1">
          <span id={`${id}-${choice.value}`} className="font-medium text-slate-900">{choice.label}</span>
          {choice.detail && <span id={`${id}-${choice.value}-detail`} className="mt-0.5 block text-xs wrap-anywhere text-slate-600">{choice.detail}</span>}
        </span>
      </label>)}
    </div>
  </fieldset>;
}

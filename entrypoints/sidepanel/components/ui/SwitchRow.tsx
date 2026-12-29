import { useId } from 'react';

/** One on/off setting: its name and explanation on the left, the switch on the right. */
export function SwitchRow({ label, description, checked, locked = false, className = '', onChange }: {
  label: string;
  description: string;
  checked: boolean;
  /** Temporarily locked settings stay focusable but do not change. */
  locked?: boolean;
  className?: string;
  onChange(checked: boolean): void;
}) {
  const id = useId();
  return <label className={`flex min-h-11 items-center justify-between gap-3 ${locked ? 'cursor-not-allowed' : 'cursor-pointer'} ${className}`}>
    <span className="text-sm font-medium">
      <span id={`${id}-label`}>{label}</span>
      <span id={`${id}-help`} className="mt-0.5 block text-xs font-normal text-slate-600">{description}</span>
    </span>
    <span className="relative flex h-11 min-w-11 shrink-0 items-center">
      <input type="checkbox" role="switch" className="peer absolute inset-0 z-10 h-full w-full opacity-0"
        aria-labelledby={`${id}-label`} aria-describedby={`${id}-help`} aria-disabled={locked} checked={checked}
        onChange={event => { if (!locked) onChange(event.target.checked); }} />
      <span aria-hidden="true" className="h-6 w-11 rounded-full bg-slate-500 peer-checked:bg-blue-700 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-blue-600 peer-aria-disabled:opacity-50" />
      <span aria-hidden="true" className="pointer-events-none absolute start-1 size-4 rounded-full bg-white peer-checked:translate-x-5" />
    </span>
  </label>;
}

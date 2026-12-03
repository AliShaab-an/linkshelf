import { useEffect, useId, useState, type ReactNode } from 'react';

export type FeatureTone = 'on' | 'off' | 'attention' | 'premium';

const TONES: Record<FeatureTone, string> = {
  on: 'bg-emerald-50 text-emerald-800',
  off: 'bg-slate-100 text-slate-700',
  attention: 'bg-amber-50 text-amber-900',
  premium: 'bg-blue-100 text-blue-800',
};

/**
 * One Premium feature in Settings › Account: a one-line summary that opens to the full controls.
 * Opens by itself when the feature needs the person's attention (for example, a passphrase).
 */
export function FeatureRow({ id, title, summary, badge, tone = 'off', attention = false, children }: {
  id: string;
  title: string;
  /** One short line, such as "Synced 2 minutes ago". */
  summary: ReactNode;
  badge?: string;
  tone?: FeatureTone;
  attention?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(attention);
  const panelId = useId();
  useEffect(() => { if (attention) setOpen(true); }, [attention]);

  return <section aria-labelledby={`${id}-title`} className="rounded-xl border border-slate-200 bg-white" data-testid={`feature-${id}`}>
    <h4 id={`${id}-title`} className="m-0">
      <button type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(value => !value)}
        className="flex w-full items-center gap-3 rounded-xl p-4 text-left hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-600">
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-slate-900">{title}</span>
          <span className="mt-0.5 block truncate text-sm font-normal text-slate-600" data-testid={`feature-${id}-summary`}>{summary}</span>
        </span>
        {badge && <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${TONES[tone]}`}>{badge}</span>}
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className={`size-5 shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`}>
          <path fillRule="evenodd" d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z" clipRule="evenodd" />
        </svg>
      </button>
    </h4>
    <div id={panelId} hidden={!open} className="border-t border-slate-200 px-4 pt-1 pb-4">{children}</div>
  </section>;
}

/** "just now", "5 minutes ago", "yesterday at 3:12 PM", or a date. */
export function relativeTime(iso: string, now = Date.now()): string {
  const then = new Date(iso);
  const minutes = Math.round((now - then.getTime()) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`;
  const time = then.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const today = new Date(now);
  if (then.toDateString() === today.toDateString()) return `today at ${time}`;
  const yesterday = new Date(now - 86_400_000);
  if (then.toDateString() === yesterday.toDateString()) return `yesterday at ${time}`;
  return then.toLocaleDateString();
}

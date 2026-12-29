import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

export function EmptyState({ title, icon = 'check', children }: { title: string; icon?: IconName; children?: ReactNode }) {
  return <div className="rounded-xl border border-dashed border-slate-300 bg-white/70 px-5 py-8 text-center"><div className="mx-auto flex size-11 items-center justify-center rounded-full bg-blue-50 text-blue-700"><Icon name={icon} className="size-5" /></div><h3 className="mt-3 font-semibold text-slate-900">{title}</h3>{children && <div className="mt-1 text-sm leading-6 text-slate-500">{children}</div>}</div>;
}

export function SkeletonCards({ count = 3 }: { count?: number }) {
  return <div className="space-y-3" aria-label="Loading"><span className="sr-only">Loading</span>{Array.from({ length: count }, (_, index) => <div key={index} className="animate-pulse rounded-xl border border-slate-200 bg-white p-4"><div className="h-4 w-2/3 rounded bg-slate-200"/><div className="mt-3 h-3 w-1/3 rounded bg-slate-100"/><div className="mt-3 h-3 w-1/2 rounded bg-slate-100"/></div>)}</div>;
}

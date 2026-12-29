import type { ReactNode } from 'react';

export type IconName = 'archive' | 'bookmark' | 'check' | 'chevron' | 'clock' | 'copy' | 'edit' | 'folder' | 'home' | 'manage' | 'monitor' | 'moon' | 'more' | 'park' | 'plus' | 'refresh' | 'search' | 'settings' | 'sidebar' | 'sun' | 'today' | 'trash' | 'undo';

export function Icon({ name, className = 'size-4' }: { name: IconName; className?: string }) {
  const paths: Record<IconName, ReactNode> = {
    archive: <><path d="M4 7h16v12H4z"/><path d="M3 3h18v4H3zM9 11h6"/></>,
    bookmark: <path d="M6 3h12v18l-6-4-6 4z"/>,
    check: <path d="m5 12 4 4L19 6"/>,
    chevron: <path d="m7 10 5 5 5-5"/>,
    clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
    copy: <><path d="M9 9h11v11H9z"/><path d="M5 15H4V4h11v1"/></>,
    edit: <><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13 7 4 4"/></>,
    folder: <path d="M3 6h7l2 2h9v11H3z"/>,
    home: <><path d="M4 11 12 4l8 7"/><path d="M6 10v10h12V10M10 20v-5h4v5"/></>,
    manage: <><path d="M14 4h6v6M20 4l-8 8"/><path d="M18 14v6H4V6h6"/></>,
    monitor: <><path d="M3 5h18v11H3z"/><path d="M9 20h6M12 16v4"/></>,
    moon: <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>,
    more: <><circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="19" cy="12" r="1" fill="currentColor"/></>,
    park: <><path d="M6 4v16M18 4v16M6 12h12"/><path d="M3 20h18"/></>,
    plus: <path d="M12 5v14M5 12h14"/>,
    refresh: <><path d="M20 11a8 8 0 0 0-14.3-4L4 9"/><path d="M4 4v5h5M4 13a8 8 0 0 0 14.3 4L20 15"/><path d="M20 20v-5h-5"/></>,
    search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></>,
    settings: <><circle cx="12" cy="12" r="3"/><path d="M19 13.5v-3l-2.1-.7-.7-1.7 1-2-2.1-2.1-2 1-1.7-.7L10.5 2h-3l-.7 2.1-1.7.7-2-1L1 5.9l1 2-.7 1.7L-1 10.5v3l2.1.7.7 1.7-1 2L3 20l2-1 1.7.7.8 2.3h3l.7-2.1 1.7-.7 2 1 2.1-2.1-1-2 .7-1.7z" transform="translate(2) scale(.83)"/></>,
    sidebar: <path d="M3 5h18v14H3zM15 5v14"/>,
    sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19"/></>,
    today: <><path d="M4 5h16v15H4zM8 3v4M16 3v4M4 9h16"/><path d="m8 14 2 2 5-5"/></>,
    trash: <><path d="M5 7h14M9 7V4h6v3M7 7l1 14h8l1-14M10 11v6M14 11v6"/></>,
    undo: <><path d="m9 7-5 5 5 5"/><path d="M5 12h8a6 6 0 0 1 6 6"/></>,
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

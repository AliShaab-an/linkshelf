import { isSidebarSectionVisible, type HideableSidebarSection, type SidePanelSection } from '@/domain/side-panel';
import { Icon, type IconName } from './ui/Icon';
import { useDueReminderCount } from './useDueReminderCount';

interface Destination {
  id: SidePanelSection;
  label: string;
  icon: IconName;
}

/** The daily sections. Review, Archive and Settings live on the Manager page. */
export const SIDEBAR_SECTIONS = ['park', 'projects', 'search', 'today'] as const satisfies readonly SidePanelSection[];

const destinations: Destination[] = [
  { id: 'park', label: 'Park', icon: 'park' },
  { id: 'projects', label: 'Saved', icon: 'folder' },
  { id: 'search', label: 'Search', icon: 'search' },
  { id: 'today', label: 'Today', icon: 'today' },
];

export function SidePanelNavigation({ activeSection, hiddenSections = [], onChange, onManage }: {
  activeSection: SidePanelSection;
  hiddenSections?: readonly HideableSidebarSection[];
  onChange(section: SidePanelSection): void;
  onManage(): void;
}) {
  const due = useDueReminderCount();
  return <nav className="sidebar-destinations pb-2" aria-label="LinkShelf sections">
    {destinations.filter(item => isSidebarSectionVisible(hiddenSections, item.id, activeSection)).map(item => <button key={item.id} type="button" title={item.label}
      className={`sidebar-destination relative ${activeSection === item.id ? 'nav-active bg-blue-50 font-bold text-blue-800' : 'font-medium text-slate-700 hover:bg-slate-100'}`}
      aria-label={item.id === 'today' && due > 0 ? item.label : undefined}
      aria-describedby={item.id === 'today' && due > 0 ? 'today-due' : undefined}
      aria-current={activeSection === item.id ? 'page' : undefined}
      onClick={() => onChange(item.id)}>
      <Icon name={item.icon} className="size-4" />
      <span>{item.label}</span>
      {item.id === 'today' && due > 0 && <span id="today-due" className="absolute top-0.5 left-1/2 ml-1.5 min-w-4 rounded-full bg-amber-300 px-1 text-center text-[0.625rem] font-bold leading-4 text-slate-950">
        {due > 99 ? '99+' : due}<span className="sr-only"> {due === 1 ? 'reminder is' : 'reminders are'} due</span>
      </span>}
    </button>)}
    <button type="button" title="Home, Review, Archive, and Settings open in a tab"
      aria-label="Manage" aria-describedby="manage-description"
      className="sidebar-destination font-medium text-slate-700 hover:bg-slate-100"
      onClick={onManage}>
      <Icon name="manage" className="size-4" />
      <span>Manage</span>
      <span id="manage-description" className="sr-only">Opens Home, Review, Archive, and Settings in a tab</span>
    </button>
  </nav>;
}

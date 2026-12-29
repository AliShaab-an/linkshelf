import { useId, useState, type ReactNode } from 'react';
import type { AddressDisplay, Behavior, CopyFormat, ToolbarAction } from '@/domain/behavior';
import { changeBehavior, useBehavior } from '../use-behavior';
import { ChoiceList, type Choice } from './ui/ChoiceList';
import { SegmentedControl } from './ui/SegmentedControl';
import { SwitchRow } from './ui/SwitchRow';

const toolbarActions: Choice<ToolbarAction>[] = [
  { value: 'popup', label: 'Show the popup', detail: 'Choose a project, note or reminder before parking.' },
  { value: 'park-window', label: 'Park all tabs in the window', detail: 'Saves and closes them in one click. If you selected several tabs in the tab bar, only those are parked.' },
  { value: 'park-tab', label: 'Park the current tab', detail: 'Saves it to your default project and closes it.' },
  { value: 'sidebar', label: 'Open the sidebar', detail: 'Click again to close it.' },
  { value: 'manager', label: 'Open the Manager', detail: 'Your whole library in a full tab.' },
];

const exampleUrl = 'https://example.com/articles/42';
const copyFormats: Choice<CopyFormat>[] = [
  { value: 'title-url', label: 'Title and address', detail: `Example article | ${exampleUrl}` },
  { value: 'url', label: 'Address only', detail: exampleUrl },
  { value: 'markdown', label: 'Markdown', detail: `[Example article](${exampleUrl})` },
  { value: 'rich', label: 'Clickable title', detail: <>For documents and email: <span className="text-blue-700 underline">Example article</span></> },
];

const addressDisplays: Choice<AddressDisplay>[] = [
  { value: 'domain', label: 'Site', detail: 'example.com' },
  { value: 'full', label: 'Full address', detail: 'example.com/articles/42' },
  { value: 'none', label: 'Nothing', detail: 'Titles only, for the shortest list.' },
];

/** The saved choices, plus a way to change one that reports a failure instead of hiding it. */
function useBehaviorSetting() {
  const behavior = useBehavior();
  const [error, setError] = useState('');
  function change(patch: Partial<Behavior>) {
    setError('');
    void changeBehavior(patch).catch(() => setError('LinkShelf could not save this. Try again.'));
  }
  return { behavior, change, problem: error ? <p role="alert" className="mt-2 rounded-lg bg-red-50 p-2 text-sm text-red-800">{error}</p> : null };
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return <section aria-labelledby={id} className="mb-4 break-inside-avoid rounded-xl border border-slate-200 bg-white p-4">
    <h4 id={id} className="mb-2 text-base font-semibold text-slate-900">{title}</h4>
    {children}
  </section>;
}

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange(value: T): void }) {
  const id = useId();
  return <div className="mt-3 text-sm font-medium">
    <span id={id}>{label}</span>
    <SegmentedControl className="mt-1" value={value} options={options} aria-labelledby={id} onChange={onChange} />
  </div>;
}

export function ToolbarSettings() {
  const { behavior, change, problem } = useBehaviorSetting();
  return <Card title="Toolbar icon and menus">
    <ChoiceList legend="When you click the LinkShelf icon" value={behavior.toolbarAction} choices={toolbarActions} onChange={toolbarAction => change({ toolbarAction })} />
    <p className="mt-2 text-xs text-slate-600">Right-click the icon for the other actions. One-click parking shows a notification with Undo.</p>
    <SwitchRow className="mt-3" label="Right-click menu on web pages" checked={behavior.pageMenu} onChange={pageMenu => change({ pageMenu })}
      description="Park this tab, the others, or the tabs beside it, and save a link without opening it." />
    {problem}
  </Card>;
}

export function DuplicatesSetting() {
  const { behavior, change, problem } = useBehaviorSetting();
  return <>
    <Segmented label="One-click parking of a page you already saved" value={behavior.duplicates} onChange={duplicates => change({ duplicates })}
      options={[{ value: 'skip', label: 'Close it only' }, { value: 'park', label: 'Save it again' }]} />
    {problem}
  </>;
}

export function OpeningSettings() {
  const { behavior, change, problem } = useBehaviorSetting();
  return <>
    <Segmented label="When you open one link" value={behavior.openLink} onChange={openLink => change({ openLink })}
      options={[{ value: 'switch', label: 'Go to its tab' }, { value: 'stay', label: 'Stay where I am' }]} />
    <Segmented label="Open sessions and projects in" value={behavior.openGroup} onChange={openGroup => change({ openGroup })}
      options={[{ value: 'current', label: 'This window' }, { value: 'new-window', label: 'A new window' }]} />
    {problem}
  </>;
}

export function AddressSetting() {
  const { behavior, change, problem } = useBehaviorSetting();
  return <>
    <ChoiceList className="mt-4" legend="Under each title, show" value={behavior.addressDisplay} choices={addressDisplays} onChange={addressDisplay => change({ addressDisplay })} />
    {problem}
  </>;
}

export function CopySettings() {
  const { behavior, change, problem } = useBehaviorSetting();
  return <Card title="Copying links">
    <ChoiceList legend="Copy links as" value={behavior.copyFormat} choices={copyFormats} onChange={copyFormat => change({ copyFormat })} />
    <p className="mt-2 text-xs text-slate-600">Used by Copy link and Copy links in the ⋯ menus.</p>
    {problem}
  </Card>;
}

export function StartupSettings() {
  const { behavior, change, problem } = useBehaviorSetting();
  return <Card title="When Chrome starts">
    <SwitchRow label="Open the Manager" checked={behavior.startup === 'manager'} onChange={open => change({ startup: open ? 'manager' : 'nothing' })}
      description="Start the day with your reminders and recent sessions in a tab." />
    {problem}
  </Card>;
}

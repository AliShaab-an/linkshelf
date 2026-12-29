import { DueReminders } from './DueReminders';
import { EmptyState } from './ui/Feedback';
import { SectionHeader } from './ui/SectionHeader';

export function TodaySection() {
  return <DueReminders layout="card"
    header={<SectionHeader title="Today" description="Reminders that are due stay here until you restore or snooze them." />}
    empty={<EmptyState icon="clock" title="Nothing due">Set a reminder when parking tabs to see them here when they’re due.</EmptyState>} />;
}

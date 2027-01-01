import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageSkeleton } from '@/components/ui';
import { CalendarView } from '@/components/CalendarView';

export const metadata: Metadata = { title: 'Calendar' };

export default function CalendarPage() {
  return (
    <Suspense fallback={<PageSkeleton kind="calendar" />}>
      <CalendarView />
    </Suspense>
  );
}

import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CalendarView } from '@/components/CalendarView';

export const metadata: Metadata = { title: 'Calendar' };

export default function CalendarPage() {
  return (
    <Suspense fallback={<div className="card skeleton" aria-busy="true" />}>
      <CalendarView />
    </Suspense>
  );
}

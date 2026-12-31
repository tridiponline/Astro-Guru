import { Suspense } from 'react';
import { TodayView } from '@/components/TodayView';

export default function TodayPage() {
  return (
    <Suspense fallback={<div className="card skeleton" aria-busy="true" />}>
      <TodayView />
    </Suspense>
  );
}

import { Suspense } from 'react';
import { PageSkeleton } from '@/components/ui';
import { TodayView } from '@/components/TodayView';

export default function TodayPage() {
  return (
    <Suspense fallback={<PageSkeleton kind="today" />}>
      <TodayView />
    </Suspense>
  );
}

import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageSkeleton } from '@/components/ui';
import { CompanionView } from '@/components/CompanionView';

export const metadata: Metadata = { title: 'Companion' };

export default function CompanionPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CompanionView />
    </Suspense>
  );
}

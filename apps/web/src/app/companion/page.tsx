import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CompanionView } from '@/components/CompanionView';

export const metadata: Metadata = { title: 'Companion' };

export default function CompanionPage() {
  return (
    <Suspense fallback={<div className="card skeleton" aria-busy="true" />}>
      <CompanionView />
    </Suspense>
  );
}

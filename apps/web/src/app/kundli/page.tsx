import type { Metadata } from 'next';
import { KundliView } from '@/components/KundliView';

export const metadata: Metadata = { title: 'Kundli' };

export default function KundliPage() {
  return <KundliView />;
}

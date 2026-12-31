import type { Metadata } from 'next';
import { MuhuratView } from '@/components/MuhuratView';

export const metadata: Metadata = { title: 'Muhurat planner' };

export default function MuhuratPage() {
  return <MuhuratView />;
}

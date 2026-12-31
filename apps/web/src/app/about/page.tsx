import type { Metadata } from 'next';
import { AboutView } from '@/components/AboutView';

export const metadata: Metadata = { title: 'How it is calculated' };

export default function Page() {
  return <AboutView />;
}

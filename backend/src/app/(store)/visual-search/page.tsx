import type { Metadata } from 'next';

import { VisualSearchView } from '@/components/store/VisualSearchView';
import { storeConfig } from '@/lib/store-config';

export const metadata: Metadata = {
  title: 'Search by photo',
  description: `Upload a photo of something you like and find similar items at ${storeConfig.name}.`,
  alternates: { canonical: '/visual-search' },
};

export default function VisualSearchPage() {
  return <VisualSearchView />;
}

import type { SchemeCategory, SchemeId } from './types';

export interface SchemeConfig {
  id: SchemeId;
  category: SchemeCategory;
  dataPath: string;
  labelKey: 'schemeHos2025' | 'schemeHkhs2026';
  titleKey: 'schemeHos2025Full' | 'schemeHkhs2026Full';
  issuerKey: 'issuerHkha' | 'issuerHkhs' | 'issuerPrivate';
  required: boolean;
}

export const SCHEMES: readonly SchemeConfig[] = [
  {
    id: 'hos2025',
    category: 'hos',
    dataPath: 'data/estates.json',
    labelKey: 'schemeHos2025',
    titleKey: 'schemeHos2025Full',
    issuerKey: 'issuerHkha',
    required: true,
  },
  {
    id: 'hkhs2026',
    category: 'hkhs',
    dataPath: 'data/hkhs-estates.json',
    labelKey: 'schemeHkhs2026',
    titleKey: 'schemeHkhs2026Full',
    issuerKey: 'issuerHkhs',
    required: false,
  },
];

export const SCHEME_CATEGORIES: readonly { id: 'all' | SchemeCategory; labelKey: 'categoryAll' | 'categoryHos' | 'categoryHkhs' | 'categoryGsh' | 'categoryPrivate' }[] = [
  { id: 'all', labelKey: 'categoryAll' },
  { id: 'hos', labelKey: 'categoryHos' },
  { id: 'hkhs', labelKey: 'categoryHkhs' },
  { id: 'gsh', labelKey: 'categoryGsh' },
  { id: 'private', labelKey: 'categoryPrivate' },
];

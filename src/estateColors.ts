import type { EstateSlug } from './types';

export const ESTATE_COLORS: Record<
  EstateSlug,
  { hex: string; soft: string }
> = {
  'kai-yeung':      { hex: '#8F6B1E', soft: 'rgba(143, 107, 30, 0.12)' },
  'wui-hei':        { hex: '#8D5CA5', soft: 'rgba(141, 92, 165, 0.12)' },
  'ying-fai':       { hex: '#CE370D', soft: 'rgba(206, 55, 13, 0.12)' },
  'long-fung':      { hex: '#0F67AC', soft: 'rgba(15, 103, 172, 0.12)' },
  'yu-fung':        { hex: '#C53082', soft: 'rgba(197, 48, 130, 0.12)' },
  'hemma-sky':      { hex: '#0D7A6F', soft: 'rgba(13, 122, 111, 0.12)' },
  'hemma-sapphire': { hex: '#1D4ED8', soft: 'rgba(29, 78, 216, 0.12)' },
};

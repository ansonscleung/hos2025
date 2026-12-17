import { messages } from './messages';

function readLanguage() {
  const requested = new URLSearchParams(location.search).get('lang');
  if (requested === 'en' || requested === 'zh-HK') return requested;
  try {
    return localStorage.getItem('hos-language') === 'en' ? 'en' : 'zh-HK';
  } catch {
    return 'zh-HK';
  }
}

// Resolve once per page so module-level labels and loaded data use the same locale.
export const language = readLanguage();
export const english = language === 'en';
document.documentElement.lang = language;
if (english) document.title = 'HOS 2025';

export function switchLanguage() {
  const next = english ? 'zh-HK' : 'en';
  const url = new URL(location.href);
  try {
    localStorage.setItem('hos-language', next);
    url.searchParams.delete('lang');
  } catch {
    url.searchParams.set('lang', next);
  }
  location.assign(url);
}

export function t(key: keyof typeof messages): string {
  return messages[key][language];
}

export function blockName(block: string) {
  return english ? 'Block ' + block : block + '座';
}

export function flatName(flat: number | string) {
  return english ? 'Flat ' + flat : flat + '室';
}

export function compactPrice(price: number) {
  return english ? '$' + (price / 1e6).toFixed(3) + 'M' : '$' + (price / 10000).toFixed(2) + '萬';
}

export function updateTime(value: string) {
  return english ? value.replace(/(\d+)年(\d+)月(\d+)日/, '$1-$2-$3') : value;
}

type AddressParts = {
  estate?: string;
  block?: string;
  floor?: number;
  unit?: number;
};

// Tables and stack views omit the parts already shown in their headings.
export function formatAddress({ estate, block, floor, unit }: AddressParts) {
  const parts = [
    estate,
    block && blockName(block),
    floor != null && floor + t('floorSuffix'),
    unit != null && flatName(unit),
  ].filter(Boolean);
  return english ? parts.reverse().join(', ') : parts.join(' ');
}

export function flatCount(count: number) {
  return count + ' ' + (english && count === 1 ? 'flat' : t('flats'));
}

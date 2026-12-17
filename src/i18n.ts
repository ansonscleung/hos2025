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
  return english ? messages[key] : key;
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

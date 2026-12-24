import { messages } from './messages';
import type { BlockStyle, FlatStyle } from './types';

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
if (english) document.title = 'HK New Homes · Interactive Floor Plans & Price Lists';

export function switchLanguage(target?: 'zh-HK' | 'en') {
  const next = target ?? (english ? 'zh-HK' : 'en');
  if (target && target === language) return;
  const url = new URL(location.href);
  try {
    localStorage.setItem('hos-language', next);
    url.searchParams.delete('lang');
  } catch {
    url.searchParams.set('lang', next);
  }
  location.assign(url);
}

export function t(key: keyof typeof messages, values?: Record<string, string | number>): string {
  const text = messages[key][language];
  return values ? text.replace(/\{(\w+)\}/g, (token, name) => String(values[name] ?? token)) : text;
}

export function blockName(block: string, blockStyle: BlockStyle = 'block') {
  return english ? (blockStyle === 'tower' ? 'Tower ' : 'Block ') + block : block + '座';
}

export function flatCode(flat: number | string, flatStyle: FlatStyle = 'number') {
  if (flatStyle === 'letter' && typeof flat === 'number') {
    return String.fromCharCode(64 + flat);
  }
  return String(flat);
}

export function flatName(flat: number | string, flatStyle: FlatStyle = 'number') {
  const code = flatCode(flat, flatStyle);
  return english ? 'Flat ' + code : code + '室';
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
  unit?: number | string;
  blockStyle?: BlockStyle;
  flatStyle?: FlatStyle;
};

// Tables and stack views omit the parts already shown in their headings.
export function formatAddress({ estate, block, floor, unit, blockStyle, flatStyle }: AddressParts) {
  const parts = [
    estate,
    block && blockName(block, blockStyle),
    floor != null && floor + t('floorSuffix'),
    unit != null && flatName(unit, flatStyle),
  ].filter(Boolean);
  return english ? parts.reverse().join(', ') : parts.join(' ');
}

export function flatCount(count: number) {
  return count + ' ' + (english && count === 1 ? 'flat' : t('flats'));
}

// The status follows the count in English, including when a total is shown.
export function statusCount(label: string, count: number, total?: number) {
  if (english) {
    const amount = total == null ? String(count) : `${count} of ${total}`;
    return `${amount} ${label.toLowerCase()}`;
  }
  return total == null ? `${label} ${count}` : `${label} ${count}/${total}`;
}

export function heatMapLabel(measure: string) {
  if (measure === t('sold')) return t('soldHeatMap');
  if (measure === t('selected')) return t('selectedHeatMap');
  return t('availabilityHeatMap');
}

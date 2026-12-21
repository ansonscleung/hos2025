import { formatAddress } from './i18n';
import { useEffect, useState } from 'react';
import type { AreaCategory, EstateSlug, MergedUnit, StatusFilter } from './types';
import { unitType } from './unitType';

export type View = 'home' | 'plan' | 'search' | 'budget' | 'saved';
export const keyOf = (u: MergedUnit) => u.slug + '/' + u.id;
export const address = (u: MergedUnit) => formatAddress(u);
export const defaults = {
  status: 'available' as StatusFilter, category: 'all' as AreaCategory,
  minPrice: '', maxPrice: '', minArea: '', maxArea: '', minFloor: '', maxFloor: '',
  salePeriod: '' as '' | 'today' | 'week' | 'custom', saleFrom: '', saleTo: '',
  maxPsf: '', exclude: '', query: '', estates: [] as EstateSlug[], priceList: '',
  westSun: '' as '' | 'none' | 'mildOrLess',
};
export type Filters = typeof defaults;
export type Saved = { key: string; note: string; category: '首選' | '後備' | '排除' };

export function useLocal<T>(key: string, fallback: T) {
  const [failed, setFailed] = useState(false);
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) ?? fallback : fallback;
    } catch { return fallback; }
  });
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(value)); setFailed(false); }
    catch { setFailed(true); }
  }, [key, value]);
  return [value, setValue, failed] as const;
}

const normalize = (q: string) => q.normalize('NFKC').trim().toUpperCase()
  // Accept a copied English address as well as the original block-first syntax.
  .replace(/^FLAT\s*(\d+|[A-Z]),?\s*(?:(\d+)\/F,?\s*)?(?:(?:BLOCK|TOWER)\s*([1-5]?[A-D]),?\s*)?(.*)$/,
    (_, flat, floor, block, estate) => estate + (block || '') + (floor ? floor + '樓' : '') + flat + '室')
  .replace(/(?:BLOCK|TOWER)\s*/g, '').replace(/FLAT\s*(\d+|[A-Z])/g, '$1室').replace(/\s+/g, '');
export const queryBlock = (q: string) => normalize(q).match(/(?:^|COURT|SKY|SAPPHIRE|苑|然)([1-5]?[A-D])/)?.[1];

function matches(u: MergedUnit, raw: string) {
  const isLetter = u.flatStyle === 'letter';
  let q = raw.replace(normalize(u.estate), '');
  if (isLetter) {
    q = q.replace(/^([1-5][AB])座?[-/]?/, (_, b) => b === u.block ? '' : '!');
  } else {
    q = q.replace(/^([A-D])座?[-/]?/, (_, b) => b === u.block ? '' : '!');
  }
  if (!q) return true;
  q = q.replace(/\/F|F|層/g, '樓');
  if (isLetter) {
    const label = u.unitLabel ?? String.fromCharCode(64 + u.unit);
    const pair = q.match(/^(\d{1,2})(?:樓|[-/])([A-Z])室?$/) ?? q.match(/^(\d{1,2})([A-Z])室?$/);
    if (pair) return +pair[1] === u.floor && pair[2] === label;
    if (/^\d+樓$/.test(q)) return parseInt(q) === u.floor;
    if (/^[A-Z]室?$/.test(q)) return q[0] === label;
    return /^\d+$/.test(q) && +q === u.floor;
  }
  const pair = q.match(/^(\d{1,2})(?:樓|[-/])(\d{1,2})室?$/) ?? q.match(/^(\d{1,2})(\d{2})室?$/);
  if (pair) return +pair[1] === u.floor && +pair[2] === u.unit;
  if (/^\d+樓$/.test(q)) return parseInt(q) === u.floor;
  if (/^\d+室$/.test(q)) return parseInt(q) === u.unit;
  return /^\d+$/.test(q) && (+q === u.unit || +q === u.floor);
}

export function hkDate(now = Date.now()) {
  return new Date(now + 8 * 3600000).toISOString().slice(0,10);
}

export function makeFilter(f: Filters, today = hkDate()) {
  const start = f.salePeriod === 'custom' ? f.saleFrom :
    f.salePeriod === 'week' ? hkDate(Date.parse(today) - 6 * 86400000) : today;
  const end = f.salePeriod === 'custom' ? f.saleTo : today;
  const q = normalize(f.query);
  const excluded = f.exclude.split(/[,，、\s]+/).filter(Boolean).map(normalize);
  return (u: MergedUnit) =>
    (!f.priceList || String(u.priceListNo ?? '') === f.priceList) &&
    (!f.salePeriod || Boolean(u.transaction && (!start || u.transaction.date >= start)
      && (!end || u.transaction.date <= end))) &&
    (f.category === 'all' || unitType(u.areaSqft).category === f.category) &&
    (!f.minPrice || u.price >= Math.round(+f.minPrice * 10000)) &&
    (!f.maxPrice || u.price <= Math.round(+f.maxPrice * 10000)) &&
    (!f.minArea || u.areaSqft >= +f.minArea) && (!f.maxArea || u.areaSqft <= +f.maxArea) &&
    (!f.minFloor || u.floor >= +f.minFloor) && (!f.maxFloor || u.floor <= +f.maxFloor) &&
    (!f.maxPsf || u.pricePerSqft <= +f.maxPsf) &&
    (!f.westSun || (f.westSun === 'none' ? u.sunlight?.grade === 0 : (u.sunlight !== undefined && u.sunlight.grade <= 1))) &&
    matches(u, q) &&
    !excluded.some(x => matches(u, /^([1-5]?[A-D]座?)?\d{1,2}$/.test(x) ? x + '室' : x));
}

import { flatCode } from './i18n';
import { messages } from './messages';
import { keyOf, type Saved } from './selection';
import type { MergedUnit } from './types';

export const categoryKeys = { 首選: 'firstChoice', 後備: 'backup', 排除: 'exclude' } as const;
export const columns = ['priority','flat','status','saleableAreaSqFt','priceHkd','pricePerSqFt','category','notes'] as const;

export async function readShortlist(file: File, units: MergedUnit[]) {
  const { parse } = await import('csv-parse/browser/esm/sync');
  const text = new TextDecoder('utf-8', {fatal:true}).decode(await file.arrayBuffer());
  const [header, ...rows]: string[][] = parse(text, {skip_empty_lines:true, relax_column_count:true});
  const locale = (['zh-HK','en'] as const).find(lang =>
    columns.every((key,i) => header?.[i] === messages[key][lang]));
  if (!locale || !rows.length) throw new Error('Unknown shortlist format');

  const addresses = new Map<string,string>();
  for (const u of units) {
    const estate = u.estateNames[locale];
    const key = keyOf(u);
    addresses.set(key,key);
    const flat = flatCode(u.unit, u.flatStyle);
    const blockWord = u.blockStyle === 'tower' ? 'Tower' : 'Block';
    addresses.set(locale === 'en'
      ? `Flat ${flat}, ${u.floor}/F, ${blockWord} ${u.block}, ${estate}`
      : `${estate} ${u.block}座 ${u.floor}樓 ${flat}室`, key);
  }
  const categories = Object.keys(categoryKeys) as Saved['category'][];
  const items: Saved[] = [];
  // Exported row order is the priority. Never import prices or sales status.
  for (const row of rows) {
    const key = addresses.get(row[1]);
    const category = categories.find(c => messages[categoryKeys[c]][locale] === row[6]);
    if (key && category && row.length === columns.length) {
      items.push({key, category, note:row[7].replace(/^'(?=\s*[=+@-])/, '')});
    }
  }
  return {items, invalid:rows.length-items.length};
}

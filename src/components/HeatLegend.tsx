import { t } from '../i18n';
const high = { fill: '#10b981', stroke: '#047857', pillBg: '#ecfdf5', opacity: .62 };
const low = { fill: '#f97316', stroke: '#c2410c', pillBg: '#fff7ed', opacity: .64 };
const selected = { fill: '#8b5cf6', stroke: '#6d28d9', pillBg: '#f5f3ff', opacity: .68 };
const empty = { fill: '#94a3b8', stroke: '#64748b', pillBg: '#f1f5f9', opacity: .3 };
const threshold = 40;

export function heatStyle(count: number, total: number, measure: string) {
  if (!count || !total) return empty;
  if (measure === t("已選")) return selected;
  return count * 100 >= total * threshold ? high : low;
}

export function HeatLegend({measure, filtered}: {measure: string; filtered?: boolean}) {
  const levels = measure === t("已選") ? [[selected, t("有已選單位")], [empty, t("0 伙")]] as const : [
    [high, t("較多（≥") + threshold + '%）'],
    [low, t("較少（不足") + threshold + '%）'],
    [empty, t("0 伙")],
  ] as const;
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
    <strong>{filtered && t("符合篩選的")}{measure}{t("伙數／總伙數")}</strong>
    {levels.map(([style, label]) => (
      <span key={label} className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <span aria-hidden="true" className="h-3.5 w-3.5 rounded border"
          style={{backgroundColor:style.fill, borderColor:style.stroke}}/>
        {label}
      </span>
    ))}
  </div>;
}

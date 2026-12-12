const high = { fill: '#10b981', stroke: '#047857', pillBg: '#ecfdf5', opacity: .62 };
const low = { fill: '#f97316', stroke: '#c2410c', pillBg: '#fff7ed', opacity: .64 };
const empty = { fill: '#94a3b8', stroke: '#64748b', pillBg: '#f1f5f9', opacity: .3 };
const threshold = 40;

export function heatStyle(count: number, total: number) {
  if (!count || !total) return empty;
  return count * 100 >= total * threshold ? high : low;
}

export function HeatLegend({measure, filtered}: {measure: string; filtered?: boolean}) {
  const levels = [
    [high, '較多（≥ ' + threshold + '%）'],
    [low, '較少（不足 ' + threshold + '%）'],
    [empty, '0 伙'],
  ] as const;
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
    <strong>{filtered && '符合篩選的'}{measure}伙數／總伙數</strong>
    {levels.map(([style, label]) => (
      <span key={label} className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <span aria-hidden="true" className="h-3.5 w-3.5 rounded border"
          style={{backgroundColor:style.fill, borderColor:style.stroke}}/>
        {label}
      </span>
    ))}
  </div>;
}

import { t, english } from '../i18n';
import { ArrowDown, ArrowUp, Star, Download } from 'lucide-react';
import { address, keyOf, type Saved } from '../selection';
import type { MergedUnit } from '../types';

export function StarButton({unit, saved, toggle}: {unit: MergedUnit; saved: boolean; toggle: (u: MergedUnit) => void}) {
  const label = saved ? t("取消收藏") : t("加入收藏");
  return <button type="button" aria-label={label + address(unit)} title={label} aria-pressed={saved}
    className="pick-btn" onKeyDown={e => e.stopPropagation()}
    onClick={e => { e.stopPropagation(); toggle(unit); }}>
    <Star size={16} fill={saved ? 'currentColor' : 'none'} />
  </button>;
}

type Props = {
  units: MergedUnit[];
  saved: Saved[];
  update: (items: Saved[]) => void;
  open: (u: MergedUnit) => void;
  toggle: (u: MergedUnit) => void;
};

export function Shortlist({units, saved, update, open, toggle}: Props) {
  const lookup = new Map(units.map(u => [keyOf(u), u]));
  function move(i: number, j: number) {
    if (i === j || j < 0 || j >= saved.length || i < 0 || i >= saved.length) return;
    const next = saved.slice();
    next.splice(j, 0, ...next.splice(i, 1));
    update(next);
  }
  function exportCSV() {
    const rows = [[t("優先次序"),t("單位"),t("狀態"),t("實用面積（呎）"),t("售價（港元）"),t("呎價"),t("分類"),t("備註")],
      ...saved.map((s,i) => {
        const u = lookup.get(s.key);
        return [i+1, u ? address(u) : s.key, !u ? t("未確認") : u.status === 'selected' ? t("已選") : u.status === 'sold' ? t("已售") : t("未售"),
          u?.areaSqft, u?.price, u?.pricePerSqft, t(s.category), s.note];
      })];
    const csv = rows.map(row => row.map(v => '"' + String(v ?? '').replace(/^([\s]*[=+@-])/, "'$1").replace(/"/g,'""') + '"').join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\uFEFF', csv], {type:'text/csv;charset=utf-8'}));
    a.download = 'HOS2025-shortlist.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return <section className="pick-panel space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-bold">{t("揀樓優先次序 ·")} {saved.filter(s => s.category !== '排除' && lookup.get(s.key)?.status === 'available').length} {t("伙未售（不計排除）")}</h2>
      <button className="pick-btn" disabled={!saved.length} onClick={exportCSV}><Download size={14}/>{t("匯出 CSV")}</button>
    </div>
    <p className="text-xs text-[var(--text-muted)]">{t("撳星號收藏單位。拖動序號或按箭嘴調整次序。清單及備註只儲存於此瀏覽器，已售單位會保留。")}</p>
    {saved.map((s,i) => {
      const u = lookup.get(s.key);
      const patch = (change: Partial<Saved>) => update(saved.map(item => item === s ? {...s,...change} : item));
      return <article key={s.key} className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3 text-sm"
        onDragOver={e => e.preventDefault()} onDrop={e => {
          e.preventDefault();
          const key = e.dataTransfer.getData('application/x-hos-unit');
          move(saved.findIndex(item => item.key === key),i);
        }}>
        <strong draggable onDragStart={e => e.dataTransfer.setData('application/x-hos-unit',s.key)} className="cursor-grab text-[var(--accent)]">#{i+1}</strong>
        <button className="pick-btn" aria-label={t("上移第")+(i+1)+(english ? "" : "項")} disabled={!i} onClick={() => move(i,i-1)}><ArrowUp size={14}/></button>
        <button className="pick-btn" aria-label={t("下移第")+(i+1)+(english ? "" : "項")} disabled={i===saved.length-1} onClick={() => move(i,i+1)}><ArrowDown size={14}/></button>
        {u ? <>
          <button className="cursor-pointer text-left hover:underline" onClick={() => open(u)}>
            <strong>{address(u)}</strong>
            <span className="block text-xs">{u.areaSqft} {t("呎 · HK$")}{u.price.toLocaleString()} · {u.status === 'selected' ? t("已選") : u.status === 'sold' ? t("已售") : t("未售")}</span>
          </button>
          <StarButton unit={u} saved toggle={toggle}/>
        </> : <span>{s.key} {t("· 資料未確認")}</span>}
        <select className="pick-input" aria-label={t("分類")+s.key} value={s.category} onChange={e=>patch({category:e.target.value as Saved['category']})}>
          <option value="首選">{t("首選")}</option><option value="後備">{t("後備")}</option><option value="排除">{t("排除")}</option>
        </select>
        <input className="pick-input min-w-40 flex-1" aria-label={t("備註")+s.key} value={s.note} placeholder={t("私人備註")} onChange={e=>patch({note:e.target.value})}/>
      </article>;
    })}
  </section>;
}

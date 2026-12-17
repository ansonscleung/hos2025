import { t, blockName, flatName } from '../i18n';
import { StarButton } from './Shortlist';
import { keyOf } from '../selection';
import { useState } from 'react';
import { unitType } from '../unitType';
import type { MergedUnit, SortColumn, SortDirection } from '../types';

interface UnitTableProps {
  cross: boolean;
  allBlocks: boolean;
  saved: Set<string>;
  toggle: (unit: MergedUnit) => void;
  estateName: string;
  units: MergedUnit[];
  sortColumn: SortColumn;
  sortDirection: SortDirection;
  onSort: (col: SortColumn) => void;
  onSelectUnit: (unit: MergedUnit) => void;
  announcement: string;
}

const HEADERS: { key: SortColumn; label: string }[] = [
  { key: 'floor', label: t("單位") },
  { key: 'areaSqft', label: t("面積及戶型 / 座向") },
  { key: 'price', label: t("售價 / 呎價") },
  { key: 'status', label: t("狀態") },
];

const QUICK_SORT_BUTTONS: { key: SortColumn; label: string }[] = [
  { key: 'floor', label: t("樓層") },
  { key: 'price', label: t("售價") },
  { key: 'pricePerSqft', label: t("呎價") },
  { key: 'areaSqft', label: t("面積") },
  { key: 'saleDate', label: t("成交日期") },
];

function shortOrientation(raw: string): string {
  return raw.replace(/（依圖估算）|（暫定）/g, '').trim();
}

export function UnitTable({
  cross, allBlocks,
  saved, toggle,
  estateName,
  units,
  sortColumn,
  sortDirection,
  onSort,
  onSelectUnit,
  announcement,
}: UnitTableProps) {
  const [limit,setLimit] = useState(100);
  return (
    <section aria-label={t("單位價單及銷售狀態列表")} className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="unit-table-heading" className="text-sm font-bold">
          {t("符合條件單位（")}{units.length} {t("伙）")}
        </h2>

        <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t("快速排序")}>
          {QUICK_SORT_BUTTONS.map((btn) => {
            if (btn.key === 'saleDate' && !units.some(u => u.status === 'sold')) return null;
            const active = sortColumn === btn.key;
            const arrow = active ? (sortDirection === 'ascending' ? ' ▲' : ' ▼') : '';
            return (
              <button
                key={btn.key}
                type="button"
                onClick={() => onSort(btn.key)}
                aria-pressed={active}
                className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                  active
                    ? 'border-[var(--accent)] text-[var(--accent)]'
                    : 'border-[var(--border-subtle)] text-[var(--text-muted)] hover:border-[var(--accent)]'
                }`}
                style={active ? { backgroundColor: 'var(--accent-soft)' } : undefined}
              >
                {btn.label}
                {arrow}
              </button>
            );
          })}
        </div>
      </div>

      <div role="status" className="sr-only-live">
        {announcement}
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-labelledby="unit-table-caption"
        className="table-wrapper"
      >
        <table className="unit-table">
          <caption id="unit-table-caption" className="sr-only-live">
            {estateName} {t("單位價單與每日銷售狀態列表")}
          </caption>
          <thead>
            <tr>
              {HEADERS.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={sortColumn === col.key ? sortDirection : undefined}
                >
                  <button
                    type="button"
                    aria-description="Sortable"
                    onClick={() => onSort(col.key)}
                  >
                    <span>{col.label}</span>
                    <span className="sort-indicator" aria-hidden="true" />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {units.length === 0 ? (
              <tr className="empty-row">
                <td colSpan={4} className="py-8 text-center text-sm text-[var(--text-muted)]">
                  {t("沒有符合目前篩選條件的單位，可嘗試切換「全部單位」或放寬面積／售價上限。")}
                </td>
              </tr>
            ) : (
              (cross ? units.slice(0,limit) : units).map((u) => {
                const isAvail = u.status === 'available';
                return (
                  <tr
                    key={keyOf(u)}
                    tabIndex={0}
                    onClick={() => onSelectUnit(u)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectUnit(u);
                      }
                    }}
                    className="cursor-pointer"
                  >
                    <th scope="row" aria-label={`${u.estate} ${blockName(u.block)} ${u.floor}${t("樓")} ${flatName(u.unit)}`}>
                      <StarButton unit={u} toggle={toggle} saved={saved.has(keyOf(u))}/>
                      {(cross || allBlocks) && <span className="ml-1">{cross && u.estate} {blockName(u.block)} </span>}
                      {u.floor}{t("樓")} {flatName(u.unit)}
                    </th>
                    <td className="col-area">
                      <span className="unit-size inline-flex items-center gap-2 font-semibold">
                        {u.areaSqft} {t("呎")}
                        <span className="rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-xs font-medium">
                          {unitType(u.areaSqft).label}
                        </span>
                      </span>
                      <span className="unit-facing flex flex-wrap gap-x-4 text-xs text-[var(--text-muted)]">
                        {u.windowDir ? <>
                          <span>{t("主窗")} <strong className="font-medium text-[var(--text-main)]">{u.windowDir}</strong></span>
                          {u.positionDir && <span>{t("位置")} <strong className="font-medium text-[var(--text-main)]">{t("大廈")}{u.positionDir}{t("面")}</strong></span>}
                        </> : shortOrientation(u.orientation)}
                        {u.status === 'sold' && <span className="tabular-nums">
                          {u.transaction ? <time dateTime={u.transaction.date}>{u.transaction.date} {t("成交")}</time> :
                            u.registerUrl ? t("成交日期待官方公布") : t("成交紀錄暫未載入")}
                        </span>}
                      </span>
                    </td>
                    <td className="col-price">
                      <span className="font-semibold">HK${u.price.toLocaleString()}</span>
                      <span className="ml-1.5 text-xs text-[var(--text-muted)]">
                        ${u.pricePerSqft.toLocaleString()}{t("/呎")}
                      </span>
                    </td>
                    <td className="col-status">
                      <span
                        className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                          u.status === 'selected'
                            ? 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200'
                            : isAvail
                              ? 'bg-[var(--avail-bg)] text-[var(--avail-fg)]'
                              : 'bg-[var(--sold-bg)] text-[var(--sold-fg)]'
                        }`}
                      >
                        <span aria-hidden="true">{isAvail ? '✓' : u.status === 'selected' ? '◷' : '✕'}</span>
                        <span>{isAvail ? t("未售") : u.status === 'selected' ? t("已選") : t("已售")}</span>
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {cross && limit < units.length && <button className="pick-btn" onClick={()=>setLimit(n=>n+100)}>{t("再顯示 100 伙（已顯示")} {limit} {t("伙）")}</button>}
    </section>
  );
}

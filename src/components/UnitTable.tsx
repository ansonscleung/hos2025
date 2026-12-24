import { t, formatAddress, flatCount } from '../i18n';
import { calcPurchaseBreakdown, type BudgetSettings } from '../finance';
import { StarButton } from './Shortlist';
import { keyOf } from '../selection';
import { useState } from 'react';
import { unitType } from '../unitType';
import type { MergedUnit, SortColumn, SortDirection, WestSunGrade } from '../types';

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
  budget?: BudgetSettings;
}

const WEST_SUN_BADGE: Record<WestSunGrade, { key: 'westSunGrade0' | 'westSunGrade1' | 'westSunGrade2' | 'westSunGrade3'; cls: string }> = {
  0: { key: 'westSunGrade0', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200' },
  1: { key: 'westSunGrade1', cls: 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-200' },
  2: { key: 'westSunGrade2', cls: 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200' },
  3: { key: 'westSunGrade3', cls: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-200' },
};

const HEADERS: { key: SortColumn; label: string }[] = [
  { key: 'floor', label: t('flat') },
  { key: 'areaSqft', label: t('areaTypeOrientation') },
  { key: 'price', label: t('priceAndRate') },
  { key: 'status', label: t('status') },
];

const QUICK_SORT_BUTTONS: { key: SortColumn; label: string }[] = [
  { key: 'floor', label: t('floor') },
  { key: 'price', label: t('price') },
  { key: 'pricePerSqft', label: t('pricePerSqFt') },
  { key: 'areaSqft', label: t('area') },
  { key: 'westSun', label: t('westSunSortLabel') },
  { key: 'saleDate', label: t('transactionDate') },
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
  budget,
}: UnitTableProps) {
  const [limit,setLimit] = useState(100);
  const hasSunlight = units.some(u => u.sunlight !== undefined);
  return (
    <section aria-label={t('priceAndStatus')} className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="unit-table-heading" className="text-sm font-bold">
          {t('matchingFlats', { count: flatCount(units.length) })}
        </h2>

        <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t('quickSort')}>
          {QUICK_SORT_BUTTONS.map((btn) => {
            if (btn.key === 'saleDate' && !units.some(u => u.status === 'sold')) return null;
            if (btn.key === 'westSun' && !hasSunlight) return null;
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
            {estateName} {t('dailySalesStatus')}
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
                  {t('noMatches')}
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
                    <th scope="row" aria-label={formatAddress(u)}>
                      <StarButton unit={u} toggle={toggle} saved={saved.has(keyOf(u))}/>
                      <span className="ml-1">{formatAddress({
                        unit: u.unit, floor: u.floor,
                        block: cross || allBlocks ? u.block : undefined,
                        estate: cross ? u.estate : undefined,
                        blockStyle: u.blockStyle,
                        flatStyle: u.flatStyle,
                      })}</span>
                    </th>
                    <td className="col-area">
                      <span className="unit-size inline-flex items-center gap-2 font-semibold">
                        {u.areaSqft} {t('squareFeet')}
                        <span className="rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-xs font-medium">
                          {unitType(u.areaSqft).label}
                        </span>
                      </span>
                      <span className="unit-facing flex flex-wrap gap-x-4 text-xs text-[var(--text-muted)]">
                        {u.windowDir ? <>
                          <span>{t('windows')} <strong className="font-medium text-[var(--text-main)]">{u.windowDir}</strong></span>
                          {u.positionDir && <span>{t('position')} <strong className="font-medium text-[var(--text-main)]">{t('buildingPrefix')}{u.positionDir}{t('sideSuffix')}</strong></span>}
                        </> : shortOrientation(u.orientation)}
                        {u.sunlight && (
                          <span className={`inline-flex items-center rounded px-1.5 py-0 text-[10px] font-semibold ${WEST_SUN_BADGE[u.sunlight.grade].cls}`}>
                            {t(WEST_SUN_BADGE[u.sunlight.grade].key)}
                          </span>
                        )}
                        {u.status === 'sold' && <span className="tabular-nums">
                          {u.transaction ? <time dateTime={u.transaction.date}>{t('saleDateLabel', { date: u.transaction.date })}</time> :
                            u.registerUrl ? t('awaitingTransactionDate') : t('historyUnavailable')}
                        </span>}
                      </span>
                    </td>
                    <td className="col-price">
                      <span className="font-semibold">HK${u.price.toLocaleString()}</span>
                      {budget?.enabled && (() => {
                        const tier = calcPurchaseBreakdown(u.price, u.areaSqft, budget).tier;
                        const label = tier === 'comfortable' ? t('tierComfortable') : tier === 'tight' ? t('tierTight') : t('tierOver');
                        const cls = tier === 'comfortable'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200'
                          : tier === 'tight'
                            ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200'
                            : 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-200';
                        const icon = tier === 'comfortable' ? '✓' : tier === 'tight' ? '!' : '✕';
                        return <span className={`ml-1.5 inline-flex items-center gap-0.5 rounded px-1 py-0 text-[10px] font-bold ${cls}`}>{icon}{label}</span>;
                      })()}
                      <span className="ml-1.5 text-xs text-[var(--text-muted)]">
                        ${u.pricePerSqft.toLocaleString()}{t('perSqFt')}
                        {u.slug === 'hemma-sapphire' && u.priceListNo ? ` · №${u.priceListNo}` : ''}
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
                        <span>{isAvail ? t('unsold') : u.status === 'selected' ? t('selected') : t('sold')}</span>
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {cross && limit < units.length && <button className="pick-btn" onClick={()=>setLimit(n=>n+100)}>{
        t('showMoreFlats', { more: Math.min(100, units.length - limit), shown: limit, total: units.length })
      }</button>}
    </section>
  );
}

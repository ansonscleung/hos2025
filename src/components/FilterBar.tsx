import { ChevronLeft, ChevronRight, Layers, Map, Search, X } from 'lucide-react';
import type { KeyboardEvent } from 'react';
import type {
  AreaCategory,
  BlockId,
  FloorplanMode,
  FloorplanVariant,
  StatusData,
  StatusFilter,
} from '../types';

interface FilterBarProps {
  blocks: BlockId[];
  activeBlock: BlockId;
  onSelectBlock: (block: BlockId) => void;
  statusData: StatusData;
  floorplanMode: FloorplanMode;
  onChangeFloorplanMode: (mode: FloorplanMode) => void;
  selectedFloor: number;
  availableFloors: number[];
  floorVariants?: FloorplanVariant[];
  onChangeFloor: (floor: number) => void;
  statusFilter: StatusFilter;
  onChangeStatusFilter: (status: StatusFilter) => void;
  areaCategory: AreaCategory;
  onChangeAreaCategory: (cat: AreaCategory) => void;
  maxPriceWan: string;
  onChangeMaxPriceWan: (val: string) => void;
  selectedUnitStack: number | null;
  onClearUnitStack: () => void;
  searchQuery: string;
  onChangeSearchQuery: (val: string) => void;
}

export function FilterBar({
  blocks,
  activeBlock,
  onSelectBlock,
  statusData,
  floorplanMode,
  onChangeFloorplanMode,
  selectedFloor,
  availableFloors,
  floorVariants,
  onChangeFloor,
  statusFilter,
  onChangeStatusFilter,
  areaCategory,
  onChangeAreaCategory,
  maxPriceWan,
  onChangeMaxPriceWan,
  selectedUnitStack,
  onClearUnitStack,
  searchQuery,
  onChangeSearchQuery,
}: FilterBarProps) {
  const floorIdx = availableFloors.indexOf(selectedFloor);
  const canGoUp = floorIdx > 0;
  const canGoDown = floorIdx >= 0 && floorIdx < availableFloors.length - 1;

  function handleTabKeyDown(e: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key) || blocks.length === 0) return;
    e.preventDefault();
    let nextIdx = currentIndex;
    if (e.key === 'ArrowRight') nextIdx = (currentIndex + 1) % blocks.length;
    else if (e.key === 'ArrowLeft') nextIdx = (currentIndex - 1 + blocks.length) % blocks.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = blocks.length - 1;

    const next = blocks[nextIdx];
    onSelectBlock(next);
    document.getElementById(`block-tab-${next}`)?.focus();
  }

  return (
    <section
      aria-label="篩選與座數切換"
      className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4"
    >
      {/* Top row: Block Tabs + Floorplan Mode + Floor Picker */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-4">
          <div
            role="tablist"
            aria-label="選擇大廈座數"
            className="flex gap-1 overflow-x-auto border-b border-[var(--border-subtle)]"
          >
            {blocks.map((blk, idx) => {
              const isSelected = activeBlock === blk;
              const stats = statusData.blocks[blk];
              return (
                <button
                  key={blk}
                  id={`block-tab-${blk}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  tabIndex={isSelected ? 0 : -1}
                  onClick={() => onSelectBlock(blk)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  className="shrink-0 cursor-pointer px-3.5 py-2 text-sm font-bold transition-colors hover:text-[var(--accent)]"
                >
                  {blk}座（餘 {stats?.available ?? 0} 伙）
                </button>
              );
            })}
          </div>

          {/* Floorplan Mode Switch */}
          <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)] p-0.5">
            <button
              type="button"
              onClick={() => onChangeFloorplanMode('floor')}
              aria-pressed={floorplanMode === 'floor'}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                floorplanMode === 'floor'
                  ? 'bg-[var(--surface-card)] text-[var(--accent)] shadow-xs'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              <Map className="h-3.5 w-3.5" aria-hidden="true" />
              單層即時平面圖
            </button>
            <button
              type="button"
              onClick={() => onChangeFloorplanMode('heatmap')}
              aria-pressed={floorplanMode === 'heatmap'}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                floorplanMode === 'heatmap'
                  ? 'bg-[var(--surface-card)] text-[var(--accent)] shadow-xs'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              全座各室剩餘熱圖
            </button>
          </div>
        </div>

        {/* Floor Picker (shown in Single Floor mode) */}
        {floorplanMode === 'floor' && availableFloors.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-[var(--text-muted)]">檢視樓層：</span>
            <button
              type="button"
              disabled={!canGoDown}
              onClick={() => canGoDown && onChangeFloor(availableFloors[floorIdx + 1])}
              aria-label="低一層"
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[var(--border-subtle)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <select
              aria-label="選擇樓層"
              value={selectedFloor}
              onChange={(e) => onChangeFloor(Number(e.target.value))}
              className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-page)] px-2.5 text-sm font-semibold"
            >
              {availableFloors.map((fl) => {
                const variant = floorVariants?.find(
                  (v) => fl >= v.minFloor && fl <= v.maxFloor,
                );
                const suffix =
                  variant?.kind === 'podium'
                    ? '（平台層）'
                    : variant?.kind === 'roof'
                      ? '（天台縮入）'
                      : '';
                return (
                  <option key={fl} value={fl}>
                    {fl} 樓{suffix}
                  </option>
                );
              })}
            </select>
            <button
              type="button"
              disabled={!canGoUp}
              onClick={() => canGoUp && onChangeFloor(availableFloors[floorIdx - 1])}
              aria-label="高一層"
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[var(--border-subtle)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Bottom row: Table & Search Filters */}
      <div className="flex flex-wrap items-center gap-2.5 border-t border-[var(--border-subtle)] pt-3">
        <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)] p-0.5">
          {(
            [
              ['available', '只看未售'],
              ['all', '全部單位'],
              ['sold', '只看已售'],
            ] as [StatusFilter, string][]
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => onChangeStatusFilter(val)}
              aria-pressed={statusFilter === val}
              className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                statusFilter === val
                  ? 'bg-[var(--surface-card)] text-[var(--accent)] shadow-xs'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <select
          aria-label="按實用面積篩選"
          value={areaCategory}
          onChange={(e) => onChangeAreaCategory(e.target.value as AreaCategory)}
          className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-page)] px-2.5 text-xs font-medium"
        >
          <option value="all">全部面積</option>
          <option value="small">300 呎以下（開放式）</option>
          <option value="oneBed">300–410 呎（一房）</option>
          <option value="twoBed">411–480 呎（兩房）</option>
          <option value="large">480 呎以上（大單位）</option>
        </select>

        <div className="flex items-center gap-1.5">
          <label htmlFor="max-price-input" className="text-xs text-[var(--text-muted)]">
            售價上限
          </label>
          <input
            id="max-price-input"
            type="number"
            min={0}
            step={10}
            placeholder="例如 300"
            value={maxPriceWan}
            onChange={(e) => onChangeMaxPriceWan(e.target.value)}
            className="h-8 w-24 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-page)] px-2 text-xs"
          />
          <span className="text-xs text-[var(--text-muted)]">萬</span>
        </div>

        <div className="relative min-w-[160px] flex-1 sm:max-w-xs">
          <Search
            className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="搜尋樓層或室號"
            placeholder="搜尋樓層或室號（如 17室、25樓）"
            value={searchQuery}
            onChange={(e) => onChangeSearchQuery(e.target.value)}
            className="h-8 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-page)] pl-8 pr-2.5 text-xs"
          />
        </div>

        {selectedUnitStack !== null && (
          <button
            type="button"
            onClick={onClearUnitStack}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[var(--accent)] px-3 py-1 text-xs font-semibold text-[var(--accent-text)]"
          >
            已篩選：{selectedUnitStack}室
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}

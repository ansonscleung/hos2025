import type { Filters } from '../selection';
import { ChevronLeft, ChevronRight, ChevronDown, SlidersHorizontal, FileImage, Layers, Map, Search, X } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import type {
  AreaCategory,
  BlockId,
  FloorplanMode,
  FloorplanVariant,
  StatusData,
  StatusFilter,
} from '../types';

interface FilterBarProps {
  originalPlan: boolean;
  toggleOriginal: () => void;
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
  cross: boolean;
  filters: Filters;
  patch: (change: Partial<Filters>) => void;
  floorOnly: boolean;
  setFloorOnly: (value: boolean) => void;
  reset: () => void;
  selectedUnitStack: number | null;
  onClearUnitStack: () => void;

  onChangeSearchQuery: (val: string) => void;
}

export function FilterBar({
  blocks: estateBlocks, originalPlan, toggleOriginal,
  activeBlock,
  onSelectBlock,
  statusData,
  floorplanMode,
  onChangeFloorplanMode,
  selectedFloor,
  availableFloors,
  floorVariants,
  onChangeFloor,
  cross, filters, patch, reset, floorOnly, setFloorOnly,
  selectedUnitStack,
  onClearUnitStack,

  onChangeSearchQuery,
}: FilterBarProps) {
  const { status: statusFilter, category: areaCategory, query: searchQuery, maxPrice: maxPriceWan } = filters;
  const blocks = ['estate', ...estateBlocks];
  const [expanded, setExpanded] = useState(false);
  const extraCount = [filters.minPrice, filters.minArea, filters.maxArea, filters.minFloor,
    filters.maxFloor, filters.maxPsf, filters.exclude].filter(Boolean).length;
  const summary = [
    statusFilter === 'available' ? '只看未售' : statusFilter === 'selected' ? '只看已選' : statusFilter === 'sold' ? '只看已售' : '全部單位',
    {all:'', studio:'開放式', oneBed:'一房', twoBed:'兩房'}[areaCategory],
    maxPriceWan && '≤ ' + maxPriceWan + ' 萬', searchQuery, floorOnly && '本層',
    filters.salePeriod && {today:'今日成交', week:'近七日成交', custom:'自訂成交日期'}[filters.salePeriod],
    extraCount > 0 && '另有 ' + extraCount + ' 項',
  ].filter(Boolean).join(' · ');
  const overview = floorplanMode === 'estate';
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
      className="flex flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2"
    >
      {/* Top row: Block Tabs + Floorplan Mode + Floor Picker */}
      {!cross && <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="contents">
          <div
            role="tablist"
            aria-label="選擇大廈座數"
            className="flex w-full max-w-full sm:w-auto border-b border-[var(--border-subtle)]"
          >
            {blocks.map((blk, idx) => {
              const isSelected = (overview ? 'estate' : activeBlock) === blk;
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
                  className="flex-1 whitespace-nowrap cursor-pointer px-0.5 sm:px-4 py-2 text-xs sm:text-sm font-bold transition-colors hover:text-[var(--accent)]"
                >
                  {blk === 'estate' ? '屋苑總圖' : <>
                    {blk}座
                    <span className="block text-[11px] font-medium tabular-nums sm:ml-1.5 sm:inline">
                      餘 {stats?.available ?? 0}<span className="hidden sm:inline"> / {stats?.total}</span>
                    </span>
                  </>}
                </button>
              );
            })}
          </div>

          <div className="inline-flex max-w-full flex-wrap rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)] p-0.5 [&>button]:max-sm:px-2">
            <button type="button" className="plan-mode"
              aria-pressed={floorplanMode !== 'floor' && !originalPlan}
              onClick={() => {
                if (originalPlan) toggleOriginal();
                if (!overview) onChangeFloorplanMode('heatmap');
              }}>
              <Layers size={14}/>{statusFilter === 'selected' ? '已選' : statusFilter === 'sold' ? '已售' : '剩餘'}熱圖
            </button>
            <button type="button" className="plan-mode"
              aria-pressed={originalPlan && floorplanMode !== 'floor'}
              onClick={()=>{
                if (!originalPlan) toggleOriginal();
                if (!overview) onChangeFloorplanMode('heatmap');
              }}><FileImage size={14}/>樓書原圖</button>
            {!overview && <button type="button" className="plan-mode"
              aria-pressed={floorplanMode === 'floor'} onClick={()=>onChangeFloorplanMode('floor')}>
              <Map size={14}/>單層圖
            </button>}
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
        <div className="ml-auto flex max-w-full flex-wrap items-center gap-2">
          {!expanded && selectedUnitStack !== null && <button className="pick-btn" onClick={onClearUnitStack}>
            {activeBlock}座 {selectedUnitStack}室 <X size={13}/>
          </button>}
          <button type="button" className="pick-btn max-w-full" aria-expanded={expanded} aria-controls="unit-filters"
            onClick={()=>setExpanded(v=>!v)}>
            <SlidersHorizontal size={14}/>{expanded ? '收起篩選' : '篩選'}
            {!expanded && <span className="max-w-52 truncate text-[var(--text-muted)]">{summary}</span>}
            <ChevronDown size={14} className={expanded ? 'rotate-180' : ''}/>
          </button>
        </div>
      </div>}

      <div id="unit-filters" hidden={!cross && !expanded} className="space-y-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="inline-flex flex-wrap rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)] p-0.5">
          {(
            [
              ['available', '只看未售'],
              ['selected', '只看已選'],
              ['sold', '只看已售'],
              ['all', '全部單位'],
            ] as [StatusFilter, string][]
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => patch(val === 'sold' ? {status: val} :
                {status: val, salePeriod:'', saleFrom:'', saleTo:''})}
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
          aria-label="按戶型篩選"
          value={areaCategory}
          onChange={(e) => patch({ category: e.target.value as AreaCategory })}
          className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-page)] px-2.5 text-xs font-medium"
        >
          <option value="all">全部戶型</option>
          <option value="studio">開放式</option>
          <option value="oneBed">一房</option>
          <option value="twoBed">兩房</option>
        </select>

        <div className="flex items-center gap-1.5">
          <label htmlFor="max-price-input" className="text-xs text-[var(--text-muted)]">
            售價上限
          </label>
          <input
            id="max-price-input"
            type="number"
            min={0}
            step={0.01}
            placeholder="例如 300"
            value={maxPriceWan}
            onChange={(e) => patch({ maxPrice: e.target.value })}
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
            placeholder="A2506、25/F 06、17室"
            value={searchQuery}
            onChange={(e) => onChangeSearchQuery(e.target.value)}
            className="h-8 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-page)] pl-8 pr-2.5 text-xs"
          />
        </div>

        {!cross && floorplanMode === 'floor' && <label className="flex items-center gap-1 text-xs">
          <input type="checkbox" checked={floorOnly} onChange={e=>setFloorOnly(e.target.checked)}/>只看本層
        </label>}
        <button className="pick-btn" onClick={reset}>重設篩選</button>
        {selectedUnitStack !== null && (
          <button
            type="button"
            onClick={onClearUnitStack}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[var(--accent)] px-3 py-1 text-xs font-semibold text-[var(--accent-text)]"
          >
            已篩選：{activeBlock}座 {selectedUnitStack}室
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        {([['minPrice','最低售價（萬）'],['minArea','最小面積（呎）'],['maxArea','最大面積（呎）'],
          ['minFloor','最低樓層'],['maxFloor','最高樓層'],['maxPsf','最高呎價（元）']] as const).map(([key,label]) =>
          <label key={key} className="flex items-center gap-1">{label}
            <input className="pick-input w-20" type="number" min="0" step={key==='minPrice' ? .01 : 1}
              placeholder="不限" value={filters[key]} onChange={e=>patch({[key]: e.target.value})}/>
          </label>)}
        <label className="flex items-center gap-1">成交日期
          <select className="pick-input" value={filters.salePeriod ?? ''}
            onChange={e=>{
              const salePeriod = e.target.value as Filters['salePeriod'];
              patch({salePeriod, status:salePeriod ? 'sold' : statusFilter, saleFrom:'', saleTo:''});
            }}>
            <option value="">不限</option>
            <option value="today">今日</option>
            <option value="week">近七日</option>
            <option value="custom">自訂日期</option>
          </select>
        </label>
        {filters.salePeriod === 'custom' && <>
          <label>由 <input type="date" className="pick-input" aria-label="成交起始日期"
            value={filters.saleFrom} onChange={e=>patch({saleFrom:e.target.value})}/></label>
          <label>至 <input type="date" className="pick-input" aria-label="成交結束日期"
            value={filters.saleTo} onChange={e=>patch({saleTo:e.target.value})}/></label>
          {filters.saleTo && filters.saleFrom > filters.saleTo && <span role="alert">結束日期不可早於起始日期</span>}
        </>}
        <label className="flex items-center gap-1">排除
          <input className="pick-input w-40" placeholder="例：A座、B3室、8室" value={filters.exclude}
            onChange={e=>patch({exclude:e.target.value})}/>
        </label>
      </div>
      </div>
    </section>
  );
}

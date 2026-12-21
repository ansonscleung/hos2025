import { t, heatMapLabel, statusCount, blockName, formatAddress, compactPrice } from '../i18n';
import type { BudgetSettings } from '../finance';
import type { Filters } from '../selection';
import { Calculator, ChevronLeft, ChevronRight, ChevronDown, SlidersHorizontal, FileImage, Layers, Map, Search, X } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import type {
  AreaCategory,
  BlockId,
  BlockStyle,
  FlatStyle,
  FloorplanMode,
  FloorplanVariant,
  PriceListRef,
  StatusData,
  StatusFilter,
} from '../types';

interface FilterBarProps {
  originalPlan: boolean;
  toggleOriginal: () => void;
  blocks: BlockId[];
  blockStyle?: BlockStyle;
  flatStyle?: FlatStyle;
  priceLists?: PriceListRef[];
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
  budget?: BudgetSettings;
  maxAffordablePrice?: number;
  onApplyBudgetCap?: () => void;
  onOpenBudget?: () => void;
}

export function FilterBar({
  blocks: estateBlocks, blockStyle = 'block', flatStyle = 'number', priceLists, originalPlan, toggleOriginal,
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
  budget,
  maxAffordablePrice,
  onApplyBudgetCap,
  onOpenBudget,
}: FilterBarProps) {
  const { status: statusFilter, category: areaCategory, query: searchQuery, maxPrice: maxPriceWan } = filters;
  const blocks = ['estate', ...estateBlocks];
  const [expanded, setExpanded] = useState(false);
  const extraCount = [filters.minPrice, filters.minArea, filters.maxArea, filters.minFloor,
    filters.maxFloor, filters.maxPsf, filters.exclude, filters.priceList, filters.westSun].filter(Boolean).length;
  const maxWanCap = maxAffordablePrice ? Math.floor(maxAffordablePrice / 10000) : 0;
  const budgetCapApplied = Boolean(maxWanCap > 0 && maxPriceWan === String(maxWanCap));
  const summary = [
    statusFilter === 'available' ? t('availableOnly') : statusFilter === 'selected' ? t('selectedOnly') : statusFilter === 'sold' ? t('soldOnly') : t('allFlats'),
    {all:'', studio:t('studio'), oneBed:t('oneBedroom'), twoBed:t('twoBedrooms'), threeBed:t('threeBedrooms')}[areaCategory],
    maxPriceWan && '≤ ' + maxPriceWan + t('tenThousandDollars'), searchQuery, floorOnly && t('thisFloor'),
    filters.westSun === 'none' && t('westSunNoneOnly'),
    filters.westSun === 'mildOrLess' && t('westSunMildOrLess'),
    filters.salePeriod && {today:t('soldToday'), week:t('soldLastWeek'), custom:t('customTransactionDates')}[filters.salePeriod],
    extraCount > 0 && t('extraCountPrefix') + extraCount + t('extraCountSuffix'),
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
      aria-label={t('filtersAndBlocks')}
      className="flex flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2"
    >
      {/* Top row: Block Tabs + Floorplan Mode + Floor Picker */}
      {!cross && <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="contents">
          <div
            role="tablist"
            aria-label={t('chooseBlock')}
            className="flex w-full max-w-full overflow-x-auto sm:w-auto border-b border-[var(--border-subtle)]"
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
                  {blk === 'estate' ? t('layoutPlan') : <>
                    {blockName(blk, blockStyle)}
                    <span className="block text-[11px] font-medium tabular-nums sm:ml-1.5 sm:inline">
                      <span className="sm:hidden">{statusCount(t('remaining'), stats?.available ?? 0)}</span>
                      <span className="hidden sm:inline">{statusCount(t('remaining'), stats?.available ?? 0, stats?.total)}</span>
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
              <Layers size={14}/>{heatMapLabel(t(statusFilter === 'all' ? 'available' : statusFilter))}
            </button>
            <button type="button" className="plan-mode"
              aria-pressed={originalPlan && floorplanMode !== 'floor'}
              onClick={()=>{
                if (!originalPlan) toggleOriginal();
                if (!overview) onChangeFloorplanMode('heatmap');
              }}><FileImage size={14}/>{t('brochurePlan')}</button>
            {!overview && <button type="button" className="plan-mode"
              aria-pressed={floorplanMode === 'floor'} onClick={()=>onChangeFloorplanMode('floor')}>
              <Map size={14}/>{t('floorPlan')}
            </button>}
          </div>
        </div>

        {/* Floor Picker (shown in Single Floor mode) */}
        {floorplanMode === 'floor' && availableFloors.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-[var(--text-muted)]">{t('viewFloor')}</span>
            <button
              type="button"
              disabled={!canGoDown}
              onClick={() => canGoDown && onChangeFloor(availableFloors[floorIdx + 1])}
              aria-label={t('floorBelow')}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[var(--border-subtle)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <select
              aria-label={t('chooseFloor')}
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
                    ? t('podiumFloor')
                    : variant?.kind === 'roof'
                      ? t('setbackFloor')
                      : '';
                return (
                  <option key={fl} value={fl}>
                    {fl}{t('floorSuffix')}{suffix}
                  </option>
                );
              })}
            </select>
            <button
              type="button"
              disabled={!canGoUp}
              onClick={() => canGoUp && onChangeFloor(availableFloors[floorIdx - 1])}
              aria-label={t('floorAbove')}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[var(--border-subtle)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
        <div className="ml-auto flex max-w-full flex-wrap items-center gap-2">
          {!expanded && selectedUnitStack !== null && <button className="pick-btn" onClick={onClearUnitStack}>
            {formatAddress({ block: activeBlock, unit: selectedUnitStack, blockStyle, flatStyle })} <X size={13}/>
          </button>}
          <button type="button" className="pick-btn max-w-full" aria-expanded={expanded} aria-controls="unit-filters"
            onClick={()=>setExpanded(v=>!v)}>
            <SlidersHorizontal size={14}/>{expanded ? t('hideFilters') : t('filters')}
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
              ['available', t('availableOnly')],
              ['selected', t('selectedOnly')],
              ['sold', t('soldOnly')],
              ['all', t('allFlats')],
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
          aria-label={t('filterByFlatType')}
          value={areaCategory}
          onChange={(e) => patch({ category: e.target.value as AreaCategory })}
          className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-page)] px-2.5 text-xs font-medium"
        >
          <option value="all">{t('allFlatTypes')}</option>
          <option value="studio">{t('studio')}</option>
          <option value="oneBed">{t('oneBedroom')}</option>
          <option value="twoBed">{t('twoBedrooms')}</option>
          <option value="threeBed">{t('threeBedrooms')}</option>
        </select>

        <div className="flex items-center gap-1.5">
          <label htmlFor="max-price-input" className="text-xs text-[var(--text-muted)]">
            {t('maxPrice')}
          </label>
          <input
            id="max-price-input"
            type="number"
            min={0}
            step={0.01}
            placeholder={t('priceExample')}
            value={maxPriceWan}
            onChange={(e) => patch({ maxPrice: e.target.value })}
            className="h-8 w-24 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-page)] px-2 text-xs"
          />
          <span className="text-xs text-[var(--text-muted)]">{t('tenThousandDollars')}</span>
        </div>

        {maxWanCap > 0 && onApplyBudgetCap && (
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              aria-pressed={budgetCapApplied}
              onClick={onApplyBudgetCap}
              className="pick-btn text-xs"
            >
              <Calculator size={13} aria-hidden="true" />
              <span>
                {budgetCapApplied ? t('budgetCapActive') : t('applyBudgetCapShort')} (≤{compactPrice(maxAffordablePrice!)})
              </span>
            </button>
            {onOpenBudget && budget?.enabled !== undefined && (
              <button
                type="button"
                onClick={onOpenBudget}
                className="cursor-pointer px-1 text-[11px] font-medium text-[var(--accent)] hover:underline"
              >
                {t('editBudget')}
              </button>
            )}
          </div>
        )}

        <div className="relative min-w-[160px] flex-1 sm:max-w-xs">
          <Search
            className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label={t('searchFloorOrFlat')}
            placeholder={flatStyle === 'letter' ? t('hkhsFlatSearchExample') : t('flatSearchExample')}
            value={searchQuery}
            onChange={(e) => onChangeSearchQuery(e.target.value)}
            className="h-8 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-page)] pl-8 pr-2.5 text-xs"
          />
        </div>

        {!cross && floorplanMode === 'floor' && <label className="flex items-center gap-1 text-xs">
          <input type="checkbox" checked={floorOnly} onChange={e=>setFloorOnly(e.target.checked)}/>{t('thisFloorOnly')}
        </label>}
        <button className="pick-btn" onClick={reset}>{t('resetFilters')}</button>
        {selectedUnitStack !== null && (
          <button
            type="button"
            onClick={onClearUnitStack}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[var(--accent)] px-3 py-1 text-xs font-semibold text-[var(--accent-text)]"
          >
            {t('activeFilter')}{formatAddress({ block: activeBlock, unit: selectedUnitStack, blockStyle, flatStyle })}
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        {([['minPrice',t('minPrice')],['minArea',t('minArea')],['maxArea',t('maxArea')],
          ['minFloor',t('minFloor')],['maxFloor',t('maxFloor')],['maxPsf',t('maxPricePerSqFt')]] as const).map(([key,label]) =>
          <label key={key} className="flex items-center gap-1">{label}
            <input className="pick-input w-20" type="number" min="0" step={key==='minPrice' ? .01 : 1}
              placeholder={t('any')} value={filters[key]} onChange={e=>patch({[key]: e.target.value})}/>
          </label>)}
        <label className="flex items-center gap-1">{t('transactionDate')}
          <select className="pick-input" value={filters.salePeriod ?? ''}
            onChange={e=>{
              const salePeriod = e.target.value as Filters['salePeriod'];
              patch({salePeriod, status:salePeriod ? 'sold' : statusFilter, saleFrom:'', saleTo:''});
            }}>
            <option value="">{t('any')}</option>
            <option value="today">{t('today')}</option>
            <option value="week">{t('lastSevenDays')}</option>
            <option value="custom">{t('customDates')}</option>
          </select>
        </label>
        {filters.salePeriod === 'custom' && <>
          <label>{t('from')} <input type="date" className="pick-input" aria-label={t('transactionStart')}
            value={filters.saleFrom} onChange={e=>patch({saleFrom:e.target.value})}/></label>
          <label>{t('to')} <input type="date" className="pick-input" aria-label={t('transactionEnd')}
            value={filters.saleTo} onChange={e=>patch({saleTo:e.target.value})}/></label>
          {filters.saleTo && filters.saleFrom > filters.saleTo && <span role="alert">{t('invalidDateRange')}</span>}
        </>}
        {priceLists && priceLists.length > 1 && (
          <label className="flex items-center gap-1">{t('filterByPriceList')}
            <select className="pick-input" value={filters.priceList} onChange={e=>patch({priceList: e.target.value})}>
              <option value="">{t('allPriceLists')}</option>
              {priceLists.map(pl => (
                <option key={pl.no} value={String(pl.no)}>№{pl.no} ({pl.date})</option>
              ))}
            </select>
          </label>
        )}
        <label className="flex items-center gap-1">{t('westSunFilterLabel')}
          <select
            className="pick-input"
            value={filters.westSun ?? ''}
            onChange={(e) => patch({ westSun: e.target.value as Filters['westSun'] })}
          >
            <option value="">{t('westSunAll')}</option>
            <option value="none">{t('westSunNoneOnly')}</option>
            <option value="mildOrLess">{t('westSunMildOrLess')}</option>
          </select>
        </label>
        <label className="flex items-center gap-1">{t('exclude')}
          <input className="pick-input w-40" placeholder={flatStyle === 'letter' ? t('hkhsExclusionExample') : t('exclusionExample')} value={filters.exclude}
            onChange={e=>patch({exclude:e.target.value})}/>
        </label>
      </div>
      </div>
    </section>
  );
}

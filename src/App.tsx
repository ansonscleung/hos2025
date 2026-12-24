import { t, english, flatCode, flatCount, updateTime } from './i18n';
import { SCHEMES } from './schemes';
import { lazy, Suspense } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { FilterBar } from './components/FilterBar';
import { HeaderStats } from './components/HeaderStats';
import { InteractiveFloorplan } from './components/InteractiveFloorplan';
import { ProjectDirectory } from './components/ProjectDirectory';
import { TopBar } from './components/TopBar';
import { UnitDetailDialog } from './components/UnitDetailDialog';
import { UnitTable } from './components/UnitTable';
import { useCatalogue, useEstateData } from './hooks/useEstateData';
import type {
  BlockId,
  EstateSlug,
  FloorplanMode,
  MergedUnit,
  SchemeId,
  SortColumn,
  SortDirection,
  StatusData,
} from './types';

const VALID_SLUGS = new Set<EstateSlug>([
  'kai-yeung',
  'wui-hei',
  'ying-fai',
  'long-fung',
  'yu-fung',
  'hemma-sky',
  'hemma-sapphire',
]);
const VALID_SCHEMES = new Set<SchemeId>(SCHEMES.map((s) => s.id));

const EMPTY_STATUS: StatusData = {
  slug: '',
  estate: '',
  scheme: '',
  lastUpdatedText: '',
  lastUpdatedIso: '',
  fetchedAtIso: '',
  totalUnits: 0,
  totalAvailable: 0,
  totalSold: 0,
  quotas: {},
  blocks: {},
  units: {},
};

interface DeepLinkTarget {
  estate: EstateSlug;
  block: string;
  floor: number;
  unit: number;
}

function parseUnitParam(raw: string | null): number | null {
  if (!raw) return null;
  const trimmed = raw.trim().toUpperCase();
  if (/^[A-Z]$/.test(trimmed)) return trimmed.charCodeAt(0) - 64;
  const num = Number(trimmed);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function getInitialUrlParams(): {
  view: View;
  estate: EstateSlug | null;
  searchScheme: SchemeId | 'all';
  block: string;
  floor: number;
  deepLink: DeepLinkTarget | null;
} {
  const sp = new URLSearchParams(window.location.search);
  const estateRaw = sp.get('estate') as EstateSlug | null;
  const schemeRaw = sp.get('scheme') as SchemeId | null;
  const viewRaw = sp.get('view');
  const hasEstate = Boolean(estateRaw && VALID_SLUGS.has(estateRaw));
  const hasScheme = Boolean(schemeRaw && VALID_SCHEMES.has(schemeRaw));
  const hasWindow = sp.has('window');

  let view: View = 'home';
  let estate: EstateSlug | null = null;
  let searchScheme: SchemeId | 'all' = 'all';

  if (viewRaw === 'search' || viewRaw === 'saved' || viewRaw === 'budget') {
    view = viewRaw;
    if (viewRaw === 'search' && hasScheme && schemeRaw) searchScheme = schemeRaw;
  } else if (hasEstate || hasScheme || hasWindow) {
    view = 'plan';
    estate = hasEstate
      ? estateRaw!
      : schemeRaw === 'hkhs2026'
        ? 'hemma-sky'
        : 'ying-fai';
  }

  const blockRaw = (sp.get('block') || '').trim().toUpperCase();
  const isValidBlock = /^(?:[A-D]|[1-5][AB])$/.test(blockRaw);
  const block = isValidBlock ? blockRaw : estate?.startsWith('hemma-') ? '1A' : 'A';

  const floorNum = Number(sp.get('floor'));
  const hasValidFloor = Number.isInteger(floorNum) && floorNum > 0;
  const floor = hasValidFloor ? floorNum : 20;

  const unitNum = parseUnitParam(sp.get('unit'));
  const deepLink: DeepLinkTarget | null =
    estate && isValidBlock && hasValidFloor && unitNum !== null
      ? { estate, block: blockRaw, floor: floorNum, unit: unitNum }
      : null;

  return { view, estate, searchScheme, block, floor, deepLink };
}

const zhCollator = new Intl.Collator('zh-HK', { numeric: true, sensitivity: 'base' });

import { DEFAULT_BUDGET, solveMaxAffordablePrice, type BudgetSettings } from './finance';
import { defaults, hkDate, keyOf, makeFilter, queryBlock, useLocal, type Filters, type Saved, type View } from './selection';
import { Shortlist } from './components/Shortlist';
import { EstatePlan } from './components/EstatePlan';

const LocationMap = lazy(() => import('./components/LocationMap'));
const WindowView = lazy(() => import('./components/WindowView'));
const BudgetPlanner = lazy(() => import('./components/BudgetPlanner'));
const FloorplanStudio = lazy(() => import('./components/FloorplanStudio'));

export function App() {
  const initialParams = useMemo(() => getInitialUrlParams(), []);
  const [activeEstateSlug, setActiveEstateSlug] = useState<EstateSlug | null>(initialParams.estate);
  const [view, setView] = useState<View>(initialParams.view);
  const [searchScheme, setSearchScheme] = useState<SchemeId | 'all'>(initialParams.searchScheme);

  const {
    checkedAt, refreshFailed, indexLoading,
    estateLoading,
    error,
    estatesIndex,
    schemes,
    activeScheme,
    activeEstateMeta,
    unitsData,
    statusData,
    floorplanCoords,
    mergedUnits,
    unitsByKey,
    stackSummaryByBlock,
  } = useEstateData(activeEstateSlug);

  const [activeBlock, setActiveBlock] = useState<BlockId>(initialParams.block);
  const [floorplanMode, setFloorplanMode] = useState<FloorplanMode>('estate');
  const [originalPlan, setOriginalPlan] = useState(false);
  const overview = floorplanMode === 'estate';

  const [northUp, setNorthUp] = useState(false);
  const [floorplanExpanded, setFloorplanExpanded] = useState(false);
  const [selectedFloorState, setSelectedFloorState] = useState<number>(initialParams.floor);
  const [pendingDeepLink, setPendingDeepLink] = useState<DeepLinkTarget | null>(
    initialParams.deepLink,
  );

  const catalogue = useCatalogue(estatesIndex, view === 'search' || view === 'saved' || view === 'budget', checkedAt);
  const [filters, setFilters, filtersFailed] = useLocal('hos2025.filters.v1', defaults);
  const [budget, setBudget] = useLocal<BudgetSettings>('hos2025.budget.v1', DEFAULT_BUDGET);
  const affordability = useMemo(() => solveMaxAffordablePrice(budget), [budget]);
  const [saved, setSaved, savedFailed] = useLocal<Saved[]>('hos2025.saved.v1', []);
  const [removed, setRemoved] = useState<{ item: Saved; index: number } | null>(null);
  const savedKeys = useMemo(() => new Set(saved.map(s => s.key)), [saved]);
  const initialWindow = useMemo(() => {
    const n = parseUnitParam(new URLSearchParams(window.location.search).get('window'));
    return !initialParams.deepLink && n !== null ? n : null;
  }, [initialParams]);
  const [selectedUnitStack, setSelectedUnitStack] = useState<number | null>(initialWindow);
  const [focusMap, setFocusMap] = useState(false);
  const [windowView, setWindowView] = useState(initialWindow !== null);
  const [floorOnly, setFloorOnly] = useState(false);
  const [studioTarget, setStudioTarget] = useState<{ block: BlockId; floor: number; unit: number | null } | null>(null);
  const patch = (change: Partial<Filters>) => setFilters(prev => ({ ...prev, ...change }));
  function toggleSaved(u: MergedUnit) {
    const key = keyOf(u);
    const index = saved.findIndex(s => s.key === key);
    if (index < 0) {
      setSaved([...saved, { key, category: '首選', note: '' }]);
      setRemoved(null);
    } else {
      setRemoved({ item: saved[index], index });
      setSaved(saved.filter(s => s.key !== key));
    }
  }
  function syncUrl(
    nextView: View,
    slug: EstateSlug | null,
    unit: MergedUnit | null,
    nextSearchScheme: SchemeId | 'all' = searchScheme,
  ) {
    const url = new URL(window.location.href);
    url.searchParams.delete('window');
    url.searchParams.delete('landmark');
    url.searchParams.delete('block');
    url.searchParams.delete('floor');
    url.searchParams.delete('unit');
    if (nextView === 'home') {
      url.searchParams.delete('view');
      url.searchParams.delete('estate');
      url.searchParams.delete('scheme');
    } else if (nextView === 'plan' && slug) {
      url.searchParams.delete('view');
      url.searchParams.delete('scheme');
      url.searchParams.set('estate', slug);
      if (unit) {
        url.searchParams.set('block', unit.block);
        url.searchParams.set('floor', String(unit.floor));
        url.searchParams.set('unit', unit.unitLabel ?? String(unit.unit));
      }
    } else {
      url.searchParams.delete('estate');
      url.searchParams.set('view', nextView);
      if (nextView === 'search' && nextSearchScheme !== 'all') {
        url.searchParams.set('scheme', nextSearchScheme);
      } else {
        url.searchParams.delete('scheme');
      }
    }
    window.history.replaceState({}, '', url);
  }

  function changeView(next: View, explicitScheme?: SchemeId | 'all') {
    setView(next);
    const requestedBlock = queryBlock(filters.query);
    if (next === 'plan' && requestedBlock) setActiveBlock(requestedBlock);
    setSelectedUnitStack(null);
    setFloorOnly(false);
    if (next === 'search') {
      const targetScheme = explicitScheme ?? (view === 'plan' && activeEstateSlug ? activeScheme : 'all');
      setSearchScheme(targetScheme);
      patch({ estates: [] });
      syncUrl('search', activeEstateSlug, null, targetScheme);
    } else if (next === 'home') {
      syncUrl('home', null, null);
    } else if (next === 'plan') {
      syncUrl('plan', activeEstateSlug, null);
    } else {
      syncUrl('saved', activeEstateSlug, null);
    }
  }
  const [sortColumn, setSortColumn] = useState<SortColumn>('floor');
  const [sortDirection, setSortDirection] = useState<SortDirection>('descending');
  const [sortAnnouncement, setSortAnnouncement] = useState('');
  const [activeDialogUnit, setActiveDialogUnit] = useState<MergedUnit | null>(null);

  const estateBlocks = useMemo(() => {
    return activeEstateMeta?.blocks ?? Object.keys(unitsData?.blocks ?? { A: true });
  }, [activeEstateMeta, unitsData]);

  const safeActiveBlock = useMemo(() => {
    return estateBlocks.includes(activeBlock) ? activeBlock : (estateBlocks[0] ?? 'A');
  }, [estateBlocks, activeBlock]);

  const availableFloors = useMemo(() => {
    return unitsData?.blocks?.[safeActiveBlock]?.floors ?? [];
  }, [unitsData, safeActiveBlock]);

  const selectedFloor = useMemo(() => {
    if (availableFloors.includes(selectedFloorState)) return selectedFloorState;
    return availableFloors[0] ?? 10;
  }, [selectedFloorState, availableFloors]);

  useEffect(() => {
    if (view === 'plan' && activeEstateSlug && activeEstateMeta) {
      document.documentElement.dataset.estate = activeEstateSlug;
      if (activeEstateMeta.schemeId === 'hkhs2026') {
        document.title = english
          ? `HKHS 2026 · ${activeEstateMeta.name} | Price lists and floor plans`
          : `房協2026 ${activeEstateMeta.name}｜價單與互動平面圖`;
      } else {
        document.title = english
          ? `HOS 2025 · ${activeEstateMeta.name} | Available flats and floor plans`
          : `居屋2025 ${activeEstateMeta.name}｜每日剩餘單位與互動平面圖`;
      }
    } else {
      document.documentElement.dataset.estate = 'home';
      document.title = english
        ? 'HK New Homes · Interactive Floor Plans & Price Lists'
        : '香港新盤平面圖｜互動圖則、價單與 3D 模擬窗景';
    }
  }, [view, activeEstateSlug, activeEstateMeta]);

  useEffect(() => {
    if (
      !pendingDeepLink ||
      estateLoading ||
      pendingDeepLink.estate !== activeEstateSlug ||
      unitsByKey.size === 0
    ) {
      return;
    }
    const unitKey = flatCode(pendingDeepLink.unit, activeEstateMeta?.flatStyle);
    const found = unitsByKey.get(
      `${pendingDeepLink.block}-${pendingDeepLink.floor}-${unitKey}`,
    );
    if (found) {
      setActiveBlock(found.block);
      setSelectedFloorState(found.floor);
      setFloorplanMode('floor');
      setActiveDialogUnit(found);
    }
    setPendingDeepLink(null);
  }, [pendingDeepLink, estateLoading, activeEstateSlug, activeEstateMeta, unitsByKey]);

  function handleOpenUnit(u: MergedUnit) {
    if (view === 'plan') {
      setActiveBlock(u.block);
      if (windowView) setSelectedUnitStack(u.unit);
      setSelectedFloorState(u.floor);
      syncUrl('plan', u.slug, u);
    }
    setActiveDialogUnit(u);
  }

  function handleCloseUnit() {
    setActiveDialogUnit(null);
    syncUrl(view, activeEstateSlug, null);
  }

  function handleSelectEstate(slug: EstateSlug) {
    setPendingDeepLink(null);
    setView('plan');
    setActiveEstateSlug(slug);
    setFloorplanMode('estate');
    setOriginalPlan(false);
    const meta = estatesIndex?.estates.find(e => e.slug === slug);
    const requestedBlock = queryBlock(filters.query);
    setActiveBlock(requestedBlock && meta?.blocks.includes(requestedBlock) ? requestedBlock : (meta?.blocks[0] ?? 'A'));
    patch({
      priceList: '',
      ...(meta?.totalAvailable === 0 && filters.status === 'available' ? { status: 'all' as const } : {}),
    });
    setSelectedUnitStack(null);
    setActiveDialogUnit(null);
    setFloorOnly(false);
    syncUrl('plan', slug, null);
  }

  const source = view === 'plan' ? mergedUnits : catalogue.units ?? [];
  const today = hkDate();
  const matches = useMemo(() => makeFilter(filters, today), [filters, today]);
  const restrictFloor = floorOnly && view === 'plan' && floorplanMode === 'floor';
  const planMatches = useMemo(() => new Set(mergedUnits.filter(u => matches(u) &&
    (filters.status === 'all' || u.status === filters.status) &&
    (!restrictFloor || u.floor === selectedFloor)).map(u => u.id)),
    [mergedUnits, matches, filters.status, restrictFloor, selectedFloor]);
  const heatStatus = filters.status === 'all' ? 'available' : filters.status;
  const measure = {available:t('available'), selected:t('selected'), sold:t('sold')}[heatStatus];
  const heatFiltered = heatStatus !== 'available' || Object.keys(defaults).some(k =>
    k !== 'status' && k !== 'estates' && Boolean(filters[k as keyof Filters]));
  const displayStacks = useMemo(() => {
    if (!heatFiltered) return stackSummaryByBlock;
    const result: typeof stackSummaryByBlock = {};
    for (const [id, stacks] of Object.entries(stackSummaryByBlock)) {
      result[id] = new Map(Array.from(stacks, ([n, stack]) => [n, {...stack, available: 0}]));
    }
    for (const u of mergedUnits) {
      if (u.status !== heatStatus || !planMatches.has(u.id)) continue;
      const stack = result[u.block].get(u.unit)!;
      if (!stack.available || stack.minPrice > u.price) stack.minPrice = u.price;
      stack.available++;
    }
    return result;
  }, [heatFiltered, stackSummaryByBlock, mergedUnits, planMatches, heatStatus]);

  const filteredAndSortedUnits = useMemo(() => {
    if (view === 'saved' || view === 'home' || view === 'budget') return [];
    const filtered = source.filter(u => view === 'plan'
      ? (overview || u.block === safeActiveBlock) && planMatches.has(u.id) &&
        (selectedUnitStack === null || (u.block === safeActiveBlock && selectedUnitStack === u.unit))
      : (searchScheme === 'all' || u.schemeId === searchScheme) &&
        (!filters.estates.length || filters.estates.includes(u.slug)) && matches(u) &&
        (filters.status === 'all' || u.status === filters.status));
    const factor = sortDirection === 'ascending' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortColumn === 'saleDate') {
        const left = a.transaction?.date, right = b.transaction?.date;
        if (!left || !right) return Number(Boolean(right)) - Number(Boolean(left));
        cmp = left.localeCompare(right);
      } else if (sortColumn === 'westSun') {
        const left = a.sunlight?.summerPm, right = b.sunlight?.summerPm;
        if (left === undefined || right === undefined) return Number(right === undefined) - Number(left === undefined);
        cmp = left - right;
      } else if (sortColumn === 'status') {
        cmp = zhCollator.compare(a.status, b.status);
      } else {
        cmp = a[sortColumn] - b[sortColumn];
      }
      if (cmp !== 0) return cmp * factor;
      return b.floor - a.floor || a.unit - b.unit;
    });
  }, [source, view, searchScheme, filters, matches, overview, safeActiveBlock, selectedUnitStack, planMatches, sortColumn, sortDirection]);

  const sameStackUnits = useMemo(() => {
    if (!activeDialogUnit) return [];
    return source
      .filter(
        (u) => u.slug === activeDialogUnit.slug && u.block === activeDialogUnit.block && u.unit === activeDialogUnit.unit,
      )
      .sort((a, b) => b.floor - a.floor);
  }, [source, activeDialogUnit]);

  function selectEstateUnit(block: BlockId, unit: number) {
    setActiveBlock(block);
    setSelectedUnitStack(block === safeActiveBlock && unit === selectedUnitStack ? null : unit);
  }

  function handleSelectBlock(block: BlockId) {
    setOriginalPlan(false);
    setSelectedUnitStack(null);
    if (block === 'estate') {
      setFloorplanMode('estate');
      return;
    }
    if (overview) setFloorplanMode('heatmap');
    setActiveBlock(block);
    if (queryBlock(filters.query)) patch({query: ''});
  }

  function handleSort(col: SortColumn) {
    const nextDir: SortDirection =
      sortColumn === col
        ? sortDirection === 'ascending'
          ? 'descending'
          : 'ascending'
        : col === 'price' || col === 'pricePerSqft' || col === 'unit' || col === 'westSun'
          ? 'ascending'
          : 'descending';

    setSortColumn(col);
    setSortDirection(nextDir);
    const sortLabel = {
      floor: t('floor'), unit: t('flat'), areaSqft: t('saleableArea'),
      price: t('price'), pricePerSqft: t('pricePerSqFt'), status: t('status'), saleDate: t('transactionDate'),
      westSun: t('westSunSortLabel'),
    }[col];
    setSortAnnouncement(
      english ? `Sorted by ${sortLabel}, ${nextDir}. ${flatCount(filteredAndSortedUnits.length)}` : `已按 ${sortLabel} ${nextDir === 'ascending' ? t('ascending') : t('descending')}排序，共 ${filteredAndSortedUnits.length} 個單位`,
    );
  }

  function handleToggleUnitStack(unitNum: number) {
    setSelectedUnitStack((prev) => (prev === unitNum ? null : unitNum));
  }

  if (indexLoading && !estatesIndex) {
    return (
      <main className="mx-auto max-w-7xl px-4 py-16 text-center text-sm text-[var(--text-muted)]">
        {t('loadingCourts')}
      </main>
    );
  }

  if (error && !estatesIndex) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="text-lg font-bold text-red-600">{t('loadFailed')}</h1>
        <p className="mt-2 text-sm text-[var(--text-muted)]">{error}</p>
      </main>
    );
  }

  return (
    <div className="min-h-screen">
      <TopBar
        view={view}
        onChangeView={(next) => changeView(next)}
        activeSlug={activeEstateSlug}
        schemes={schemes}
        onSelectEstate={handleSelectEstate}
        savedCount={saved.length}
      />

      <div className="mx-auto max-w-[1680px] space-y-3 px-3 py-3 sm:px-5">
      <div id="view-panel" role="tabpanel" aria-labelledby={'view-' + view} className="space-y-3">
      {refreshFailed && <p role="status" className="text-sm text-amber-600">{t('syncFailed')}</p>}
      {(savedFailed || filtersFailed) && <p role="alert">{t('saveFailed')}</p>}
      {removed && <div role="status" className="text-sm">{t('removedFromShortlist')}
        <button className="pick-btn ml-2" onClick={()=>{
          if (savedKeys.has(removed.item.key)) { setRemoved(null); return; }
          const next = saved.slice();
          next.splice(removed.index,0,removed.item);
          setSaved(next);
          setRemoved(null);
        }}>{t('undo')}</button>
      </div>}

      {view === 'home' ? (
        <ProjectDirectory
          schemes={schemes}
          estatesIndex={estatesIndex}
          onSelectEstate={handleSelectEstate}
          onSearchScheme={(schemeId) => changeView('search', schemeId)}
        />
      ) : view === 'budget' ? (
        <Suspense fallback={<p role="status">{t('budgetLoadingCatalogue')}</p>}>
          <BudgetPlanner
            budget={budget}
            onChangeBudget={setBudget}
            estatesIndex={estatesIndex}
            units={catalogue.units}
            loadingCatalogue={!catalogue.units && !catalogue.error}
            onApplyToSearch={(maxPriceWan, estateSlug) => {
              setBudget((prev) => ({ ...prev, enabled: true }));
              patch({
                status: 'available',
                maxPrice: String(maxPriceWan),
                estates: estateSlug ? [estateSlug] : [],
              });
              setSearchScheme('all');
              setView('search');
              syncUrl('search', activeEstateSlug, null, 'all');
            }}
          />
        </Suspense>
      ) : view === 'plan' && (estateLoading || !activeEstateMeta || !unitsData || !statusData || !floorplanCoords || !activeEstateSlug) ? (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-16 text-center text-sm text-[var(--text-muted)]">
          {english ? (error ? `Loading failed: ${error}` : `Loading ${activeEstateMeta?.name ?? activeEstateSlug}…`) : error ? `載入失敗：${error}` : `正在載入 ${activeEstateMeta?.name ?? activeEstateSlug} 資料...`}
        </div>
      ) : (
        <>
          {view === 'plan' && activeEstateMeta && unitsData && statusData && floorplanCoords && <HeaderStats
            checkedAt={checkedAt} estateMeta={activeEstateMeta}
            unitsData={unitsData}
            statusData={statusData}
            isPlaceholderFloorplan={floorplanCoords.isPlaceholder}
          />}
          {view !== 'plan' && catalogue.units && catalogue.error &&
            <button className="pick-btn" onClick={catalogue.retry}>{t('catalogueRefreshFailed')}</button>}
          {view !== 'plan' && !catalogue.units && (catalogue.error
            ? <button className="pick-btn" onClick={catalogue.retry}>{t('catalogueLoadFailed')}</button>
            : <p role="status">{t('loadingAllCourts')}</p>)}
          {view === 'saved' && catalogue.units && <Shortlist units={catalogue.units} saved={saved} update={setSaved} open={handleOpenUnit} toggle={toggleSaved}/>}
          {view !== 'saved' && <>
          {view === 'search' && <section className="pick-panel space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <strong className="mr-1 text-xs uppercase tracking-wide text-[var(--text-muted)]">{t('searchScope')}</strong>
              <button
                type="button"
                className="pick-btn"
                aria-pressed={searchScheme === 'all'}
                onClick={() => { setSearchScheme('all'); patch({ estates: [] }); syncUrl('search', activeEstateSlug, null, 'all'); }}
              >
                {t('allSchemes')}
              </button>
              {SCHEMES.map((cfg) => schemes[cfg.id] && (
                <button
                  key={cfg.id}
                  type="button"
                  className="pick-btn"
                  aria-pressed={searchScheme === cfg.id}
                  onClick={() => { setSearchScheme(cfg.id); patch({ estates: [] }); syncUrl('search', activeEstateSlug, null, cfg.id); }}
                >
                  {t(cfg.labelKey)}
                </button>
              ))}
              <span className="ml-auto text-xs text-[var(--text-muted)]">{t('updatedAt')} {updateTime(estatesIndex?.lastUpdatedText ?? '')}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-2">
              <strong className="mr-1 text-xs text-[var(--text-muted)]">{t('chooseMultipleCourts')}</strong>
              <button className="pick-btn" aria-pressed={!filters.estates.length} onClick={()=>patch({estates:[]})}>{t('allCourts')}</button>
              {SCHEMES.filter(cfg => searchScheme === 'all' || cfg.id === searchScheme).map(cfg => {
                const group = schemes[cfg.id];
                if (!group?.estates.length) return null;
                return (
                  <span key={cfg.id} className="inline-flex flex-wrap items-center gap-1.5 border-l border-[var(--border-subtle)] pl-2">
                    {searchScheme === 'all' && (
                      <span className="text-xs font-semibold text-[var(--text-muted)]">
                        {t(cfg.labelKey)}
                      </span>
                    )}
                    {group.estates.map(e => {
                      const checked = filters.estates.includes(e.slug);
                      return <button className="pick-btn" key={e.slug} aria-pressed={checked}
                        onClick={()=>patch({estates:checked ? filters.estates.filter(id=>id!==e.slug) : [...filters.estates,e.slug]})}>
                        {e.name}</button>;
                    })}
                  </span>
                );
              })}
            </div>
          </section>}

          <FilterBar
            originalPlan={originalPlan} toggleOriginal={()=>{setWindowView(false);setOriginalPlan(v=>!v)}}
            cross={view === 'search'}
            filters={filters} patch={patch}
            floorOnly={restrictFloor} setFloorOnly={setFloorOnly}
            reset={()=>{setFilters(defaults);setSelectedUnitStack(null);setFloorOnly(false);}}
            blocks={estateBlocks}
            blockStyle={activeEstateMeta?.blockStyle}
            flatStyle={activeEstateMeta?.flatStyle}
            priceLists={activeEstateMeta?.priceLists}
            activeBlock={safeActiveBlock}
            onSelectBlock={handleSelectBlock}
            statusData={statusData ?? EMPTY_STATUS}
            floorplanMode={floorplanMode}
            onChangeFloorplanMode={mode=>{setWindowView(false);setFloorplanMode(mode)}}
            selectedFloor={selectedFloor}
            availableFloors={availableFloors}
            floorVariants={floorplanCoords?.blocks[safeActiveBlock]?.floorVariants}
            onChangeFloor={setSelectedFloorState}
            selectedUnitStack={selectedUnitStack}
            onClearUnitStack={() => setSelectedUnitStack(null)}
            onChangeSearchQuery={query=>{
              patch({query});
              setSelectedUnitStack(null);
              const id = queryBlock(query);
              if (view === 'plan' && id && estateBlocks.includes(id)) setActiveBlock(id);
            }}
            budget={budget}
            maxAffordablePrice={affordability.maxPrice}
            onApplyBudgetCap={() => {
              const capWan = String(Math.floor(affordability.maxPrice / 10000));
              const isAlreadyApplied = filters.maxPrice === capWan;
              if (isAlreadyApplied) {
                patch({ maxPrice: '' });
                setBudget((prev) => ({ ...prev, enabled: false }));
              } else {
                patch({ maxPrice: capWan });
                setBudget((prev) => ({ ...prev, enabled: true }));
              }
            }}
            onOpenBudget={() => changeView('budget')}
          />

          <main className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {view === 'plan' && activeEstateSlug && activeEstateMeta && unitsData && statusData && floorplanCoords && <div className={floorplanExpanded ? 'lg:col-span-12' : 'lg:col-span-7 xl:col-span-8'}>
              <div className="flex gap-2 mb-3">
                <button className="pick-btn" aria-pressed={!windowView} onClick={()=>setWindowView(false)}>{t('plansAndMap')}</button>
                <button className="pick-btn" aria-pressed={windowView} onClick={()=>setWindowView(true)}>{t('windowViewBeta')}</button>
              </div>
              {windowView ? (
                <Suspense fallback={<p>{t('loadingWindowView')}</p>}>
                  <WindowView key={activeEstateSlug} estate={activeEstateMeta} coords={floorplanCoords} stacks={displayStacks}
                    block={safeActiveBlock} selected={selectedUnitStack} floor={selectedFloor}
                    units={mergedUnits} select={selectEstateUnit} setFloor={setSelectedFloorState}/>
                </Suspense>
              ) : floorplanMode !== 'floor' && !originalPlan ? (
                <Suspense fallback={<p role="status">{t('loadingHeatMap')}</p>}>
                  <LocationMap key={activeEstateSlug + (overview ? 'estate' : safeActiveBlock)}
                    estate={activeEstateMeta} coords={floorplanCoords} stacks={displayStacks}
                    measure={measure} filtered={heatFiltered}
                    block={safeActiveBlock} selected={selectedUnitStack} select={selectEstateUnit}
                    focusMap={focusMap} onFocused={()=>setFocusMap(false)}
                    overview={overview} onList={()=>document.getElementById('matching-units')?.scrollIntoView({block:'start'})}/>
                </Suspense>
              ) : floorplanMode === 'estate' ? (
                <EstatePlan key={activeEstateSlug} estate={activeEstateMeta}
                  expanded={floorplanExpanded} toggleExpanded={() => setFloorplanExpanded(v => !v)}
                  coords={floorplanCoords} stacks={displayStacks} measure={measure} filtered={heatFiltered}
                  northUp={northUp} toggleNorth={() => setNorthUp(v => !v)}
                  block={safeActiveBlock} selected={selectedUnitStack}
                  select={selectEstateUnit}
                />
              ) : floorplanCoords.blocks[safeActiveBlock] && (
                <InteractiveFloorplan
                  estateSlug={activeEstateSlug}
                  estateName={unitsData.estate}
                  block={safeActiveBlock}
                  blockStyle={activeEstateMeta.blockStyle}
                  flatStyle={activeEstateMeta.flatStyle}
                  config={floorplanCoords.blocks[safeActiveBlock]}
                  mode={floorplanMode}
                  northUp={northUp}
                  onToggleNorthUp={() => setNorthUp((v) => !v)}
                  expanded={floorplanExpanded}
                  onToggleExpanded={() => setFloorplanExpanded((v) => !v)}
                  selectedFloor={selectedFloor}
                  unitsByKey={unitsByKey}
                  measure={measure} filtered={heatFiltered} matching={planMatches} saved={savedKeys}
                  stackSummary={displayStacks[safeActiveBlock] ?? new Map()}
                  selectedUnitStack={selectedUnitStack}
                  onSelectUnit={handleOpenUnit}
                  onToggleUnitStack={handleToggleUnitStack}
                  onOpenStudio={() => setStudioTarget({ block: safeActiveBlock, floor: selectedFloor, unit: selectedUnitStack })}
                />
              )}
            </div>}

            <div id="matching-units" className={`scroll-mt-16 ${view === 'search' || floorplanExpanded ? 'lg:col-span-12' : 'lg:col-span-5 xl:col-span-4'}`}>
              {(view === 'plan' || catalogue.units) && <UnitTable
                cross={view === 'search'} allBlocks={overview} saved={savedKeys} toggle={toggleSaved}
                estateName={unitsData?.estate ?? ''}
                units={filteredAndSortedUnits}
                sortColumn={sortColumn}
                sortDirection={sortDirection}
                onSort={handleSort}
                onSelectUnit={handleOpenUnit}
                announcement={sortAnnouncement}
                budget={budget}
              />}
            </div>
          </main>
          <p className="text-xs text-[var(--text-muted)]">
            {t('layoutDisclaimer')}
          </p>
          </>}

          <UnitDetailDialog
            showMap={u => {
              handleSelectEstate(u.slug);
              setActiveBlock(u.block);
              setSelectedFloorState(u.floor);
              setSelectedUnitStack(u.unit);
              setWindowView(false);
              setFocusMap(true);
            }}
            showPlan={view === 'plan' ? undefined : u => {
              setActiveDialogUnit(null);
              setView('plan');
              setActiveEstateSlug(u.slug);
              setActiveBlock(u.block);
              setSelectedFloorState(u.floor);
              setFloorplanMode('floor');
              setSelectedUnitStack(u.unit);
              setFloorOnly(true);
              patch({status:u.status, query:'', salePeriod:'', saleFrom:'', saleTo:'', priceList:''});
              syncUrl('plan', u.slug, null);
            }}
            toggle={toggleSaved} saved={savedKeys}
            estateSlug={activeDialogUnit?.slug ?? activeEstateSlug ?? 'ying-fai'}
            estateMeta={estatesIndex?.estates.find(e => e.slug === (activeDialogUnit?.slug ?? activeEstateSlug)) ?? activeEstateMeta}
            estateName={activeDialogUnit?.estate ?? unitsData?.estate ?? ''}
            unit={activeDialogUnit && (source.find(u => keyOf(u) === keyOf(activeDialogUnit)) ?? activeDialogUnit)}
            sameStackUnits={sameStackUnits}
            onClose={handleCloseUnit}
            onSelectUnit={handleOpenUnit}
            budget={budget}
            onOpenBudget={() => {
              setActiveDialogUnit(null);
              changeView('budget');
            }}
            onOpenWindowView={u => {
              setActiveDialogUnit(null);
              setView('plan');
              setActiveEstateSlug(u.slug);
              setActiveBlock(u.block);
              setSelectedFloorState(u.floor);
              setSelectedUnitStack(u.unit);
              setWindowView(true);
              syncUrl('plan', u.slug, null);
            }}
            onOpenStudio={u => {
              setActiveDialogUnit(null);
              setView('plan');
              setActiveEstateSlug(u.slug);
              setActiveBlock(u.block);
              setSelectedFloorState(u.floor);
              setFloorplanMode('floor');
              setSelectedUnitStack(u.unit);
              setStudioTarget({ block: u.block, floor: u.floor, unit: u.unit });
              syncUrl('plan', u.slug, null);
            }}
          />

          {studioTarget && activeEstateSlug && activeEstateMeta && unitsData && floorplanCoords?.blocks[studioTarget.block] && (
            <Suspense fallback={null}>
              <FloorplanStudio
                estateSlug={activeEstateSlug}
                estateName={unitsData.estate}
                block={studioTarget.block}
                blockStyle={activeEstateMeta.blockStyle}
                flatStyle={activeEstateMeta.flatStyle}
                floor={studioTarget.floor}
                unitNumber={studioTarget.unit}
                config={floorplanCoords.blocks[studioTarget.block]}
                blockUnits={mergedUnits.filter((u) => u.block === studioTarget.block)}
                onClose={() => setStudioTarget(null)}
              />
            </Suspense>
          )}
        </>
      )}

      </div>
      <footer className="border-t border-[var(--border-subtle)] pt-4 text-xs text-[var(--text-muted)]">
        <p className="m-0">
          {t('siteDisclaimer')}
        </p>
      </footer>
      </div>
    </div>
  );
}

export default App;

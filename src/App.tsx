import { t, english, flatCode, flatCount, updateTime } from './i18n';
import { lazy, Suspense } from 'react';
import { Map as MapIcon, Search, Star } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { EstateSwitcher } from './components/EstateSwitcher';
import { FilterBar } from './components/FilterBar';
import { HeaderStats } from './components/HeaderStats';
import { InteractiveFloorplan } from './components/InteractiveFloorplan';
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
  estate: EstateSlug;
  block: string;
  floor: number;
  deepLink: DeepLinkTarget | null;
} {
  const sp = new URLSearchParams(window.location.search);
  const estateRaw = sp.get('estate') as EstateSlug | null;
  const schemeRaw = sp.get('scheme');
  const estate: EstateSlug =
    estateRaw && VALID_SLUGS.has(estateRaw)
      ? estateRaw
      : schemeRaw === 'hkhs2026'
        ? 'hemma-sky'
        : 'ying-fai';

  const blockRaw = (sp.get('block') || '').trim().toUpperCase();
  const isValidBlock = /^(?:[A-D]|[1-5][AB])$/.test(blockRaw);
  const block = isValidBlock ? blockRaw : estate.startsWith('hemma-') ? '1A' : 'A';

  const floorNum = Number(sp.get('floor'));
  const hasValidFloor = Number.isInteger(floorNum) && floorNum > 0;
  const floor = hasValidFloor ? floorNum : 20;

  const unitNum = parseUnitParam(sp.get('unit'));
  const deepLink: DeepLinkTarget | null =
    isValidBlock && hasValidFloor && unitNum !== null
      ? { estate, block: blockRaw, floor: floorNum, unit: unitNum }
      : null;

  return { estate, block, floor, deepLink };
}

const zhCollator = new Intl.Collator('zh-HK', { numeric: true, sensitivity: 'base' });

import { defaults, hkDate, keyOf, makeFilter, queryBlock, useLocal, type Filters, type Saved, type View } from './selection';
import { Shortlist } from './components/Shortlist';
import { EstatePlan } from './components/EstatePlan';

const LocationMap = lazy(() => import('./components/LocationMap'));
const WindowView = lazy(() => import('./components/WindowView'));

const views = [
  ['plan', t('floorPlans'), MapIcon],
  ['search', t('searchAllCourts'), Search],
  ['saved', t('shortlist'), Star],
] as const;

export function App() {
  const initialParams = useMemo(() => getInitialUrlParams(), []);
  const [activeEstateSlug, setActiveEstateSlug] = useState<EstateSlug>(initialParams.estate);

  const {
    checkedAt, refreshFailed, indexLoading,
    estateLoading,
    error,
    estatesIndex,
    schemes,
    activeScheme,
    activeSchemeIndex,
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
  const [view, setView] = useState<View>('plan');

  const catalogue = useCatalogue(estatesIndex, view !== 'plan', checkedAt);
  const [filters, setFilters, filtersFailed] = useLocal('hos2025.filters.v1', defaults);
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
  function changeView(next: View) {
    setView(next);
    const requestedBlock = queryBlock(filters.query);
    if (next === 'plan' && requestedBlock) setActiveBlock(requestedBlock);
    setSelectedUnitStack(null);
    setFloorOnly(false);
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
    document.documentElement.dataset.estate = activeEstateSlug;
    if (activeEstateMeta) {
      if (activeEstateMeta.schemeId === 'hkhs2026') {
        document.title = english
          ? `HKHS 2026 · ${activeEstateMeta.name} | Price lists and floor plans`
          : `房協2026 ${activeEstateMeta.name}｜價單與互動平面圖`;
      } else {
        document.title = english
          ? `HOS 2025 · ${activeEstateMeta.name} | Available flats and floor plans`
          : `居屋2025 ${activeEstateMeta.name}｜每日剩餘單位與互動平面圖`;
      }
    }
  }, [activeEstateSlug, activeEstateMeta]);

  function syncUrl(slug: EstateSlug, unit: MergedUnit | null) {
    const url = new URL(window.location.href);
    url.searchParams.delete('window');
    url.searchParams.delete('landmark');
    url.searchParams.delete('scheme');
    url.searchParams.set('estate', slug);
    if (unit) {
      url.searchParams.set('block', unit.block);
      url.searchParams.set('floor', String(unit.floor));
      url.searchParams.set('unit', unit.unitLabel ?? String(unit.unit));
    } else {
      url.searchParams.delete('block');
      url.searchParams.delete('floor');
      url.searchParams.delete('unit');
    }
    window.history.replaceState({}, '', url);
  }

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
    }
    setActiveDialogUnit(u);
    syncUrl(u.slug, u);
  }

  function handleCloseUnit() {
    setActiveDialogUnit(null);
    syncUrl(activeEstateSlug, null);
  }

  function handleSelectEstate(slug: EstateSlug) {
    setPendingDeepLink(null);
    changeView('plan');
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
    syncUrl(slug, null);
  }

  function handleSelectScheme(schemeId: SchemeId) {
    if (schemeId === activeScheme) return;
    const list = schemes[schemeId]?.estates;
    if (!list?.length) return;
    const target = list.find(e => e.totalAvailable > 0) ?? list[0];
    handleSelectEstate(target.slug);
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
    if (view === 'saved') return [];
    const filtered = source.filter(u => view === 'plan'
      ? (overview || u.block === safeActiveBlock) && planMatches.has(u.id) &&
        (selectedUnitStack === null || (u.block === safeActiveBlock && selectedUnitStack === u.unit))
      : (!filters.estates.length || filters.estates.includes(u.slug)) && matches(u) &&
        (filters.status === 'all' || u.status === filters.status));
    const factor = sortDirection === 'ascending' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortColumn === 'saleDate') {
        const left = a.transaction?.date, right = b.transaction?.date;
        if (!left || !right) return Number(Boolean(right)) - Number(Boolean(left));
        cmp = left.localeCompare(right);
      } else if (sortColumn === 'status') {
        cmp = zhCollator.compare(a.status, b.status);
      } else {
        cmp = a[sortColumn] - b[sortColumn];
      }
      if (cmp !== 0) return cmp * factor;
      return b.floor - a.floor || a.unit - b.unit;
    });
  }, [source, view, filters, matches, overview, safeActiveBlock, selectedUnitStack, planMatches, sortColumn, sortDirection]);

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
        : col === 'price' || col === 'pricePerSqft' || col === 'unit'
          ? 'ascending'
          : 'descending';

    setSortColumn(col);
    setSortDirection(nextDir);
    const sortLabel = {
      floor: t('floor'), unit: t('flat'), areaSqft: t('saleableArea'),
      price: t('price'), pricePerSqft: t('pricePerSqFt'), status: t('status'), saleDate: t('transactionDate'),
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
    <div className="mx-auto max-w-[1680px] space-y-3 px-3 py-3 sm:px-5 sm:pt-2">
      <div className="space-y-1">
        {activeSchemeIndex && (
          <EstateSwitcher
            estatesIndex={activeSchemeIndex}
            activeSlug={activeEstateSlug}
            onSelectEstate={handleSelectEstate}
            schemes={schemes}
            activeScheme={activeScheme}
            onSelectScheme={handleSelectScheme}
          />
        )}
        <div role="tablist" aria-label={t('view')} className="flex border-b border-[var(--border-subtle)]">
          {views.map(([id, label, Icon], index) => (
            <button key={id} type="button" role="tab" id={'view-' + id} aria-controls="view-panel"
              aria-selected={view === id} tabIndex={view === id ? 0 : -1}
              className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 whitespace-nowrap px-1 py-2 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--accent)] sm:flex-none sm:gap-2 sm:px-5 sm:text-sm"
              onClick={() => { if (view !== id) changeView(id); }}
              onKeyDown={event => {
                const next = {ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: views.length - 1};
                if (!Object.hasOwn(next, event.key)) return;
                event.preventDefault();
                const [target] = views[(next[event.key as keyof typeof next] + views.length) % views.length];
                if (view !== target) changeView(target);
                document.getElementById('view-' + target)?.focus();
              }}>
              <Icon size={15} aria-hidden="true"/>{label}
              {id === 'saved' && <span className="rounded-full bg-[var(--surface-muted)] px-1.5 text-xs">{saved.length}</span>}
            </button>
          ))}
        </div>
      </div>
      <div id="view-panel" role="tabpanel" aria-labelledby={'view-' + view} className="space-y-3">
      {estateLoading || !activeEstateMeta || !unitsData || !statusData || !floorplanCoords ? (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-16 text-center text-sm text-[var(--text-muted)]">
          {english ? (error ? `Loading failed: ${error}` : `Loading ${activeEstateMeta?.name ?? activeEstateSlug}…`) : error ? `載入失敗：${error}` : `正在載入 ${activeEstateMeta?.name ?? activeEstateSlug} 資料...`}
        </div>
      ) : (
        <>
          {refreshFailed && <p role="status" className="text-sm text-amber-600">{t('syncFailed')}</p>}
          {(savedFailed || filtersFailed) && <p role="alert">{t('saveFailed')}</p>}
          {removed && <div role="status" className="text-sm">{t('removedFromShortlist')}
            <button className="pick-btn ml-2" onClick={()=>{
              const next = saved.slice();
              next.splice(removed.index,0,removed.item);
              setSaved(next);
              setRemoved(null);
            }}>{t('undo')}</button>
          </div>}
          {view === 'plan' && <HeaderStats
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
          {view === 'search' && <section className="pick-panel flex flex-wrap items-center gap-2">
            <strong className="mr-2 text-sm">{t('chooseMultipleCourts')}</strong>
            <button className="pick-btn" aria-pressed={!filters.estates.length} onClick={()=>patch({estates:[]})}>{t('allCourts')}</button>
            {(['hos2025', 'hkhs2026'] as const).map(schemeId => {
              const group = schemes[schemeId];
              if (!group?.estates.length) return null;
              return (
                <span key={schemeId} className="inline-flex flex-wrap items-center gap-1.5 border-l border-[var(--border-subtle)] pl-2">
                  <span className="text-xs font-semibold text-[var(--text-muted)]">
                    {schemeId === 'hkhs2026' ? t('schemeHkhs2026') : t('schemeHos2025')}
                  </span>
                  {group.estates.map(e => {
                    const checked = filters.estates.includes(e.slug);
                    return <button className="pick-btn" key={e.slug} aria-pressed={checked}
                      onClick={()=>patch({estates:checked ? filters.estates.filter(id=>id!==e.slug) : [...filters.estates,e.slug]})}>
                      {e.name}</button>;
                  })}
                </span>
              );
            })}
            <span className="text-xs text-[var(--text-muted)]">{t('updatedAt')} {updateTime(estatesIndex?.lastUpdatedText ?? '')}</span>
          </section>}

          <FilterBar
            originalPlan={originalPlan} toggleOriginal={()=>{setWindowView(false);setOriginalPlan(v=>!v)}}
            cross={view === 'search'}
            filters={filters} patch={patch}
            floorOnly={restrictFloor} setFloorOnly={setFloorOnly}
            reset={()=>{setFilters(defaults);setSelectedUnitStack(null);setFloorOnly(false);}}
            blocks={estateBlocks}
            blockStyle={activeEstateMeta.blockStyle}
            flatStyle={activeEstateMeta.flatStyle}
            priceLists={activeEstateMeta.priceLists}
            activeBlock={safeActiveBlock}
            onSelectBlock={handleSelectBlock}
            statusData={statusData}
            floorplanMode={floorplanMode}
            onChangeFloorplanMode={mode=>{setWindowView(false);setFloorplanMode(mode)}}
            selectedFloor={selectedFloor}
            availableFloors={availableFloors}
            floorVariants={floorplanCoords.blocks[safeActiveBlock]?.floorVariants}
            onChangeFloor={setSelectedFloorState}
            selectedUnitStack={selectedUnitStack}
            onClearUnitStack={() => setSelectedUnitStack(null)}
            onChangeSearchQuery={query=>{
              patch({query});
              setSelectedUnitStack(null);
              const id = queryBlock(query);
              if (view === 'plan' && id && estateBlocks.includes(id)) setActiveBlock(id);
            }}
          />

          <main className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {view === 'plan' && <div className={floorplanExpanded ? 'lg:col-span-12' : 'lg:col-span-7 xl:col-span-8'}>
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
                />
              )}
            </div>}

            <div id="matching-units" className={view === 'search' || floorplanExpanded ? 'lg:col-span-12' : 'lg:col-span-5 xl:col-span-4'}>
              {(view === 'plan' || catalogue.units) && <UnitTable
                cross={view === 'search'} allBlocks={overview} saved={savedKeys} toggle={toggleSaved}
                estateName={unitsData.estate}
                units={filteredAndSortedUnits}
                sortColumn={sortColumn}
                sortDirection={sortDirection}
                onSort={handleSort}
                onSelectUnit={handleOpenUnit}
                announcement={sortAnnouncement}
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
              changeView('plan');
              setActiveEstateSlug(u.slug);
              setActiveBlock(u.block);
              setSelectedFloorState(u.floor);
              setFloorplanMode('floor');
              setSelectedUnitStack(u.unit);
              setFloorOnly(true);
              patch({status:u.status, query:'', salePeriod:'', saleFrom:'', saleTo:'', priceList:''});
              syncUrl(u.slug, null);
            }}
            toggle={toggleSaved} saved={savedKeys}
            estateSlug={activeDialogUnit?.slug ?? activeEstateSlug}
            estateMeta={estatesIndex?.estates.find(e => e.slug === (activeDialogUnit?.slug ?? activeEstateSlug)) ?? activeEstateMeta}
            estateName={activeDialogUnit?.estate ?? unitsData.estate}
            unit={activeDialogUnit && (source.find(u => keyOf(u) === keyOf(activeDialogUnit)) ?? activeDialogUnit)}
            sameStackUnits={sameStackUnits}
            onClose={handleCloseUnit}
            onSelectUnit={handleOpenUnit}
          />
        </>
      )}

      </div>
      <footer className="border-t border-[var(--border-subtle)] pt-4 text-xs text-[var(--text-muted)]">
        <p className="m-0">
          {t('siteDisclaimer')}
        </p>
      </footer>
    </div>
  );
}

export default App;

import { useEffect, useMemo, useState } from 'react';
import { EstateSwitcher } from './components/EstateSwitcher';
import { FilterBar } from './components/FilterBar';
import { HeaderStats } from './components/HeaderStats';
import { InteractiveFloorplan } from './components/InteractiveFloorplan';
import { UnitDetailDialog } from './components/UnitDetailDialog';
import { UnitTable } from './components/UnitTable';
import { useEstateData } from './hooks/useEstateData';
import type {
  AreaCategory,
  BlockId,
  EstateSlug,
  FloorplanMode,
  MergedUnit,
  SortColumn,
  SortDirection,
  StatusFilter,
} from './types';

const VALID_SLUGS = new Set<EstateSlug>([
  'kai-yeung',
  'wui-hei',
  'ying-fai',
  'long-fung',
  'yu-fung',
]);

interface DeepLinkTarget {
  estate: EstateSlug;
  block: string;
  floor: number;
  unit: number;
}

function getInitialUrlParams(): {
  estate: EstateSlug;
  block: string;
  floor: number;
  deepLink: DeepLinkTarget | null;
} {
  const sp = new URLSearchParams(window.location.search);
  const estateRaw = sp.get('estate') as EstateSlug | null;
  const estate: EstateSlug = estateRaw && VALID_SLUGS.has(estateRaw) ? estateRaw : 'ying-fai';

  const blockRaw = (sp.get('block') || '').trim().toUpperCase();
  const block = /^[A-D]$/.test(blockRaw) ? blockRaw : 'A';

  const floorNum = Number(sp.get('floor'));
  const hasValidFloor = Number.isInteger(floorNum) && floorNum > 0;
  const floor = hasValidFloor ? floorNum : 20;

  const unitNum = Number(sp.get('unit'));
  const hasValidUnit = Number.isInteger(unitNum) && unitNum > 0;

  const deepLink: DeepLinkTarget | null =
    /^[A-D]$/.test(blockRaw) && hasValidFloor && hasValidUnit
      ? { estate, block: blockRaw, floor: floorNum, unit: unitNum }
      : null;

  return { estate, block, floor, deepLink };
}

const zhCollator = new Intl.Collator('zh-HK', { numeric: true, sensitivity: 'base' });

function matchesAreaCategory(sqft: number, cat: AreaCategory): boolean {
  if (cat === 'all') return true;
  if (cat === 'small') return sqft < 300;
  if (cat === 'oneBed') return sqft >= 300 && sqft <= 410;
  if (cat === 'twoBed') return sqft > 410 && sqft <= 480;
  return sqft > 480;
}

export function App() {
  const initialParams = useMemo(() => getInitialUrlParams(), []);
  const [activeEstateSlug, setActiveEstateSlug] = useState<EstateSlug>(initialParams.estate);

  const {
    indexLoading,
    estateLoading,
    error,
    estatesIndex,
    activeEstateMeta,
    unitsData,
    statusData,
    floorplanCoords,
    mergedUnits,
    unitsByKey,
    stackSummaryByBlock,
  } = useEstateData(activeEstateSlug);

  const [activeBlock, setActiveBlock] = useState<BlockId>(initialParams.block);
  const [floorplanMode, setFloorplanMode] = useState<FloorplanMode>('floor');
  const [northUp, setNorthUp] = useState(false);
  const [floorplanExpanded, setFloorplanExpanded] = useState(false);
  const [selectedFloorState, setSelectedFloorState] = useState<number>(initialParams.floor);
  const [pendingDeepLink, setPendingDeepLink] = useState<DeepLinkTarget | null>(
    initialParams.deepLink,
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('available');
  const [areaCategory, setAreaCategory] = useState<AreaCategory>('all');
  const [maxPriceWan, setMaxPriceWan] = useState('');
  const [selectedUnitStack, setSelectedUnitStack] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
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
      document.title = `居屋2025 ${activeEstateMeta.name}｜每日剩餘單位與互動平面圖`;
    }
  }, [activeEstateSlug, activeEstateMeta]);

  function syncUrl(slug: EstateSlug, unit: MergedUnit | null) {
    const url = new URL(window.location.href);
    url.searchParams.set('estate', slug);
    if (unit) {
      url.searchParams.set('block', unit.block);
      url.searchParams.set('floor', String(unit.floor));
      url.searchParams.set('unit', String(unit.unit));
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
    const found = unitsByKey.get(
      `${pendingDeepLink.block}-${pendingDeepLink.floor}-${pendingDeepLink.unit}`,
    );
    if (found) {
      setActiveBlock(found.block);
      setSelectedFloorState(found.floor);
      setFloorplanMode('floor');
      setActiveDialogUnit(found);
    }
    setPendingDeepLink(null);
  }, [pendingDeepLink, estateLoading, activeEstateSlug, unitsByKey]);

  function handleOpenUnit(u: MergedUnit) {
    setActiveBlock(u.block);
    setSelectedFloorState(u.floor);
    setActiveDialogUnit(u);
    syncUrl(activeEstateSlug, u);
  }

  function handleCloseUnit() {
    setActiveDialogUnit(null);
    syncUrl(activeEstateSlug, null);
  }

  function handleSelectEstate(slug: EstateSlug) {
    setPendingDeepLink(null);
    setActiveEstateSlug(slug);
    setActiveBlock('A');
    setSelectedUnitStack(null);
    setActiveDialogUnit(null);
    const meta = estatesIndex?.estates.find((e) => e.slug === slug);
    if (meta && meta.totalAvailable === 0) {
      setStatusFilter('all');
    } else if (meta && meta.totalAvailable > 0 && statusFilter === 'all') {
      setStatusFilter('available');
    }
    syncUrl(slug, null);
  }

  const filteredAndSortedUnits = useMemo(() => {
    const maxPrice = maxPriceWan.trim() ? Number(maxPriceWan) * 10000 : null;
    const q = searchQuery.trim().toLowerCase();

    const filtered = mergedUnits.filter((u) => {
      if (u.block !== safeActiveBlock) return false;
      if (statusFilter !== 'all' && u.status !== statusFilter) return false;
      if (!matchesAreaCategory(u.areaSqft, areaCategory)) return false;
      if (maxPrice !== null && !Number.isNaN(maxPrice) && u.price > maxPrice) return false;
      if (selectedUnitStack !== null && u.unit !== selectedUnitStack) return false;

      if (q) {
        const label = `${u.block}座 ${u.floor}樓 ${u.unit}室 ${u.floor}f ${u.unit}`.toLowerCase();
        if (!label.includes(q)) return false;
      }
      return true;
    });

    const factor = sortDirection === 'ascending' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortColumn === 'status') {
        cmp = zhCollator.compare(a.status, b.status);
      } else {
        cmp = a[sortColumn] - b[sortColumn];
      }
      if (cmp !== 0) return cmp * factor;
      return b.floor - a.floor || a.unit - b.unit;
    });
  }, [
    mergedUnits,
    safeActiveBlock,
    statusFilter,
    areaCategory,
    maxPriceWan,
    selectedUnitStack,
    searchQuery,
    sortColumn,
    sortDirection,
  ]);

  const sameStackUnits = useMemo(() => {
    if (!activeDialogUnit) return [];
    return mergedUnits
      .filter(
        (u) => u.block === activeDialogUnit.block && u.unit === activeDialogUnit.unit,
      )
      .sort((a, b) => b.floor - a.floor);
  }, [mergedUnits, activeDialogUnit]);

  function handleSelectBlock(block: BlockId) {
    setActiveBlock(block);
    setSelectedUnitStack(null);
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
    setSortAnnouncement(
      `已按 ${col} ${nextDir === 'ascending' ? '由小到大' : '由大到小'}排序，共 ${filteredAndSortedUnits.length} 個單位`,
    );
  }

  function handleToggleUnitStack(unitNum: number) {
    setSelectedUnitStack((prev) => (prev === unitNum ? null : unitNum));
  }

  if (indexLoading && !estatesIndex) {
    return (
      <main className="mx-auto max-w-7xl px-4 py-16 text-center text-sm text-[var(--text-muted)]">
        正在載入居屋2025屋苑資料...
      </main>
    );
  }

  if (error && !estatesIndex) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="text-lg font-bold text-red-600">資料載入失敗</h1>
        <p className="mt-2 text-sm text-[var(--text-muted)]">{error}</p>
      </main>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6">
      {estatesIndex && (
        <EstateSwitcher
          estatesIndex={estatesIndex}
          activeSlug={activeEstateSlug}
          onSelectEstate={handleSelectEstate}
        />
      )}

      {estateLoading || !activeEstateMeta || !unitsData || !statusData || !floorplanCoords ? (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-16 text-center text-sm text-[var(--text-muted)]">
          {error ? `載入失敗：${error}` : `正在載入 ${activeEstateMeta?.name ?? activeEstateSlug} 資料...`}
        </div>
      ) : (
        <>
          <HeaderStats
            estateMeta={activeEstateMeta}
            unitsData={unitsData}
            statusData={statusData}
            isPlaceholderFloorplan={floorplanCoords.isPlaceholder}
          />

          <FilterBar
            blocks={estateBlocks}
            activeBlock={safeActiveBlock}
            onSelectBlock={handleSelectBlock}
            statusData={statusData}
            floorplanMode={floorplanMode}
            onChangeFloorplanMode={setFloorplanMode}
            selectedFloor={selectedFloor}
            availableFloors={availableFloors}
            floorVariants={floorplanCoords.blocks[safeActiveBlock]?.floorVariants}
            onChangeFloor={setSelectedFloorState}
            statusFilter={statusFilter}
            onChangeStatusFilter={setStatusFilter}
            areaCategory={areaCategory}
            onChangeAreaCategory={setAreaCategory}
            maxPriceWan={maxPriceWan}
            onChangeMaxPriceWan={setMaxPriceWan}
            selectedUnitStack={selectedUnitStack}
            onClearUnitStack={() => setSelectedUnitStack(null)}
            searchQuery={searchQuery}
            onChangeSearchQuery={setSearchQuery}
          />

          <main className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className={floorplanExpanded ? 'lg:col-span-12' : 'lg:col-span-7 xl:col-span-8'}>
              {floorplanCoords.blocks[safeActiveBlock] && (
                <InteractiveFloorplan
                  estateSlug={activeEstateSlug}
                  estateName={unitsData.estate}
                  block={safeActiveBlock}
                  config={floorplanCoords.blocks[safeActiveBlock]}
                  mode={floorplanMode}
                  northUp={northUp}
                  onToggleNorthUp={() => setNorthUp((v) => !v)}
                  expanded={floorplanExpanded}
                  onToggleExpanded={() => setFloorplanExpanded((v) => !v)}
                  selectedFloor={selectedFloor}
                  unitsByKey={unitsByKey}
                  stackSummary={stackSummaryByBlock[safeActiveBlock] ?? new Map()}
                  selectedUnitStack={selectedUnitStack}
                  onSelectUnit={handleOpenUnit}
                  onToggleUnitStack={handleToggleUnitStack}
                />
              )}
            </div>

            <div className={floorplanExpanded ? 'lg:col-span-12' : 'lg:col-span-5 xl:col-span-4'}>
              <UnitTable
                estateName={unitsData.estate}
                units={filteredAndSortedUnits}
                sortColumn={sortColumn}
                sortDirection={sortDirection}
                onSort={handleSort}
                onSelectUnit={handleOpenUnit}
                announcement={sortAnnouncement}
              />
            </div>
          </main>

          <UnitDetailDialog
            estateSlug={activeEstateSlug}
            estateName={unitsData.estate}
            unit={activeDialogUnit}
            sameStackUnits={sameStackUnits}
            onClose={handleCloseUnit}
            onSelectUnit={handleOpenUnit}
          />
        </>
      )}

      <footer className="border-t border-[var(--border-subtle)] pt-4 text-xs text-[var(--text-muted)]">
        <p className="m-0">
          免責聲明：本網站僅整理香港房屋委員會公開之「出售居者有其屋計劃單位 2025」五個新屋苑（啟陽苑、匯熙苑、影輝苑、朗風苑、裕豐苑）價單及每日銷售情況純文字檔案（不含宏福苑業主「特設銷售計劃」單位），實際可選單位及售價一概以房委會官方最新公布及現場選樓為準。
        </p>
      </footer>
    </div>
  );
}

export default App;

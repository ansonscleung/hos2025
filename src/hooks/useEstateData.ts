import { applyWindowNormals } from '../windowNormals';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  BlockId,
  EstateIndexEntry,
  EstatesIndexData,
  EstateSlug,
  FloorplanCoordsData,
  MergedUnit,
  StatusData,
  UnitsData,
} from '../types';

interface EstateBundle {
  unitsData: UnitsData;
  statusData: StatusData;
  floorplanCoords: FloorplanCoordsData;
}

interface StackSummary {
  available: number;
  total: number;
  minPrice: number;
  areaSqft: number;
}

interface UseEstateDataResult {
  indexLoading: boolean;
  estateLoading: boolean;
  error: string | null;
  estatesIndex: EstatesIndexData | null;
  activeEstateMeta: EstateIndexEntry | null;
  unitsData: UnitsData | null;
  statusData: StatusData | null;
  floorplanCoords: FloorplanCoordsData | null;
  mergedUnits: MergedUnit[];
  unitsByKey: Map<string, MergedUnit>;
  stackSummaryByBlock: Record<BlockId, Map<number, StackSummary>>;
}

export function useEstateData(activeSlug: EstateSlug): UseEstateDataResult {
  const [indexLoading, setIndexLoading] = useState(true);
  const [estateLoading, setEstateLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [estatesIndex, setEstatesIndex] = useState<EstatesIndexData | null>(null);
  const [bundle, setBundle] = useState<EstateBundle | null>(null);
  const cacheRef = useRef<Map<string, EstateBundle>>(new Map());

  const base = import.meta.env.BASE_URL;

  useEffect(() => {
    let cancelled = false;

    async function loadIndex() {
      try {
        setIndexLoading(true);
        const res = await fetch(`${base}data/estates.json`);
        if (!res.ok) throw new Error('無法讀取屋苑總覽資料。');
        const json = (await res.json()) as EstatesIndexData;
        if (!cancelled) {
          setEstatesIndex(json);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '屋苑總覽載入失敗');
        }
      } finally {
        if (!cancelled) setIndexLoading(false);
      }
    }

    loadIndex();
    return () => {
      cancelled = true;
    };
  }, [base]);

  useEffect(() => {
    let cancelled = false;

    const cached = cacheRef.current.get(activeSlug);
    if (cached) {
      setBundle(cached);
      setEstateLoading(false);
      setError(null);
      return;
    }

    async function loadEstate() {
      try {
        setEstateLoading(true);
        const loaded = await loadBundle(activeSlug);
        cacheRef.current.set(activeSlug, loaded);
        if (!cancelled) {
          setBundle(loaded);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '屋苑資料載入失敗');
        }
      } finally {
        if (!cancelled) setEstateLoading(false);
      }
    }

    loadEstate();
    return () => {
      cancelled = true;
    };
  }, [activeSlug, base]);

  const activeEstateMeta = useMemo(() => {
    return estatesIndex?.estates.find((e) => e.slug === activeSlug) ?? null;
  }, [estatesIndex, activeSlug]);

  const current = bundle?.unitsData.slug === activeSlug ? bundle : null;
  const { mergedUnits, unitsByKey, stackSummaryByBlock } = useMemo(() => mergeBundle(current), [current]);

  return {
    indexLoading,
    estateLoading,
    error,
    estatesIndex,
    activeEstateMeta,
    unitsData: current?.unitsData ?? null,
    statusData: current?.statusData ?? null,
    floorplanCoords: current?.floorplanCoords ?? null,
    mergedUnits,
    unitsByKey,
    stackSummaryByBlock,
  };
}

async function loadBundle(activeSlug: EstateSlug) {
  const base = import.meta.env.BASE_URL;
  const prefix = `${base}data/estates/${activeSlug}`;
  const [uRes, sRes, fRes] = await Promise.all([
    fetch(`${prefix}/units.json`),
    fetch(`${prefix}/status.json`),
    fetch(`${prefix}/floorplan_coords.json`),
  ]);
  if (!uRes.ok || !sRes.ok || !fRes.ok) {
    throw new Error(`無法讀取 ${activeSlug} 屋苑資料檔。`);
  }
  const [unitsData, statusData, floorplanCoords] = (await Promise.all([
    uRes.json(),
    sRes.json(),
    fRes.json(),
  ])) as [UnitsData, StatusData, FloorplanCoordsData];

  applyWindowNormals(activeSlug, floorplanCoords);
  const loaded: EstateBundle = { unitsData, statusData, floorplanCoords };
  return loaded;
}

function mergeBundle(bundle: EstateBundle | null) {
    const map = new Map<string, MergedUnit>();
    const stacks: Record<BlockId, Map<number, StackSummary>> = {};

    if (!bundle) {
      return { mergedUnits: [], unitsByKey: map, stackSummaryByBlock: stacks };
    }

    const { unitsData, statusData, floorplanCoords } = bundle;
    for (const blk of Object.keys(unitsData.blocks)) {
      stacks[blk] = new Map();
    }

    const merged: MergedUnit[] = unitsData.units.map((u) => {
      const status = statusData.units[u.id] ?? 'sold';
      const coord = floorplanCoords.blocks?.[u.block]?.units?.[String(u.unit)];
      const item: MergedUnit = {
        ...u,
        slug: unitsData.slug as EstateSlug,
        estate: unitsData.estate,
        status,
        positionDir: coord?.positionDir || '',
        windowDir: coord?.windowDir || '',
        orientation: coord?.orientation || '待標註',
        viewNote: coord?.viewNote || '',
      };
      map.set(u.id, item);

      if (!stacks[u.block]) stacks[u.block] = new Map();
      const blockMap = stacks[u.block];
      const existing = blockMap.get(u.unit);
      if (!existing) {
        blockMap.set(u.unit, {
          available: status === 'available' ? 1 : 0,
          total: 1,
          minPrice: u.price,
          areaSqft: u.areaSqft,
        });
      } else {
        existing.total += 1;
        if (status === 'available') existing.available += 1;
        if (u.price < existing.minPrice) existing.minPrice = u.price;
      }

      return item;
    });

    return { mergedUnits: merged, unitsByKey: map, stackSummaryByBlock: stacks };
}

export function useCatalogue(index: EstatesIndexData | null, enabled: boolean) {
  const [units, setUnits] = useState<MergedUnit[] | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!enabled || !index || units) return;
    let cancelled = false;
    setError(false);
    Promise.all(index.estates.map(async estate => mergeBundle(await loadBundle(estate.slug)).mergedUnits))
      .then(groups => { if (!cancelled) setUnits(groups.flat()); })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [index, enabled, units, retry]);
  return { units, error, retry: () => setRetry(n => n + 1) };
}

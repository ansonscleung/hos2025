import { t, english } from '../i18n';
import { SCHEMES } from '../schemes';
import { applyWindowNormals } from '../windowNormals';
import { useEffect, useMemo, useState } from 'react';
import type {
  BlockId,
  EstateIndexEntry,
  EstatesIndexData,
  EstateSlug,
  FloorplanCoordsData,
  MergedUnit,
  SchemeCategory,
  SchemeId,
  StatusData,
  SunlightData,
  Register,
  UnitsData,
} from '../types';

interface EstateBundle {
  estateNames: MergedUnit['estateNames'];
  register: Register | null;
  sunlight: SunlightData | null;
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
  checkedAt: string;
  refreshFailed: boolean;
  indexLoading: boolean;
  estateLoading: boolean;
  error: string | null;
  estatesIndex: EstatesIndexData | null;
  schemes: Partial<Record<SchemeId, EstatesIndexData>>;
  activeScheme: SchemeId;
  activeSchemeIndex: EstatesIndexData | null;
  activeEstateMeta: EstateIndexEntry | null;
  unitsData: UnitsData | null;
  statusData: StatusData | null;
  floorplanCoords: FloorplanCoordsData | null;
  mergedUnits: MergedUnit[];
  unitsByKey: Map<string, MergedUnit>;
  stackSummaryByBlock: Record<BlockId, Map<number, StackSummary>>;
}

const ENGLISH_LOCATIONS: Record<string, [string, string]> = {
  'kai-yeung': ['Kai Tak', '8 Muk Wo Street'],
  'wui-hei': ['Kam Tin South', '1 Kam Yee Road'],
  'ying-fai': ['Tseung Kwan O', '16 Ying Yip Road'],
  'long-fung': ['Ping Shan', '18 Long Fung Street'],
  'yu-fung': ['Tung Chung Extension', '12 Wui Tung Street'],
  'hemma-sky': ['Kai Tak', '3 Muk Lai Street'],
  'hemma-sapphire': ['Anderson Road, Kwun Tong', '21 On Hei Street'],
};

function localizeIndex(json: EstatesIndexData, schemeId: SchemeId, category: SchemeCategory): EstatesIndexData {
  json.schemeId = schemeId;
  json.category = category;
  for (const court of json.estates) {
    court.schemeId = court.schemeId ?? schemeId;
    if (english) {
      court.name = court.nameEn;
      [court.district, court.address] = ENGLISH_LOCATIONS[court.slug] ?? [court.district, court.address];
      court.pageUrl = court.pageUrl.replace('/tc/', '/en/');
      if (court.salesBrochureUrl.includes('/tc/')) {
        court.salesBrochureUrl = court.salesBrochureUrl.replace('/tc/', '/en/');
      }
      if (court.lastUpdatedText.includes('價單')) {
        court.lastUpdatedText = court.lastUpdatedText.replace('價單', 'Price List');
      }
    }
  }
  return json;
}

export function useEstateData(activeSlug: EstateSlug | null): UseEstateDataResult {
  const [indexLoading, setIndexLoading] = useState(true);
  const [estateLoading, setEstateLoading] = useState(Boolean(activeSlug));
  const [error, setError] = useState<string | null>(null);
  const [schemes, setSchemes] = useState<Partial<Record<SchemeId, EstatesIndexData>>>({});
  const [bundle, setBundle] = useState<EstateBundle | null>(null);
  const [checkedAt, setCheckedAt] = useState('');
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [poll, setPoll] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let timer: number;
    async function loadIndex() {
      try {
        const base = import.meta.env.BASE_URL;
        const responses = await Promise.all(
          SCHEMES.map(async (cfg) => {
            const res = await fetch(base + cfg.dataPath, { cache: 'no-store' }).catch(() => null);
            return { cfg, res };
          }),
        );
        const nextSchemes: Partial<Record<SchemeId, EstatesIndexData>> = {};
        for (const { cfg, res } of responses) {
          if (!res?.ok) {
            if (cfg.required) throw new Error(t('overviewLoadFailed'));
            continue;
          }
          const parsed = (await res.json().catch(() => null)) as EstatesIndexData | null;
          if (!parsed?.estates?.length) {
            if (cfg.required) throw new Error(t('overviewIncomplete'));
            continue;
          }
          nextSchemes[cfg.id] = localizeIndex(parsed, cfg.id, cfg.category);
        }
        if (cancelled) return;
        setSchemes(old => (JSON.stringify(old) === JSON.stringify(nextSchemes) ? old : nextSchemes));
        setCheckedAt(new Date().toLocaleTimeString('en-GB', {timeZone:'Asia/Hong_Kong'}));
        setPoll(n => n+1);
      } catch {
        if (!cancelled) {
          setRefreshFailed(true);
          setError(t('overviewRefreshFailed'));
        }
      } finally {
        if (!cancelled) {
          setIndexLoading(false);
          timer = window.setTimeout(loadIndex, 300000);
        }
      }
    }
    loadIndex();
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, []);

  const estatesIndex = useMemo<EstatesIndexData | null>(() => {
    const list = SCHEMES.map((s) => schemes[s.id]).filter((s): s is EstatesIndexData => Boolean(s));
    if (!list.length) return null;
    const all = list.flatMap(s => s.estates);
    const latest = list.reduce((a, b) => (b.lastUpdatedIso > a.lastUpdatedIso ? b : a));
    return {
      scheme: list[0].scheme,
      lastUpdatedText: latest.lastUpdatedText,
      lastUpdatedIso: latest.lastUpdatedIso,
      totalUnits: all.reduce((n, e) => n + e.totalUnits, 0),
      totalAvailable: all.reduce((n, e) => n + e.totalAvailable, 0),
      totalSold: all.reduce((n, e) => n + e.totalSold, 0),
      totalSelected: all.reduce((n, e) => n + (e.totalSelected ?? 0), 0),
      estates: all,
    };
  }, [schemes]);

  const activeEstateMeta = activeSlug ? estatesIndex?.estates.find(e => e.slug === activeSlug) ?? null : null;
  const activeScheme: SchemeId = activeEstateMeta?.schemeId ?? (activeSlug?.startsWith('hemma-') ? 'hkhs2026' : 'hos2025');
  const activeSchemeIndex = schemes[activeScheme] ?? schemes.hos2025 ?? null;
  const hasCurrent = Boolean(activeSlug && bundle?.unitsData.slug === activeSlug);
  useEffect(() => {
    if (!activeEstateMeta) {
      setEstateLoading(false);
      return;
    }
    let cancelled = false;
    if (!hasCurrent) setEstateLoading(true);
    loadBundle(activeEstateMeta).then(loaded => {
      if (cancelled) return;
      setBundle(loaded);
      setRefreshFailed(false);
      setError(null);
    }).catch(() => {
      if (cancelled) return;
      setRefreshFailed(true);
      setError(t('refreshRetry'));
    }).finally(() => { if (!cancelled) setEstateLoading(false); });
    return () => { cancelled = true; };
  }, [activeEstateMeta, hasCurrent, poll]);

  const current = activeSlug && bundle?.unitsData.slug === activeSlug ? bundle : null;
  const { mergedUnits, unitsByKey, stackSummaryByBlock } = useMemo(
    () => mergeBundle(current, activeEstateMeta),
    [current, activeEstateMeta],
  );

  return {
    checkedAt, refreshFailed, indexLoading,
    estateLoading,
    error,
    estatesIndex,
    schemes,
    activeScheme,
    activeSchemeIndex,
    activeEstateMeta,
    unitsData: current?.unitsData ?? null,
    statusData: current?.statusData ?? null,
    floorplanCoords: current?.floorplanCoords ?? null,
    mergedUnits,
    unitsByKey,
    stackSummaryByBlock,
  };
}

// Share in-flight loads between the map and catalogue. Evict failed versions.
const bundles = new Map<EstateSlug, {revision?: string; request: Promise<EstateBundle>}>();
function loadBundle(meta: EstateIndexEntry) {
  const cached = bundles.get(meta.slug);
  if (cached && cached.revision === meta.revision) return cached.request;
  const request = fetchBundle(meta).catch(err => {
    if (bundles.get(meta.slug)?.request === request) bundles.delete(meta.slug);
    throw err;
  });
  bundles.set(meta.slug, {revision: meta.revision, request});
  return request;
}

async function fetchBundle({slug: activeSlug, revision}: EstateIndexEntry) {
  const base = import.meta.env.BASE_URL;
  const prefix = `${base}data/estates/${activeSlug}`;
  const version = '?v=' + (revision ?? 'legacy');
  const [uRes, sRes, fRes, registerRes, sunRes] = await Promise.all([
    fetch(`${prefix}/units.json`),
    fetch(`${prefix}/status.json` + version),
    fetch(`${prefix}/floorplan_coords.json`),
    fetch(`${prefix}/transactions.json` + version).catch(() => null),
    fetch(`${prefix}/sunlight.json`).catch(() => null),
  ]);
  if (!uRes.ok || !sRes.ok || !fRes.ok) {
    throw new Error(english ? `Cannot load ${activeSlug} data.` : `無法讀取 ${activeSlug} 屋苑資料檔。`);
  }
  const [unitsData, statusData, floorplanCoords] = (await Promise.all([
    uRes.json(),
    sRes.json(),
    fRes.json(),
  ])) as [UnitsData, StatusData, FloorplanCoordsData];


  const estateNames = { 'zh-HK': unitsData.estate, en: unitsData.estateEn };
  if (english) unitsData.estate = unitsData.estateEn;
  applyWindowNormals(activeSlug, floorplanCoords);
  if (statusData.slug !== activeSlug || unitsData.units.some(u => !statusData.units[u.id])) {
    throw new Error(t('salesIncomplete'));
  }
  const register: Register | null = registerRes?.ok ? await registerRes.json().catch(() => null) : null;
  const sunlight: SunlightData | null = sunRes?.ok ? await sunRes.json().catch(() => null) : null;
  if (!register) bundles.delete(activeSlug);
  const loaded: EstateBundle = { estateNames, unitsData, statusData, floorplanCoords, register, sunlight };
  return loaded;
}

function mergeBundle(bundle: EstateBundle | null, meta?: EstateIndexEntry | null) {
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
      const status = statusData.units[u.id];
      const coord = floorplanCoords.blocks?.[u.block]?.units?.[String(u.unit)];
      const transactions = bundle.register?.units[u.id];
      // A register can lag a cancellation and subsequent resale.
      const history = statusData.history?.[u.id];
      const reopened = history?.filter(event => event.status === 'available').at(-1);
      const active = transactions?.filter(row => !row.cancelled &&
        (!reopened || row.date >= reopened.asOf.slice(0,10)));
      const sunTuple = bundle.sunlight?.units?.[u.id];
      const sunlight = sunTuple
        ? {
            summerAm: sunTuple[0],
            summerPm: sunTuple[1],
            equinoxPm: sunTuple[2],
            winterAm: sunTuple[3],
            winterPm: sunTuple[4],
            grade: sunTuple[5],
          }
        : undefined;
      const item: MergedUnit = {
        transactions,
        transaction: (status === 'sold' || status === 'selected') && active?.length === 1 ? active[0] : undefined,
        registerUrl: bundle.register?.sourceUrl || undefined,
        history,
        ...u,
        slug: unitsData.slug as EstateSlug,
        schemeId: meta?.schemeId ?? (unitsData.slug.startsWith('hemma-') ? 'hkhs2026' : 'hos2025'),
        blockStyle: meta?.blockStyle ?? (unitsData.slug.startsWith('hemma-') ? 'tower' : 'block'),
        flatStyle: meta?.flatStyle ?? (u.unitLabel ? 'letter' : 'number'),
        estate: unitsData.estate,
        estateNames: bundle.estateNames,
        status,
        positionDir: coord?.positionDir || '',
        windowDir: coord?.windowDir || '',
        orientation: coord?.orientation || t('pendingAnnotation'),
        viewNote: coord?.viewNote || '',
        sunlight,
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

export function useCatalogue(index: EstatesIndexData | null, enabled: boolean, checkedAt: string) {
  const [units, setUnits] = useState<MergedUnit[] | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!enabled || !index) return;
    let cancelled = false;
    setError(false);
    Promise.all(index.estates.map(async estate => mergeBundle(await loadBundle(estate), estate).mergedUnits))
      .then(groups => { if (!cancelled) setUnits(groups.flat()); })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [index, enabled, retry, checkedAt]);
  return { units, error, retry: () => setRetry(n => n + 1) };
}

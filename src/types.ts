export type BlockId = string;
export type SchemeCategory = 'hos' | 'hkhs' | 'gsh' | 'private';
export type SchemeId = 'hos2025' | 'hkhs2026';
export type EstateSlug =
  | 'kai-yeung'
  | 'wui-hei'
  | 'ying-fai'
  | 'long-fung'
  | 'yu-fung'
  | 'hemma-sky'
  | 'hemma-sapphire';
export type UnitStatus = 'available' | 'sold' | 'selected';
export type FloorplanMode = 'floor' | 'heatmap' | 'estate';
export type StatusFilter = 'all' | UnitStatus;
export type AreaCategory = 'all' | 'studio' | 'oneBed' | 'twoBed' | 'threeBed';
export type BlockStyle = 'block' | 'tower';
export type FlatStyle = 'number' | 'letter';

export interface PriceListRef {
  no: number;
  date: string;
  url: string;
}

export interface EstateIndexEntry {
  statusFailed?: boolean;
  registerFailed?: boolean;
  revision?: string;
  totalSelected?: number;
  slug: EstateSlug;
  schemeId?: SchemeId;
  name: string;
  nameEn: string;
  district: string;
  address: string;
  pageUrl: string;
  priceListUrl: string;
  salesBrochureUrl: string;
  blocks: BlockId[];
  blockStyle?: BlockStyle;
  flatStyle?: FlatStyle;
  salesMode?: 'dailyText' | 'register';
  salesStarted?: boolean;
  priceLists?: PriceListRef[];
  totalUnits: number;
  totalAvailable: number;
  totalSold: number;
  lastUpdatedText: string;
  lastUpdatedIso: string;
}

export interface EstatesIndexData {
  scheme: string;
  schemeEn?: string;
  schemeId?: SchemeId;
  category?: SchemeCategory;
  lastUpdatedText: string;
  lastUpdatedIso: string;
  totalUnits: number;
  totalAvailable: number;
  totalSold: number;
  totalSelected?: number;
  estates: EstateIndexEntry[];
}

export interface UnitPriceRecord {
  id: string;
  block: BlockId;
  floor: number;
  unit: number;
  unitLabel?: string;
  areaSqm: number;
  areaSqft: number;
  price: number;
  pricePerSqm: number;
  pricePerSqft: number;
  priceListNo?: number;
  priceListPage?: number;
}

export interface BlockMeta {
  totalUnits: number;
  floors: number[];
  unitNumbers: number[];
}

export interface UnitsData {
  slug: string;
  estate: string;
  estateEn: string;
  district: string;
  address: string;
  scheme: string;
  priceListNo: number;
  priceListDate: string;
  sourceUrl: string;
  totalUnits: number;
  blocks: Record<BlockId, BlockMeta>;
  units: UnitPriceRecord[];
}

export interface BlockStatusSummary {
  available: number;
  sold: number;
  total: number;
  sourceUrl: string;
  lastUpdatedIso: string;
}

export interface StatusData {
  slug: string;
  estate: string;
  scheme: string;
  lastUpdatedText: string;
  lastUpdatedIso: string;
  fetchedAtIso: string;
  totalUnits: number;
  totalAvailable: number;
  totalSold: number;
  quotas: Record<string, number>;
  blocks: Record<BlockId, BlockStatusSummary>;
  units: Record<string, UnitStatus>;
  history?: Record<string, {status: UnitStatus; asOf: string}[]>;
}

export interface FloorplanUnitCoord {
  points: [number, number][];
  labelPoint?: [number, number];
  positionDir?: string;
  windowDir?: string;
  windowPoint?: [number, number];
  windowBearing?: number;
  orientation: string;
  viewNote: string;
}

export type FloorplanVariantKind = 'podium' | 'band' | 'roof';

export interface FloorplanVariant {
  minFloor: number;
  maxFloor: number;
  kind?: FloorplanVariantKind;
  label: string;
  image: string;
  removedUnits: number[];
  width?: number;
  height?: number;
  compassAngle?: number;
  units?: Record<string, FloorplanUnitCoord>;
}

export interface BlockFloorplanConfig {
  image: string;
  width: number;
  height: number;
  compassAngle: number;
  units: Record<string, FloorplanUnitCoord>;
  floorVariants?: FloorplanVariant[];
}

export interface FloorplanCoordsData {
  isPlaceholder: boolean;
  note?: string;
  blocks: Record<BlockId, BlockFloorplanConfig>;
}

export interface Transaction {
  date: string;
  cancelled?: string;
  price: number;
  page: number;
}

export interface Register {
  sourceUrl: string;
  units: Record<string, Transaction[]>;
}

export type WestSunGrade = 0 | 1 | 2 | 3;

export interface UnitSunlight {
  summerAm: number;
  summerPm: number;
  equinoxPm: number;
  winterAm: number;
  winterPm: number;
  grade: WestSunGrade;
}

export interface SunlightData {
  version: number;
  stepMin: number;
  dates: { summer: string; equinox: string; winter: string };
  units: Record<string, [number, number, number, number, number, WestSunGrade]>;
}

export type PoiCategory = 'transit' | 'daily' | 'school' | 'leisure' | 'nuisance';

export interface PoiItem {
  id: string;
  name: string;
  category: PoiCategory;
  lat: number;
  lng: number;
  distanceM: number;
  walkMin: number;
}

export interface EstatePoisData {
  slug: EstateSlug;
  schoolNet: {
    primaryCode: string;
    districtZh: string;
    districtEn: string;
  };
  nearestNoiseRoute: {
    name: string;
    distanceM: number;
  } | null;
  items: PoiItem[];
}

export interface MergedUnit extends UnitPriceRecord {
  transaction?: Transaction;
  registerUrl?: string;
  history?: {status: UnitStatus; asOf: string}[];
  transactions?: Transaction[];
  slug: EstateSlug;
  schemeId?: SchemeId;
  estate: string;
  blockStyle?: BlockStyle;
  flatStyle?: FlatStyle;
  estateNames: { "zh-HK": string; en: string };
  status: UnitStatus;
  positionDir: string;
  windowDir: string;
  orientation: string;
  viewNote: string;
  sunlight?: UnitSunlight;
}

export type SortColumn = 'floor' | 'unit' | 'areaSqft' | 'price' | 'pricePerSqft' | 'status' | 'saleDate' | 'westSun';
export type SortDirection = 'ascending' | 'descending';

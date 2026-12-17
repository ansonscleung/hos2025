export type BlockId = string;
export type EstateSlug = 'kai-yeung' | 'wui-hei' | 'ying-fai' | 'long-fung' | 'yu-fung';
export type UnitStatus = 'available' | 'sold' | 'selected';
export type FloorplanMode = 'floor' | 'heatmap' | 'estate';
export type StatusFilter = 'all' | UnitStatus;
export type AreaCategory = 'all' | 'studio' | 'oneBed' | 'twoBed';

export interface EstateIndexEntry {
  statusFailed?: boolean;
  registerFailed?: boolean;
  revision?: string;
  totalSelected?: number;
  slug: EstateSlug;
  name: string;
  nameEn: string;
  district: string;
  address: string;
  pageUrl: string;
  priceListUrl: string;
  salesBrochureUrl: string;
  blocks: BlockId[];
  totalUnits: number;
  totalAvailable: number;
  totalSold: number;
  lastUpdatedText: string;
  lastUpdatedIso: string;
}

export interface EstatesIndexData {
  scheme: string;
  lastUpdatedText: string;
  lastUpdatedIso: string;
  totalUnits: number;
  totalAvailable: number;
  totalSold: number;
  estates: EstateIndexEntry[];
}

export interface UnitPriceRecord {
  id: string;
  block: BlockId;
  floor: number;
  unit: number;
  areaSqm: number;
  areaSqft: number;
  price: number;
  pricePerSqm: number;
  pricePerSqft: number;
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

export interface MergedUnit extends UnitPriceRecord {
  transaction?: Transaction;
  registerUrl?: string;
  history?: {status: UnitStatus; asOf: string}[];
  transactions?: Transaction[];
  slug: EstateSlug;
  estate: string;
  estateNames: { "zh-HK": string; en: string };
  status: UnitStatus;
  positionDir: string;
  windowDir: string;
  orientation: string;
  viewNote: string;
}

export type SortColumn = 'floor' | 'unit' | 'areaSqft' | 'price' | 'pricePerSqft' | 'status' | 'saleDate';
export type SortDirection = 'ascending' | 'descending';

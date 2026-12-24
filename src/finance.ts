import type { SchemeCategory, SchemeId } from './types';

export type BuyerProfile = 'hosGreen' | 'hosWhite' | 'hkhs' | 'private';
export type AffordabilityTier = 'comfortable' | 'tight' | 'over';
export type BindingConstraint = 'cash' | 'income' | 'both' | 'none';

export interface BudgetSettings {
  enabled: boolean;
  profile: BuyerProfile;
  monthlyIncome: number;
  existingDebt: number;
  cashOnHand: number;
  ltvPct: number;
  annualRatePct: number;
  years: number;
  useMip: boolean;
  mipDiscountPct: number;
  financeMip: boolean;
  legalFee: number;
  renoBudget: number;
  agencyFeePct: number;
  mgmtFeePerSqft: number;
  maxDsrPct: number;
}

export interface ProfilePreset {
  maxLtvPct: number;
  defaultLtvPct: number;
  maxYears: number;
  defaultLegalFee: number;
  defaultMgmtPerSqft: number;
  supportsMip: boolean;
}

export const PROFILE_PRESETS: Record<BuyerProfile, ProfilePreset> = {
  hosGreen: {
    maxLtvPct: 95,
    defaultLtvPct: 95,
    maxYears: 30,
    defaultLegalFee: 10000,
    defaultMgmtPerSqft: 2.2,
    supportsMip: false,
  },
  hosWhite: {
    maxLtvPct: 90,
    defaultLtvPct: 90,
    maxYears: 30,
    defaultLegalFee: 10000,
    defaultMgmtPerSqft: 2.2,
    supportsMip: false,
  },
  hkhs: {
    maxLtvPct: 90,
    defaultLtvPct: 90,
    maxYears: 30,
    defaultLegalFee: 10000,
    defaultMgmtPerSqft: 3.8,
    supportsMip: false,
  },
  private: {
    maxLtvPct: 90,
    defaultLtvPct: 90,
    maxYears: 30,
    defaultLegalFee: 12000,
    defaultMgmtPerSqft: 4.8,
    supportsMip: true,
  },
};

export const DEFAULT_BUDGET: BudgetSettings = {
  enabled: false,
  profile: 'hosWhite',
  monthlyIncome: 55000,
  existingDebt: 0,
  cashOnHand: 600000,
  ltvPct: 90,
  annualRatePct: 3.5,
  years: 30,
  useMip: true,
  mipDiscountPct: 35,
  financeMip: true,
  legalFee: 10000,
  renoBudget: 0,
  agencyFeePct: 0,
  mgmtFeePerSqft: 2.5,
  maxDsrPct: 50,
};

export function defaultProfileForScheme(
  schemeId?: SchemeId,
  category?: SchemeCategory,
): BuyerProfile {
  if (schemeId === 'hkhs2026' || category === 'hkhs') return 'hkhs';
  if (category === 'private') return 'private';
  return 'hosWhite';
}

export function maxLtvForPrice(
  price: number,
  profile: BuyerProfile,
  useMip: boolean,
): number {
  if (profile === 'hosGreen') return 95;
  if (profile === 'hosWhite' || profile === 'hkhs') return 90;
  if (!useMip) return 70;
  if (price <= 0) return 90;
  if (price <= 10_000_000) return 90;
  if (price <= 11_250_000) return Math.min(90, (9_000_000 / price) * 100);
  if (price <= 15_000_000) return 80;
  if (price <= 17_150_000) return Math.min(80, (12_000_000 / price) * 100);
  return 70;
}

/**
 * HK Ad Valorem Stamp Duty — Scale 2 (2025/26 Budget, effective 26 Feb 2025).
 * Property value <= HK$4,000,000 attracts a flat HK$100 duty.
 */
export function calcStampDuty(price: number): number {
  if (price <= 0) return 0;
  if (price <= 4_000_000) return 100;
  if (price <= 4_323_780) return Math.ceil(100 + (price - 4_000_000) * 0.2);
  if (price <= 4_500_000) return Math.ceil(price * 0.015);
  if (price <= 4_935_480) return Math.ceil(67_500 + (price - 4_500_000) * 0.1);
  if (price <= 6_000_000) return Math.ceil(price * 0.0225);
  if (price <= 6_642_860) return Math.ceil(135_000 + (price - 6_000_000) * 0.1);
  if (price <= 9_000_000) return Math.ceil(price * 0.03);
  if (price <= 10_080_000) return Math.ceil(270_000 + (price - 9_000_000) * 0.1);
  if (price <= 20_000_000) return Math.ceil(price * 0.0375);
  if (price <= 21_739_120) return Math.ceil(750_000 + (price - 20_000_000) * 0.1);
  return Math.ceil(price * 0.0425);
}

/**
 * Approximate HKMC single-premium Mortgage Insurance Programme (MIP) fee
 * for salaried first-time private property buyers.
 */
export function calcMipPremium(
  baseLoan: number,
  effectiveLtvPct: number,
  years: number,
  discountPct: number,
  profile: BuyerProfile,
  useMip: boolean,
): number {
  if (profile !== 'private' || !useMip || effectiveLtvPct <= 70 || baseLoan <= 0) {
    return 0;
  }
  const bucket = years <= 20 ? 0 : years <= 25 ? 1 : 2;
  let ratePct: number;
  if (effectiveLtvPct <= 75) {
    ratePct = [1.1, 1.25, 1.35][bucket];
  } else if (effectiveLtvPct <= 80) {
    ratePct = [1.75, 1.98, 2.15][bucket];
  } else if (effectiveLtvPct <= 85) {
    ratePct = [2.63, 2.93, 3.13][bucket];
  } else {
    ratePct = [3.7, 4.1, 4.35][bucket];
  }
  const factor = Math.max(0, Math.min(1, 1 - discountPct / 100));
  return Math.round((baseLoan * ratePct * factor) / 100);
}

export function calcMonthlyMortgage(
  loanAmount: number,
  annualRatePct: number,
  years: number,
): number {
  if (loanAmount <= 0 || years <= 0) return 0;
  const r = annualRatePct / 100 / 12;
  const n = years * 12;
  if (r <= 0) return loanAmount / n;
  const factor = Math.pow(1 + r, n);
  return (loanAmount * r * factor) / (factor - 1);
}

export interface PurchaseBreakdown {
  price: number;
  effectiveLtvPct: number;
  maxAllowedLtvPct: number;
  downPayment: number;
  baseLoan: number;
  mipPremium: number;
  totalLoan: number;
  stampDuty: number;
  legalFee: number;
  renoBudget: number;
  agencyFee: number;
  upfrontCash: number;
  monthlyMortgage: number;
  monthlyMortgagePlus1: number;
  monthlyMortgagePlus2: number;
  estMgmtFee: number;
  dsrPct: number;
  cashGap: number;
  canAffordCash: boolean;
  canAffordIncome: boolean;
  tier: AffordabilityTier;
}

export function calcPurchaseBreakdown(
  price: number,
  areaSqft: number,
  settings: BudgetSettings,
): PurchaseBreakdown {
  const safePrice = Math.max(0, price);
  const maxAllowedLtvPct = maxLtvForPrice(safePrice, settings.profile, settings.useMip);
  const effectiveLtvPct = Math.max(0, Math.min(settings.ltvPct, maxAllowedLtvPct));
  const baseLoan = Math.round((safePrice * effectiveLtvPct) / 100);
  const downPayment = Math.round(safePrice - baseLoan);
  const stampDuty = calcStampDuty(safePrice);
  const mipPremium = calcMipPremium(
    baseLoan,
    effectiveLtvPct,
    settings.years,
    settings.mipDiscountPct,
    settings.profile,
    settings.useMip,
  );
  const totalLoan = baseLoan + (settings.financeMip ? mipPremium : 0);
  const agencyFee = Math.round((safePrice * Math.max(0, settings.agencyFeePct)) / 100);
  const legalFee = Math.max(0, Math.round(settings.legalFee));
  const renoBudget = Math.max(0, Math.round(settings.renoBudget));
  const upfrontCash =
    downPayment + stampDuty + legalFee + renoBudget + agencyFee + (settings.financeMip ? 0 : mipPremium);

  const monthlyMortgage = Math.round(
    calcMonthlyMortgage(totalLoan, settings.annualRatePct, settings.years),
  );
  const monthlyMortgagePlus1 = Math.round(
    calcMonthlyMortgage(totalLoan, settings.annualRatePct + 1, settings.years),
  );
  const monthlyMortgagePlus2 = Math.round(
    calcMonthlyMortgage(totalLoan, settings.annualRatePct + 2, settings.years),
  );
  const estMgmtFee = Math.round(Math.max(0, areaSqft) * Math.max(0, settings.mgmtFeePerSqft));

  const dsrPct =
    settings.monthlyIncome > 0
      ? ((monthlyMortgage + Math.max(0, settings.existingDebt)) / settings.monthlyIncome) * 100
      : 0;
  const cashGap = upfrontCash - settings.cashOnHand;
  const canAffordCash = settings.cashOnHand <= 0 ? true : upfrontCash <= settings.cashOnHand;
  const canAffordIncome = settings.monthlyIncome <= 0 ? true : dsrPct <= settings.maxDsrPct;

  let tier: AffordabilityTier = 'comfortable';
  if (!canAffordCash || !canAffordIncome) {
    tier = 'over';
  } else if (
    (settings.cashOnHand > 0 && upfrontCash > settings.cashOnHand * 0.9) ||
    (settings.monthlyIncome > 0 && dsrPct > settings.maxDsrPct * 0.85)
  ) {
    tier = 'tight';
  }

  return {
    price: safePrice,
    effectiveLtvPct,
    maxAllowedLtvPct,
    downPayment,
    baseLoan,
    mipPremium,
    totalLoan,
    stampDuty,
    legalFee,
    renoBudget,
    agencyFee,
    upfrontCash,
    monthlyMortgage,
    monthlyMortgagePlus1,
    monthlyMortgagePlus2,
    estMgmtFee,
    dsrPct,
    cashGap,
    canAffordCash,
    canAffordIncome,
    tier,
  };
}

export interface AffordabilityResult {
  maxPrice: number;
  cashLimitedMax: number;
  incomeLimitedMax: number;
  bindingConstraint: BindingConstraint;
  breakdown: PurchaseBreakdown;
}

const SOLVER_UPPER_BOUND = 30_000_000;
const SOLVER_STEP = 1_000;

function binarySearchMaxPrice(predicate: (price: number) => boolean): number {
  if (!predicate(SOLVER_STEP)) return 0;
  if (predicate(SOLVER_UPPER_BOUND)) return SOLVER_UPPER_BOUND;
  let lo = 0;
  let hi = Math.floor(SOLVER_UPPER_BOUND / SOLVER_STEP);
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (predicate(mid * SOLVER_STEP)) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo * SOLVER_STEP;
}

export function solveMaxAffordablePrice(settings: BudgetSettings): AffordabilityResult {
  const cashLimitedMax =
    settings.cashOnHand <= 0
      ? SOLVER_UPPER_BOUND
      : binarySearchMaxPrice((p) => calcPurchaseBreakdown(p, 400, settings).upfrontCash <= settings.cashOnHand);

  const incomeLimitedMax =
    settings.monthlyIncome <= 0
      ? SOLVER_UPPER_BOUND
      : binarySearchMaxPrice((p) => calcPurchaseBreakdown(p, 400, settings).dsrPct <= settings.maxDsrPct);

  const maxPrice = Math.min(cashLimitedMax, incomeLimitedMax);

  let bindingConstraint: BindingConstraint = 'none';
  if (settings.cashOnHand <= 0 && settings.monthlyIncome <= 0) {
    bindingConstraint = 'none';
  } else if (settings.cashOnHand <= 0) {
    bindingConstraint = 'income';
  } else if (settings.monthlyIncome <= 0) {
    bindingConstraint = 'cash';
  } else if (Math.abs(cashLimitedMax - incomeLimitedMax) <= 10_000) {
    bindingConstraint = 'both';
  } else if (cashLimitedMax < incomeLimitedMax) {
    bindingConstraint = 'cash';
  } else {
    bindingConstraint = 'income';
  }

  return {
    maxPrice,
    cashLimitedMax,
    incomeLimitedMax,
    bindingConstraint,
    breakdown: calcPurchaseBreakdown(maxPrice, 400, settings),
  };
}

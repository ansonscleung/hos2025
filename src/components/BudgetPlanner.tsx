import { ArrowRight, Calculator, CheckCircle2, Info, Search } from 'lucide-react';
import { useMemo } from 'react';
import { ESTATE_COLORS } from '../estateColors';
import {
  PROFILE_PRESETS,
  solveMaxAffordablePrice,
  type BudgetSettings,
  type BuyerProfile,
} from '../finance';
import { compactPrice, t } from '../i18n';
import type { EstatesIndexData, EstateSlug, MergedUnit } from '../types';

export interface BudgetPlannerProps {
  budget: BudgetSettings;
  onChangeBudget: (next: BudgetSettings) => void;
  estatesIndex: EstatesIndexData | null;
  units: MergedUnit[] | null;
  loadingCatalogue: boolean;
  onApplyToSearch: (maxPriceWan: number, estateSlug?: EstateSlug) => void;
}

const PROFILE_OPTIONS: {
  id: BuyerProfile;
  labelKey: 'profileHosGreen' | 'profileHosWhite' | 'profileHkhs' | 'profilePrivate';
  noteKey: 'profileHosGreenNote' | 'profileHosWhiteNote' | 'profileHkhsNote' | 'profilePrivateNote';
}[] = [
  { id: 'hosGreen', labelKey: 'profileHosGreen', noteKey: 'profileHosGreenNote' },
  { id: 'hosWhite', labelKey: 'profileHosWhite', noteKey: 'profileHosWhiteNote' },
  { id: 'hkhs', labelKey: 'profileHkhs', noteKey: 'profileHkhsNote' },
  { id: 'private', labelKey: 'profilePrivate', noteKey: 'profilePrivateNote' },
];

export default function BudgetPlanner({
  budget,
  onChangeBudget,
  estatesIndex,
  units,
  loadingCatalogue,
  onApplyToSearch,
}: BudgetPlannerProps) {
  const result = useMemo(() => solveMaxAffordablePrice(budget), [budget]);
  const preset = PROFILE_PRESETS[budget.profile];
  const { breakdown, maxPrice, cashLimitedMax, incomeLimitedMax, bindingConstraint } = result;
  const maxPriceWan = Math.floor(maxPrice / 10000);

  function patch(change: Partial<BudgetSettings>) {
    onChangeBudget({ ...budget, ...change });
  }

  function selectProfile(profile: BuyerProfile) {
    const p = PROFILE_PRESETS[profile];
    patch({
      profile,
      ltvPct: p.defaultLtvPct,
      legalFee: p.defaultLegalFee,
      mgmtFeePerSqft: p.defaultMgmtPerSqft,
      years: Math.min(budget.years, p.maxYears),
      useMip: p.supportsMip ? true : budget.useMip,
    });
  }

  const bindingText = {
    cash: t('bindingCash'),
    income: t('bindingIncome'),
    both: t('bindingBoth'),
    none: t('bindingNone'),
  }[bindingConstraint];

  const estateStats = useMemo(() => {
    if (!estatesIndex?.estates?.length) return [];
    const bySlug = new Map<EstateSlug, MergedUnit[]>();
    for (const u of units ?? []) {
      if (u.status !== 'available') continue;
      const list = bySlug.get(u.slug);
      if (list) list.push(u);
      else bySlug.set(u.slug, [u]);
    }
    return estatesIndex.estates.map((est) => {
      const avail = bySlug.get(est.slug) ?? [];
      const affordable = maxPrice > 0 ? avail.filter((u) => u.price <= maxPrice) : [];
      const cheapest = avail.length
        ? avail.reduce((min, u) => (u.price < min.price ? u : min), avail[0])
        : null;
      const pct = avail.length > 0 ? Math.round((affordable.length / avail.length) * 100) : 0;
      return {
        est,
        availCount: avail.length,
        affordableCount: affordable.length,
        cheapestPrice: cheapest?.price ?? null,
        pct,
      };
    });
  }, [estatesIndex, units, maxPrice]);

  const totalAffordable = useMemo(
    () => estateStats.reduce((sum, row) => sum + row.affordableCount, 0),
    [estateStats],
  );

  return (
    <main className="space-y-4">
      <section className="pick-panel space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold sm:text-xl">
              <Calculator className="h-5 w-5 text-[var(--accent)]" aria-hidden="true" />
              <span>{t('budgetTitle')}</span>
            </h1>
            <p className="mt-1 text-xs text-[var(--text-muted)]">{t('budgetSubtitle')}</p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)] px-3 py-1.5 text-xs font-semibold">
            <input
              type="checkbox"
              checked={budget.enabled}
              onChange={(e) => patch({ enabled: e.target.checked })}
            />
            <span>{t('budgetCapActive')}</span>
          </label>
        </div>

        {/* Buyer Profile Switcher */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label={t('budgetTitle')}>
          {PROFILE_OPTIONS.map((opt) => {
            const active = budget.profile === opt.id;
            const noteKey = opt.noteKey;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => selectProfile(opt.id)}
                className={`cursor-pointer rounded-xl border p-3 text-left transition-colors ${
                  active
                    ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-page)] hover:border-[var(--accent)]'
                }`}
                style={active ? { backgroundColor: 'var(--accent-soft)' } : undefined}
              >
                <div className="text-sm font-bold">{t(opt.labelKey)}</div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">{t(noteKey)}</div>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left: Inputs */}
          <div className="space-y-3 lg:col-span-7">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="flex flex-col gap-1 text-xs font-medium">
                <span className="text-[var(--text-muted)]">{t('monthlyIncome')}</span>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={budget.monthlyIncome || ''}
                  onChange={(e) => patch({ monthlyIncome: Math.max(0, Number(e.target.value) || 0) })}
                  className="pick-input w-full text-sm font-semibold tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium">
                <span className="text-[var(--text-muted)]">{t('existingDebt')}</span>
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={budget.existingDebt || ''}
                  onChange={(e) => patch({ existingDebt: Math.max(0, Number(e.target.value) || 0) })}
                  className="pick-input w-full text-sm font-semibold tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium">
                <span className="text-[var(--text-muted)]">{t('cashOnHand')}</span>
                <input
                  type="number"
                  min={0}
                  step={10000}
                  value={budget.cashOnHand || ''}
                  onChange={(e) => patch({ cashOnHand: Math.max(0, Number(e.target.value) || 0) })}
                  className="pick-input w-full text-sm font-semibold tabular-nums"
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <label className="flex flex-col gap-1 text-xs font-medium">
                <span className="text-[var(--text-muted)]">{t('ltvRatio')}</span>
                <input
                  type="number"
                  min={10}
                  max={preset.maxLtvPct}
                  step={1}
                  value={budget.ltvPct}
                  onChange={(e) =>
                    patch({ ltvPct: Math.max(10, Math.min(preset.maxLtvPct, Number(e.target.value) || 70)) })
                  }
                  className="pick-input w-full text-sm font-semibold tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium">
                <span className="text-[var(--text-muted)]">{t('annualRate')}</span>
                <input
                  type="number"
                  min={0}
                  max={12}
                  step={0.05}
                  value={budget.annualRatePct}
                  onChange={(e) =>
                    patch({ annualRatePct: Math.max(0, Math.min(12, Number(e.target.value) || 0)) })
                  }
                  className="pick-input w-full text-sm font-semibold tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium">
                <span className="text-[var(--text-muted)]">{t('loanYears')}</span>
                <input
                  type="number"
                  min={5}
                  max={preset.maxYears}
                  step={1}
                  value={budget.years}
                  onChange={(e) =>
                    patch({ years: Math.max(5, Math.min(preset.maxYears, Number(e.target.value) || 30)) })
                  }
                  className="pick-input w-full text-sm font-semibold tabular-nums"
                />
              </label>
            </div>

            <details className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-page)] p-3 text-xs">
              <summary className="cursor-pointer font-semibold">{t('advancedCostsAndMip')}</summary>
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[var(--text-muted)]">{t('legalFeeLabel')}</span>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={budget.legalFee}
                    onChange={(e) => patch({ legalFee: Math.max(0, Number(e.target.value) || 0) })}
                    className="pick-input w-full tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[var(--text-muted)]">{t('renoBudgetLabel')}</span>
                  <input
                    type="number"
                    min={0}
                    step={10000}
                    value={budget.renoBudget}
                    onChange={(e) => patch({ renoBudget: Math.max(0, Number(e.target.value) || 0) })}
                    className="pick-input w-full tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[var(--text-muted)]">{t('agencyFeeLabel')}</span>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    step={0.1}
                    value={budget.agencyFeePct}
                    onChange={(e) => patch({ agencyFeePct: Math.max(0, Math.min(5, Number(e.target.value) || 0)) })}
                    className="pick-input w-full tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[var(--text-muted)]">{t('mgmtFeeLabel')}</span>
                  <input
                    type="number"
                    min={0}
                    max={15}
                    step={0.1}
                    value={budget.mgmtFeePerSqft}
                    onChange={(e) => patch({ mgmtFeePerSqft: Math.max(0, Number(e.target.value) || 0) })}
                    className="pick-input w-full tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[var(--text-muted)]">{t('maxDsrLabel')}</span>
                  <input
                    type="number"
                    min={20}
                    max={65}
                    step={1}
                    value={budget.maxDsrPct}
                    onChange={(e) => patch({ maxDsrPct: Math.max(20, Math.min(65, Number(e.target.value) || 50)) })}
                    className="pick-input w-full tabular-nums"
                  />
                </label>
              </div>
              {preset.supportsMip && (
                <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-[var(--border-subtle)] pt-3">
                  <label className="inline-flex items-center gap-1.5 font-medium">
                    <input
                      type="checkbox"
                      checked={budget.useMip}
                      onChange={(e) => patch({ useMip: e.target.checked })}
                    />
                    <span>{t('enableMip')}</span>
                  </label>
                  {budget.useMip && (
                    <>
                      <label className="inline-flex items-center gap-1.5">
                        <span className="text-[var(--text-muted)]">{t('mipDiscountLabel')}</span>
                        <input
                          type="number"
                          min={0}
                          max={50}
                          step={5}
                          value={budget.mipDiscountPct}
                          onChange={(e) =>
                            patch({ mipDiscountPct: Math.max(0, Math.min(50, Number(e.target.value) || 0)) })
                          }
                          className="pick-input w-16 tabular-nums"
                        />
                      </label>
                      <label className="inline-flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={budget.financeMip}
                          onChange={(e) => patch({ financeMip: e.target.checked })}
                        />
                        <span>{t('financeMipLabel')}</span>
                      </label>
                    </>
                  )}
                </div>
              )}
            </details>

            <p className="flex items-start gap-1.5 text-[11px] text-[var(--text-muted)]">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t('budgetDisclaimer')}</span>
            </p>
          </div>

          {/* Right: Live Result Card */}
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-muted)] p-4 lg:col-span-5">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--text-muted)]">{t('maxAffordablePrice')}</p>
              <div className="flex flex-wrap items-baseline gap-2">
                <strong className="text-3xl font-extrabold tracking-tight text-[var(--accent)] tabular-nums">
                  {maxPrice > 0 ? `HK$${maxPrice.toLocaleString()}` : 'HK$0'}
                </strong>
                {maxPrice > 0 && (
                  <span className="text-sm font-semibold text-[var(--text-muted)]">
                    ({compactPrice(maxPrice)})
                  </span>
                )}
              </div>
              <p className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-card)] px-2.5 py-1 text-xs font-semibold">
                <CheckCircle2 className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                <span>{bindingText}</span>
              </p>

              <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg bg-[var(--surface-card)] p-2">
                  <dt className="text-[var(--text-muted)]">{t('cashCapLabel')}</dt>
                  <dd className="mt-0.5 font-bold tabular-nums">{compactPrice(cashLimitedMax)}</dd>
                </div>
                <div className="rounded-lg bg-[var(--surface-card)] p-2">
                  <dt className="text-[var(--text-muted)]">{t('incomeCapLabel')}</dt>
                  <dd className="mt-0.5 font-bold tabular-nums">{compactPrice(incomeLimitedMax)}</dd>
                </div>
                <div className="rounded-lg bg-[var(--surface-card)] p-2">
                  <dt className="text-[var(--text-muted)]">{t('quickDownPayment')} ({(100 - breakdown.effectiveLtvPct).toFixed(1).replace(/\.0$/, '')}%)</dt>
                  <dd className="mt-0.5 font-bold tabular-nums">HK${breakdown.downPayment.toLocaleString()}</dd>
                </div>
                <div className="rounded-lg bg-[var(--surface-card)] p-2">
                  <dt className="text-[var(--text-muted)]">
                    {t('stampDutyLabel')}
                    {maxPrice > 0 && maxPrice <= 4_000_000 && (
                      <span className="block text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                        {t('stampDutyHundredNote')}
                      </span>
                    )}
                  </dt>
                  <dd className="mt-0.5 font-bold tabular-nums">HK${breakdown.stampDuty.toLocaleString()}</dd>
                </div>
                {breakdown.mipPremium > 0 && (
                  <div className="col-span-2 rounded-lg bg-[var(--surface-card)] p-2">
                    <dt className="text-[var(--text-muted)]">
                      {t('mipPremiumLabel')} {budget.financeMip ? `(${t('mipRolledIn')})` : ''}
                    </dt>
                    <dd className="mt-0.5 font-bold tabular-nums">HK${breakdown.mipPremium.toLocaleString()}</dd>
                  </div>
                )}
                <div className="rounded-lg bg-[var(--surface-card)] p-2">
                  <dt className="text-[var(--text-muted)]">{t('upfrontCashTotal')}</dt>
                  <dd className="mt-0.5 font-bold tabular-nums">HK${breakdown.upfrontCash.toLocaleString()}</dd>
                </div>
                <div className="rounded-lg bg-[var(--surface-card)] p-2">
                  <dt className="text-[var(--text-muted)]">{t('monthlyRepaymentLabel')} ({breakdown.dsrPct.toFixed(1)}% DSR)</dt>
                  <dd className="mt-0.5 font-bold tabular-nums">HK${breakdown.monthlyMortgage.toLocaleString()}</dd>
                </div>
                <div className="rounded-lg bg-[var(--surface-card)] p-2">
                  <dt className="text-[var(--text-muted)]">{t('ratePlusOne')}</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums">HK${breakdown.monthlyMortgagePlus1.toLocaleString()}</dd>
                </div>
                <div className="rounded-lg bg-[var(--surface-card)] p-2">
                  <dt className="text-[var(--text-muted)]">{t('ratePlusTwo')}</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums">HK${breakdown.monthlyMortgagePlus2.toLocaleString()}</dd>
                </div>
              </dl>
            </div>

            <button
              type="button"
              disabled={maxPriceWan <= 0}
              onClick={() => onApplyToSearch(maxPriceWan)}
              className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-bold text-[var(--accent-text)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              <span>
                {t('applyBudgetToSearch')}
                {units ? ` (${totalAffordable})` : ''}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* Per-Estate Affordability Overview */}
      <section className="pick-panel space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold">{t('estateAffordabilityTitle')}</h2>
          {loadingCatalogue && !units && (
            <span className="text-xs text-[var(--text-muted)]">{t('budgetLoadingCatalogue')}</span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {estateStats.map(({ est, availCount, affordableCount, cheapestPrice, pct }) => {
            const brandHex = ESTATE_COLORS[est.slug]?.hex ?? '#2563eb';
            return (
              <div
                key={est.slug}
                className="flex flex-col justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-page)] p-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold">
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: brandHex }}
                        aria-hidden="true"
                      />
                      {est.name}
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)]">{est.district}</span>
                  </div>
                  <div className="mt-2 flex items-baseline justify-between text-xs">
                    <span className="text-[var(--text-muted)]">{t('affordableCountLabel')}</span>
                    <strong className="text-sm tabular-nums text-[var(--accent)]">
                      {units ? `${affordableCount} / ${availCount}` : '—'}
                    </strong>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${pct}%`, backgroundColor: brandHex }}
                    />
                  </div>
                  <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                    {cheapestPrice !== null
                      ? `${t('cheapestAvailable')}: ${compactPrice(cheapestPrice)}`
                      : t('noBudgetUnitsAffordable')}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={maxPriceWan <= 0 || affordableCount === 0}
                  onClick={() => onApplyToSearch(maxPriceWan, est.slug)}
                  className="pick-btn w-full justify-center disabled:opacity-40"
                >
                  <span>{t('filterThisEstate')}</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </main>
  );
}

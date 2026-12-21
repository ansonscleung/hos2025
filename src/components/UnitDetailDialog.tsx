import { t, english, formatAddress, compactPrice } from '../i18n';
import {
  calcPurchaseBreakdown,
  DEFAULT_BUDGET,
  defaultProfileForScheme,
  PROFILE_PRESETS,
  type BudgetSettings,
  type BuyerProfile,
} from '../finance';
import { StarButton } from './Shortlist';
import { keyOf } from '../selection';
import { unitType } from '../unitType';
import { Calculator, Check, Compass, ExternalLink, Eye, Link2, MapPin, Ruler, Sun, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { EstateIndexEntry, EstateSlug, MergedUnit, WestSunGrade } from '../types';

interface UnitDetailDialogProps {
  estateSlug: EstateSlug;
  estateMeta?: EstateIndexEntry | null;
  showPlan?: (unit: MergedUnit) => void;
  showMap: (unit: MergedUnit) => void;
  saved: Set<string>;
  toggle: (unit: MergedUnit) => void;
  estateName: string;
  unit: MergedUnit | null;
  sameStackUnits: MergedUnit[];
  onClose: () => void;
  onSelectUnit: (unit: MergedUnit) => void;
  budget?: BudgetSettings;
  onOpenBudget?: () => void;
  onOpenStudio?: (unit: MergedUnit) => void;
  onOpenWindowView?: (unit: MergedUnit) => void;
}

const PROFILE_TABS: { id: BuyerProfile; key: 'profileHosGreen' | 'profileHosWhite' | 'profileHkhs' | 'profilePrivate' }[] = [
  { id: 'hosGreen', key: 'profileHosGreen' },
  { id: 'hosWhite', key: 'profileHosWhite' },
  { id: 'hkhs', key: 'profileHkhs' },
  { id: 'private', key: 'profilePrivate' },
];

const WEST_SUN_META: Record<WestSunGrade, { key: 'westSunGrade0' | 'westSunGrade1' | 'westSunGrade2' | 'westSunGrade3'; cls: string }> = {
  0: { key: 'westSunGrade0', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200' },
  1: { key: 'westSunGrade1', cls: 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-200' },
  2: { key: 'westSunGrade2', cls: 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200' },
  3: { key: 'westSunGrade3', cls: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-200' },
};

function formatHours(min: number) {
  return (min / 60).toFixed(1) + t('hoursUnit');
}

export function UnitDetailDialog({
  estateSlug,
  estateMeta,
  showPlan, showMap, saved, toggle,
  estateName,
  unit,
  sameStackUnits,
  onClose,
  onSelectUnit,
  budget,
  onOpenBudget,
  onOpenStudio,
  onOpenWindowView,
}: UnitDetailDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  const baseBudget = budget ?? DEFAULT_BUDGET;
  const [simProfile, setSimProfile] = useState<BuyerProfile>('hosWhite');
  const [simLtv, setSimLtv] = useState<number>(90);
  const [simRate, setSimRate] = useState<number>(baseBudget.annualRatePct);
  const [simYears, setSimYears] = useState<number>(baseBudget.years);

  useEffect(() => {
    setCopied(false);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    if (unit) {
      const autoProfile = defaultProfileForScheme(unit.schemeId);
      const useProfile = budget?.enabled ? budget.profile : autoProfile;
      const preset = PROFILE_PRESETS[useProfile];
      setSimProfile(useProfile);
      setSimLtv(budget?.enabled ? Math.min(budget.ltvPct, preset.maxLtvPct) : preset.defaultLtvPct);
      setSimRate(baseBudget.annualRatePct);
      setSimYears(Math.min(baseBudget.years, preset.maxYears));
    }
  }, [unit?.id, unit?.schemeId, budget?.enabled, budget?.profile, budget?.ltvPct, baseBudget.annualRatePct, baseBudget.years]);

  function handleCopyDeepLink() {
    if (!unit) return;
    const url = new URL(window.location.href);
    url.search = '';
    url.searchParams.set('estate', estateSlug);
    url.searchParams.set('block', unit.block);
    url.searchParams.set('floor', String(unit.floor));
    url.searchParams.set('unit', unit.unitLabel ?? String(unit.unit));
    const deepLink = url.toString();

    const finish = () => {
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
    };

    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(deepLink).then(finish).catch(() => {
        const ta = document.createElement('textarea');
        ta.value = deepLink;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        finish();
      });
    } else {
      const ta = document.createElement('textarea');
      ta.value = deepLink;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      finish();
    }
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (unit && !dialog.open) {
      dialog.showModal();
    } else if (!unit && dialog.open) {
      dialog.close();
    }
  }, [unit]);

  // Fallback for browsers without <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    const outside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = outside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && outside(e)) dialog.close();
    };

    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const simSettings: BudgetSettings = useMemo(() => {
    const preset = PROFILE_PRESETS[simProfile];
    return {
      ...baseBudget,
      profile: simProfile,
      ltvPct: Math.min(simLtv, preset.maxLtvPct),
      annualRatePct: simRate,
      years: Math.min(simYears, preset.maxYears),
      legalFee: budget?.enabled ? baseBudget.legalFee : preset.defaultLegalFee,
      mgmtFeePerSqft: budget?.enabled ? baseBudget.mgmtFeePerSqft : preset.defaultMgmtPerSqft,
    };
  }, [baseBudget, budget?.enabled, simProfile, simLtv, simRate, simYears]);

  const breakdown = useMemo(
    () => (unit ? calcPurchaseBreakdown(unit.price, unit.areaSqft, simSettings) : null),
    [unit, simSettings],
  );

  const lastChange = unit?.history?.at(-1);
  const isAvail = unit?.status === 'available';
  const matchedPriceList = unit?.priceListNo
    ? estateMeta?.priceLists?.find((pl) => pl.no === unit.priceListNo)
    : undefined;
  const priceListPdfUrl = matchedPriceList?.url ?? estateMeta?.priceListUrl;
  const simPreset = PROFILE_PRESETS[simProfile];

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="unit-dialog-title"
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
    >
      {unit && breakdown && (
        <div className="p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
            <div>
              <span
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold"
                style={{
                  backgroundColor: isAvail ? 'var(--avail-bg)' : 'var(--sold-bg)',
                  color: isAvail ? 'var(--avail-fg)' : 'var(--sold-fg)',
                }}
              >
                <span aria-hidden="true">{isAvail ? '✓' : unit.status === 'selected' ? '◷' : '✕'}</span>
                <span>{isAvail ? t('availableForSelection') : unit.status === 'selected' ? t('selected') : t('soldFlat')}</span>
              </span>
              {showPlan && <button className="pick-btn mx-1" onClick={() => showPlan(unit)}>{t('viewFloorPlan')}</button>}
              <StarButton unit={unit} saved={saved.has(keyOf(unit))} toggle={toggle} />
              <h1 id="unit-dialog-title" className="mt-1.5 text-xl font-bold">
                {formatAddress({ ...unit, estate: estateName })}
              </h1>
              {unit.status === 'selected' && (
                <p className="mt-1 max-w-md text-sm text-[var(--text-muted)]">
                  {t('selectedFlatNotice')}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyDeepLink}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                title={t('copyDirectLink')}
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    <span className="text-emerald-700 dark:text-emerald-300">{t('linkCopied')}</span>
                  </>
                ) : (
                  <>
                    <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('copyFlatLink')}</span>
                  </>
                )}
              </button>
              <form method="dialog">
                <button
                  type="submit"
                  value="close"
                  aria-label={t('closeDialog')}
                  autoFocus
                  className="cursor-pointer rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-muted)] hover:text-[var(--text-main)]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </form>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-[var(--surface-muted)] p-3">
              <p className="text-xs text-[var(--text-muted)]">{t('flatPrice')}</p>
              <p className="mt-0.5 text-lg font-bold text-[var(--accent)]">
                HK${unit.price.toLocaleString()}
              </p>
              {unit.priceListNo && priceListPdfUrl && (
                <a
                  href={`${priceListPdfUrl}${unit.priceListPage ? `#page=${unit.priceListPage}` : ''}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-0.5 inline-flex items-center gap-1 text-xs text-[var(--accent)] hover:underline"
                >
                  {t('priceListNoPrefix')}{unit.priceListNo}{t('priceListNoSuffix')}
                  {unit.priceListPage ? ` · p.${unit.priceListPage}` : ''}
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
            </div>
            <div className="rounded-lg bg-[var(--surface-muted)] p-3">
              <p className="text-xs text-[var(--text-muted)]">{t('saleableArea')}</p>
              <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-lg font-bold">
                {unit.areaSqft} {t('squareFeet')}
                <span className="text-xs font-medium">{unitType(unit.areaSqft).label}</span>
              </p>
              <p className="text-xs text-[var(--text-muted)]">{unit.areaSqm} {t('squareMetres')}</p>
            </div>
            <div className="col-span-2 rounded-lg bg-[var(--surface-muted)] p-3 sm:col-span-1">
              <p className="text-xs text-[var(--text-muted)]">{t('averagePricePerSqFt')}</p>
              <p className="mt-0.5 text-lg font-bold">${unit.pricePerSqft.toLocaleString()}{t('perSqFt')}</p>
              <p className="text-xs text-[var(--text-muted)]">
                ${unit.pricePerSqm.toLocaleString()}/m²
              </p>
            </div>
          </div>

          {(onOpenStudio || onOpenWindowView) && (
            <div className="mt-3 flex flex-wrap gap-2">
              {onOpenStudio && (
                <button
                  type="button"
                  className="pick-btn"
                  onClick={() => onOpenStudio(unit)}
                >
                  <Ruler className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('openFurnitureStudio')}</span>
                </button>
              )}
              {onOpenWindowView && (
                <button
                  type="button"
                  className="pick-btn"
                  onClick={() => onOpenWindowView(unit)}
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('openWindowView3d')}</span>
                </button>
              )}
            </div>
          )}

          {(unit.status === 'sold' || !!unit.transactions?.length || !!unit.history?.length) && (
            <section className="mt-4 space-y-2 rounded-lg border border-[var(--border-subtle)] p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">{t('transactionHistory')}</h2>
                {unit.registerUrl && <a className="text-xs text-[var(--accent)] hover:underline"
                  href={unit.registerUrl + '#page=' + (unit.transaction?.page ?? unit.transactions?.at(-1)?.page ?? 1)}
                  target="_blank" rel="noreferrer">{t('registerOfTransactions')}</a>}
              </div>
              {unit.status === 'sold' && (unit.transaction ?
                <dl className="grid grid-cols-2 gap-2">
                  <div><dt className="text-xs text-[var(--text-muted)]">{t('agreementDate')}</dt>
                    <dd className="font-semibold">{unit.transaction.date}</dd></div>
                  <div><dt className="text-xs text-[var(--text-muted)]">{t('transactionPrice')}</dt>
                    <dd className="font-semibold">HK${unit.transaction.price.toLocaleString()}</dd></div>
                </dl> : <p>{unit.registerUrl ? t('transactionPending') : t('historyUnavailable')}</p>)}
              {lastChange?.status === 'sold' && unit.status === 'sold' &&
                <p className="text-xs">{t('firstRecordedSold')}　{lastChange.asOf.slice(0,16).replace('T',' ')}{t('hongKongTimeSuffix')}</p>}
              {unit.transactions?.filter(tr => tr.cancelled).map(row =>
                <p key={row.date + '-' + row.cancelled} className="text-xs">{
                  t('cancelledAgreement', { date: row.date, cancelled: row.cancelled! })
                }</p>)}
              {!!unit.history?.length && <details className="text-xs text-[var(--text-muted)]">
                <summary className="cursor-pointer">{t('statusHistory')}</summary>
                {unit.history.map((event, i) => <p key={i}>{event.asOf.slice(0,16).replace('T',' ')}　
                  {{ sold: t('sold'), selected: t('selected'), available: t('availableAgain') }[event.status]}</p>)}
                <p>{t('statusTimeNote')}</p>
              </details>}
            </section>
          )}

          {/* Orientation & View */}
          <div className="mt-4 rounded-lg border border-[var(--border-subtle)] p-3 text-sm">
            <div className="flex flex-wrap items-center gap-1.5 font-semibold">
              <Compass className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              <span>{t('orientationAndPosition')}</span>
              <button type="button" className="pick-btn ml-auto" onClick={() => showMap(unit)}>
                <MapPin size={14} aria-hidden="true" />{t('viewOnMap')}
              </button>
            </div>
            <dl className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="rounded-md bg-[var(--surface-muted)] px-3 py-2 text-xs">
                <dt className="text-[var(--text-muted)]">{t('livingRoomWindows')}</dt>
                <dd className="mt-0.5 text-sm font-bold text-[var(--accent)]">
                  {unit.windowDir || unit.orientation}
                </dd>
              </div>
              <div className="rounded-md bg-[var(--surface-muted)] px-3 py-2 text-xs">
                <dt className="text-[var(--text-muted)]">{t('liftLobbyPosition')}</dt>
                <dd className="mt-0.5 text-sm font-bold">
                  {unit.positionDir ? english ? unit.positionDir + ' side' : `大廈${unit.positionDir}面` : '—'}
                </dd>
              </div>
            </dl>
            <p className="mt-2 text-xs text-[var(--text-muted)]">{t('orientationNote')}</p>
            {unit.viewNote && (
              <p className="mt-2 text-xs text-[var(--text-muted)]">{unit.viewNote}</p>
            )}
          </div>

          {/* Seasonal Sunlight & West-Sun Card */}
          {unit.sunlight && (
            <div className="mt-4 rounded-lg border border-[var(--border-subtle)] p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-1.5 font-bold">
                  <Sun className="h-4 w-4 text-amber-500" aria-hidden="true" />
                  <span>{t('seasonalSunlightTitle')}</span>
                </h2>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${WEST_SUN_META[unit.sunlight.grade].cls}`}>
                  {t(WEST_SUN_META[unit.sunlight.grade].key)}
                </span>
              </div>
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                {[
                  { label: t('summerSolsticeLabel'), am: unit.sunlight.summerAm, pm: unit.sunlight.summerPm },
                  { label: t('equinoxLabel'), am: null, pm: unit.sunlight.equinoxPm },
                  { label: t('winterSolsticeLabel'), am: unit.sunlight.winterAm, pm: unit.sunlight.winterPm },
                ].map((row) => (
                  <div key={row.label} className="rounded-md bg-[var(--surface-muted)] p-2">
                    <div className="font-semibold">{row.label}</div>
                    {row.am !== null && (
                      <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                        <span>{t('morningSunLabel')}</span>
                        <span className="font-semibold text-[var(--text-main)] tabular-nums">{formatHours(row.am)}</span>
                      </div>
                    )}
                    <div className="mt-0.5 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                      <span>{t('afternoonWestSunLabel')}</span>
                      <span className="font-bold text-amber-700 dark:text-amber-300 tabular-nums">{formatHours(row.pm)}</span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-card)]">
                      <div
                        className="h-full rounded-full bg-amber-500"
                        style={{ width: `${Math.min(100, (row.pm / 360) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-[var(--text-muted)]">{t('sunlightScoreNote')}</p>
            </div>
          )}

          {/* Interactive Mortgage & Upfront Cost Breakdown */}
          <div className="mt-4 rounded-lg border border-[var(--border-subtle)] p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 font-bold">
                <Calculator className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                <span>{t('mortgageEstimate')}</span>
              </h2>
              {onOpenBudget && (
                <button
                  type="button"
                  onClick={onOpenBudget}
                  className="cursor-pointer font-semibold text-[var(--accent)] hover:underline"
                >
                  {t('editBudget')}
                </button>
              )}
            </div>

            <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={t('mortgageEstimate')}>
              {PROFILE_TABS.map((tab) => {
                const active = simProfile === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      const p = PROFILE_PRESETS[tab.id];
                      setSimProfile(tab.id);
                      setSimLtv(p.defaultLtvPct);
                      setSimYears(Math.min(simYears, p.maxYears));
                    }}
                    className="pick-btn text-[11px]"
                  >
                    {t(tab.key)}
                  </button>
                );
              })}
            </div>

            <div className="mt-2 grid grid-cols-3 gap-2">
              <label className="flex flex-col gap-0.5">
                <span className="text-[11px] text-[var(--text-muted)]">{t('ltvRatio')}</span>
                <input
                  type="number"
                  min={10}
                  max={simPreset.maxLtvPct}
                  step={1}
                  value={simLtv}
                  onChange={(e) => setSimLtv(Math.max(10, Math.min(simPreset.maxLtvPct, Number(e.target.value) || 70)))}
                  className="pick-input w-full tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className="text-[11px] text-[var(--text-muted)]">{t('annualRate')}</span>
                <input
                  type="number"
                  min={0}
                  max={12}
                  step={0.05}
                  value={simRate}
                  onChange={(e) => setSimRate(Math.max(0, Math.min(12, Number(e.target.value) || 0)))}
                  className="pick-input w-full tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className="text-[11px] text-[var(--text-muted)]">{t('loanYears')}</span>
                <input
                  type="number"
                  min={5}
                  max={simPreset.maxYears}
                  step={1}
                  value={simYears}
                  onChange={(e) => setSimYears(Math.max(5, Math.min(simPreset.maxYears, Number(e.target.value) || 30)))}
                  className="pick-input w-full tabular-nums"
                />
              </label>
            </div>

            {breakdown.effectiveLtvPct < simLtv - 0.1 && (
              <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                {t('maxLtvApplied')} {breakdown.effectiveLtvPct.toFixed(1)}%
              </p>
            )}

            <dl className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
              <div className="rounded-md bg-[var(--surface-muted)] px-2.5 py-2">
                <dt className="text-[var(--text-muted)]">{t('quickDownPayment')} ({(100 - breakdown.effectiveLtvPct).toFixed(1).replace(/\.0$/, '')}%)</dt>
                <dd className="mt-0.5 font-bold tabular-nums">HK${breakdown.downPayment.toLocaleString()}</dd>
              </div>
              <div className="rounded-md bg-[var(--surface-muted)] px-2.5 py-2">
                <dt className="text-[var(--text-muted)]">{t('stampDutyLabel')}</dt>
                <dd className="mt-0.5 font-bold tabular-nums">
                  HK${breakdown.stampDuty.toLocaleString()}
                  {unit.price <= 4_000_000 && (
                    <span className="ml-1 text-[10px] text-emerald-700 dark:text-emerald-300">($100)</span>
                  )}
                </dd>
              </div>
              <div className="rounded-md bg-[var(--surface-muted)] px-2.5 py-2">
                <dt className="text-[var(--text-muted)]">{t('upfrontCashTotal')}</dt>
                <dd className="mt-0.5 font-bold text-[var(--accent)] tabular-nums">HK${breakdown.upfrontCash.toLocaleString()}</dd>
              </div>
              <div className="rounded-md bg-[var(--surface-muted)] px-2.5 py-2">
                <dt className="text-[var(--text-muted)]">{t('monthlyRepaymentLabel')}</dt>
                <dd className="mt-0.5 font-bold tabular-nums">HK${breakdown.monthlyMortgage.toLocaleString()}</dd>
              </div>
              <div className="rounded-md bg-[var(--surface-muted)] px-2.5 py-2">
                <dt className="text-[var(--text-muted)]">{t('ratePlusOne')}</dt>
                <dd className="mt-0.5 font-semibold tabular-nums">HK${breakdown.monthlyMortgagePlus1.toLocaleString()}</dd>
              </div>
              <div className="rounded-md bg-[var(--surface-muted)] px-2.5 py-2">
                <dt className="text-[var(--text-muted)]">{t('estMgmtFeeLabel')}</dt>
                <dd className="mt-0.5 font-semibold tabular-nums">HK${breakdown.estMgmtFee.toLocaleString()}</dd>
              </div>
            </dl>

            {breakdown.mipPremium > 0 && (
              <p className="mt-2 text-[11px] text-[var(--text-muted)]">
                {t('mipPremiumLabel')}: HK${breakdown.mipPremium.toLocaleString()} {simSettings.financeMip ? `(${t('mipRolledIn')})` : ''}
              </p>
            )}

            {budget && (budget.cashOnHand > 0 || budget.monthlyIncome > 0) && (
              <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-2">
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                    breakdown.tier === 'comfortable'
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200'
                      : breakdown.tier === 'tight'
                        ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200'
                        : 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-200'
                  }`}
                >
                  {breakdown.tier === 'comfortable' ? t('tierComfortable') : breakdown.tier === 'tight' ? t('tierTight') : t('tierOver')}
                </span>
                {budget.cashOnHand > 0 && (
                  <span className="text-[var(--text-muted)] tabular-nums">
                    {breakdown.cashGap > 0
                      ? `${t('cashShortfallLabel')} HK$${breakdown.cashGap.toLocaleString()}`
                      : `${t('cashSurplusLabel')} HK$${Math.abs(breakdown.cashGap).toLocaleString()}`}
                  </span>
                )}
                {budget.monthlyIncome > 0 && (
                  <span className="text-[var(--text-muted)] tabular-nums">
                    {t('dsrLabel')}: {breakdown.dsrPct.toFixed(1)}%
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Same Stack Floor Comparison */}
          <div className="mt-4">
            <h2 className="text-xs font-bold text-[var(--text-muted)]">
              {t('otherFloorsPrefix')}{formatAddress({ block: unit.block, unit: unit.unit, blockStyle: unit.blockStyle, flatStyle: unit.flatStyle })}{t('otherFloorsSuffix')}
            </h2>
            <div className="mt-2 flex max-h-40 flex-wrap gap-1.5 overflow-y-auto pr-1">
              {sameStackUnits.map((other) => {
                const isCurrent = other.id === unit.id;
                const otherAvail = other.status === 'available';
                return (
                  <button
                    key={other.id}
                    type="button"
                    onClick={() => onSelectUnit(other)}
                    className={`cursor-pointer rounded-md border px-2 py-1 text-xs font-medium ${
                      isCurrent
                        ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]'
                        : 'border-[var(--border-subtle)]'
                    }`}
                    style={{
                      backgroundColor: otherAvail ? 'var(--avail-bg)' : 'var(--sold-bg)',
                      color: otherAvail ? 'var(--avail-fg)' : 'var(--sold-fg)',
                    }}
                  >
                    {other.floor}{t('floorSuffix')} {otherAvail ? '✓' : other.status === 'selected' ? t('selected') : '✕'} {compactPrice(other.price)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-5 flex justify-end">
            <form method="dialog">
              <button
                type="submit"
                value="close"
                className="cursor-pointer rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-text)]"
              >
                {t('close')}
              </button>
            </form>
          </div>
        </div>
      )}
    </dialog>
  );
}

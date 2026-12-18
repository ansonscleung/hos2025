import { t, english, formatAddress, compactPrice } from '../i18n';
import { StarButton } from './Shortlist';
import { keyOf } from '../selection';
import { unitType } from '../unitType';
import { Check, Compass, ExternalLink, Link2, MapPin, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { EstateIndexEntry, EstateSlug, MergedUnit } from '../types';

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
}

function calcMonthlyMortgage(loanAmount: number, annualRate: number, years: number): number {
  const r = annualRate / 12;
  const n = years * 12;
  if (r <= 0) return loanAmount / n;
  return (loanAmount * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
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
}: UnitDetailDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setCopied(false);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, [unit?.id]);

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

  const lastChange = unit?.history?.at(-1);
  const isAvail = unit?.status === 'available';
  const isHkhs = unit?.schemeId === 'hkhs2026';
  const matchedPriceList = unit?.priceListNo
    ? estateMeta?.priceLists?.find((pl) => pl.no === unit.priceListNo)
    : undefined;
  const priceListPdfUrl = matchedPriceList?.url ?? estateMeta?.priceListUrl;
  const greenDown = unit ? Math.round(unit.price * 0.05) : 0;
  const whiteDown = unit ? Math.round(unit.price * 0.1) : 0;
  const greenMonthly = unit ? Math.round(calcMonthlyMortgage(unit.price * 0.95, 0.035, 30)) : 0;
  const whiteMonthly = unit ? Math.round(calcMonthlyMortgage(unit.price * 0.9, 0.035, 30)) : 0;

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
      {unit && (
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
              {showPlan && <button className="pick-btn mx-1" onClick={()=>showPlan(unit)}>{t('viewFloorPlan')}</button>}
              <StarButton unit={unit} saved={saved.has(keyOf(unit))} toggle={toggle}/>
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
              {unit.transactions?.filter(t=>t.cancelled).map(row=>
                <p key={row.date + '-' + row.cancelled} className="text-xs">{
                  t('cancelledAgreement', { date: row.date, cancelled: row.cancelled! })
                }</p>)}
              {!!unit.history?.length && <details className="text-xs text-[var(--text-muted)]">
                <summary className="cursor-pointer">{t('statusHistory')}</summary>
                {unit.history.map((event,i)=><p key={i}>{event.asOf.slice(0,16).replace('T',' ')}　
                  {{sold:t('sold'),selected:t('selected'),available:t('availableAgain')}[event.status]}</p>)}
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
                <MapPin size={14} aria-hidden="true"/>{t('viewOnMap')}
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
                  {unit.positionDir ? english ? unit.positionDir + " side" : `大廈${unit.positionDir}面` : '—'}
                </dd>
              </div>
            </dl>
            <p className="mt-2 text-xs text-[var(--text-muted)]">{t('orientationNote')}</p>
            {unit.viewNote && (
              <p className="mt-2 text-xs text-[var(--text-muted)]">{unit.viewNote}</p>
            )}
          </div>

          {/* Quick Mortgage Estimator */}
          <div className="mt-4 rounded-lg border border-[var(--border-subtle)] p-3">
            <h2 className="text-xs font-bold text-[var(--text-muted)]">
              {t('mortgageEstimate')}
            </h2>
            {isHkhs ? (
              <div className="mt-2 rounded-md bg-[var(--surface-muted)] px-3 py-2 text-xs">
                <p className="font-semibold">{t('hkhsMortgage')}</p>
                <p className="mt-0.5 text-[var(--text-muted)]">
                  {t('downPayment')}{whiteDown.toLocaleString()} {t('monthlyPayment')}{whiteMonthly.toLocaleString()}
                </p>
              </div>
            ) : (
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="rounded-md bg-[var(--surface-muted)] px-3 py-2 text-xs">
                  <p className="font-semibold">{t('greenFormMortgage')}</p>
                  <p className="mt-0.5 text-[var(--text-muted)]">
                    {t('downPayment')}{greenDown.toLocaleString()} {t('monthlyPayment')}{greenMonthly.toLocaleString()}
                  </p>
                </div>
                <div className="rounded-md bg-[var(--surface-muted)] px-3 py-2 text-xs">
                  <p className="font-semibold">{t('whiteFormMortgage')}</p>
                  <p className="mt-0.5 text-[var(--text-muted)]">
                    {t('downPayment')}{whiteDown.toLocaleString()} {t('monthlyPayment')}{whiteMonthly.toLocaleString()}
                  </p>
                </div>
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

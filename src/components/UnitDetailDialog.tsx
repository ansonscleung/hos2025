import { Compass, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { MergedUnit } from '../types';

interface UnitDetailDialogProps {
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
  estateName,
  unit,
  sameStackUnits,
  onClose,
  onSelectUnit,
}: UnitDetailDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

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

  const isAvail = unit?.status === 'available';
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
                <span aria-hidden="true">{isAvail ? '✓' : '✕'}</span>
                <span>{isAvail ? '未售可選' : '已售出'}</span>
              </span>
              <h1 id="unit-dialog-title" className="mt-1.5 text-xl font-bold">
                {estateName} {unit.block}座 {unit.floor}樓 {unit.unit}室
              </h1>
            </div>
            <form method="dialog">
              <button
                type="submit"
                value="close"
                aria-label="關閉視窗"
                autoFocus
                className="cursor-pointer rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </form>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-[var(--surface-muted)] p-3">
              <p className="text-xs text-[var(--text-muted)]">單位售價</p>
              <p className="mt-0.5 text-lg font-bold text-[var(--accent)]">
                HK${unit.price.toLocaleString()}
              </p>
            </div>
            <div className="rounded-lg bg-[var(--surface-muted)] p-3">
              <p className="text-xs text-[var(--text-muted)]">實用面積</p>
              <p className="mt-0.5 text-lg font-bold">{unit.areaSqft} 呎</p>
              <p className="text-xs text-[var(--text-muted)]">{unit.areaSqm} 平方米</p>
            </div>
            <div className="col-span-2 rounded-lg bg-[var(--surface-muted)] p-3 sm:col-span-1">
              <p className="text-xs text-[var(--text-muted)]">平均呎價</p>
              <p className="mt-0.5 text-lg font-bold">${unit.pricePerSqft.toLocaleString()}/呎</p>
              <p className="text-xs text-[var(--text-muted)]">
                ${unit.pricePerSqm.toLocaleString()}/m²
              </p>
            </div>
          </div>

          {/* Orientation & View */}
          <div className="mt-4 rounded-lg border border-[var(--border-subtle)] p-3 text-sm">
            <div className="flex items-center gap-1.5 font-semibold">
              <Compass className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              <span>座向：{unit.orientation}</span>
            </div>
            {unit.viewNote && (
              <p className="mt-1 text-xs text-[var(--text-muted)]">{unit.viewNote}</p>
            )}
          </div>

          {/* Quick Mortgage Estimator */}
          <div className="mt-4 rounded-lg border border-[var(--border-subtle)] p-3">
            <h2 className="text-xs font-bold text-[var(--text-muted)]">
              按揭首期與月供估算（以 3.5% 年利率、30 年還款期作參考）
            </h2>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="rounded-md bg-[var(--surface-muted)] px-3 py-2 text-xs">
                <p className="font-semibold">綠表（9成半按揭 · 5% 首期）</p>
                <p className="mt-0.5 text-[var(--text-muted)]">
                  首期：HK${greenDown.toLocaleString()} · 月供約 HK${greenMonthly.toLocaleString()}
                </p>
              </div>
              <div className="rounded-md bg-[var(--surface-muted)] px-3 py-2 text-xs">
                <p className="font-semibold">白表（9成按揭 · 10% 首期）</p>
                <p className="mt-0.5 text-[var(--text-muted)]">
                  首期：HK${whiteDown.toLocaleString()} · 月供約 HK${whiteMonthly.toLocaleString()}
                </p>
              </div>
            </div>
          </div>

          {/* Same Stack Floor Comparison */}
          <div className="mt-4">
            <h2 className="text-xs font-bold text-[var(--text-muted)]">
              同座同室（{unit.block}座 {unit.unit}室）各樓層情況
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
                    {other.floor}樓 {otherAvail ? '✓' : '✕'} ${(other.price / 10000).toFixed(0)}萬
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
                關閉
              </button>
            </form>
          </div>
        </div>
      )}
    </dialog>
  );
}

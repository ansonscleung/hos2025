import { Availability } from './Availability';
import { t, english, language, switchLanguage, statusCount } from '../i18n';
import { Building2 } from 'lucide-react';
import type { KeyboardEvent } from 'react';
import { ESTATE_COLORS } from '../estateColors';
import type { EstatesIndexData, EstateSlug } from '../types';

interface EstateSwitcherProps {
  estatesIndex: EstatesIndexData;
  activeSlug: EstateSlug;
  onSelectEstate: (slug: EstateSlug) => void;
}

export function EstateSwitcher({
  estatesIndex,
  activeSlug,
  onSelectEstate,
}: EstateSwitcherProps) {
  const estates = estatesIndex.estates;

  function handleKeyDown(e: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    let nextIdx = currentIndex;
    if (e.key === 'ArrowRight') nextIdx = (currentIndex + 1) % estates.length;
    else if (e.key === 'ArrowLeft') nextIdx = (currentIndex - 1 + estates.length) % estates.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = estates.length - 1;

    const target = estates[nextIdx];
    onSelectEstate(target.slug);
    document.getElementById(`estate-tab-${target.slug}`)?.focus();
  }

  return (
    <nav
      aria-label={t('courtSelection')}
      className="min-w-0 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-2 xl:flex xl:items-center xl:gap-4"
    >
      <div className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-2 xl:mb-0 xl:flex-col xl:items-start xl:gap-1 xl:pl-2">
        <div className="flex items-center gap-2">
          <Building2 className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
          <span className="text-xs font-bold tracking-wide text-[var(--text-muted)]">
            {t('courtOverview')}
          </span>
        </div>
        <div role="group" aria-label={english ? 'Language' : '語言'}
          className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)] p-0.5">
          {(['zh-HK', 'en'] as const).map(locale => (
            <button type="button" key={locale} lang={locale} aria-pressed={language === locale}
              onClick={() => switchLanguage(locale)}
              className="cursor-pointer rounded-md px-2 py-1 text-xs font-semibold leading-4 hover:bg-[var(--accent-soft)] aria-pressed:bg-[var(--accent)] aria-pressed:text-[var(--accent-text)] focus-visible:ring-2">
              {locale === 'en' ? 'English' : '繁體中文'}
            </button>
          ))}
        </div>
        <span className="text-xs font-semibold">
          <Availability overall count={estatesIndex.totalAvailable} total={estatesIndex.totalUnits}/>
        </span>
      </div>

      <div
        role="tablist"
        aria-label={t('chooseCourt')}
        className="flex flex-1 gap-2 overflow-x-auto"
      >
        {estates.map((est, idx) => {
          const isSelected = est.slug === activeSlug;
          const hasAvail = est.totalAvailable > 0;
          const brand = ESTATE_COLORS[est.slug];
          return (
            <button
              key={est.slug}
              id={`estate-tab-${est.slug}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => onSelectEstate(est.slug)}
              onKeyDown={(e) => handleKeyDown(e, idx)}
              style={
                isSelected
                  ? { borderColor: 'var(--accent)', backgroundColor: 'var(--accent-soft)' }
                  : undefined
              }
              className="flex shrink-0 cursor-pointer flex-col items-start rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-page)] px-3 py-1.5 sm:grow text-left transition-colors hover:border-[var(--accent)]"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: brand.hex }}
                    aria-hidden="true"
                  />
                  {est.district} · {est.blocks.length}{t('blockCountSuffix')}
                </span>
                <span
                  className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                  style={{
                    backgroundColor: hasAvail ? 'var(--avail-bg)' : 'var(--sold-bg)',
                    color: hasAvail ? 'var(--avail-fg)' : 'var(--sold-fg)',
                  }}
                >
                  <span aria-hidden="true">{hasAvail ? '✓' : '✕'}</span>
                  <span>{hasAvail ? statusCount(t('remaining'), est.totalAvailable) : t('soldOut')}</span>
                </span>
              </div>
              <span className="mt-0.5 text-base leading-5 font-bold">{est.name}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

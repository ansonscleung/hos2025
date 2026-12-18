import { Availability } from './Availability';
import { t, english, flatCount, updateTime } from '../i18n';
import { Building2, Clock, ExternalLink, Info, X } from 'lucide-react';
import { useState } from 'react';
import type { EstateIndexEntry, StatusData, UnitsData } from '../types';

interface HeaderStatsProps {
  checkedAt: string;
  estateMeta: EstateIndexEntry;
  unitsData: UnitsData;
  statusData: StatusData;
  isPlaceholderFloorplan: boolean;
}

export function HeaderStats({
  checkedAt, estateMeta,
  unitsData,
  statusData,
  isPlaceholderFloorplan,
}: HeaderStatsProps) {
  const [noticeDismissed, setNoticeDismissed] = useState(false);

  const remainPct =
    statusData.totalUnits > 0
      ? ((statusData.totalAvailable / statusData.totalUnits) * 100).toFixed(1)
      : '0.0';

  const onePersonQuota = statusData.quotas['一人申請者'];
  const isHkhs = estateMeta.schemeId === 'hkhs2026';
  const priceLists = estateMeta.priceLists?.length
    ? estateMeta.priceLists
    : [{ no: unitsData.priceListNo, date: unitsData.priceListDate, url: unitsData.sourceUrl }];
  const showStaleWarning =
    estateMeta.salesStarted !== false &&
    Date.now() - Date.parse(statusData.lastUpdatedIso) > 86400000;

  return (
    <header className="space-y-4">
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)]" style={{ borderTopWidth: '4px', borderTopColor: 'var(--accent)' }}>
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 px-4 py-2 sm:py-1.5 text-xs text-[var(--text-muted)]">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <div>
              <h1 className="flex items-center gap-1.5 text-2xl font-bold sm:text-[1.625rem] text-[var(--text-main)]">
                <Building2 size={18} className="text-[var(--accent)]"/>{unitsData.estate}
              </h1>
              <span>{estateMeta.address}</span>
            </div>
            <div>
              <div><Availability count={statusData.totalAvailable} total={statusData.totalUnits}/>
                {english ? ` (${remainPct}%)` : `（${remainPct}%）`}</div>
              {onePersonQuota !== undefined ? (
                <span>{!english && t('onePersonQuota')} <strong className="text-[var(--text-main)]">{onePersonQuota}</strong> {english ? t('onePersonQuota') : t('quotaSuffix')}</span>
              ) : isHkhs ? (
                <span>{estateMeta.salesStarted === false ? t('hkhsPreSaleNote') : t('hkhsRegisterNote')}</span>
              ) : (
                <span>{!english && t('onePersonQuota')} <strong className="text-[var(--text-main)]">—</strong> {english ? t('onePersonQuota') : t('quotaSuffix')}</span>
              )}
            </div>
            {Boolean(estateMeta.totalSelected) && <span>{english ? `${flatCount(estateMeta.totalSelected ?? 0)} selected` : `已選 ${estateMeta.totalSelected} 伙`}{t('selectedExcludingSales')}</span>}
            <span>{isHkhs ? t('hkhsSchemeScope') : t('schemeScope')}</span>
          </div>
          <div className="flex flex-col gap-1 sm:items-end">
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-main)]">
              <Clock size={14} className="text-[var(--accent)]"/>{t('officialUpdate')} {updateTime(statusData.lastUpdatedText)} {t('lastChecked')} {checkedAt}
            </span>
            <div className="flex flex-wrap gap-x-3 gap-y-1">
            <a
              href={estateMeta.pageUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 underline decoration-[var(--border-subtle)] underline-offset-2 hover:text-[var(--accent)]"
            >
              {isHkhs ? t('hkhsWebsite') : t('authorityWebsite')} <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
            {priceLists.map((pl, idx) => (
              <a
                key={pl.no ?? idx}
                href={pl.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 underline decoration-[var(--border-subtle)] underline-offset-2 hover:text-[var(--accent)]"
              >
                {t('priceList')} {pl.no}{english ? ' (' : '（'}{pl.date}{english ? ')' : '）'} <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            ))}
            <a
              href={estateMeta.salesBrochureUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 underline decoration-[var(--border-subtle)] underline-offset-2 hover:text-[var(--accent)]"
            >
              {t('salesBrochure')} <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
            </div>
          </div>
        </div>
      </div>

      {showStaleWarning && <p role="status" className="text-xs text-amber-600">{t('staleData')}</p>}
      {estateMeta.registerFailed && <p role="status" className="text-xs text-amber-600">{t('registerUpdateFailed')}</p>}
      {estateMeta.statusFailed && <p role="status" className="text-sm text-amber-600">{t('courtUpdateFailed')}</p>}
      {isPlaceholderFloorplan && !noticeDismissed && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-muted)] px-4 py-3 text-sm">
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
            <p className="m-0 text-[var(--text-muted)]">
              {t('samplePlanPrefix')} {unitsData.estate} {t('samplePlanInstructions')}{' '}
              <code className="rounded bg-[var(--surface-card)] px-1.5 py-0.5 text-xs">
                public/floorplans/{estateMeta.slug}/
              </code>
              {t('annotationToolPrefix')}{' '}
              <code className="rounded bg-[var(--surface-card)] px-1.5 py-0.5 text-xs">
                tools/floorplan-annotator.html
              </code>{' '}
              {t('traceInstructions')}{' '}
              <code className="rounded bg-[var(--surface-card)] px-1.5 py-0.5 text-xs">
                public/data/estates/{estateMeta.slug}/floorplan_coords.json
              </code>
              。
            </p>
          </div>
          <button
            type="button"
            onClick={() => setNoticeDismissed(true)}
            aria-label={t('dismiss')}
            className="shrink-0 rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-card)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </header>
  );
}

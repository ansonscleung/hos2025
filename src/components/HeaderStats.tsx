import { Building2, Clock, ExternalLink, Info, X } from 'lucide-react';
import { useState } from 'react';
import type { EstateIndexEntry, StatusData, UnitsData } from '../types';

interface HeaderStatsProps {
  estateMeta: EstateIndexEntry;
  unitsData: UnitsData;
  statusData: StatusData;
  isPlaceholderFloorplan: boolean;
}

export function HeaderStats({
  estateMeta,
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

  return (
    <header className="space-y-4">
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)]" style={{ borderTopWidth: '4px', borderTopColor: 'var(--accent)' }}>
      <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent)] px-3 py-1 text-xs font-semibold text-[var(--accent)]"
              style={{ backgroundColor: 'var(--accent-soft)' }}
            >
              <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
              {unitsData.district} · 居屋 2025
            </span>
            <span className="text-xs text-[var(--text-muted)]">
              {unitsData.address} · 價單第 {unitsData.priceListNo} 號（{unitsData.priceListDate}）
            </span>
          </div>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight sm:text-3xl">
            {unitsData.estate} 每日剩餘單位與互動平面圖
          </h1>
        </div>

        <div className="flex flex-col items-start gap-1.5 sm:items-end">
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-1.5 text-sm font-medium">
            <Clock className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            <span>官方更新：{statusData.lastUpdatedText}</span>
          </div>
          <div className="flex flex-wrap gap-3 text-xs text-[var(--text-muted)]">
            <a
              href={estateMeta.pageUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 underline decoration-[var(--border-subtle)] underline-offset-2 hover:text-[var(--accent)]"
            >
              房委會{unitsData.estate}主頁 <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
            <a
              href={unitsData.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 underline decoration-[var(--border-subtle)] underline-offset-2 hover:text-[var(--accent)]"
            >
              官方價單 PDF <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
            <a
              href={estateMeta.salesBrochureUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 underline decoration-[var(--border-subtle)] underline-offset-2 hover:text-[var(--accent)]"
            >
              售樓說明書 <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-t border-[var(--border-subtle)] px-4 py-2 text-xs text-[var(--text-muted)]">
        <span>本屋苑尚餘 <strong className="text-lg text-[var(--accent)]">{statusData.totalAvailable}</strong> / {statusData.totalUnits} 伙（{remainPct}%）</span>
        <span>一人申請者尚餘配額 <strong className="text-base text-[var(--text-main)]">{onePersonQuota ?? '—'}</strong> 個</span>
        <span className="sm:ml-auto">僅計居屋 2025，不含特設銷售</span>
      </div>
      </div>

      {isPlaceholderFloorplan && !noticeDismissed && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-muted)] px-4 py-3 text-sm">
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
            <p className="m-0 text-[var(--text-muted)]">
              目前顯示為 {unitsData.estate} 示意測試平面圖。你可從官方售樓說明書截圖並放入{' '}
              <code className="rounded bg-[var(--surface-card)] px-1.5 py-0.5 text-xs">
                public/floorplans/{estateMeta.slug}/
              </code>
              ，再用{' '}
              <code className="rounded bg-[var(--surface-card)] px-1.5 py-0.5 text-xs">
                tools/floorplan-annotator.html
              </code>{' '}
              標註真實多邊形座標後覆蓋{' '}
              <code className="rounded bg-[var(--surface-card)] px-1.5 py-0.5 text-xs">
                public/data/estates/{estateMeta.slug}/floorplan_coords.json
              </code>
              。
            </p>
          </div>
          <button
            type="button"
            onClick={() => setNoticeDismissed(true)}
            aria-label="關閉提示"
            className="shrink-0 rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-card)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </header>
  );
}

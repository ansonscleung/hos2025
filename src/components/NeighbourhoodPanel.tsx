import { Building2, Clock, GraduationCap, MapPin, Navigation, Route, TrainFront } from 'lucide-react';
import { useState } from 'react';
import { ESTATE_COMMUTE, WORK_HUBS } from '../data/commute';
import { english, t } from '../i18n';
import type { EstatePoisData, EstateSlug, PoiCategory, PoiItem } from '../types';

export const POI_CATEGORY_META: Record<
  PoiCategory,
  { labelKey: 'poiTransit' | 'poiDaily' | 'poiSchool' | 'poiLeisure' | 'poiNuisance'; color: string }
> = {
  transit: { labelKey: 'poiTransit', color: '#2563eb' },
  daily: { labelKey: 'poiDaily', color: '#d97706' },
  school: { labelKey: 'poiSchool', color: '#7c3aed' },
  leisure: { labelKey: 'poiLeisure', color: '#059669' },
  nuisance: { labelKey: 'poiNuisance', color: '#dc2626' },
};

const CATEGORIES: PoiCategory[] = ['transit', 'daily', 'school', 'leisure', 'nuisance'];

export interface NeighbourhoodPanelProps {
  slug: EstateSlug;
  pois: EstatePoisData | null;
  onFocusPoi?: (item: PoiItem) => void;
}

export function NeighbourhoodPanel({ slug, pois, onFocusPoi }: NeighbourhoodPanelProps) {
  const [activeCat, setActiveCat] = useState<PoiCategory>('transit');
  const commute = ESTATE_COMMUTE[slug];

  const schoolNet = pois?.schoolNet;
  const filteredPois = (pois?.items ?? []).filter((item) => item.category === activeCat);
  const maxMinutes = commute
    ? Math.max(...WORK_HUBS.map((h) => commute.hubs[h.id].minutes), 60)
    : 60;

  return (
    <section className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-page)] p-3 text-xs">
      {/* Quick Facts Strip */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {schoolNet && (
          <div className="flex items-start gap-2 rounded-lg bg-[var(--surface-card)] p-2.5">
            <GraduationCap className="mt-0.5 h-4 w-4 shrink-0 text-violet-600" aria-hidden="true" />
            <div>
              <p className="text-[11px] text-[var(--text-muted)]">{t('schoolNetLabel')}</p>
              <p className="font-bold">
                {english ? `Net ${schoolNet.primaryCode}` : `${schoolNet.primaryCode}${t('schoolNetSuffix')}`}
                <span className="ml-1 font-normal text-[var(--text-muted)]">
                  · {english ? schoolNet.districtEn : schoolNet.districtZh}
                </span>
              </p>
            </div>
          </div>
        )}
        {commute && (
          <div className="flex items-start gap-2 rounded-lg bg-[var(--surface-card)] p-2.5">
            <TrainFront className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
            <div>
              <p className="text-[11px] text-[var(--text-muted)]">{t('nearestMtrLabel')}</p>
              <p className="font-bold">
                {english ? commute.nearestMtrEn : commute.nearestMtrZh}
                <span className="ml-1 font-normal text-[var(--text-muted)]">
                  · {commute.nearestMtrWalkMin}{t('walkMinutesSuffix')}
                </span>
              </p>
            </div>
          </div>
        )}
        {pois?.nearestNoiseRoute && (
          <div className="flex items-start gap-2 rounded-lg bg-[var(--surface-card)] p-2.5">
            <Route className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
            <div>
              <p className="text-[11px] text-[var(--text-muted)]">{t('nearestHighwayLabel')}</p>
              <p className="font-bold">
                {pois.nearestNoiseRoute.name}
                <span className="ml-1 font-normal text-[var(--text-muted)]">
                  · {t('metresAway', { m: pois.nearestNoiseRoute.distanceM })}
                </span>
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Commute Radar */}
      {commute && (
        <div className="space-y-2 rounded-lg bg-[var(--surface-card)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <h3 className="flex items-center gap-1.5 font-bold">
              <Clock className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
              <span>{t('commuteRadarTitle')}</span>
            </h3>
            {(commute.transitNoteZh || commute.transitNoteEn) && (
              <span className="text-[11px] text-[var(--text-muted)]">
                {english ? commute.transitNoteEn : commute.transitNoteZh}
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {WORK_HUBS.map((hub) => {
              const leg = commute.hubs[hub.id];
              const pct = Math.min(100, Math.round((leg.minutes / maxMinutes) * 100));
              const transferText =
                leg.transfers === 0
                  ? t('commuteDirect')
                  : t('commuteTransfers', { n: leg.transfers });
              return (
                <div key={hub.id} className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{english ? hub.nameEn : hub.nameZh}</span>
                    <span className="font-bold tabular-nums text-[var(--accent)]">
                      {t('commuteMinutesApprox', { min: leg.minutes })}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
                    <div
                      className="h-full rounded-full bg-[var(--accent)] transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="text-[10px] text-[var(--text-muted)]">
                    {transferText} · {english ? leg.routeEn : leg.routeZh}
                  </p>
                </div>
              );
            })}
          </div>
          <p className="text-[10px] text-[var(--text-muted)]">{t('commuteDisclaimer')}</p>
        </div>
      )}

      {/* Nearby POIs Tabbed List */}
      {pois && (
        <div className="space-y-2 rounded-lg bg-[var(--surface-card)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 font-bold">
              <Building2 className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
              <span>{t('nearbyPoiListTitle')}</span>
            </h3>
            <div className="flex flex-wrap gap-1" role="tablist" aria-label={t('poiLayersTitle')}>
              {CATEGORIES.map((cat) => {
                const count = pois.items.filter((i) => i.category === cat).length;
                const active = activeCat === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveCat(cat)}
                    className="pick-btn inline-flex items-center gap-1 text-[11px]"
                  >
                    <span
                      className="inline-block h-2 w-2 rounded-full"
                      style={{ backgroundColor: POI_CATEGORY_META[cat].color }}
                      aria-hidden="true"
                    />
                    <span>{t(POI_CATEGORY_META[cat].labelKey)}</span>
                    <span className="text-[var(--text-muted)] tabular-nums">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {filteredPois.length === 0 ? (
            <p className="py-2 text-[var(--text-muted)]">{t('noPoisInCategory')}</p>
          ) : (
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {filteredPois.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onFocusPoi?.(item)}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-page)] px-2.5 py-1.5 text-left transition-colors hover:border-[var(--accent)]"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <MapPin
                      className="h-3 w-3 shrink-0"
                      style={{ color: POI_CATEGORY_META[item.category].color }}
                      aria-hidden="true"
                    />
                    <span className="truncate font-medium">{item.name}</span>
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-[10px] text-[var(--text-muted)] tabular-nums">
                    <Navigation className="h-2.5 w-2.5" aria-hidden="true" />
                    {item.distanceM}m · {item.walkMin}'
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

import { ArrowRight, Clock, GraduationCap, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { ESTATE_COMMUTE, WORK_HUBS, type WorkHubId } from '../data/commute';
import { ESTATE_COLORS } from '../estateColors';
import { english, statusCount, t, updateTime } from '../i18n';
import { SCHEME_CATEGORIES, SCHEMES } from '../schemes';
import type { EstatesIndexData, EstateSlug, SchemeCategory, SchemeId } from '../types';
import { Availability } from './Availability';

interface ProjectDirectoryProps {
  schemes: Partial<Record<SchemeId, EstatesIndexData>>;
  estatesIndex: EstatesIndexData | null;
  onSelectEstate: (slug: EstateSlug) => void;
  onSearchScheme: (scheme: SchemeId) => void;
}

export function ProjectDirectory({
  schemes,
  estatesIndex,
  onSelectEstate,
  onSearchScheme,
}: ProjectDirectoryProps) {
  const [category, setCategory] = useState<'all' | SchemeCategory>('all');
  const [query, setQuery] = useState('');
  const [workHub, setWorkHub] = useState<'' | WorkHubId>('');
  const [sortCommute, setSortCommute] = useState(false);

  const availableCategories = useMemo(() => {
    const present = new Set<SchemeCategory>(
      SCHEMES.filter((cfg) => Boolean(schemes[cfg.id]?.estates.length)).map((cfg) => cfg.category),
    );
    return SCHEME_CATEGORIES.filter((c) => c.id === 'all' || present.has(c.id));
  }, [schemes]);

  const normalizedQuery = query.trim().toLowerCase();

  const sections = useMemo(() => {
    return SCHEMES.map((cfg) => {
      const group = schemes[cfg.id];
      if (!group?.estates.length) return null;
      if (category !== 'all' && cfg.category !== category) return null;
      const filteredEstates = !normalizedQuery
        ? group.estates
        : group.estates.filter((est) =>
            [est.name, est.nameEn, est.district, est.address, t(cfg.titleKey)]
              .join(' ')
              .toLowerCase()
              .includes(normalizedQuery),
          );
      if (!filteredEstates.length) return null;
      const ordered =
        workHub && sortCommute
          ? [...filteredEstates].sort(
              (a, b) =>
                (ESTATE_COMMUTE[a.slug]?.hubs[workHub].minutes ?? 999) -
                (ESTATE_COMMUTE[b.slug]?.hubs[workHub].minutes ?? 999),
            )
          : filteredEstates;
      return { cfg, group, estates: ordered };
    }).filter((s): s is NonNullable<typeof s> => Boolean(s));
  }, [schemes, category, normalizedQuery, workHub, sortCommute]);

  const totalProjects = estatesIndex?.estates.length ?? 0;

  return (
    <main className="space-y-5">
      <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl">{t('siteTitle')}</h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">{t('siteSubtitle')}</p>
          </div>
          {estatesIndex && (
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              <span className="rounded-full bg-[var(--surface-muted)] px-2.5 py-1 text-[var(--text-main)]">
                {totalProjects}{t('projectsCountSuffix')}
              </span>
              <span className="rounded-full bg-[var(--surface-muted)] px-2.5 py-1">
                <Availability overall count={estatesIndex.totalAvailable} total={estatesIndex.totalUnits} />
              </span>
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('schemeSelection')}>
            {availableCategories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                aria-pressed={category === cat.id}
                onClick={() => setCategory(cat.id)}
                className="pick-btn"
              >
                {t(cat.labelKey)}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs">
              <span className="text-[var(--text-muted)]">{t('workHubLabel')}</span>
              <select
                aria-label={t('workHubLabel')}
                value={workHub}
                onChange={(e) => {
                  const next = e.target.value as '' | WorkHubId;
                  setWorkHub(next);
                  if (!next) setSortCommute(false);
                }}
                className="pick-input"
              >
                <option value="">{t('workHubAny')}</option>
                {WORK_HUBS.map((hub) => (
                  <option key={hub.id} value={hub.id}>
                    {english ? hub.nameEn : hub.nameZh}
                  </option>
                ))}
              </select>
            </label>
            {workHub && (
              <button
                type="button"
                aria-pressed={sortCommute}
                onClick={() => setSortCommute((v) => !v)}
                className="pick-btn text-xs"
              >
                {t('sortByCommute')}
              </button>
            )}
          </div>

          <div className="relative flex-1 sm:max-w-xs">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('filterProjectsPlaceholder')}
              aria-label={t('filterProjectsPlaceholder')}
              className="pick-input w-full pl-8 pr-8"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label={t('resetFilters')}
                className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </section>

      {sections.length === 0 ? (
        <p className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-8 text-center text-sm text-[var(--text-muted)]">
          {t('noMatchingProjects')}
        </p>
      ) : (
        sections.map(({ cfg, group, estates }) => (
          <section key={cfg.id} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-[var(--surface-muted)] px-2 py-0.5 text-xs font-semibold text-[var(--text-muted)]">
                  {t(cfg.issuerKey)}
                </span>
                <h2 className="text-lg font-bold">{t(cfg.titleKey)}</h2>
                <span className="text-xs font-semibold text-[var(--text-muted)]">
                  <Availability overall count={group.totalAvailable} total={group.totalUnits} />
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
                <span>
                  {t('updatedAt')} {updateTime(group.lastUpdatedText)}
                </span>
                <button
                  type="button"
                  onClick={() => onSearchScheme(cfg.id)}
                  className="inline-flex cursor-pointer items-center gap-1 font-semibold text-[var(--accent)] hover:underline"
                >
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('searchThisScheme')}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {estates.map((est) => {
                const brandHex = ESTATE_COLORS[est.slug]?.hex ?? '#2563eb';
                const totalUnits = est.totalUnits ?? est.totalAvailable;
                const blockCount = est.blocks?.length ?? 0;
                const hasAvail = est.totalAvailable > 0;
                const pct = totalUnits > 0 ? Math.round((est.totalAvailable / totalUnits) * 100) : 0;
                const badgeBg = hasAvail ? 'var(--avail-bg)' : 'var(--sold-bg)';
                const badgeFg = hasAvail ? 'var(--avail-fg)' : 'var(--sold-fg)';
                const statusLabel =
                  est.salesStarted === false
                    ? t('preSaleBadge')
                    : hasAvail
                      ? `✓ ${statusCount(t('remaining'), est.totalAvailable)}`
                      : `✕ ${t('soldOut')}`;

                return (
                  <button
                    key={est.slug}
                    type="button"
                    onClick={() => onSelectEstate(est.slug)}
                    className="group flex cursor-pointer flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] text-left transition-colors hover:border-[var(--accent)]"
                  >
                    <span className="block h-1 w-full" style={{ backgroundColor: brandHex }} aria-hidden="true" />
                    <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
                            <span
                              className="inline-block h-2.5 w-2.5 rounded-full"
                              style={{ backgroundColor: brandHex }}
                              aria-hidden="true"
                            />
                            {est.district} · {blockCount}
                            {est.blockStyle === 'tower' ? t('towerCountSuffix') : t('blockCountSuffix')}
                          </span>
                          <span
                            className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold"
                            style={{ backgroundColor: badgeBg, color: badgeFg }}
                          >
                            {statusLabel}
                          </span>
                        </div>

                        <h3 className="mt-1.5 text-lg font-bold tracking-tight group-hover:text-[var(--accent)]">
                          {est.name}
                        </h3>
                        <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                          {english && est.nameEn && est.nameEn !== est.name ? `${est.nameEn} · ` : ''}
                          {est.address}
                        </p>
                        {ESTATE_COMMUTE[est.slug] && (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 font-semibold text-violet-800 dark:bg-violet-950/70 dark:text-violet-200">
                              <GraduationCap className="h-3 w-3" aria-hidden="true" />
                              {english ? `Net ${ESTATE_COMMUTE[est.slug]!.schoolNet}` : `${ESTATE_COMMUTE[est.slug]!.schoolNet}${t('schoolNetSuffix')}`}
                            </span>
                            {workHub && (() => {
                              const leg = ESTATE_COMMUTE[est.slug]!.hubs[workHub];
                              const hub = WORK_HUBS.find((h) => h.id === workHub);
                              return (
                                <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 font-semibold text-blue-800 dark:bg-blue-950/70 dark:text-blue-200">
                                  <Clock className="h-3 w-3" aria-hidden="true" />
                                  {t('commuteMinutesApprox', { min: leg.minutes })} → {english ? hub?.nameEn : hub?.nameZh}
                                </span>
                              );
                            })()}
                          </div>
                        )}
                      </div>

                      <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${pct}%`, backgroundColor: brandHex }}
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold">
                            <Availability count={est.totalAvailable} total={totalUnits} />
                          </span>
                          <span className="inline-flex items-center gap-1 font-semibold text-[var(--accent)]">
                            {t('openFloorPlan')}
                            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                          </span>
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        ))
      )}
    </main>
  );
}

import { Building2, Calculator, Globe, LayoutGrid, Map as MapIcon, Search, Star } from 'lucide-react';
import { SCHEMES } from '../schemes';
import { english, statusCount, switchLanguage, t } from '../i18n';
import type { View } from '../selection';
import type { EstatesIndexData, EstateSlug, SchemeId } from '../types';

interface TopBarProps {
  view: View;
  onChangeView: (view: View) => void;
  activeSlug: EstateSlug | null;
  schemes: Partial<Record<SchemeId, EstatesIndexData>>;
  onSelectEstate: (slug: EstateSlug) => void;
  savedCount: number;
}

export function TopBar({
  view,
  onChangeView,
  activeSlug,
  schemes,
  onSelectEstate,
  savedCount,
}: TopBarProps) {
  const navTabs: (readonly [View, string, typeof LayoutGrid])[] = [
    ['home', t('projectsDirectory'), LayoutGrid],
    ...(activeSlug ? ([['plan', t('floorPlans'), MapIcon] as const]) : []),
    ['search', t('searchAllCourts'), Search],
    ['budget', t('budgetCalculator'), Calculator],
    ['saved', t('shortlist'), Star],
  ];

  return (
    <header className="sticky top-0 z-40 w-full border-b border-[var(--border-subtle)] bg-[var(--surface-card)]/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 sm:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-2 py-2">
          <button
            type="button"
            onClick={() => onChangeView('home')}
            className="inline-flex cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-[var(--surface-muted)]"
          >
            <Building2 className="h-5 w-5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
            <span className="text-sm font-bold tracking-tight sm:text-base">{t('siteTitle')}</span>
          </button>

          {view === 'plan' && activeSlug && (
            <>
              <span aria-hidden="true" className="text-[var(--text-muted)]">/</span>
              <select
                aria-label={t('switchProject')}
                value={activeSlug}
                onChange={(e) => onSelectEstate(e.target.value as EstateSlug)}
                className="pick-input max-w-[14rem] font-semibold sm:max-w-xs"
              >
                {SCHEMES.map((cfg) => {
                  const group = schemes[cfg.id];
                  if (!group?.estates.length) return null;
                  return (
                    <optgroup key={cfg.id} label={t(cfg.labelKey)}>
                      {group.estates.map((est) => (
                        <option key={est.slug} value={est.slug}>
                          {est.name} · {est.district} ({est.totalAvailable > 0 ? statusCount(t('remaining'), est.totalAvailable) : t('soldOut')})
                        </option>
                      ))}
                    </optgroup>
                  );
                })}
              </select>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-4">
          <nav
            role="tablist"
            aria-label={t('view')}
            className="flex items-stretch"
          >
            {navTabs.map(([id, label, Icon], index) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={'view-' + id}
                aria-controls="view-panel"
                aria-selected={view === id}
                tabIndex={view === id ? 0 : -1}
                className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap px-2.5 py-2.5 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--accent)] sm:px-3.5 sm:py-3.5 sm:text-sm"
                onClick={() => {
                  if (view !== id) onChangeView(id);
                }}
                onKeyDown={(event) => {
                  const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: navTabs.length - 1 };
                  if (!Object.hasOwn(next, event.key)) return;
                  event.preventDefault();
                  const [target] = navTabs[(next[event.key as keyof typeof next] + navTabs.length) % navTabs.length];
                  if (view !== target) onChangeView(target);
                  document.getElementById('view-' + target)?.focus();
                }}
              >
                <Icon size={15} aria-hidden="true" />
                <span>{label}</span>
                {id === 'saved' && (
                  <span className="rounded-full bg-[var(--surface-muted)] px-1.5 text-xs tabular-nums">
                    {savedCount}
                  </span>
                )}
              </button>
            ))}
          </nav>

          <div
            role="group"
            aria-label={t('languageSwitch')}
            className="my-1.5 inline-flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)] p-0.5"
          >
            <Globe className="mx-1.5 hidden h-3.5 w-3.5 text-[var(--text-muted)] sm:block" aria-hidden="true" />
            <button
              type="button"
              lang="zh-HK"
              aria-pressed={!english}
              onClick={() => switchLanguage('zh-HK')}
              className={`cursor-pointer rounded-md px-2 py-1 text-xs font-semibold transition-colors ${
                !english
                  ? 'bg-[var(--surface-card)] text-[var(--accent)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              繁
            </button>
            <button
              type="button"
              lang="en"
              aria-pressed={english}
              onClick={() => switchLanguage('en')}
              className={`cursor-pointer rounded-md px-2 py-1 text-xs font-semibold transition-colors ${
                english
                  ? 'bg-[var(--surface-card)] text-[var(--accent)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              EN
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}

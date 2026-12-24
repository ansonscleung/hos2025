import { t } from '../i18n';
import { useEffect, useRef, useState } from 'react';
import { Crosshair, ExternalLink, Layers, Maximize2, Minimize2 } from 'lucide-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { UnitLayers, type MapProps } from './UnitLayers';
import { NeighbourhoodPanel, POI_CATEGORY_META } from './NeighbourhoodPanel';
import type { EstatePoisData, PoiCategory, PoiItem } from '../types';

import { maps } from '../mapProjection';
const modes = ["streetMap", "locationPlan", "mapOverlay"] as const;
type Mode = typeof modes[number];
const POI_CATS: PoiCategory[] = ['transit', 'daily', 'school', 'leisure', 'nuisance'];
export default function LocationMap(props: MapProps) {
  const {estate} = props;
  const {bounds,site,page,buildings,hasBrochurePlates} = maps[estate.slug];
  const base = import.meta.env.BASE_URL + 'floorplans/' + estate.slug + '/';
  const focus = props.overview ? undefined : props.block;
  const [ready, setReady] = useState<L.Map | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const layers = useRef<{ map: L.Map; tiles: L.TileLayer; image: L.ImageOverlay | null } | null>(null);
  const [mode, setMode] = useState<Mode>("streetMap");
  const [layersOpen, setLayersOpen] = useState(false);
  const [opacity, setOpacity] = useState(50);
  const [offline, setOffline] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [outside, setOutside] = useState(false);
  const [pois, setPois] = useState<EstatePoisData | null>(null);
  const [poiCats, setPoiCats] = useState<Record<PoiCategory, boolean>>({
    transit: true,
    daily: false,
    school: false,
    leisure: false,
    nuisance: false,
  });
  const poiMarkersRef = useRef<Map<string, L.CircleMarker>>(new Map());

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${import.meta.env.BASE_URL}data/estates/${estate.slug}/pois.json`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => setPois(data))
      .catch(() => {});
    return () => controller.abort();
  }, [estate.slug]);

  useEffect(() => {
    if (!ready || !pois) return;
    const group = L.layerGroup().addTo(ready);
    const markerMap = new Map<string, L.CircleMarker>();
    for (const item of pois.items) {
      if (!poiCats[item.category]) continue;
      const color = POI_CATEGORY_META[item.category].color;
      const marker = L.circleMarker([item.lat, item.lng], {
        radius: 6,
        color: '#ffffff',
        weight: 2,
        fillColor: color,
        fillOpacity: 0.92,
      }).addTo(group);
      marker.bindTooltip(
        `${item.name} · ${item.distanceM}m (${item.walkMin}${t('walkMinutesSuffix')})`,
        { direction: 'top' },
      );
      markerMap.set(item.id, marker);
    }
    poiMarkersRef.current = markerMap;
    return () => {
      group.remove();
      poiMarkersRef.current.clear();
    };
  }, [ready, pois, poiCats]);

  function handleFocusPoi(item: PoiItem) {
    setPoiCats((prev) => (prev[item.category] ? prev : { ...prev, [item.category]: true }));
    if (ready) {
      ready.setView([item.lat, item.lng], Math.max(ready.getZoom(), 16.5), { animate: true });
      window.setTimeout(() => {
        poiMarkersRef.current.get(item.id)?.openTooltip();
      }, 180);
    }
    container.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  useEffect(() => {
    const el = container.current!;
    const map = L.map(el, { minZoom: 12, maxZoom: 22, zoomSnap: .25, scrollWheelZoom: false });
    map.fitBounds(buildings(focus), { padding: [8, 8] });
    map.createPane('brochure').style.zIndex = '310';
    map.createPane('layout').style.zIndex = '320';
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      maxNativeZoom: 19, maxZoom: 22,
    });
    let loaded = 0;
    tiles.on('tileload', () => { loaded++; setOffline(false); });
    tiles.on('tileerror', () => {
      if (!loaded && map.hasLayer(tiles)) {
        setOffline(true);
        if (hasBrochurePlates) setMode("locationPlan");
      }
    });
    const image = hasBrochurePlates
      ? L.imageOverlay(base + 'location.png', bounds, {
          pane: 'brochure', alt: estate.name+t('locationPlanSuffix'), attribution: t('mapAttribution'),
        }).on('error', () => setImageError(true))
      : null;
    setReady(map);
    L.control.scale({imperial: false}).addTo(map);
    map.on('moveend', () => setOutside(!map.getBounds().intersects(bounds)));
    layers.current = {map, tiles, image};
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(el);
    const sync = () => setFullscreen(document.fullscreenElement === panel.current);
    document.addEventListener('fullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      observer.disconnect();
      layers.current = null;
      map.remove();
    };
  }, []);

  useEffect(() => {
    const {map, tiles, image} = layers.current!;
    if (mode === "locationPlan" && image) tiles.remove();
    else if (!map.hasLayer(tiles)) tiles.addTo(map);
    if (image) {
      if (mode === "streetMap") image.remove();
      else {
        image.setOpacity(mode === "mapOverlay" ? opacity / 100 : 1);
        if (!map.hasLayer(image)) image.addTo(map);
      }
    }
  }, [mode, opacity]);

  function reset() {
    layers.current?.map.fitBounds(buildings(focus), {padding:[8,8]});
  }
  return (
    <section ref={panel} className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-2.5 space-y-2 overflow-auto text-xs" aria-label={estate.name+t('interactiveHeatMap')}>
      {ready && <UnitLayers {...props} map={ready} onList={async()=>{
        if(document.fullscreenElement===panel.current) await document.exitFullscreen();
        props.onList();
      }}
        toolbar={<>
          <button type="button" className="pick-btn" aria-expanded={layersOpen} aria-controls="map-layers"
            onClick={()=>setLayersOpen(v=>!v)}>
            <Layers size={14}/>{t('layers')}
          </button>
          <button className="pick-btn" onClick={reset}><Crosshair size={14}/>{t('returnToCourt')}</button>
          {document.fullscreenEnabled && <button className="pick-btn" onClick={() => fullscreen ? document.exitFullscreen() : panel.current?.requestFullscreen()}>
            {fullscreen ? <Minimize2 size={14}/> : <Maximize2 size={14}/>}{fullscreen ? t('exitFullScreen') : t('fullScreen')}
          </button>}
        </>}
        settings={layersOpen && <>
        {hasBrochurePlates && (
          <div className="inline-flex max-w-full flex-wrap rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)] p-0.5">
            {modes.map(m => <button key={m} className="plan-mode max-sm:px-2" aria-pressed={mode === m}
              onClick={() => setMode(m)}>{t(m)}</button>)}
          </div>
        )}
        {hasBrochurePlates && mode === "mapOverlay" && <>
          <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2"><Layers size={14}/>{t('planOpacity')}
            <input className="w-28" type="range" min="0" max="100" value={opacity}
              onChange={e => setOpacity(+e.target.value)}/><output className="w-9 tabular-nums">{opacity}%</output>
          </label>
          {[25,50,75,100].map(n => <button className="pick-btn" key={n} aria-pressed={n===opacity} onClick={()=>setOpacity(n)}>{n}%</button>)}
          </div>
        </>}
        {hasBrochurePlates && <a className="text-[var(--accent)]" href={estate.salesBrochureUrl+'#page='+page} target="_blank" rel="noreferrer">{t('locationPlanPage')}</a>}
        </>}
      />}
      {offline && hasBrochurePlates && <p role="status">{t('streetMapUnavailable')}</p>}
      {imageError && <p role="alert">{t('locationPlanUnavailable')}</p>}
      {outside && mode !== "streetMap" && hasBrochurePlates && <button className="pick-btn" onClick={reset}>{t('outsidePlan')}</button>}
      {pois && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('poiLayersTitle')}>
          <span className="text-[11px] font-semibold text-[var(--text-muted)]">{t('poiLayersTitle')}:</span>
          {POI_CATS.map((cat) => (
            <button
              key={cat}
              type="button"
              aria-pressed={poiCats[cat]}
              onClick={() => setPoiCats((prev) => ({ ...prev, [cat]: !prev[cat] }))}
              className="pick-btn inline-flex items-center gap-1 text-[11px]"
            >
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: POI_CATEGORY_META[cat].color }}
                aria-hidden="true"
              />
              <span>{t(POI_CATEGORY_META[cat].labelKey)}</span>
            </button>
          ))}
        </div>
      )}
      <div ref={container} className="relative isolate z-0 h-[clamp(420px,72vh,740px)] rounded-lg border border-[var(--border-subtle)] bg-slate-100 text-slate-900 fullscreen:h-full"
        style={fullscreen ? { height: 'calc(100dvh - 12rem)' } : undefined} aria-label={estate.name+t('nearbyStreets')}/>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>{t('mapDisclaimer')}</span>
        <a className="inline-flex items-center gap-1 text-[var(--accent)]" href={"https://www.google.com/maps/search/?api=1&query="+site.join(",")} target="_blank" rel="noreferrer">Google Maps <ExternalLink size={13}/></a>
      </div>
      <NeighbourhoodPanel slug={estate.slug} pois={pois} onFocusPoi={handleFocusPoi} />
      {hasBrochurePlates && <details>
        <summary className="cursor-pointer font-semibold">{t('mapSources')}</summary>
        <img loading="lazy" className="my-2 w-full max-w-2xl rounded-md" src={base+'legend.png'} alt={estate.name+t('locationLegend')}/>
        <p>{t('brochureSourcePrefix')}{estate.name}{t('brochureSourceSuffix')}</p>
      </details>}
    </section>
  );
}

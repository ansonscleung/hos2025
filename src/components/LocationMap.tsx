import { useEffect, useRef, useState } from 'react';
import { Crosshair, ExternalLink, Layers, Maximize2, Minimize2 } from 'lucide-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { UnitLayers, type MapProps } from './UnitLayers';

import { maps } from '../mapProjection';
const modes = ['街道底圖', '樓書位置圖', '疊加比較'] as const;
type Mode = typeof modes[number];
export default function LocationMap(props: MapProps) {
  const {estate} = props;
  const {bounds,site,page,buildings} = maps[estate.slug];
  const base = import.meta.env.BASE_URL + 'floorplans/' + estate.slug + '/';
  const focus = props.overview ? undefined : props.block;
  const [ready, setReady] = useState<L.Map | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const layers = useRef<{ map: L.Map; tiles: L.TileLayer; image: L.ImageOverlay } | null>(null);
  const [mode, setMode] = useState<Mode>('街道底圖');
  const [collapsed, setCollapsed] = useState(false);
  const [opacity, setOpacity] = useState(50);
  const [offline, setOffline] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [outside, setOutside] = useState(false);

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
        setMode('樓書位置圖');
      }
    });
    const image = L.imageOverlay(base + 'location.png', bounds, {
      pane: 'brochure', alt: estate.name+'發展項目的所在位置圖', attribution: '房委會 · © 香港特區政府',
    }).on('error', () => setImageError(true));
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
    if (mode === '樓書位置圖') tiles.remove();
    else if (!map.hasLayer(tiles)) tiles.addTo(map);
    if (mode === '街道底圖') image.remove();
    else {
      image.setOpacity(mode === '疊加比較' ? opacity / 100 : 1);
      if (!map.hasLayer(image)) image.addTo(map);
    }
  }, [mode, opacity]);

  function reset() {
    layers.current?.map.fitBounds(buildings(focus), {padding:[8,8]});
  }
  return (
    <section ref={panel} className="pick-panel space-y-3 overflow-auto text-xs" aria-label={estate.name+"互動熱圖"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold">{estate.name}{focus && ' '+focus+'座'} · 互動熱圖及窗向</h2>
          <p className="mt-1 text-[var(--text-muted)]">{estate.district} · {estate.address}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="pick-btn" onClick={reset}><Crosshair size={14}/>返回屋苑位置</button>
          {document.fullscreenEnabled && <button className="pick-btn" onClick={() => fullscreen ? document.exitFullscreen() : panel.current?.requestFullscreen()}>
            {fullscreen ? <Minimize2 size={14}/> : <Maximize2 size={14}/>}{fullscreen ? '退出全螢幕' : '全螢幕'}
          </button>}
          <a className="pick-btn" href={estate.salesBrochureUrl+'#page='+page} target="_blank" rel="noreferrer">樓書原頁<ExternalLink size={13}/></a>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex max-w-full flex-wrap rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)] p-0.5">
          {modes.map(m => <button key={m} className="plan-mode max-sm:px-2" aria-pressed={mode === m}
            onClick={() => setMode(m)}>{m}</button>)}
        </div>
        {mode === '疊加比較' && <>
          <button className="pick-btn sm:hidden" aria-expanded={!collapsed} aria-controls="opacity-controls"
            onClick={() => setCollapsed(v => !v)}>
            <Layers size={14}/>{collapsed ? '展開' : '收起'}圖層設定 · {opacity}%
          </button>
          <div id="opacity-controls" className={`${collapsed ? 'hidden sm:flex' : 'flex'} flex-wrap items-center gap-2`}>
          <label className="flex items-center gap-2"><Layers size={14}/>樓書不透明度
            <input className="w-28" type="range" min="0" max="100" value={opacity}
              onChange={e => setOpacity(+e.target.value)}/><output className="w-9 tabular-nums">{opacity}%</output>
          </label>
          {[25,50,75,100].map(n => <button className="pick-btn" key={n} aria-pressed={n===opacity} onClick={()=>setOpacity(n)}>{n}%</button>)}
          </div>
        </>}
      </div>
      {ready && <UnitLayers {...props} map={ready} onList={async()=>{if(document.fullscreenElement===panel.current) await document.exitFullscreen();props.onList();}}/>}
      {offline && <p role="status">互動底圖暫時未能載入，已改用樓書位置圖。可按「街道底圖」重試。</p>}
      {imageError && <p role="alert">未能載入位置圖，請查看樓書原頁。</p>}
      {outside && mode !== '街道底圖' && <button className="pick-btn" onClick={reset}>已離開樓書範圍，返回屋苑位置</button>}
      <div ref={container} className="relative isolate z-0 h-[clamp(420px,72vh,740px)] rounded-lg border border-[var(--border-subtle)] bg-slate-100 text-slate-900 fullscreen:h-full"
        style={fullscreen ? { height: 'calc(100dvh - 12rem)' } : undefined} aria-label={estate.name+"及附近街道，向上為北"}/>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>向上為北 · 圖層位置及窗向為估算。扇形由標準層客飯廳主窗組中點沿向外法線延伸，未計樓層、地形或樓宇遮擋，並非實際窗景。</span>
        <a className="inline-flex items-center gap-1 text-[var(--accent)]" href={"https://www.google.com/maps/search/?api=1&query="+site.join(",")} target="_blank" rel="noreferrer">Google Maps <ExternalLink size={13}/></a>
      </div>
      <details>
        <summary className="cursor-pointer font-semibold">樓書圖例及資料來源</summary>
        <img loading="lazy" className="my-2 w-full max-w-2xl rounded-md" src={base+'legend.png'} alt={estate.name+"位置圖圖例"}/>
        <p>房委會《{estate.name}售樓說明書》第 10 章布局圖及第 07 章位置圖，參考地政總署測繪處數碼地形圖，經裁切及對位。地圖由空間數據共享平台提供，知識產權屬香港特別行政區政府。</p>
      </details>
    </section>
  );
}

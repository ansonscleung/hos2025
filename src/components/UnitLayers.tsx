import { t, heatMapLabel, formatAddress, flatCode, statusCount } from '../i18n';
import { HeatLegend, heatStyle } from './HeatLegend';
import { useEffect, useState, type ReactNode } from 'react';
import L from 'leaflet';
import { useEstatePlan, type EstateProps } from './EstatePlan';

export type MapProps = Omit<EstateProps,'northUp'|'toggleNorth'|'expanded'|'toggleExpanded'> & {
  onList: () => void;
  overview: boolean;
  focusMap: boolean;
  onFocused: () => void;
};

import { maps } from '../mapProjection';
function destination(origin: L.LatLng, degrees: number, metres: number) {
  const rad = degrees * Math.PI / 180;
  return L.latLng(origin.lat + metres*Math.cos(rad)/110750, origin.lng + metres*Math.sin(rad)/102930);
}

export function UnitLayers({map, toolbar, settings, ...props}: MapProps & {map: L.Map; toolbar: ReactNode; settings: ReactNode}) {
  const {block, selected, select, filtered, measure, onList, estate} = props;
  const blockStyle = estate.blockStyle;
  const flatStyle = estate.flatStyle;
  const plan = useEstatePlan(props);
  const geo = maps[props.estate.slug];
  const {position} = geo;
  const visible = (id:string) => props.overview || id === block;
  const [layout, setLayout] = useState(true);
  const [heat, setHeat] = useState(true);
  const [fan, setFan] = useState(true);
  const [rings, setRings] = useState(false);
  const [angle, setAngle] = useState(60);
  const [distance, setDistance] = useState(250);
  const [initialZoom] = useState(map.getZoom());
  const [zoom, setZoom] = useState(map.getZoom());
  const index = plan.targets.findIndex(t => t.block === block && t.unit === selected);
  const coord = plan.config.units[index];
  const stack = plan.summary.get(index);
  const bearing = coord?.windowBearing;
  const origin = coord?.windowPoint && position(...coord.windowPoint);

  useEffect(() => {
    const update = () => setZoom(map.getZoom());
    map.on('zoomend', update);
    return () => { map.off('zoomend', update); };
  }, [map]);

  useEffect(() => {
    if (!layout || !plan.config.image) return;
    // The square SVG and the unit polygons share a centre, rotation and scale.
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','-730 -730 1460 1460');
    const image = document.createElementNS(ns,'image');
    image.setAttribute('href',import.meta.env.BASE_URL + plan.config.image);
    image.setAttribute('width','1190.55');
    image.setAttribute('height','841.89');
    image.setAttribute('transform','rotate('+geo.rotation+') translate(-595.275 -420.945)');

    image.style.clipPath = 'polygon('+geo.clip+')';
    svg.append(image);
    const layer = L.svgOverlay(svg, geo.layout, {
      className: 'estate-lines', pane:'layout', attribution:t('authorityAttribution')+props.estate.name+t('layoutPlanSuffix'),
    }).addTo(map);
    return () => { layer.remove(); };
  }, [layout,map,geo,plan.config.image,props.estate.name]);

  useEffect(() => {
    if (!coord?.labelPoint) return;
    map.setView(position(...coord.labelPoint), Math.max(map.getZoom(), 19.5), {animate:false});
  }, [map,position,coord?.labelPoint?.[0],coord?.labelPoint?.[1]]);

  // A detail link can target the same room after the map was panned or the fan hidden.
  useEffect(() => {
    if (!props.focusMap || !coord?.labelPoint) return;
    setFan(true);
    setHeat(true);
    map.setView(position(...coord.labelPoint), 20.5, { animate: false });
    const frame = requestAnimationFrame(() => {
      const container = map.getContainer();
      container.focus({preventScroll:true});
      container.scrollIntoView({block:'center'});
      props.onFocused();
    });
    return () => cancelAnimationFrame(frame);
  }, [map, position, coord, props.focusMap, props.onFocused]);

  useEffect(() => {
    const group = L.layerGroup().addTo(map);
    plan.targets.forEach((target,i) => {
      if (!visible(target.block)) return;
      const active = i === index;
      if (!heat && !active) return;
      const unit = plan.config.units[i];
      const data = plan.summary.get(i);
      if (!data || !unit.labelPoint) return;
      const {available:n,total} = data;
      const {stroke: color, fill, opacity} = heatStyle(n, total, measure);
      const shape = L.polygon(unit.points.map(pt => position(...pt)), {
        color: active ? '#dc2626' : color, weight:active ? 3 : 1,
        fillColor: fill, fillOpacity: opacity,
        smoothFactor: .2, bubblingMouseEvents:false,
      }).addTo(group);
      const name = formatAddress({ ...target, blockStyle, flatStyle });
      const label = name + ' · ' + statusCount(measure, n, total) + t('windowDirectionPrefix') + unit.windowDir;
      const pick = () => select(target.block,target.unit);
      shape.on('click',pick);
      shape.bindTooltip(label,{sticky:true, direction:'top'});
      const path = shape.getElement();
      path?.setAttribute('tabindex','0');
      path?.setAttribute('role','button');
      path?.setAttribute('aria-label',label);
      path?.setAttribute('aria-pressed',String(active));
      path?.addEventListener('keydown', event => {
        if (event instanceof KeyboardEvent && ['Enter',' '].includes(event.key)) {
          event.preventDefault();
          pick();
        }
      });
      if (zoom >= Math.min(initialZoom, 18.5) || active) {
        const badge = document.createElement('span');
        badge.textContent = zoom >= 21.5 ? target.block + flatCode(target.unit, flatStyle) + ' · ' + n + '/' + total : String(n);
        if (zoom < 19.25) {
          badge.style.font = 'bold ' + (zoom < 18.75 ? '9px/10px' : '10px/11px') + ' system-ui';
          badge.style.padding = '0';
          badge.style.letterSpacing = '-.5px';
        }
        badge.style.borderColor = active ? '#dc2626' : color;
        L.tooltip({permanent:true, direction:'center', className:'estate-number',opacity:1})
          .setLatLng(position(...unit.labelPoint)).setContent(badge).addTo(group);
      }
    });
    return () => { group.remove(); };
  }, [map,plan,heat,index,measure,select,zoom]);

  useEffect(() => {
    if (!coord?.windowPoint || !fan || bearing === undefined) return;
    const group = L.layerGroup().addTo(map);
    const origin = position(...coord.windowPoint);
    L.circleMarker(origin,{radius:4,weight:2,color:'#fff',fillColor:'#1d4ed8',fillOpacity:1,interactive:false}).addTo(group);
    const arc = Array.from({length:41},(_,i)=>destination(origin,bearing+angle*(i/40-.5),distance));
    const style = {color:'#1d4ed8', interactive:false, weight:1.5};
    L.polygon([origin,...arc],{...style,fillOpacity:.14}).addTo(group);
    L.polyline([origin,destination(origin,bearing,distance)],{...style,weight:2.5,dashArray:'7 4'}).addTo(group);
    if (rings) for (const radius of [100,250,500].filter(r=>r<=distance)) {
      L.circle(origin,{...style,radius,fill:false,dashArray:'3 5'}).addTo(group);
      L.tooltip({permanent:true,direction:'center'}).setLatLng(destination(origin,bearing,radius)).setContent(radius+' m').addTo(group);
    }
    return () => { group.remove(); };
  },[map,coord,angle,distance,bearing,fan,rings]);

  return <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      <select className="pick-input" aria-label={t('chooseBlockAndFlat')} value={index}
        onChange={e=>{const t=plan.targets[+e.target.value]; if(t) select(t.block,t.unit); else if(selected) select(block,selected);}}>
        <option value="-1">{t('chooseFlatForDirection')}</option>
        {plan.targets.map((item,i)=>visible(item.block) && <option key={i} value={i}>{formatAddress({ ...item, blockStyle, flatStyle })} · {statusCount(measure, plan.summary.get(i)?.available ?? 0)}</option>)}
      </select>
      {toolbar}
      {heat && <div className="sm:ml-auto"><HeatLegend measure={measure} filtered={filtered}/></div>}
    </div>
    <div id="map-layers" hidden={!settings}>
      {settings && <div className="flex flex-wrap items-center gap-3 rounded-lg bg-[var(--surface-muted)] p-2">
        {settings}
      {geo.hasBrochurePlates && <label><input type="checkbox" checked={layout} onChange={e=>setLayout(e.target.checked)}/> {t('courtLayout')}</label>}
      <label><input type="checkbox" checked={heat} onChange={e=>setHeat(e.target.checked)}/> {heatMapLabel(measure)}</label>
      <label><input type="checkbox" checked={fan} onChange={e=>setFan(e.target.checked)}/> {t('windowDirection')}</label>
      {geo.hasBrochurePlates && <a href={plan.brochure} target="_blank" rel="noreferrer" className="text-[var(--accent)]">{t('layoutPlanPage')}</a>}
      </div>}
    </div>
    {coord && stack ? <div className="flex flex-wrap items-center gap-2 rounded-lg bg-[var(--surface-muted)] p-2">
      <strong>{formatAddress({ block, unit: selected!, blockStyle, flatStyle })} · {stack.areaSqft} {t('areaSeparator')} {filtered?t('matchingSeparator'):''}{statusCount(measure, stack.available, stack.total)}</strong>
      <span>{t('mainWindows')} {coord.windowDir}</span>
      {fan && origin && bearing !== undefined && <>
        <select className="pick-input" aria-label={t('fieldOfView')} value={angle} onChange={e=>setAngle(+e.target.value)}>
          {[30,60,90].map(a=><option key={a} value={a}>{a}°</option>)}
        </select>
        <select className="pick-input" aria-label={t('range')} value={distance} onChange={e=>setDistance(+e.target.value)}>
          {[100,250,500].map(r=><option key={r} value={r}>{r} {t('metres')}</option>)}
        </select>
        <label><input type="checkbox" checked={rings} onChange={e=>setRings(e.target.checked)}/> {t('distanceRings')}</label>
        <button className="pick-btn" onClick={()=>map.fitBounds(L.latLngBounds([origin,...[-.5,0,.5].map(k=>destination(origin,bearing+angle*k,distance))]),{padding:[32,32]})}>{t('fitSector')}</button>
      </>}
      <button className="pick-btn" onClick={onList}>{t('viewFlats')}</button>
      <button className="pick-btn" onClick={()=>select(block,selected!)}>{t('clearSelection')}</button>
    </div> : null}
  </div>;
}

import { t, english, formatAddress, flatName } from '../i18n';
import {useEffect,useMemo,useRef,useState} from 'react';
import {maps} from '../mapProjection';
import {useEstatePlan,type EstateProps} from './EstatePlan';
import type {MergedUnit,UnitPriceRecord,WestSunGrade} from '../types';
import {clock,court,daylight,exposure,level,loadWorld,sun,xy,sections,type World} from '../windowScene';

const WEST_SUN_KEYS:Record<WestSunGrade,'westSunGrade0'|'westSunGrade1'|'westSunGrade2'|'westSunGrade3'>={
  0:'westSunGrade0',1:'westSunGrade1',2:'westSunGrade2',3:'westSunGrade3',
};
import {getLandmarks,groups,type Landmark} from '../windowLandmarks';
import {createScene,projectLandmark} from '../windowRenderer';

type Props=Pick<EstateProps,'estate'|'coords'|'stacks'|'block'|'selected'|'select'> & {
  floor:number; units:UnitPriceRecord[]; setFloor:(n:number)=>void;
};


function distance(m:number){
  return m<1000?Math.round(m)+t('metres'):(m/1000).toFixed(2)+t('kilometres');
}

function DirectionMap({target,x,y,angle}:{target:Landmark;x:number;y:number;angle:number}){
  const scale=50/Math.max(80,target.distance);
  const project=([east,north]:number[])=>[(east-x)*scale,(y-north)*scale];
  const [tx,ty]=project([target.x,target.y]);
  return <svg viewBox="-70 -70 140 140" width="140" height="140" className="shrink-0 rounded-xl bg-slate-950" role="img" aria-label={t('compassTargetPrefix')+target.name+t('compassTargetSuffix')}>
    <circle r="50" fill="none" stroke="#475569" strokeDasharray="2 3"/>
    <path d="M0 0 L-55 -55 A78 78 0 0 1 55 -55Z" fill="#38bdf8" opacity=".22" transform={`rotate(${angle})`}/>
    {target.paths?.map((path,i)=><polyline key={i} points={path.map(p=>project(p).join(',')).join(' ')} fill="none" stroke="#fb923c" strokeWidth="2" strokeLinejoin="round"/>)}
    <line x2={tx} y2={ty} stroke="white" strokeDasharray="3 3"/>
    <circle r="4" fill="#38bdf8" stroke="white"/>
    <circle cx={tx} cy={ty} r="4" fill="#fb923c" stroke="white"/>
    <text y="-55" fill="white" fontSize="11" textAnchor="middle">{t('north')}</text>
  </svg>;
}

export default function WindowView(props:Props){
  const plan=useEstatePlan(props);
  const slug=props.estate.slug;
  const section=sections[slug][props.block];
  const [world,setWorld]=useState<World>();
  const [error,setError]=useState('');
  const [pan,setPan]=useState(0),[pitch,setPitch]=useState(3);
  const [day,setDay]=useState(()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10));
  const [minute,setMinute]=useState(960);
  const [coloured,setColoured]=useState(true);
  const [aerial,setAerial]=useState(true);
  const [photo,setPhoto]=useState('');
  const [picked,setPicked]=useState('');
  const canvas=useRef<HTMLCanvasElement>(null);
  const scene=useRef<ReturnType<typeof createScene>|null>(null);
  const {block,floor,units,estate}=props;
  const blockStyle = estate.blockStyle;
  const flatStyle = estate.flatStyle;
  // The price list omits some flats on otherwise standard residential floors.
  const lastFloor=(n:number)=>section.short?.[n]??section.last;
  const flats=plan.targets.filter(t=>t.block===block && floor>=section.first && floor<=lastFloor(t.unit));
  const listed=new Set(units.filter(u=>u.block===block&&u.floor===floor).map(u=>u.unit));
  const unit=props.selected??flats.find(t=>listed.has(t.unit))?.unit??flats[0]?.unit;
  const activeUnitRecord=units.find(u=>u.block===block&&u.floor===floor&&u.unit===unit) as MergedUnit|undefined;
  const unitSunlight=activeUnitRecord?.sunlight;
  const index=plan.targets.findIndex(t=>t.block===block&&t.unit===unit);
  const coord=plan.config.units[index];
  const valid=flats.some(t=>t.unit===unit)&&!!coord?.windowPoint&&coord.windowBearing!==undefined;
  const floors=Array.from({length:section.last-section.first+1},(_,i)=>section.last-i);
  function changeFloor(next:number){
    if(next>lastFloor(unit)){
      // Keep the requested floor and clear the stack above a stepped roof.
      if(props.selected!==null)props.select(block,unit);
    }else if(props.selected===null&&valid)props.select(block,unit);
    props.setFloor(next);
  }
  const [x,y]=coord?.windowPoint?xy(slug,maps[slug].position(...coord.windowPoint)):[0,0];
  const normal=coord?.windowBearing??0;
  const eye=level(section,floor)+1.55;
  const v=useMemo(()=>({x,y,normal,eye}),[x,y,normal,eye]);
  const [landmark,setLandmark]=useState(()=>new URLSearchParams(window.location.search).get('landmark')??'');
  const landmarks=useMemo(()=>world?getLandmarks(world,v):[],[world,v]);
  const target=landmarks.find(t=>t.name===landmark);
  const marker=target&&projectLandmark(target,pan,pitch);
  const reachable=target&&Math.abs(target.pan)<=89;
  const angle=(normal+pan+360)%360;
  const solar=sun(slug,day,minute);
  const [rise,set]=daylight(slug,day);
  const blocks=useMemo(()=>world?[...court(props.estate,plan,index),...world.buildings]:[],[world,plan,index,props.estate]);
  const check=useMemo(()=>world&&exposure(world,blocks,v),[world,blocks,v]);
  const spans=useMemo(()=>{
    const ranges:number[][]=[];
    if(check)for(let m=720;m<set;m+=5){
      if(check(sun(slug,day,m))!==t('directSunlight'))continue;
      const prev=ranges[ranges.length-1];
      if(prev?.[1]===m)prev[1]=Math.min(m+5,set);
      else ranges.push([m,Math.min(m+5,set)]);
    }
    return ranges;
  },[check,day,set,slug]);
  useEffect(()=>{
    const controller=new AbortController();
    loadWorld(slug,controller.signal).then(setWorld).catch(()=>{if(controller.signal.aborted)return;setError(t('terrainLoadFailed'))});
    return ()=>controller.abort();
  },[slug]);
  useEffect(()=>{
    if(!canvas.current||!valid||!world)return;
    try{scene.current=createScene(canvas.current,world,blocks)}
    catch(e){console.error(e);setError(t('webGlUnavailable'))}
    return ()=>{scene.current?.dispose();scene.current=null};
  },[world,blocks,valid]);
  useEffect(()=>{
    scene.current?.colourBuildings(coloured);
  },[world,blocks,valid,coloured]);
  useEffect(()=>{
    setPicked('');
    scene.current?.update(v,angle,pitch,sun(slug,day,minute));
  },[world,blocks,v,angle,pitch,day,minute,valid]);
  useEffect(()=>{
    if(!scene.current)return;
    let live=true;
    setPhoto(aerial?t('loadingImagery'):'');
    scene.current.aerial(aerial).then(()=>{if(live)setPhoto('')}).catch(()=>{if(live)setPhoto(t('imageryUnavailable'))});
    return ()=>{live=false};
  },[world,blocks,valid,aerial]);
  const focus=()=>{
    setPan(Math.max(-89,Math.min(89,((solar.az-normal+540)%360)-180)));
    setPitch(Math.max(-30,Math.min(85,solar.alt)));
  };
  return <section className="pick-panel space-y-3 text-sm">
    <div className="flex items-center gap-3 flex-wrap">
      <strong>{formatAddress({ estate: props.estate.name, block, blockStyle })}</strong>
      <select className="pick-btn" aria-label={t('windowFloor')} value={floor} onChange={e=>changeFloor(+e.target.value)}>
        {floors.map(n=><option key={n} value={n}>{n}{t('floorSuffix')}{valid&&n>lastFloor(unit)?t('changeFlat'):''}</option>)}
      </select>
      <select className="pick-btn" aria-label={t('windowFlat')} value={valid?unit:''} onChange={e=>props.select(block,+e.target.value)}>
        {!valid&&<option disabled value="">{t('chooseFlat')}</option>}
        {flats.map(u=><option key={u.unit} value={u.unit}>{flatName(u.unit, flatStyle)}{listed.has(u.unit)?'':t('simulatedPlan')}</option>)}
      </select>
      {valid&&<strong>{coord.windowDir}</strong>}
      {valid&&<a className="underline text-xs" href={`?estate=${slug}&block=${block}&floor=${floor}&window=${unit}${target?'&landmark='+encodeURIComponent(target.name):''}`}>{t('windowLink')}</a>}
      <label className="ml-auto"><input type="checkbox" checked={coloured} onChange={e=>setColoured(e.target.checked)}/> {t('buildingColours')}</label>
      <label><input type="checkbox" checked={aerial} onChange={e=>setAerial(e.target.checked)}/> {t('aerialImagery')}</label>
    </div>
    {slug==='yu-fung'&&<p className="text-xs leading-5">{t('yuFungTerrainNote')}</p>}
    {valid&&!listed.has(unit)&&<p role="status" className="text-xs leading-5">{t('unlistedFlatPrefix')} {formatAddress({ block, floor, unit, blockStyle, flatStyle })}{t('unlistedFlatNote')}</p>}
    {error&&<p role="alert">{error}</p>}
    {!valid?<p>{t('chooseFlatWithWindow')}</p>:<>
      {landmarks.length>0&&<div className="flex flex-wrap items-center gap-2 text-xs">
        <label className="flex min-w-0 items-center gap-2 flex-1">
          <span className="shrink-0">{t('noiseAndLandmarks')}</span>
          <select className="pick-btn w-full min-w-0" aria-label={t('noiseAndLandmarks')} value={landmark} onChange={e=>{setPicked('');setLandmark(e.target.value)}}>
            <option value="">{t('chooseNearbyPlace')}</option>
            {groups.map(group=><optgroup key={group} label={t(group)}>
              {landmarks.filter(t=>t.group===group).map(t=><option key={t.name} value={t.name}>{t.name} · {distance(t.distance)}</option>)}
            </optgroup>)}
          </select>
        </label>
        {target&&<button disabled={!reachable} className="pick-btn" onClick={()=>{setPan(target.pan);setPitch(target.pitch)}}>{t('faceLandmark')}</button>}
        {target&&<div className="w-full flex flex-wrap items-center gap-3">
          <DirectionMap target={target} x={x} y={y} angle={angle}/>
          <div className="flex-1 min-w-36 leading-5 space-y-1">
            <strong className="text-sm">{target.name} · {target.bearing.toFixed(1)}°</strong>
            <p>{target.paths?t('nearestRoad'):target.b?t('roofReference'):t('referencePoint')}{t('horizontalDistance')} {distance(target.distance)}{!reachable?t('outsideRotationRange'):''}</p>
            {target.b?.estimated?<p>{t('estimatedRoof')} {target.b.top.toFixed(1)} {t('roofBasis')} <a className="underline" href="https://www.building.com.hk/plibrary/cathay/cpc.html" target="_blank" rel="noreferrer">{t('storeyCountExample')}</a>{t('roofEstimateNote')}</p>
              :target.b?<p>{t('roofTop')} {target.b.top.toFixed(1)} {t('buildingBase')} {target.b.base.toFixed(1)} mPD · {target.b.name==='國泰城'||target.b.name==='菜鳥智慧港'?t('towerHeight'):t('buildingHeight')}{t('approximately')} {(target.b.top-target.b.base).toFixed(1)} {t('metres')}</p>
              :<p>{target.paths?t('mappedRoutesNote'):t('referencePointNote')}{t('terrainAnglePrefix')}{target.paths?t('roadOrBridge'):t('building')}{t('terrainAngleSuffix')}</p>}
            <p>{t('noiseDisclaimer')}</p>
            <a href="https://www.openstreetmap.org/copyright" className="underline" target="_blank" rel="noreferrer">© OpenStreetMap contributors · ODbL</a>
          </div>
        </div>}
      </div>}
      <div className="relative overflow-hidden rounded-xl bg-slate-800 text-white">
        {target&&marker&&<div className="absolute inset-0 pointer-events-none z-10">
          <div className="absolute -translate-x-1/2 -translate-y-1/2" style={{
            left:`clamp(9px, ${50+50*marker.x}%, 100% - 9px)`,
            top:`clamp(9px, ${50-50*marker.y}%, 100% - 9px)`
          }}>
            <span className={`block rounded-full border-2 border-white bg-orange-600 shadow ${marker.arrow?'w-5 h-5 text-center font-bold leading-4':'w-3 h-3'}`}>{marker.arrow}</span>
          </div>
          <span className="absolute w-max max-w-[90%] -translate-x-1/2 rounded bg-slate-900/85 px-2 py-1 text-xs" style={{
            left:`clamp(min(45%, 8rem), ${50+50*marker.x}%, 100% - min(45%, 8rem))`,
            top:marker.y>.25?`calc(${50-50*marker.y}% + 21px)`:undefined,
            bottom:marker.y<=.25?`calc(${50+50*marker.y}% + 16px)`:undefined
          }}>{target.name}{t('directionSeparator')} {distance(target.distance)}</span>
        </div>}
        <canvas ref={canvas} width={1080} height={580} className="w-full block cursor-crosshair" aria-label={t('selectBuildingHint')} onClick={e=>{
          const r=e.currentTarget.getBoundingClientRect();
          const dx=e.clientX-r.left-r.width/2,dy=e.clientY-r.top-r.height/2;
          const snap=marker&&!marker.arrow&&Math.hypot(dx-marker.x*r.width/2,dy+marker.y*r.height/2)<=12;
          setPicked(scene.current?.pick(snap?marker.x:2*dx/r.width,snap?marker.y:-2*dy/r.height)??'');
        }}/>
        <div className="absolute top-2 left-2 bg-slate-900/75 rounded px-2 py-1 text-xs pointer-events-none">{world?Math.round(angle)%360+'° · '+clock(minute):t('loadingTerrain')}</div>
        {aerial&&<a href="https://mapapiportal.hkmapservice.gov.hk/disclaimer" target="_blank" rel="noreferrer" className="absolute bottom-0 right-0 flex items-center bg-white/90 text-black text-[10px]">© Map information from Lands Department<img src="https://api.hkmapservice.gov.hk/mapapi/landsdlogo.jpg" alt={t('landsDepartment')} className="h-6"/></a>}
      </div>
      <p className="text-xs" aria-live="polite">{picked||(marker?.arrow?t('offScreenLandmark'):marker?t('landmarkMarkerHint'):'')||photo||t('terrainSelectionHint')}</p>
      <div className="grid grid-cols-2 gap-3">
        <label>{t('pan')} {Math.round(pan)}°<input className="block w-full" type="range" min={-89} max={89} value={pan} onChange={e=>setPan(+e.target.value)}/></label>
        <label>{t('tilt')} {Math.round(pitch)}°<input className="block w-full" type="range" min={-65} max={85} value={pitch} onChange={e=>setPitch(+e.target.value)}/></label>
        <button className="pick-btn col-span-2" onClick={()=>{setPan(0);setPitch(3)}}>{t('resetView')}</button>
      </div>
      <div className="rounded-xl border border-slate-400/40 p-3 space-y-2">
        <div className="flex items-center gap-2 flex-wrap">
          <strong>{t('sunlightHongKong')}</strong>
          <input type="date" className="pick-input" value={day} onChange={e=>{if(/^\d{4}-\d\d-\d\d$/.test(e.target.value))setDay(e.target.value)}}/>
          {['06-21','12-21'].map(md=><button key={md} className="pick-btn" onClick={()=>setDay(day.slice(0,5)+md)}>{md==='06-21'?t('summerDate'):t('winterDate')}</button>)}
          <button className="pick-btn" onClick={()=>setMinute(rise)}>{t('sunrise')} {clock(rise)}</button>
          <button className="pick-btn" onClick={()=>setMinute(set)}>{t('sunset')} {clock(set)}</button>
        </div>
        <label className="flex items-center gap-2">{clock(minute)}
          <input className="flex-1 min-w-0" aria-label={t('hongKongTime')} type="range" min={300} max={1200} value={minute} onChange={e=>setMinute(+e.target.value)}/>
          <button className="pick-btn" disabled={Math.cos((solar.az-normal)*Math.PI/180)<=0} onClick={focus}>{t('faceSun')}</button>
        </label>
        <p>{t('solarAzimuth')} {solar.az.toFixed(1)}{t('solarElevation')} {solar.alt.toFixed(1)}° · <strong>{check?.(solar)}</strong></p>
        <p>{t('afternoonSunlight')}　{!check?t('calculating'):spans.map(([a,b])=>clock(a)+'–'+clock(b)).join(english ? ', ' : '、')||t('noDirectSunlight')}</p>
        {unitSunlight&&<p className="text-xs">{t('seasonalSunlightTitle')}: <strong>{t(WEST_SUN_KEYS[unitSunlight.grade])}</strong> · {t('summerSolsticeLabel')} {t('afternoonWestSunLabel')} {(unitSunlight.summerPm/60).toFixed(1)}{t('hoursUnit')} · {t('equinoxLabel')} {(unitSunlight.equinoxPm/60).toFixed(1)}{t('hoursUnit')} · {t('winterSolsticeLabel')} {(unitSunlight.winterPm/60).toFixed(1)}{t('hoursUnit')}</p>}
        <p className="text-xs">{t('sunlightDisclaimer')}</p>
      </div>
      <p>{t('floorLevel')} {level(section,floor).toFixed(3)} {t('eyeLevel')} {eye.toFixed(3)} mPD</p>
    </>}
    <details className="text-xs leading-5"><summary className="cursor-pointer">{t('modelLimitations')}</summary>
      {section.page > 0 ? (
        <p><a className="underline" href={props.estate.salesBrochureUrl+'#page='+section.page} target="_blank" rel="noreferrer">{t('crossSectionPage')} {section.page}{t('pageSuffix')}</a> {formatAddress({ block, floor: section.first, blockStyle })} +{section.base.toFixed(3)} {t('floorHeightNote')} {section.roof.toFixed(2)} {t('roofHeightSuffix')}{slug==='wui-hei'&&t('wuiHeiHeightNote')}{t('eyeHeightNote')}</p>
      ) : (
        <p>{formatAddress({ block, floor: section.first, blockStyle })} +{section.base.toFixed(1)} mPD · {t('hkhsWindowHeightNote')}</p>
      )}
      <p>{t('terrainCoverage')}{slug==='yu-fung'&&t('airportCoverage')}{t('imageryCoverage')}</p>
      <p>{t('noiseSourcesNote')}</p>
      <p>Map and Aerial Photograph from Lands Department · Image ©2002, 2016, 2024 NASA/USGS · SunCalc</p>
    </details>
  </section>;
}

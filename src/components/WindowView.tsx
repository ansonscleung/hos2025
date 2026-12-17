import { t, blockName } from '../i18n';
import {useEffect,useMemo,useRef,useState} from 'react';
import {maps} from '../mapProjection';
import {useEstatePlan,type EstateProps} from './EstatePlan';
import type {UnitPriceRecord} from '../types';
import {clock,court,daylight,exposure,level,loadWorld,sun,xy,sections,type World} from '../windowScene';
import {getLandmarks,groups,type Landmark} from '../windowLandmarks';
import {createScene,projectLandmark} from '../windowRenderer';

type Props=Pick<EstateProps,'estate'|'coords'|'stacks'|'block'|'selected'|'select'> & {
  floor:number; units:UnitPriceRecord[]; setFloor:(n:number)=>void;
};


function distance(m:number){
  return m<1000?Math.round(m)+t("米"):(m/1000).toFixed(2)+t("公里");
}

function DirectionMap({target,x,y,angle}:{target:Landmark;x:number;y:number;angle:number}){
  const scale=50/Math.max(80,target.distance);
  const project=([east,north]:number[])=>[(east-x)*scale,(y-north)*scale];
  const [tx,ty]=project([target.x,target.y]);
  return <svg viewBox="-70 -70 140 140" width="140" height="140" className="shrink-0 rounded-xl bg-slate-950" role="img" aria-label={t("北向上，橙色為")+target.name+t("，藍色為目前視角")}>
    <circle r="50" fill="none" stroke="#475569" strokeDasharray="2 3"/>
    <path d="M0 0 L-55 -55 A78 78 0 0 1 55 -55Z" fill="#38bdf8" opacity=".22" transform={`rotate(${angle})`}/>
    {target.paths?.map((path,i)=><polyline key={i} points={path.map(p=>project(p).join(',')).join(' ')} fill="none" stroke="#fb923c" strokeWidth="2" strokeLinejoin="round"/>)}
    <line x2={tx} y2={ty} stroke="white" strokeDasharray="3 3"/>
    <circle r="4" fill="#38bdf8" stroke="white"/>
    <circle cx={tx} cy={ty} r="4" fill="#fb923c" stroke="white"/>
    <text y="-55" fill="white" fontSize="11" textAnchor="middle">{t("北")}</text>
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
  const [aerial,setAerial]=useState(true);
  const [photo,setPhoto]=useState('');
  const [picked,setPicked]=useState('');
  const canvas=useRef<HTMLCanvasElement>(null);
  const scene=useRef<ReturnType<typeof createScene>|null>(null);
  const {block,floor,units}=props;
  // The price list omits some flats on otherwise standard residential floors.
  const lastFloor=(n:number)=>section.short?.[n]??section.last;
  const flats=plan.targets.filter(t=>t.block===block && floor>=section.first && floor<=lastFloor(t.unit));
  const listed=new Set(units.filter(u=>u.block===block&&u.floor===floor).map(u=>u.unit));
  const unit=props.selected??flats.find(t=>listed.has(t.unit))?.unit??flats[0]?.unit;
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
      if(check(sun(slug,day,m))!==t("可直射"))continue;
      const prev=ranges[ranges.length-1];
      if(prev?.[1]===m)prev[1]=Math.min(m+5,set);
      else ranges.push([m,Math.min(m+5,set)]);
    }
    return ranges;
  },[check,day,set,slug]);
  useEffect(()=>{
    const controller=new AbortController();
    loadWorld(slug,controller.signal).then(setWorld).catch(()=>{if(controller.signal.aborted)return;setError(t("未能載入地形及樓宇，請重新開啟窗景。"))});
    return ()=>controller.abort();
  },[slug]);
  useEffect(()=>{
    if(!canvas.current||!valid||!world)return;
    try{scene.current=createScene(canvas.current,world,blocks)}
    catch(e){console.error(e);setError(t("未能啟動 3D 畫面，請檢查 WebGL 2 支援。日照估算仍可使用。"))}
    return ()=>{scene.current?.dispose();scene.current=null};
  },[world,blocks,valid]);
  useEffect(()=>{
    setPicked('');
    scene.current?.update(v,angle,pitch,sun(slug,day,minute));
  },[world,blocks,v,angle,pitch,day,minute,valid]);
  useEffect(()=>{
    if(!scene.current)return;
    let live=true;
    setPhoto(aerial?t("載入地政總署影像中…"):'');
    scene.current.aerial(aerial).then(()=>{if(live)setPhoto('')}).catch(()=>{if(live)setPhoto(t("影像未能載入，現用地形配色。"))});
    return ()=>{live=false};
  },[world,blocks,valid,aerial]);
  const focus=()=>{
    setPan(Math.max(-89,Math.min(89,((solar.az-normal+540)%360)-180)));
    setPitch(Math.max(-30,Math.min(85,solar.alt)));
  };
  return <section className="pick-panel space-y-3 text-sm">
    <div className="flex items-center gap-3 flex-wrap">
      <strong>{props.estate.name} · {blockName(block)}</strong>
      <select className="pick-btn" aria-label={t("窗景樓層")} value={floor} onChange={e=>changeFloor(+e.target.value)}>
        {floors.map(n=><option key={n} value={n}>{n} {t("樓")}{valid&&n>lastFloor(unit)?t("（轉室）"):''}</option>)}
      </select>
      <select className="pick-btn" aria-label={t("窗景單位")} value={valid?unit:''} onChange={e=>props.select(block,+e.target.value)}>
        {!valid&&<option disabled value="">{t("選擇單位")}</option>}
        {flats.map(u=><option key={u.unit} value={u.unit}>{u.unit} {t("室")}{listed.has(u.unit)?'':t("（圖則模擬）")}</option>)}
      </select>
      {valid&&<strong>{coord.windowDir}</strong>}
      {valid&&<a className="underline text-xs" href={`?estate=${slug}&block=${block}&floor=${floor}&window=${unit}${target?'&landmark='+encodeURIComponent(target.name):''}`}>{t("此單位窗景連結")}</a>}
      <label className="ml-auto"><input type="checkbox" checked={aerial} onChange={e=>setAerial(e.target.checked)}/> {t("航空影像")}</label>
    </div>
    {slug==='yu-fung'&&<p className="text-xs leading-5">{t("地政總署 5 米地形檔仍將裕豐苑一帶記為 0 米。航空影像可顯示填海陸地，但地面高度未更新，關閉影像時部分陸地會顯示為水面。請勿據此判斷海景。")}</p>}
    {valid&&!listed.has(unit)&&<p role="status" className="text-xs leading-5">{t("價單未列出")} {blockName(block)} {floor} {t("樓")} {unit} {t("室。窗景及日照按標準層圖則推算，未能確認該位置的實際用途或可售狀態。")}</p>}
    {error&&<p role="alert">{error}</p>}
    {!valid?<p>{t("請選擇本層有窗向資料的單位。")}</p>:<>
      {landmarks.length>0&&<div className="flex flex-wrap items-center gap-2 text-xs">
        <label className="flex min-w-0 items-center gap-2 flex-1">
          <span className="shrink-0">{t("噪音來源及地標")}</span>
          <select className="pick-btn w-full min-w-0" aria-label={t("噪音來源及地標")} value={landmark} onChange={e=>{setPicked('');setLandmark(e.target.value)}}>
            <option value="">{t("選擇附近地點")}</option>
            {groups.map(group=><optgroup key={group} label={t(group)}>
              {landmarks.filter(t=>t.group===group).map(t=><option key={t.name} value={t.name}>{t.name} · {distance(t.distance)}</option>)}
            </optgroup>)}
          </select>
        </label>
        {target&&<button disabled={!reachable} className="pick-btn" onClick={()=>{setPan(target.pan);setPitch(target.pitch)}}>{t("對準地標")}</button>}
        {target&&<div className="w-full flex flex-wrap items-center gap-3">
          <DirectionMap target={target} x={x} y={y} angle={angle}/>
          <div className="flex-1 min-w-36 leading-5 space-y-1">
            <strong className="text-sm">{target.name} · {target.bearing.toFixed(1)}°</strong>
            <p>{target.paths?t("至最近路段"):target.b?t("至樓頂參考點"):t("至定位點")}{t("水平距離約")} {distance(target.distance)}{!reachable?t("· 超出此窗轉向範圍"):''}</p>
            {target.b?.estimated?<p>{t("估算樓頂約")} {target.b.top.toFixed(1)} {t("mPD。按")} <a className="underline" href="https://www.building.com.hk/plibrary/cathay/cpc.html" target="_blank" rel="noreferrer">{t("23 層")}</a>{t("、假設每層 3.4 米及地面 5.1 mPD 推算，輪廓及高度未經實測。")}</p>
              :target.b?<p>{t("頂部")} {target.b.top.toFixed(1)} {t("mPD · 底部")} {target.b.base.toFixed(1)} mPD · {target.b.name==='國泰城'||target.b.name==='菜鳥智慧港'?t("塔樓高"):t("樓高")}{t("約")} {(target.b.top-target.b.base).toFixed(1)} {t("米")}</p>
              :<p>{target.paths?t("橙線為已收錄走線，橙點為最近點。"):t("橙點為位置參考。")}{t("視角按地形高度估算，未核實")}{target.paths?t("路面或橋面"):t("建築物")}{t("高度。")}</p>}
            <p>{t("藍色扇形代表目前視角。距離及遮擋不能推算實際噪音。")}</p>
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
          }}>{target.name}{t("方向 ·")} {distance(target.distance)}</span>
        </div>}
        <canvas ref={canvas} width={1080} height={580} className="w-full block cursor-crosshair" aria-label={t("點選樓宇或山坡查看資料")} onClick={e=>{
          const r=e.currentTarget.getBoundingClientRect();
          const dx=e.clientX-r.left-r.width/2,dy=e.clientY-r.top-r.height/2;
          const snap=marker&&!marker.arrow&&Math.hypot(dx-marker.x*r.width/2,dy+marker.y*r.height/2)<=12;
          setPicked(scene.current?.pick(snap?marker.x:2*dx/r.width,snap?marker.y:-2*dy/r.height)??'');
        }}/>
        <div className="absolute top-2 left-2 bg-slate-900/75 rounded px-2 py-1 text-xs pointer-events-none">{world?Math.round(angle)%360+'° · '+clock(minute):t("載入地形及樓宇中…")}</div>
        {aerial&&<a href="https://mapapiportal.hkmapservice.gov.hk/disclaimer" target="_blank" rel="noreferrer" className="absolute bottom-0 right-0 flex items-center bg-white/90 text-black text-[10px]">© Map information from Lands Department<img src="https://api.hkmapservice.gov.hk/mapapi/landsdlogo.jpg" alt={t("地政總署")} className="h-6"/></a>}
      </div>
      <p className="text-xs" aria-live="polite">{picked||(marker?.arrow?t("箭嘴指向畫面外的地標。"):marker?t("標記表示地標方向，可能受遮擋。點擊標記查看視線最先遇到的建築或地形。"):'')||photo||t("點選樓宇查名稱、頂部標高及距離，點選山坡查地形高度。")}</p>
      <div className="grid grid-cols-2 gap-3">
        <label>{t("左右望 ·")} {Math.round(pan)}°<input className="block w-full" type="range" min={-89} max={89} value={pan} onChange={e=>setPan(+e.target.value)}/></label>
        <label>{t("俯仰 ·")} {Math.round(pitch)}°<input className="block w-full" type="range" min={-65} max={85} value={pitch} onChange={e=>setPitch(+e.target.value)}/></label>
        <button className="pick-btn col-span-2" onClick={()=>{setPan(0);setPitch(3)}}>{t("返回正面窗景")}</button>
      </div>
      <div className="rounded-xl border border-slate-400/40 p-3 space-y-2">
        <div className="flex items-center gap-2 flex-wrap">
          <strong>{t("日照 · 香港時間")}</strong>
          <input type="date" className="pick-input" value={day} onChange={e=>{if(/^\d{4}-\d\d-\d\d$/.test(e.target.value))setDay(e.target.value)}}/>
          {['06-21','12-21'].map(md=><button key={md} className="pick-btn" onClick={()=>setDay(day.slice(0,5)+md)}>{md==='06-21'?t("夏季 6/21"):t("冬季 12/21")}</button>)}
          <button className="pick-btn" onClick={()=>setMinute(rise)}>{t("日出")} {clock(rise)}</button>
          <button className="pick-btn" onClick={()=>setMinute(set)}>{t("日落")} {clock(set)}</button>
        </div>
        <label className="flex items-center gap-2">{clock(minute)}
          <input className="flex-1 min-w-0" aria-label={t("香港時間")} type="range" min={300} max={1200} value={minute} onChange={e=>setMinute(+e.target.value)}/>
          <button className="pick-btn" disabled={Math.cos((solar.az-normal)*Math.PI/180)<=0} onClick={focus}>{t("望向太陽")}</button>
        </label>
        <p>{t("太陽方位")} {solar.az.toFixed(1)}{t("° · 仰角")} {solar.alt.toFixed(1)}° · <strong>{check?.(solar)}</strong></p>
        <p>{t("午後可能直射")}　{!check?t("計算中…"):spans.map(([a,b])=>clock(a)+'–'+clock(b)).join('、')||t("未見直射")}</p>
        <p className="text-xs">{t("每 5 分鐘檢查一次窗外視點。日出日落按天文時間，山脊或樓宇可提早遮住太陽。未計窗框、簷篷、玻璃及天氣，不能推算室溫。")}</p>
      </div>
      <p>{t("樓面")} {level(section,floor).toFixed(3)} {t("mPD · 模擬眼高")} {eye.toFixed(3)} mPD</p>
    </>}
    <details className="text-xs leading-5"><summary className="cursor-pointer">{t("模型範圍、資料來源及限制")}</summary>
      <p><a className="underline" href={props.estate.salesBrochureUrl+'#page='+section.page} target="_blank" rel="noreferrer">{t("樓書橫截面圖（PDF 第")} {section.page} {t("頁）")}</a> {blockName(block)} {section.first} {t("樓 +")}{section.base.toFixed(3)} {t("mPD。每層 2.75 米，頂層至天台按")} {section.roof.toFixed(2)} {t("米估算。")}{slug==='wui-hei'&&t("匯熙苑部分頂層高度為 2.965 米。")}{t("眼高 1.55 米。苑內用標準層輪廓，未計平台、核心筒及天台設施。")}</p>
      <p>{t("地政總署 5 米數碼地形模型（約 ±5 米，可含樹冠及橋樑），中心以外 1 公里改用 25 米取樣，延伸約 9 公里。CSDI 建築物按輪廓及標高拉成立體，約 1.2 公里內保留有高度資料的樓宇，至 2.4 公里選取較高或大型樓宇，至 4 公里另收錄主要地標及部分高樓。缺高度者未建模。")}{slug==='yu-fung'&&t("赤鱲角機場及香港口岸一帶另行納入，豁免上述距離及高度限制。")}{t("航空影像覆蓋地面及範圍內的現有樓頂。外牆參考屋頂顏色，窗格及水面為示意。拍攝日期及視差可能令屋頂影像與模型不吻合。")}</p>
      <p>{t("參考點來自地政總署、九巴及 OpenStreetMap。小圖只顯示已收錄的附近路段，未計交通流量、列車班次、航道、噪音屏障、隔音窗或聲音反射。地下路軌不作露天噪音來源標示。")}</p>
      <p>Map and Aerial Photograph from Lands Department · Image ©2002, 2016, 2024 NASA/USGS · SunCalc</p>
    </details>
  </section>;
}

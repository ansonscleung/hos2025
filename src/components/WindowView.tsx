import { useEffect, useRef, useState } from 'react';
import { maps } from '../mapProjection';
import neighbours from '../yingNeighbours.json';
import { useEstatePlan, type EstateProps } from './EstatePlan';
import type { UnitPriceRecord } from '../types';

type Props = Pick<EstateProps,'estate'|'coords'|'stacks'|'block'|'selected'|'select'> & {
  floor: number;
  units: UnitPriceRecord[];
  setFloor: (n:number)=>void;
};

// Brochure PDF pp. 87, 25–31. The 2.79 m interval starts AT the top flat.
function level(block:string, floor:number) {
  return block === 'A' ? 57.55 + (floor-2)*2.75 : 63.05 + (floor-3)*2.75;
}

const {position} = maps['ying-fai'];
type Point = {lat:number;lng:number};
type Wall = {x:number;y:number;dx:number;dy:number;top:number;base:number;step:number;local:boolean};

function render(canvas:HTMLCanvasElement, origin:Point, bearing:number, eye:number,
  plan:ReturnType<typeof useEstatePlan>, current:number, ground:number) {
  const ctx = canvas.getContext('2d')!;
  const walls:Wall[] = [];
  function building(points:Point[],base:number,top:number,step:number,local:boolean) {
    points.forEach((a,i)=>{
      const b = points[(i+1)%points.length];
      walls.push({x:(a.lng-origin.lng)*102930,y:(a.lat-origin.lat)*110750,
        dx:(b.lng-a.lng)*102930,dy:(b.lat-a.lat)*110750,base,top,step,local});
    });
  }
  plan.targets.forEach(({block},i)=>{
    if(i===current) return;
    building(plan.config.units[i].points.map(([x,y])=>position(x,y)),level(block,block==='A'?2:3),
      level(block,block==='A'?39:38)+2.79,2.75,true);
  });
  for(const n of neighbours) building(n.points.map(([lat,lng])=>({lat,lng})),ground,ground+n.levels*3,3,false);

  const {width:w,height:h}=canvas;
  const horizon=h*.39, focal=w/2;
  const sky=ctx.createLinearGradient(0,0,0,h);
  sky.addColorStop(0,'#81bcda');
  sky.addColorStop(.39,'#eff6f7');
  sky.addColorStop(.391,'#d9e5e3');
  sky.addColorStop(1,'#a5bbb6');
  ctx.fillStyle=sky;
  ctx.fillRect(0,0,w,h);
  // Intersect one horizontal ray per pixel column with vertical facades.
  for(let col=0;col<w;col++){
    const offset=Math.atan((col-w/2)/focal);
    const angle=bearing*Math.PI/180+offset;
    const rx=Math.sin(angle), ry=Math.cos(angle);
    const hits=[];
    for(const wall of walls){
      const {x,y,dx,dy}=wall;
      const det=rx*dy-ry*dx;
      if(Math.abs(det)<1e-8) continue;
      const u=(x*ry-y*rx)/det;
      const distance=(x*dy-y*dx)/det;
      if(u>=0 && u<=1 && distance>0.5) hits.push({wall,distance});
    }
    let bottom=h;
    for(const {wall,distance} of hits.sort((a,b)=>a.distance-b.distance)){
      const scale=focal/(distance*Math.cos(offset));
      const roof=Math.max(0,Math.round(horizon+(eye-wall.top)*scale));
      if(roof>=bottom) continue;
      const shade=Math.round(43+17*Math.abs(wall.dx)/Math.hypot(wall.dx,wall.dy)+Math.min(20,distance/20));
      ctx.fillStyle=wall.local?'hsl(202 28% '+shade+'%)':'hsl(32 28% '+shade+'%)';
      ctx.fillRect(col,roof,1,bottom-roof);
      ctx.fillStyle='#ffffff50';
      ctx.fillRect(col,roof,1,1);
      if(scale*wall.step>4){
        for(let z=wall.base;z<wall.top-.1;z+=wall.step){
          const y=Math.round(horizon+(eye-z)*scale);
          if(y>=roof && y<bottom) ctx.fillRect(col,y,1,1);
        }
      }
      bottom=roof;
      if(!bottom) break;
    }
  }
}

export default function WindowView(props:Props) {
  const plan=useEstatePlan(props);
  const canvas=useRef<HTMLCanvasElement>(null);
  const [pan,setPan]=useState(0);
  const [ground,setGround]=useState(35);
  const {block,floor,units}=props;
  const flats=units.filter(u=>u.block===block && u.floor===floor).sort((a,b)=>a.unit-b.unit);
  const unit=props.selected ?? flats[0]?.unit;
  const index=plan.targets.findIndex(t=>t.block===block && t.unit===unit);
  const coord=plan.config.units[index];
  const eye=level(block,floor)+1.55;
  const bearing=((coord?.windowBearing??0)+pan+360)%360;
  const valid=flats.some(u=>u.unit===unit) && !!coord?.windowPoint && coord.windowBearing!==undefined;
  const floors=units.filter(u=>u.block===block && u.unit===unit).map(u=>u.floor).sort((a,b)=>a-b);
  useEffect(()=>{
    if(valid && canvas.current && coord.windowPoint)
      render(canvas.current,position(...coord.windowPoint),bearing,eye,plan,index,ground);
  },[valid,coord,bearing,eye,plan,index,ground]);

  return <section className="pick-panel space-y-3 text-sm">
    <div className="flex items-center gap-3 flex-wrap">
      <strong>影輝苑 · {block} 座</strong>
      <select className="pick-btn" aria-label="窗景單位" value={valid?unit:''} onChange={e=>props.select(block,+e.target.value)}>
        {!valid && <option disabled value="">選擇單位</option>}
        {flats.map(u=><option key={u.unit} value={u.unit}>{u.unit} 室</option>)}
      </select>
      {valid && <strong>{floor} 樓 · {coord.windowDir}</strong>}
    </div>
    {valid ? <>
      <div className="relative overflow-hidden rounded-xl bg-slate-800 text-white">
        <canvas ref={canvas} width={1080} height={580} className="w-full block" aria-label="客飯廳向外望的樓宇遮擋示意"/>
        <div className="absolute top-2 left-1/2 -translate-x-1/2 bg-slate-900/75 rounded-full px-3 py-1">{Math.round(bearing)%360}°</div>
        <div className="absolute bottom-2 left-2 bg-slate-900/75 rounded px-2 py-1 text-xs">視角 90° · 僅示已建模樓宇</div>
      </div>
      <div className="flex gap-3 flex-wrap text-xs"><span>🟦 苑內樓翼</span><span>🟫 周邊樓宇估算</span><span>空白位置仍可能有遮擋</span></div>
      <label className="flex items-center gap-3">樓層
        <input className="flex-1 min-w-0" type="range" min={0} max={floors.length-1} value={floors.indexOf(floor)} aria-valuetext={floor+' 樓'} onChange={e=>{
          if(props.selected===null) props.select(block,unit);
          props.setFloor(floors[+e.target.value]);
        }}/>
        {floor} 樓
      </label>
      <label className="flex items-center gap-3">左右望
        <input className="flex-1 min-w-0" type="range" min={-75} max={75} value={pan} onChange={e=>setPan(+e.target.value)}/>
        <button className="pick-btn" onClick={()=>setPan(0)}>回正</button>
      </label>
      <p>樓面 {level(block,floor).toFixed(3)} mPD · 模擬眼高 {eye.toFixed(3)} mPD</p>
    </> : <p>請選擇本層有窗向資料的單位。</p>}
    <div className="text-xs leading-5 space-y-2">
      <p>以標準層單位輪廓估算，未涵蓋平台、核心筒、天台設施、山勢及全部鄰樓。地面顏色只作背景，不能據此判定海景或開揚程度。</p>
      <details><summary className="cursor-pointer">高度依據及周邊地面假設</summary>
        <p><a className="underline" href={props.estate.salesBrochureUrl+'#page=87'} target="_blank" rel="noreferrer">樓書第 85 頁橫截面圖</a>標示 A 座 2 樓 +57.550、B 座 3 樓 +63.050 mPD。其餘樓面按每層 2.75 米推算，頂層至天台 2.79 米。視點高於樓面 1.55 米。</p>
        <label>周邊樓宇統一假設地面 {ground} mPD，每層 3 米
          <input className="w-full" type="range" min={0} max={100} value={ground} onChange={e=>setGround(+e.target.value)}/>
        </label>
      </details>
      <a className="underline" href="https://www.openstreetmap.org/copyright">周邊樓宇資料 © OpenStreetMap contributors · ODbL</a>
    </div>
  </section>;
}

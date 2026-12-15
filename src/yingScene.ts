import SunCalc from 'suncalc';
import { maps } from './mapProjection';
import type { useEstatePlan } from './components/EstatePlan';

export type Building={name:string;base:number;top:number;floors:number|null;points:number[][];local?:boolean};
export type World={near:Uint16Array;far:Uint16Array;buildings:Building[]};
const lat=22.324233, lng=114.265565;
export const xy=({lat:y,lng:x}:{lat:number;lng:number})=>[(x-lng)*102930,(y-lat)*110750];
export const level=(block:string,floor:number)=>block==='A'?57.55+(floor-2)*2.75:63.05+(floor-3)*2.75;
export const rad=Math.PI/180;
export async function loadWorld():Promise<World>{
  async function read(name:string){
    const r=await fetch(import.meta.env.BASE_URL+'data/estates/ying-fai/'+name);
    if(!r.ok) throw Error(name);
    return r;
  }
  async function grid(step:number,size:number){
    const a=new Uint16Array(await (await read('terrain-'+step+'.bin')).arrayBuffer());
    if(a.length!==size*size)throw Error('grid');
    return a;
  }
  const [near,far,buildings]=await Promise.all([grid(5,401),grid(25,721),read('buildings.json').then(r=>r.json())]);
  return {near,far,buildings};
}
export function height(w:World,x:number,y:number){
  const close=Math.max(Math.abs(x),Math.abs(y))<=1000;
  const [grid,n,s]=close?[w.near,200,5] as const:[w.far,360,25] as const;
  return grid[(n-Math.round(y/s))*(2*n+1)+n+Math.round(x/s)]??0;
}
export function court(plan:ReturnType<typeof useEstatePlan>,current:number):Building[]{
  return plan.targets.flatMap(({block,unit},i)=>i===current?[]:[{
    local:true,name:'影輝苑 '+block+' 座 '+unit+' 室樓翼',base:level(block,block==='A'?2:3),
    top:level(block,block==='A'?39:38)+2.79,floors:block==='A'?38:36,
    points:plan.config.units[i].points.map(([x,y])=>xy(maps['ying-fai'].position(x,y)))
  }]);
}
export function sun(day:string,minute:number){
  const t=new Date(Date.parse(day+'T00:00:00+08:00')+minute*60000);
  const p=SunCalc.getPosition(t,lat,lng);
  return {az:p.azimuth/rad+180,alt:p.altitude/rad};
}
export const clock=(m:number)=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
export function daylight(day:string){
  const times=SunCalc.getTimes(new Date(day+'T12:00:00+08:00'),lat,lng);
  const minute=(d:Date)=>Math.round((d.getTime()-Date.parse(day+'T00:00:00+08:00'))/60000);
  return [minute(times.sunrise),minute(times.sunset)];
}
export type Viewpoint={x:number;y:number;eye:number;normal:number};
export function exposure(world:World,blocks:Building[],v:Viewpoint){
  // Bounding circles reject buildings outside each solar ray.
  const candidates=blocks.filter(b=>b.top>v.eye).map(b=>{
    const [x,y]=b.points[0];
    const radius=Math.max(...b.points.map(([u,w])=>Math.hypot(u-x,w-y)));
    return {b,x:x-v.x,y:y-v.y,radius};
  });
  return ({az,alt}:ReturnType<typeof sun>)=>{
    if(alt<=0)return '太陽在地平線下';
    if(Math.cos((az-v.normal)*rad)<=0)return '太陽在窗背';
    const dx=Math.sin(az*rad),dy=Math.cos(az*rad),slope=Math.tan(alt*rad);
    let limit=8900,reason='可直射';
    for(const {b,x,y,radius} of candidates){
      if(Math.abs(x*dy-y*dx)>radius || x*dx+y*dy < -radius)continue;
      for(let i=0;i<b.points.length;i++){
        const [a,c]=b.points[i], [u,w]=b.points[(i+1)%b.points.length];
        const det=dx*(w-c)-dy*(u-a);
        if(Math.abs(det)<1e-8)continue;
        const f=((a-v.x)*dy-(c-v.y)*dx)/det;
        if(f<0||f>1)continue;
        const d=((a-v.x)*(w-c)-(c-v.y)*(u-a))/det;
        if(d>.5 && d<limit && v.eye+d*slope<=b.top && v.eye+d*slope>=b.base){
          limit=d;reason=(b.name||'樓宇')+'遮擋';
        }
      }
    }
    for(let d=5;d<limit && v.eye+d*slope<610;d+=d<1100?5:20){
      if(height(world,v.x+d*dx,v.y+d*dy)>v.eye+d*slope)return '地形遮擋';
    }
    return reason;
  };
}

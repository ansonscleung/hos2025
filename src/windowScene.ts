import { t, formatAddress } from './i18n';
import SunCalc from 'suncalc';
import { maps } from './mapProjection';
import type { useEstatePlan } from './components/EstatePlan';

export type Building={name:string;base:number;top:number;floors:number|null;points:number[][];local?:boolean;colourKey?:string;estimated?:boolean};
import centres from './sceneCentres.json';
import type {EstateSlug, EstateIndexEntry} from './types';
export type World={slug:EstateSlug;routes:Record<string,number[][][]>;near:Uint16Array;far:Uint16Array;buildings:Building[]};
type Section={first:number;base:number;last:number;roof:number;page:number;step?:number;short?:Record<number,number>};
function section(first:number,base:number,last:number,roof:number,page:number,short?:Record<number,number>,step?:number):Section{
  return {first,base,last,roof,page,short,step};
}
// PDF page numbers include the cover. Short wings use the final residential
// floor specified in the brochure, independent of gaps in the price list.
export const sections:Record<EstateSlug,Record<string,Section>>={
  'kai-yeung':{A:section(1,14.94,40,2.79,83),B:section(1,14.94,40,2.79,84)},
  'wui-hei':{A:section(2,20.95,16,2.79,79),B:section(2,20.95,16,2.79,80)},
  'ying-fai':{A:section(2,57.55,39,2.79,87),B:section(3,63.05,38,2.79,87)},
  'long-fung':{
    A:section(2,28.35,39,2.79,100),
    B:section(3,34.95,40,2.79,103,{3:23,4:23,8:24,9:24}),
    C:section(3,34.95,40,2.79,104,{3:25,4:25,5:23}),
    D:section(3,34.95,40,2.79,105,{7:32,11:32,12:25})
  },
  'yu-fung':{
    A:section(2,18.85,15,2.8,127),B:section(2,19.65,38,2.8,128),
    C:section(2,19.65,39,2.8,129,{17:28,18:28,19:28}),D:section(2,17.9,29,2.8,130)
  },
  'hemma-sky':{
    '1A':section(1,16,40,2.8,0,undefined,2.8),
    '1B':section(1,16,40,2.8,0,undefined,2.8),
    '2A':section(1,16,40,2.8,0,undefined,2.8),
    '2B':section(1,16,40,2.8,0,undefined,2.8)
  },
  'hemma-sapphire':{
    '1A':section(1,204.1,21,2.8,0,undefined,2.8),
    '1B':section(1,204.1,21,2.8,0,undefined,2.8),
    '2A':section(1,203.5,15,2.8,0,undefined,2.8),
    '2B':section(1,203.5,15,2.8,0,undefined,2.8),
    '3A':section(1,203.5,15,2.8,0,undefined,2.8),
    '3B':section(1,203.5,15,2.8,0,undefined,2.8),
    '4A':section(1,203.5,15,2.8,0,undefined,2.8),
    '4B':section(1,203.5,15,2.8,0,undefined,2.8),
    '5A':section(1,203.5,21,2.8,0,undefined,2.8),
    '5B':section(1,203.5,21,2.8,0,undefined,2.8)
  }
};
export function xy(slug:EstateSlug,{lat:y,lng:x}:{lat:number;lng:number}){
  const [lat,lng]=centres[slug];
  return [(x-lng)*102930,(y-lat)*110750];
}
export const level=(s:Section,floor:number)=>s.base+(floor-s.first)*(s.step??2.75);
export const rad=Math.PI/180;
export async function loadWorld(slug:EstateSlug,signal:AbortSignal):Promise<World>{
  async function read(name:string){
    const r=await fetch(import.meta.env.BASE_URL+'data/estates/'+slug+'/'+name,{signal});
    if(!r.ok) throw Error(name);
    return r;
  }
  async function grid(step:number,size:number){
    const a=new Uint16Array(await (await read('terrain-'+step+'.bin')).arrayBuffer());
    if(a.length!==size*size)throw Error('grid');
    return a;
  }
  const [near,far,buildings,routes]=await Promise.all([grid(5,401),grid(25,721),read('buildings.json').then(r=>r.json()),read('routes.json').then(r=>r.json())]);
  if(slug==='yu-fung'){
    // CSDI merges The Headland into the 10-storey office outline. Approximate
    // its southwest wing from LandsD imagery and the Cathay City footprint.
    // https://www.building.com.hk/plibrary/cathay/cpc.html confirms 23 storeys.
    // Assume 3.4 m per storey from the campus ground, not from the office roof.
    const hotel:Building={
      name:'逸泰居（國泰城）',estimated:true,base:5.1,top:5.1+23*3.4,floors:23,
      points:[[-1876,-126],[-1833,-117],[-1828,-140],[-1871,-149]]
    };
    buildings.push(hotel);
  }
  return {slug,near,far,buildings,routes};
}
export function height(w:World,x:number,y:number){
  const close=Math.max(Math.abs(x),Math.abs(y))<=1000;
  const [grid,n,s]=close?[w.near,200,5] as const:[w.far,360,25] as const;
  return grid[(n-Math.round(y/s))*(2*n+1)+n+Math.round(x/s)]??0;
}
export function court(estate:EstateIndexEntry,plan:ReturnType<typeof useEstatePlan>,current:number):Building[]{
  const slug=estate.slug;
  return plan.targets.flatMap(({block,unit},i)=>{
    if(i===current)return [];
    const s=sections[slug][block];
    const last=s.short?.[unit]??s.last;
    return [{
      local:true,colourKey:slug+block,name:formatAddress({ estate: estate.name, block, unit, blockStyle: estate.blockStyle, flatStyle: estate.flatStyle })+t('wingSuffix'),base:s.base,
      top:level(s,last)+s.roof,floors:last-s.first+1,
      points:plan.config.units[i].points.map(([x,y])=>xy(slug,maps[slug].position(x,y)))
    }];
  });
}
export function sun(slug:EstateSlug,day:string,minute:number){
  const [lat,lng]=centres[slug];
  const t=new Date(Date.parse(day+'T00:00:00+08:00')+minute*60000);
  const p=SunCalc.getPosition(t,lat,lng);
  return {az:p.azimuth/rad+180,alt:p.altitude/rad};
}
export const clock=(m:number)=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
export function daylight(slug:EstateSlug,day:string){
  const [lat,lng]=centres[slug];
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
    if(alt<=0)return t('sunBelowHorizon');
    if(Math.cos((az-v.normal)*rad)<=0)return t('sunBehindWindow');
    const dx=Math.sin(az*rad),dy=Math.cos(az*rad),slope=Math.tan(alt*rad);
    let limit=8900,reason=t('directSunlight');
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
          limit=d;reason=(b.name||t('blockingBuilding'))+t('blocksSunlight');
        }
      }
    }
    for(let d=5;d<limit && v.eye+d*slope<1000;d+=d<1100?5:20){
      if(height(world,v.x+d*dx,v.y+d*dy)>v.eye+d*slope)return t('terrainObstruction');
    }
    return reason;
  };
}

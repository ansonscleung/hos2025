import type {EstateSlug} from './types';
import {xy,height, type Building, type Viewpoint, type World} from './windowScene';
import {direction,landmarkDirection} from './windowRenderer';

type Group='transportNoise'|'stationsAndInterchanges'|'shoppingAndLandmarks';
export const groups:Group[]=['transportNoise','stationsAndInterchanges','shoppingAndLandmarks'];
type Place=[string,number,number,Group];
const [traffic,transit]=groups;
// Lat/lon reference points only. Stations are from LandsD locationSearch.
// Bus points use KMB stop coordinates or the OSM terminus where indicated.
const points:Record<EstateSlug,Place[]>={
  'kai-yeung':[
    ['啟德主場館',22.322229,114.19733,traffic], // OSM way 609099609
    ['啟德巴士總站',22.330851,114.197597,traffic],
    ['港鐵宋皇臺站',22.325622,114.190609,transit],['港鐵啟德站',22.330416,114.199345,transit]
  ],
  'wui-hei':[['錦上路站巴士總站',22.433865,114.063770,traffic]],
  'long-fung':[
    ['朗屏邨巴士總站',22.450544,114.022894,traffic],['朗屏站巴士總站',22.449321,114.027066,traffic],
    ['港鐵天水圍站',22.447885,114.004474,transit]
  ],
  'ying-fai':[['坑口站巴士上落客區',22.315349,114.264810,traffic]],
  'yu-fung':[['迎東邨巴士總站',22.297116,113.953214,traffic]], // OSM node 8296388827
  'hemma-sky':[
    ['啟德主場館',22.322229,114.19733,traffic],
    ['啟德巴士總站',22.330851,114.197597,traffic],
    ['港鐵宋皇臺站',22.325622,114.190609,transit],
    ['港鐵啟德站',22.330416,114.199345,transit]
  ],
  'hemma-sapphire':[
    ['安達邨巴士總站',22.321944,114.233961,traffic],
    ['安泰邨巴士總站',22.328208,114.231438,traffic],
    ['港鐵觀塘站',22.312233,114.226383,transit],
    ['港鐵彩虹站',22.334890,114.208850,transit]
  ]
};
const buildings:Record<EstateSlug,string[][]>={
  'kai-yeung':[['啟德郵輪碼頭','九龍城渡輪碼頭'],[],['九龍城廣場','欣榮商場','翔龍灣廣場','晴朗商場','播道醫院']],
  'wui-hei':[['港鐵維修中心'],['錦上路站'],['錦田中心','爾巒商場','朗善商場','博愛醫院']],
  'long-fung':[['元朗車廠'],['朗屏站','朗天路公共運輸交匯處'],['朗屏商場','元朗廣場','富來商場','開心廣場','朗天商場']],
  'ying-fai':[[],['港鐵坑口站','港鐵寶琳站','港鐵將軍澳站'],['將軍澳醫院','景林商場','富寧花園商場','明德商場','慧安商場','寶林體育館']],
  'yu-fung':[
    ['旅檢大樓','香港國際機場二號客運大樓','香港國際機場一號客運大樓','中場客運廊','小蠔灣車廠'],
    ['港鐵東涌站','機場站','博覽館站'],
    ['亞洲國際博覽館','航空交通控制塔','國泰城','逸泰居（國泰城）','菜鳥智慧港','國泰總部大樓','國泰飛行培訓中心','迎東商場','裕雅商場','富東廣場','北大嶼山醫院']
  ],
  'hemma-sky':[['啟德郵輪碼頭','九龍城渡輪碼頭'],['九龍灣站'],['啟德零售館１','啟德體藝館','晴朗商場','九龍城廣場','欣榮商場','翔龍灣廣場','播道醫院']],
  'hemma-sapphire':[[],['觀塘站','九龍灣站'],['安楹商場','安秀商場','安達商場北翼','順安商場','順利商場','順天商場','秀茂坪商場','寶達商場','曉麗商場','順利邨體育館','彩雲商場']]
};

export type Landmark=ReturnType<typeof direction>&{
  name:string;group:Group;b?:Building;paths?:number[][][];
};
function nearest(paths:number[][][],v:Viewpoint){
  let distance=Infinity,x=0,y=0;
  for(const path of paths)for(let i=1;i<path.length;i++){
    const [a,b]=path[i-1],dx=path[i][0]-a,dy=path[i][1]-b;
    const t=Math.max(0,Math.min(1,((v.x-a)*dx+(v.y-b)*dy)/(dx*dx+dy*dy||1)));
    const d=Math.hypot(a+t*dx-v.x,b+t*dy-v.y);
    if(d<distance){distance=d;x=a+t*dx;y=b+t*dy}
  }
  return [x,y];
}
export function getLandmarks(world:World,v:Viewpoint){
  const {slug}=world;
  const list:Landmark[]=[];
  for(const [name,paths] of Object.entries(world.routes)){
    const [x,y]=nearest(paths,v);
    list.push({name,group:traffic,paths,...direction(x,y,height(world,x,y),v)});
  }
  for(const [name,lat,lng,group] of points[slug]){
    const [x,y]=xy(slug,{lat,lng});
    list.push({name,group,...direction(x,y,height(world,x,y),v)});
  }
  buildings[slug].forEach((names,i)=>{
    for(const key of names){
      const b=world.buildings.filter(row=>row.name===key).sort((a,b)=>b.top-a.top)[0];
      if(!b)continue;
      const name=key==='旅檢大樓'?'香港口岸旅檢大樓':key==='國泰總部大樓'?'國泰總部大樓（平台）':key;
      list.push({name,group:groups[i],b,...landmarkDirection(b,v)});
    }
  });
  return list.sort((a,b)=>a.distance-b.distance);
}

import { t } from './i18n';
import centres from './sceneCentres.json';
import * as T from 'three';
import {height,rad,type World,type Building,type Viewpoint} from './windowScene';

function tileOrigin({slug}:World){
  const [lat,lng]=centres[slug];
  const u=(lng+180)/360*16384;
  const v=(1-Math.asinh(Math.tan(lat*rad))/Math.PI)*8192;
  const span=slug==='yu-fung'?4:3;
  return {u,v,span,left:Math.floor(u)-span+2,top:Math.floor(v)-span+2,metres:40075016.686*Math.cos(lat*rad)/16384};
}
function photoUV(tile:ReturnType<typeof tileOrigin>,x:number,north:number){
  return [(tile.u-tile.left+x/tile.metres)/tile.span,1-(tile.v-tile.top-north/tile.metres)/tile.span];
}
function mountains(world:World){
  const tile=tileOrigin(world);
  const axis:number[]=[];
  for(let x=-9000;x<=9000;x+=x>=-1000&&x<1000?5:25)axis.push(x);
  const n=axis.length,geo=new T.PlaneGeometry(1,1,n-1,n-1);
  const pos=geo.attributes.position,uv=geo.attributes.uv;
  const colors=new Float32Array(pos.count*3);
  const c=new T.Color();
  for(let i=0;i<pos.count;i++){
    const x=axis[i%n],y=-axis[Math.floor(i/n)],z=height(world,x,y);
    pos.setXYZ(i,x,z,-y);
    c.set(z===0?'#528ca2':z<12?'#839784':z<90?'#6d915e':'#487a55').toArray(colors,i*3);
    // Extend the Yu Fung image to the northwest for the airport and port.
    const [u,v]=photoUV(tile,x,y);
    uv.setXY(i,T.MathUtils.clamp(u,.001,.999),T.MathUtils.clamp(v,.001,.999));
  }
  geo.setAttribute('color',new T.BufferAttribute(colors,3));
  geo.computeVertexNormals();
  return new T.Mesh(geo,new T.MeshLambertMaterial({vertexColors:true}));
}

const photos=new WeakMap<World,Promise<HTMLCanvasElement>>();
function imagery(world:World){
  const cached=photos.get(world);
  if(cached)return cached;
  const tile=tileOrigin(world);
  const photo=(async()=>{
    const c=document.createElement('canvas');c.width=c.height=3072;
    const ctx=c.getContext('2d')!;
    // Same Mercator canvas, with a higher resolution inset for nearby slopes.
    for(const [zoom,left,top,count] of [[14,tile.left,tile.top,tile.span],[16,Math.floor(tile.u*4)-1,Math.floor(tile.v*4)-1,3]]){
      const scale=2**(zoom-14),side=c.width/tile.span/scale;
      for(let i=0;i<count*count;i++){
        const x=left+i%count,y=top+Math.floor(i/count);
        const img=new Image();img.crossOrigin='anonymous';
        img.src='https://mapapi.hkmapservice.gov.hk/gs/api/v1.0.0/xyz/imagery/WGS84/'+zoom+'/'+x+'/'+y+'.png';
        try{
          await img.decode();
          ctx.drawImage(img,(x-tile.left*scale)*side,(y-tile.top*scale)*side,side,side);
        }catch(e){if(zoom===14)throw e}
      }
    }
    ctx.strokeStyle='#607f63';ctx.lineWidth=16;ctx.strokeRect(0,0,3072,3072);
    return c;
  })().catch(e=>{photos.delete(world);throw e});
  photos.set(world,photo);
  return photo;
}

// Stable colours across camera changes and languages. Separate wings of the
// same court block share a key. Unnamed structures use their footprint.
const palette = ['#de9369','#70bdb3','#a594d4','#d5b55a','#7eacdb','#cd819a',
  '#9bbd73','#cb997e','#71bdcf','#c690ce','#98a4db','#82b693'];
function buildingColour(b:Building){
  const key=b.colourKey || b.name || b.points[0].join(',');
  let hash=0;
  for(const ch of key)hash=(Math.imul(hash,31)+ch.charCodeAt(0))>>>0;
  // Keep consecutive block letters apart in the palette.
  return new T.Color(palette[hash%palette.length]);
}

function towers(blocks:Building[],world:World){
  const tile=tileOrigin(world);
  const roofs:number[]=[],other:number[]=[],roofOwners:Building[]=[];
  const ranges:{start:number;end:number;building:Building}[]=[];
  const samples:{start:number;end:number;u:number;v:number}[]=[];
  const uv:number[]=[],vertices:number[]=[],colors:number[]=[],owners:Building[]=[];
  for(const b of blocks){
    const ring=b.points.map(([x,y])=>new T.Vector2(x,-y));
    if(ring.length<3)continue;
    const tint=new T.Color(b.local?'#aec7d4':b.top-b.base>55?'#eee7dc':'#c5c4bd');
    const point=(i:number,h:number)=>[ring[i].x,h,ring[i].y];
    const start=vertices.length/3;
    // Exclude proposed estate blocks and buildings crossing the imagery border.
    const coords=ring.map(p=>photoUV(tile,p.x,-p.y));
    const covered=!b.local&&coords.every(pair=>pair.every(t=>t>.004&&t<.996));
    let largest=0,sampleU=0,sampleV=0;
    function triangle(a:number[],b1:number[],c:number[]){
      vertices.push(...a,...b1,...c);
      for(let i=0;i<3;i++)colors.push(tint.r,tint.g,tint.b);

      const horizontal=a[1]===b1[1] && b1[1]===c[1];
      const first=vertices.length/3-3;
      if(horizontal&&covered){
        roofs.push(first,first+1,first+2);
        roofOwners.push(b);
        const area=Math.abs((b1[0]-a[0])*(c[2]-a[2])-(b1[2]-a[2])*(c[0]-a[0]));
        if(area>largest){
          largest=area;
          [sampleU,sampleV]=photoUV(tile,(a[0]+b1[0]+c[0])/3,-(a[2]+b1[2]+c[2])/3);
        }
        for(const p of [a,b1,c])uv.push(...photoUV(tile,p[0],-p[2]));
        return;
      }
      other.push(first,first+1,first+2);
      owners.push(b);
      const step=b.floors?(b.top-b.base)/b.floors:3;
      for(const p of [a,b1,c]){
        uv.push(horizontal||!b.floors?0:Math.hypot(p[0]-a[0],p[2]-a[2])/2.5,(p[1]-b.base)/step);
      }
    }
    for(const [a,j,k] of T.ShapeUtils.triangulateShape(ring,[]))triangle(point(a,b.top),point(k,b.top),point(j,b.top));
    for(let i=0;i<ring.length;i++){
      const j=(i+1)%ring.length;
      const a=point(i,b.base),q=point(j,b.base),r=point(j,b.top),s=point(i,b.top);
      triangle(a,q,r);triangle(a,r,s);
    }
    ranges.push({start,end:vertices.length/3,building:b});
    if(largest)samples.push({start,end:vertices.length/3,u:sampleU,v:sampleV});
  }
  const g=new T.BufferGeometry();
  g.setIndex(other.concat(roofs));
  g.addGroup(0,other.length,0);
  g.addGroup(other.length,roofs.length,1);
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.computeVertexNormals();
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  // Stylised floor bands for scale, never interpreted as actual window locations.
  const pattern=document.createElement('canvas');pattern.width=pattern.height=64;
  const ctx=pattern.getContext('2d')!;
  ctx.fillStyle='#fff';ctx.fillRect(0,0,64,64);
  ctx.fillStyle='#9cabb5';ctx.fillRect(10,11,44,30);
  ctx.fillStyle='#dbe0e5';ctx.fillRect(31,11,2,30);ctx.fillRect(0,61,64,3);
  const map=new T.CanvasTexture(pattern);map.colorSpace=T.SRGBColorSpace;
  map.wrapS=map.wrapT=T.RepeatWrapping;
  const material=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide,map});
  const roof=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide});
  const colorAttribute=g.attributes.color;
  const original=new Float32Array(colorAttribute.array);
  let tinted:Float32Array|undefined;
  let coloured=false;
  function refreshColours(){
    const data=colorAttribute.array;
    if(coloured){
      for(const {start,end,building} of ranges){
        const tint=buildingColour(building);
        for(let i=start;i<end;i++)tint.toArray(data,i*3);
      }
    }else{
      data.set(roof.map&&tinted?tinted:original);
    }
    colorAttribute.needsUpdate=true;
  }
  function colourBuildings(enabled:boolean){
    coloured=enabled;
    refreshColours();
  }
  function applyPhoto(texture?:T.CanvasTexture){
    if(texture&&!tinted){
      // A small, filtered copy gives each facade a subtle colour cue without
      // stretching a vertical view of the roof across the windows.
      const swatch=document.createElement('canvas');
      const size=swatch.width=swatch.height=1024;
      const context=swatch.getContext('2d')!;
      context.drawImage(texture.image,0,0,size,size);
      const pixels=context.getImageData(0,0,size,size).data;
      const data=original.slice();
      const color=new T.Color();
      for(const {start,end,u,v} of samples){
        const offset=4*(Math.floor((1-v)*size)*size+Math.floor(u*size));
        color.setRGB(pixels[offset]/255,pixels[offset+1]/255,pixels[offset+2]/255,T.SRGBColorSpace);
        for(let i=start;i<end;i++){
          data[i*3]=.65*original[i*3]+.35*color.r;
          data[i*3+1]=.65*original[i*3+1]+.35*color.g;
          data[i*3+2]=.65*original[i*3+2]+.35*color.b;
        }
      }
      tinted=data;
    }
    roof.map=texture??null;
    refreshColours();
    roof.vertexColors=!texture;
    roof.needsUpdate=true;
  }
  // Raycaster face indices follow the two material groups in index order.
  return {mesh:new T.Mesh(g,[material,roof]),owners:owners.concat(roofOwners),applyPhoto,colourBuildings};
}

// Aim inside the largest roof triangle, even on concave terminal footprints.
export function landmarkDirection(b:Building,v:Viewpoint){
  const ring=b.points.map(([x,y])=>new T.Vector2(x,y));
  let area=0;
  const target=ring[0].clone();
  for(const [i,j,k] of T.ShapeUtils.triangulateShape(ring,[])){
    const size=Math.abs(T.ShapeUtils.area([ring[i],ring[j],ring[k]]));
    if(size>area){
      area=size;
      target.copy(ring[i]).add(ring[j]).add(ring[k]).divideScalar(3);
    }
  }
  return direction(target.x,target.y,b.top,v);
}
export function direction(x:number,y:number,z:number,v:Viewpoint){
  const dx=x-v.x,dy=y-v.y;
  const distance=Math.hypot(dx,dy);
  const bearing=(Math.atan2(dx,dy)/rad+360)%360;
  return {x,y,bearing,distance,pan:(bearing-v.normal+540)%360-180,pitch:Math.atan2(z-v.eye,distance)/rad};
}

function windowCamera(){
  return new T.PerspectiveCamera(2*Math.atan(580/1080)/rad,1080/580,.35,15000);
}

// Project a direction with the same lens and rotation order as the scene.
export function projectLandmark(target:{pan:number;pitch:number},pan:number,pitch:number){
  const camera=windowCamera();
  camera.rotation.set(pitch*rad,-pan*rad,0,'YXZ');
  camera.updateMatrixWorld();
  const point=new T.Vector3(0,0,-1)
    .applyEuler(new T.Euler(target.pitch*rad,-target.pan*rad,0,'YXZ'))
    .applyMatrix4(camera.matrixWorldInverse);
  const delta=(target.pan-pan+540)%360-180;
  if(point.z>=0)return {x:Math.sign(delta),y:0,arrow:delta<0?'←':'→'};
  const {x,y}=point.applyMatrix4(camera.projectionMatrix);
  const scale=Math.max(1,Math.abs(x),Math.abs(y));
  const arrow=scale===1?'':Math.abs(x)>Math.abs(y)?(x<0?'←':'→'):(y<0?'↓':'↑');
  return {x:x/scale,y:y/scale,arrow};
}

export function createScene(canvas:HTMLCanvasElement,world:World,blocks:Building[]){
  const renderer=new T.WebGLRenderer({canvas,antialias:true});
  renderer.setSize(1080,580,false);
  const camera=windowCamera();
  const scene=new T.Scene(),terrain=mountains(world),{mesh,owners,applyPhoto,colourBuildings}=towers(blocks,world);
  const light=new T.DirectionalLight(),ambient=new T.HemisphereLight(0xffffff,0x99959a);
  const disc=new T.Mesh(new T.SphereGeometry(65,24,16),new T.MeshBasicMaterial({color:0xffefab,fog:false}));
  scene.add(terrain,mesh,ambient,light,disc);
  let request=0,disposed=false,texture:T.CanvasTexture|undefined;
  const draw=()=>renderer.render(scene,camera);
  return {
    update(v:Viewpoint,angle:number,pitch:number,solar:{az:number;alt:number}){
      camera.position.set(v.x,v.eye,-v.y);
      camera.rotation.set(pitch*rad,-angle*rad,0,'YXZ');
      const a=solar.az*rad,h=solar.alt*rad;
      light.position.set(Math.sin(a)*Math.cos(h),Math.sin(h),-Math.cos(a)*Math.cos(h));
      disc.position.copy(camera.position).addScaledVector(light.position,8000);
      disc.visible=solar.alt>0 && Math.cos((solar.az-v.normal)*rad)>0;
      const day=T.MathUtils.clamp((solar.alt+6)/18,0,1);
      const sky=new T.Color('#20314c').lerp(new T.Color('#ffd39c'),Math.min(1,day*3)).lerp(new T.Color('#acd9f3'),day**2);
      scene.background=sky;scene.fog=new T.FogExp2(sky,world.slug==='yu-fung'?0.00015:0.00026);
      ambient.intensity=.38+day*1.6;
      light.intensity=solar.alt>0?2.1:0;
      light.color.set(solar.alt<12?'#ffbc78':'#fff4df');
      draw();
    },
    colourBuildings(enabled:boolean){
      colourBuildings(enabled);
      draw();
    },
    async aerial(show:boolean){
      const token=++request;
      if(show && !texture){
        const img=await imagery(world);
        if(disposed||token!==request)return;
        texture=new T.CanvasTexture(img);texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
      }
      if(disposed||token!==request)return;
      applyPhoto(show?texture:undefined);
      terrain.material.map=show?texture!:null;
      terrain.material.vertexColors=!show;
      terrain.material.needsUpdate=true;draw();
    },
    pick(x:number,y:number){
      const ray=new T.Raycaster();
      ray.setFromCamera(new T.Vector2(x,y),camera);
      const hit=ray.intersectObjects([mesh,terrain],false)[0];
      if(!hit)return t('outsideModel');
      const b=hit.object===mesh?owners[hit.faceIndex!]:null;
      const dist=Math.round(Math.hypot(hit.point.x-camera.position.x,hit.point.z-camera.position.z));
      return (b?(b.name||t('unnamedBuilding'))+(b.estimated?t('estimatedModel'):'')+t('roofElevation')+b.top.toFixed(1)+' mPD · '+(b.name==='國泰城'||b.name==='菜鳥智慧港'?t('estimatedTowerHeight'):t('estimatedBuildingHeight'))+(b.top-b.base).toFixed(1)+t('metres')+(b.floors?' · '+b.floors+t('storeys'):''):t('terrain')+hit.point.y.toFixed(1)+' mPD')+t('horizontalDistanceSuffix')+dist+t('metres');
    },
    dispose(){
      disposed=true;
      for(const item of [terrain,disc]){item.geometry.dispose();item.material.dispose()}
      mesh.geometry.dispose();mesh.material[0].map?.dispose();mesh.material.forEach(m=>m.dispose());texture?.dispose();renderer.dispose();
    }
  };
}

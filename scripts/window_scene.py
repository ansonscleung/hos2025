"""Run with numpy, pyproj and shapely. Source archives in .cache."""
import json, zipfile, math
import numpy as np
from pyproj import Transformer
from shapely.geometry import shape
from pathlib import Path

# https://www.landsd.gov.hk/landsd_psi_data/SMO/data/Whole_HK_DTM_5m.zip
import argparse, re
parser=argparse.ArgumentParser()
parser.add_argument('cache',nargs='?',default='.cache')
parser.add_argument('--slugs',nargs='*')
args=parser.parse_args()
cache=Path(args.cache)
centres=json.loads(Path('src/sceneCentres.json').read_text())
root=Path('public/data/estates')
estates=[]
for idx_file in ('estates.json','hkhs-estates.json'):
    idx_path=Path('public/data')/idx_file
    if idx_path.exists():
        estates.extend(json.loads(idx_path.read_text(encoding='utf8'))['estates'])
if args.slugs:
    selected=set(args.slugs)
    centres={k:v for k,v in centres.items() if k in selected}
    estates=[e for e in estates if e['slug'] in selected]
tr=Transformer.from_crs(4326,2326,always_xy=True)
with zipfile.ZipFile(cache/'dtm.zip') as z, z.open('Whole_HK_DTM_5m.asc') as f:
    header={k.decode():float(v) for k,v in (next(f).split() for _ in range(6))}
    assert header['cellsize']==5 and header['xllcorner']==header['yllcorner']==799997.5
    grid=np.zeros((9601,12751),dtype=np.int16)
    for i,line in enumerate(f):
        grid[i]=np.fromstring(line,sep=' ',dtype=float).round().clip(0,3000)
for slug,(lat,lng) in centres.items():
    out=root/slug
    out.mkdir(parents=True,exist_ok=True)
    # Sample aligned east/north grids, near 5 m, far 25 m. 16-bit metres.
    for size,step in [(1000,5),(9000,25)]:
        axis=np.arange(-size,size+1,step)
        xx,yy=np.meshgrid(lng+axis/102930,lat-axis/110750)
        a,b=tr.transform(xx,yy)
        i,j=np.rint((848000-b)/5).astype(int),np.rint((a-800000)/5).astype(int)
        data=np.zeros_like(i)
        valid=(i>=0)&(i<grid.shape[0])&(j>=0)&(j<grid.shape[1])
        data[valid]=grid[i[valid],j[valid]]
        print(data.min(),data.max(),data[len(axis)//2,len(axis)//2])
        data.astype('<u2').tofile(out/f'terrain-{step}.bin')

# https://portal.csdi.gov.hk/csdi-webpage/dataset/landsd_rcd_1637211194312_35158
z=zipfile.ZipFile(cache/'bld.zip')
names={p['BuildingCSUID']:p['BuildingNameTC'] for f in json.load(z.open(next(n for n in z.namelist() if '_BuildingName_' in n)))['features'] if (p:=f['properties'])['NameStatus']=='Default'}
rows={slug:[] for slug in centres}
# Keep lower transport and civic landmarks beyond the local detail radius.
landmark=re.compile(r'車站|鐵路站|巴士|車廠|港鐵|站$|商場|商業中心|購物|廣場|體育|球場|碼頭|隧道|交匯處|醫院|博覽館|法院|會展|郵輪|展覽|大學|機場|客運|旅檢')
utility=re.compile(r'變電站|垃圾|泵站|電訊|收集站|抽水|污水|食水|中轉站|監測站|接收站')
for f in json.load(z.open(max(z.infolist(),key=lambda i:i.file_size)))['features']:
    g,p=f['geometry'],f['properties']
    if not g or p['Status']!='Active': continue
    point=g['coordinates'][0][0]
    if g['type']=='MultiPolygon':point=point[0]
    for estate in estates:
        slug=estate["slug"]
        lat,lng=centres[slug]
        dist=math.hypot((point[0]-lng)*102930,(point[1]-lat)*110750)
        # Include Chek Lap Kok and the HZMB Hong Kong Port across the channel.
        # The southern airport campus (including Cathay City and its podium)
        # extends below 22.300. Keep the extension west of Tung Chung town.
        airport = slug=='yu-fung' and 113.887<=point[0]<=113.972 and (
            22.300<=point[1]<=22.348 or (point[0]<=113.941 and 22.285<=point[1]<22.300)
        )
        if not airport and dist>4000:continue
        top,base=p['TopHeight'],p['BaseHeight']
        name=p['BuildingNameTC'] or names.get(p['BuildingCSUID']) or (p['BuildingNameEN'] if airport else '') or ''
        if top is None or base is None or top<=base or top<=0 or estate['name'] in name:continue
        major=landmark.search(name) and not utility.search(name)
        if not airport and not major:
            if dist>2400 and top<100:continue
            if dist>1200 and top<60 and p['Shape_Area']<2500:continue
        if dist>2400 and not airport and not major and p['Shape_Area']<120:continue
        geom=shape(g).simplify(.000003 if dist<600 else .000018)
        for part in getattr(geom,'geoms',[geom]):
            points=[[round((a-lng)*102930,1),round((b-lat)*110750,1)] for a,b,*_ in part.exterior.coords[:-1]]
            rows[slug].append(dict(name=name,base=base,top=top,floors=p['Storeys'],points=points))
for slug,buildings in rows.items():
    print(slug,len(buildings))
    (root/slug/'buildings.json').write_text(json.dumps(buildings,ensure_ascii=False,separators=(',',':')),encoding='utf8')

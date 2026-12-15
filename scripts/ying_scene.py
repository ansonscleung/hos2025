"""Run with numpy, pyproj and shapely. Source archives in .cache."""
import json, zipfile, math
import numpy as np
from pyproj import Transformer
from shapely.geometry import shape
from pathlib import Path

# https://www.landsd.gov.hk/landsd_psi_data/SMO/data/Whole_HK_DTM_5m.zip
lng,lat=114.265565,22.324233
tr=Transformer.from_crs(4326,2326,always_xy=True)
x,y=tr.transform(lng,lat)
print(x,y)
with zipfile.ZipFile('.cache/dtm.zip') as z, z.open('Whole_HK_DTM_5m.asc') as f:
    header={k.decode():float(v) for k,v in (next(f).split() for _ in range(6))}
    assert header['cellsize']==5 and header['xllcorner']==header['yllcorner']==799997.5
    grid=np.zeros((9601,12751),dtype=np.int16)
    for i,line in enumerate(f):
        grid[i]=np.fromstring(line,sep=' ',dtype=float).round().clip(0,3000)
out=Path('public/data/estates/ying-fai')
# Sample aligned east/north grids, near 5 m, far 25 m. 16-bit metres.
for size,step in [(1000,5),(9000,25)]:
    axis=np.arange(-size,size+1,step)
    xx,yy=np.meshgrid(lng+axis/102930,lat-axis/110750)
    a,b=tr.transform(xx,yy)
    data=grid[np.rint((848000-b)/5).astype(int),np.rint((a-800000)/5).astype(int)]
    print(data.min(),data.max(),data[len(axis)//2,len(axis)//2])
    data.astype('<u2').tofile(out/f'terrain-{step}.bin')

# https://portal.csdi.gov.hk/csdi-webpage/dataset/landsd_rcd_1637211194312_35158
z=zipfile.ZipFile('.cache/bld.zip')
names={p['BuildingCSUID']:p['BuildingNameTC'] for f in json.load(z.open(next(n for n in z.namelist() if '_BuildingName_' in n)))['features'] if (p:=f['properties'])['NameStatus']=='Default'}
rows=[]
for f in json.load(z.open(max(z.infolist(),key=lambda i:i.file_size)))['features']:
    g,p=f['geometry'],f['properties']
    if not g or p['Status']!='Active': continue
    point=g['coordinates'][0][0]
    if g['type']=='MultiPolygon':point=point[0]
    dist=math.hypot((point[0]-lng)*102930,(point[1]-lat)*110750)
    if dist>2400:continue
    top,base=p['TopHeight'],p['BaseHeight']
    name=p['BuildingNameTC'] or names.get(p['BuildingCSUID']) or ''
    if dist<150: print(round(dist),name,base,top,p['Storeys'])
    if top is None or base is None or top<=base or top<=0 or '影輝苑' in name:continue
    if dist>1100 and top<60:continue
    geom=shape(g).simplify(.000003 if dist<600 else .000018)
    for part in getattr(geom,'geoms',[geom]):
        points=[[round((a-lng)*102930,1),round((b-lat)*110750,1)] for a,b,*_ in part.exterior.coords[:-1]]
        rows.append(dict(name=name,base=base,top=top,floors=p['Storeys'],points=points))
print(len(rows))
(out/'buildings.json').write_text(json.dumps(rows,ensure_ascii=False,separators=(',',':')),encoding='utf8')

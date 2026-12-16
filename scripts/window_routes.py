"""Extract near-estate paths from cached OSM map XML (© OpenStreetMap contributors, ODbL).
Run with the archive directory used by window_scene.py. Output uses local east/north metres.
"""
import json, sys
import xml.etree.ElementTree as ET
from pathlib import Path
from shapely.geometry import LineString, Point

sources = {
    'kai-yeung': ('k', ['太子道東','宋皇臺道','九龍城天橋']),
    'long-fung': ('long', ['朗天路','朗屏路','宏達路']),
    'wui-hei': ('w', ['青朗公路','錦上路','錦河路']),
    'ying-fai': ('y', ['清水灣道','影業路','寶寧路']),
    'yu-fung': ('u', ['北大嶼山公路','迎禧路']),
}
centres=json.loads(Path('src/sceneCentres.json').read_text())
for slug,(key,roads) in sources.items():
    lat,lng=centres[slug]
    root=ET.parse(Path(sys.argv[1])/f'{key}.osm')
    nodes={n.get('id'):((float(n.get('lon'))-lng)*102930,(float(n.get('lat'))-lat)*110750) for n in root.findall('node')}
    routes={}
    for way in root.findall('way'):
        tags={t.get('k'):t.get('v') for t in way.findall('tag')}
        if tags.get('tunnel') or tags.get('construction'):continue
        label=tags.get('name:zh') or tags.get('name','').split(' ')[0]
        if tags.get('railway')=='rail' and 'Tuen Ma Line' in tags.get('name',''):
            label='屯馬綫路軌'
        elif not tags.get('highway') or label not in roads:continue
        line=LineString([nodes[n.get('ref')] for n in way.findall('nd')])
        part=line.intersection(Point(0,0).buffer(1700)).simplify(.4)
        for piece in getattr(part,'geoms',[part]):
            if piece.length<1: continue
            path=[[round(x,1),round(y,1)] for x,y in piece.coords]
            routes.setdefault(label,[]).append(path)
    print(slug,[(label,len(paths),round(min(LineString(line).distance(Point(0,0)) for line in paths))) for label,paths in routes.items()])
    Path(f'public/data/estates/{slug}/routes.json').write_text(json.dumps(routes,ensure_ascii=False,separators=(',',':')),encoding='utf8')

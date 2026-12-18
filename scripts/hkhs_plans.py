"""Run in project root with PyMuPDF and Pillow. Pass directory containing
b0.pdf (Sky brochure), b1.pdf (Sapphire brochure), b2.pdf (17 Dec 2026 register).
The +100 offset separates Sky and Sapphire page identifiers.
"""
import sys
folder=sys.argv[1]
import fitz,re,json
from pathlib import Path
from PIL import Image
out=Path('public/hkhs')
out.mkdir(exist_ok=True)
rows=json.load(open('src/hkhs.json'))
sky=[
[(760,290),(825,485),(688,290),(630,485),(515,289),(383,480),(378,287),(270,475),(271,290),(106,472),(105,290)],
[(333,120),(151,208),(378,218),(201,315),(448,365),(269,454),(355,629),(439,670),(555,480),(539,660),(689,471),(698,661)],
[(748,529),(770,378),(636,537),(589,245),(458,462),(460,247),(357,462),(355,240),(186,455),(186,246)],
[(353,636),(163,566),(393,566),(207,461),(461,424),(274,317),(355,150),(444,124),(565,301),(546,130),(710,302),(709,126)]]
plans={}
for i,groups in enumerate([[[27,29],[31,33],[35,37],[39,41]],[[30,32,35],[37,39,42],[44,46],[48,50],[52,54,56],[58,60,62],[64,66],[68,70],[72,74],[76,78]]]):
 d=fitz.open(f'{folder}/b%d.pdf'%i)
 for j,ns in enumerate(groups):
  b=str(j//2+1)+'AB'[j%2]
  for k,n in enumerate(ns):
   p=d[n-1]
   floor=[1,2,19 if j==1 else 18 if j==0 else 14][k]
   flats=sorted(r[3] for r in rows if r[0].startswith(['sky','sap'][i]) and r[1]==b and r[2]==floor)
   if not i:
    pts={u:[x/1.2+200,y/1.2+130] for u,(x,y) in zip(flats,sky[j],strict=True)}
   else:
    pts={}
    for x,y,r,t,v,*_ in p.get_text('words'):
     if v in flats and 190<x<970 and 120<y<710:pts.setdefault(v,[(x+r)/2,(y+t)/2])
    if set(pts)!=set(flats):print(n,flats,pts)
   xs,ys=zip(*pts.values())
   rect=fitz.Rect(max(0,min(xs)-164),max(0,min(ys)-156),min(1190,max(xs)+164),min(842,max(ys)+156))
   if not i:n+=100
   pix=p.get_pixmap(matrix=fitz.Matrix(2,2),clip=rect)
   Image.frombytes('RGB',(pix.width,pix.height),pix.samples).save(out/f'{n}.webp',quality=86)
   plans[n]={u:[round((2*x-pix.x)*100/pix.width,2),round((2*y-pix.y)*100/pix.height,2)] for u,(x,y) in pts.items()}
s=''.join(p.get_text() for p in fitz.open(f'{folder}/b2.pdf'))
sold={}
for date,b,f,u,price in re.findall(r'(\d\d-\d\d-2026)\s+([1-5][AB])\s+(\d+)\s+([A-Z])\s+\$([\d,]+)',s):
 assert any(x[0]=='sapphire1' and x[1:4]==[b,int(f),u] and x[5]==int(price.replace(',','')) for x in rows),(b,f,u)
 sold[b+'-'+f+u]=date
assert len(sold)==78
json.dump(dict(plans=plans,sold=sold),open('src/planData.json','w'))

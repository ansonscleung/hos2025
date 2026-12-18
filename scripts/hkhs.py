"""Run with directory containing sky1.pdf, sapphire2.pdf and sapphire1.pdf."""
import json, re, subprocess, sys
from pathlib import Path

rows = []
for source, count in [('sky1',1800), ('sapphire2',806), ('sapphire1',596)]:
    pdf = Path(sys.argv[1]) / (source+'.pdf')
    pages = subprocess.check_output(['pdftotext','-layout',pdf,'-'], text=True)
    start = len(rows)
    previous = ''
    for page, body in enumerate(pages.split('\f'),1):
        towers = re.findall(r'Tower +(\d[A-B])',body)
        areas = re.findall(r'\d+\.\d+\s+\((\d{3})\)',body)
        flats = re.findall(r'(\d+)\s+([A-Z])\s+露台.*?(\d+,\d{3},\d{3})',body)
        for area,(floor,flat,price) in zip(areas,flats,strict=True):
            if flat < previous:
                towers = towers[-1:]
            previous = flat
            rows.append([source,towers[0],int(floor),flat,int(area),int(price.replace(',','')),page])
    assert len(rows)-start == count
assert len({(s.startswith('sky'),b,f,u) for s,b,f,u,*_ in rows}) == len(rows)
Path('src/hkhs.json').write_text(json.dumps(rows,separators=(',',':')))

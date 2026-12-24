"""Refresh the public HKHS registers independently. Keep last good data on errors."""
import json
import re
from datetime import datetime
from pathlib import Path
from urllib.parse import quote, urljoin, urlparse
from urllib.request import Request, urlopen

import fitz

out = Path('public/data/hkhs')
out.mkdir(exist_ok=True)
units = json.loads(Path('src/hkhs.json').read_text())


def read(url, body=None):
    req = Request(url, data=json.dumps(body).encode() if body else None,
                  headers={'User-Agent':'Mozilla/5.0','Accept-Language':'tc','Content-Type':'application/json'})
    with urlopen(req, timeout=25) as response:
        return response.read()


def discover(site):
    root = 'https://hemma' + site + '.hkhs.com/'
    if site == 'sky':
        payload = {'query':'query($filters:mixed){listUpdatesE(filters:$filters){data{date file title}}}',
                   'variables':{'filters':{'type':'register of transactions'}}}
        entries = json.loads(read(root+'api/',payload))['data']['listUpdatesE']['data']
        if not entries:
            return None
        file = max(entries,key=lambda x:x['date'])['file']
    else:
        html = read(root+'tc/index.php?page=register').decode()
        file = re.findall(r'href="([^"]*register/[^"]+\.pdf)"',html,re.I)[0]
    url = urljoin(root,quote(file,safe=':/%'))
    if urlparse(url).hostname != urlparse(root).hostname or not url.startswith('https://'):
        raise ValueError('unexpected register host')
    return url


def parse(site, pdf):
    prices = {f'{b}-{f}{u}':price for s,b,f,u,_,price,_ in units if s.startswith(site)}
    records = {}
    with fitz.open(stream=pdf,filetype='pdf') as doc:
        text = '\n'.join(p.get_text() for p in doc)
        stamp = re.search(r'(\d\d:\d\d)\s+(\d\d-\d\d-\d{4})',text)
        updated = datetime.strptime(stamp[0].replace('\n',' '),'%H:%M %d-%m-%Y')
        for page in doc:
            words = page.get_text('words')
            for x,y,_,_,price,*_ in words:
                if not re.fullmatch(r'\$[\d,]+',price):
                    continue
                row = sorted((a,v) for a,b,_,_,v,*_ in words if abs(b-y)<5)
                if any(a>190 and re.fullmatch(r'\d\d-\d\d-\d{4}',v) for a,v in row):
                    raise ValueError('review cancellation or revision before publishing')
                dates = [v for a,v in row if re.fullmatch(r'\d\d-\d\d-\d{4}',v)]
                address = ''.join(v for a,v in row if 200<a<x and v.isalnum())
                m = re.fullmatch(r'(\d[AB])(\d+[A-Z])',address)
                uid = m[1]+'-'+m[2]
                if prices[uid]!=int(price[1:].replace(',','')) or len(dates) not in (1,2):
                    raise ValueError(uid)
                records[uid] = dict(date=dates[-1],status=1 if len(dates)==2 else 2,page=page.number+1)
        if not records or len(records)!=text.count('$'):
            raise ValueError('unmatched rows or duplicate contracts')
        return dict(updated=updated.isoformat(timespec='minutes'),records=records)


def refresh(site):
    path = out/(site+'.json')
    old = json.loads(path.read_text()) if path.exists() else {'records':{},'updated':''}
    url = discover(site)
    result = dict(url=url,**parse(site,read(url))) if url else dict(url=None,records={},updated='')
    if result['updated']<old['updated'] or old['records'].keys()-result['records'].keys():
        raise ValueError('register regressed')
    print(site,result['updated'],len(result['records']))
    path.write_text(json.dumps(result,sort_keys=True,indent=2)+'\n')


if __name__=='__main__':
    for site in ['sky','sapphire']:
        try:
            refresh(site)
        except Exception as error:
            print(f'::warning::HKHS {site} retained previous register: {error}')

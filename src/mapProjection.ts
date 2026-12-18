import centres from './sceneCentres.json';
import L from 'leaflet';
import transforms from './estateTransforms.json';
import type { EstateSlug } from './types';

// Layout PDF centre and points/metre fitted to OSM construction footprints.
// Location plate has a separate centre and width in metres from its scale bar.
function projection(slug: EstateSlug, centre: L.LatLngTuple, scale: number,
  page: number, site: L.LatLngTuple, width: number, clip: string) {
  const rotation = -transforms[slug].north;
  const rad = rotation * Math.PI / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  function position(x: number, y: number) {
    const u = (x/4 - 595.275)/scale, v = (y/4 - 420.945)/scale;
    return L.latLng(centre[0] - (u*sin+v*cos)/110750, centre[1] + (u*cos-v*sin)/102930);
  }
  function square([lat,lng]: L.LatLngTuple, side: number) {
    return L.latLngBounds([lat-side/221500,lng-side/205860],[lat+side/221500,lng+side/205860]);
  }
  const buildings = (block?: string) => L.latLngBounds(Object.entries(transforms[slug].blocks)
    .filter(([id])=>!block || id===block)
    .flatMap(([,b])=>b.labels.map(([x,y])=>position(4*x,4*y)))).pad(.12);
  return {
    position,
    rotation,
    buildings,
    page,
    site,
    clip,
    hasBrochurePlates: page > 0,
    bounds: square(site, width),
    layout: square(centre, 1460 / scale),
  };
}

export const maps = {
  'kai-yeung': projection('kai-yeung',centres['kai-yeung'] as L.LatLngTuple,4.76,14,[22.326225,114.193653],676,
    '16% 26%,87% 26%,87% 64%,16% 64%'),
  'wui-hei': projection('wui-hei',centres['wui-hei'] as L.LatLngTuple,5.6,14,[22.433517,114.066562],664,
    '2% 50%,8% 28%,65% 6%,65% 10%,83% 5%,92% 8%,99% 34%,86% 72%,11% 72%,4% 65%'),
  'ying-fai': projection('ying-fai',centres['ying-fai'] as L.LatLngTuple,4.05,14,[22.324158,114.266057],782,
    '36% 54%,40% 29%,49% 7%,67% 13%,73% 28%,98% 46%,98% 51%,74% 52%,57% 72%,54% 95%,43% 85%'),
  'long-fung': projection('long-fung',centres['long-fung'] as L.LatLngTuple,3.436,16,[22.449896,114.018821],768,
    '18.7% 18.5%,35.4% 15.5%,39% 20%,46% 22%,40% 29%,36% 44%,38% 56%,42% 51%,41% 39%,45% 29%,63% 22%,72% 24%,83% 35%,88% 39%,84% 51%,78% 57%,71% 57%,66% 67%,56% 59%,50% 61%,44% 79%,42% 85%,36% 83%,30% 75%,33% 58%,30% 43%'),
  'yu-fung': projection('yu-fung',centres['yu-fung'] as L.LatLngTuple,4.05,17,[22.298555,113.951733],742,
    '6% 23%,88% 22%,91% 29%,91% 64%,85% 64%,64% 56%,6% 56%'),
  'hemma-sky': projection('hemma-sky',centres['hemma-sky'] as L.LatLngTuple,3.0,16,[22.327907,114.195366],685.0,
    '43.5% 10.3%,81.3% 61.5%,63.2% 88.2%,25.4% 37.1%'),
  'hemma-sapphire': projection('hemma-sapphire',centres['hemma-sapphire'] as L.LatLngTuple,3.0,20,[22.327394,114.232699],626.1,
    '27.9% 100.0%,25.1% 4.8%,64.3% 2.5%,67.1% 100.0%'),
};

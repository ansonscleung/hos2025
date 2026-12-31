import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { english } from '../i18n';

import { unitFittings, type Ring, type Opening } from './unitFittings';
type Wall = Ring[];
type View = 'unit' | 'entrance' | 'balcony' | 'top' | 'doors';
type Layout = {
  walls: Wall[];
  floor: Ring;
  scale: number;
  faces?: number;
  balcony?: Ring;
  sideRails?: boolean[];
  openings?: Opening[];
};
type Props = {
  estate: string;
  plan: string;
  image: string;
  unit: number;
  points: Ring;
  scale: number;
  close: () => void;
};

function Model({ walls, floor: points, scale, openings, balcony, sideRails, view }: Layout & { view: View }) {
  const host = useRef<HTMLDivElement>(null);
  const [angle, setAngle] = useState(50);
  const updateDoors = useRef<((value: number) => void) | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      setFailed(true);
      return;
    }
    el.append(renderer.domElement);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0xeaf0f5);
    const scene = new THREE.Scene();
    const vectors = (ring: Ring) => ring.map(([x,y]) => new THREE.Vector2(x,-y));
    const floor = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(vectors(points))),
      new THREE.MeshBasicMaterial({ color: 0xd7c5ad, side: THREE.DoubleSide }));
    scene.add(floor);
    const shapes = walls.map(([outer,...holes]) => {
      const shape = new THREE.Shape(vectors(outer));
      shape.holes = holes.map(h => new THREE.Path(vectors(h)));
      return shape;
    });
    const cutaway = view === 'doors';
    const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(shapes, {
      depth: scale * (cutaway ? .85 : 2.6), bevelEnabled: false,
    }), new THREE.MeshStandardMaterial({ color: 0xd1e4ed }));
    const materials = [
      mesh.material,
      new THREE.MeshStandardMaterial({ color: 0x78c3d4, transparent: true, opacity: .36, depthWrite: false }),
    ];
    // The plan supplies the horizontal opening. Vertical heights are assumptions.
    const fittings = unitFittings(scale);
    if (openings && balcony && sideRails) fittings.balcony(balcony, sideRails);
    scene.add(fittings.group);
    const pieces: THREE.Mesh[] = [];
    for (const opening of openings ?? []) {
      const shape = new THREE.Shape(vectors(opening.points));
      function addPiece(from: number, to: number, glass = false) {
        const part = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, {
          depth: scale * (to - from), bevelEnabled: false,
        }), materials[glass ? 1 : 0]);
        part.position.z = from * scale;
        scene.add(part);
        pieces.push(part);
      }
      if (!cutaway && !(view === 'top' && opening.swing)) addPiece(2.1, 2.6);
      fittings.door(opening);
      if (!opening.door) {
        addPiece(0, .9);
        addPiece(.9, 2.1, true);
      }
    }
    scene.add(mesh, new THREE.AmbientLight(0xffffff, 1.25));
    const sun = new THREE.DirectionalLight(0xffffff, 2);
    sun.position.set(-3, 4, 6);
    scene.add(sun);
    const bounds = new THREE.Box3().setFromObject(mesh).expandByObject(floor);
    const centre = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3()).length();
    const camera = new THREE.PerspectiveCamera(40, 1, scale * .08, size * 15);
    camera.up.set(0, 0, 1);
    camera.position.copy(centre).add(new THREE.Vector3(.45,-.75,1).normalize().multiplyScalar(size*1.55));
    if (view === 'top') {
      camera.position.copy(centre).add(new THREE.Vector3(0, -.001, size*1.28));
    }
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(centre);
    const target = openings?.find(o => view === 'entrance' ? o.kind === 'entrance'
      : view === 'balcony' && (o.kind === 'sliding' || o.kind === 'swing'));
    if (target) {
      const [a,b,c] = vectors(target.points);
      const axis = a.distanceTo(b) > b.distanceTo(c) ? b.clone().sub(a) : c.clone().sub(b);
      const normal = new THREE.Vector3(-axis.y, axis.x, 0).normalize();
      const mid = a.clone().lerp(c,.5);
      if (view === 'balcony' && balcony) {
        const [left, right] = vectors(balcony);
        mid.copy(left).lerp(right, .5);
      }
      controls.target.set(mid.x, mid.y, scale*1.05);
      if (normal.dot(controls.target.clone().sub(centre)) < 0) normal.negate();
      const distance = scale * (view === 'entrance' ? 4.4 : 7.2);
      camera.position.copy(controls.target).addScaledVector(normal, distance);
      camera.position.z += distance * (view === 'entrance' ? .16 : .38);
    }
    if (cutaway && openings) {
      const doors = openings.filter(op => op.swing);
      const focus = new THREE.Box3().setFromPoints(doors.flatMap(op =>
        op.points.map(([x,y]) => new THREE.Vector3(x,-y,scale))));
      const span = focus.getSize(new THREE.Vector3()).length();
      const distance = Math.max(5.8 * scale, (span + 2*scale) * 1.6);
      focus.getCenter(controls.target);
      camera.position.copy(controls.target).addScaledVector(
        new THREE.Vector3(-.55,-.74,.88).normalize(), distance);
    }
    controls.maxPolarAngle = Math.PI/2;
    controls.maxDistance = size * 10;
    controls.update();
    const render = () => renderer.render(scene, camera);
    controls.addEventListener('change', render);
    updateDoors.current = degrees => {
      fittings.setSwing(degrees);
      render();
    };
    const observer = new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = el;
      if (!w || !h) return;
      renderer.setSize(w,h);
      camera.aspect = w/h;
      camera.zoom = Math.min(1, w/h * (view === 'entrance' ? 1.75 : 1));
      camera.updateProjectionMatrix();
      render();
    });
    observer.observe(el);
    return () => {
      updateDoors.current = null;
      observer.disconnect();
      controls.dispose();
      for (const obj of [floor,mesh]) {
        obj.geometry.dispose();
        obj.material.dispose();
      }
      for (const part of pieces) part.geometry.dispose();
      fittings.dispose();
      materials[1].dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [walls, points, scale, openings, balcony, sideRails, view]);
  // Preserve the user's orbit and zoom while moving the leaves.
  useEffect(() => { updateDoors.current?.(angle); }, [angle, walls, openings, view]);
  return <>
    <div className="min-h-0 flex-1" ref={host}>{failed && 'WebGL 2 unavailable'}</div>
    {!failed && openings?.some(o => o.swing) && (
      <label className="flex items-center justify-center gap-3 border-t border-[var(--border-subtle)] px-3 py-3 text-sm">
        <span>{english ? 'Interior doors' : '房門開合'}</span>
        <input className="min-w-0 max-w-xs flex-1 cursor-pointer accent-[var(--accent)]"
          type="range" min="0" max="90" step="5" value={angle}
          aria-valuetext={angle+'°'} onChange={event => setAngle(Number(event.target.value))} />
        <span className="w-9 text-right tabular-nums">{angle}°</span>
      </label>
    )}
  </>;
}

export default function WallPreview({ estate, plan, image, unit, points, scale, close }: Props) {
  const [layout, setLayout] = useState<Layout>();
  const [view, setView] = useState<View>('unit');
  const [framed, setFramed] = useState(true);
  const walls = layout?.walls;
  const [hidden, setHidden] = useState<number[]>([]);
  const [model, setModel] = useState(false);
  const [overlay, setOverlay] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    const file = estate === 'hemma-sapphire' || estate === 'hemma-sky' ? 'vectors' : 'walls';
    const raster = (walls: Wall[]) => ({ walls, floor: points, scale });
    fetch(`${import.meta.env.BASE_URL}data/estates/${estate}/${file}.json`, { signal: controller.signal })
      .then(r => r.json()).then(data => {
        const entry = data[plan]?.[unit];
        if (!controller.signal.aborted) setLayout(Array.isArray(entry) ? raster(entry) : entry ?? raster([]));
      })
      .catch(() => { if (!controller.signal.aborted) setLayout(raster([])); });
    return () => controller.abort();
  }, [estate, plan, unit, points, scale]);
  const bounds = [...(layout?.floor ?? points), ...(walls?.flat(2) ?? [])];
  const xs = bounds.map(p => p[0]), ys = bounds.map(p => p[1]);
  const x = Math.min(...xs)-14, y = Math.min(...ys)-14;
  const visible = walls?.filter((_,i) => !hidden.includes(i));
  return <section className="absolute inset-0 z-20 flex flex-col bg-[var(--surface-card)]">
    <div className="flex flex-wrap items-center gap-2 p-3 text-xs">
      <button className="pick-btn" onClick={close}>{english ? 'Back to studio' : '返回工作室'}</button>
      <button className="pick-btn" disabled={!model && !visible?.length} onClick={() => setModel(!model)}>
        {model ? (english ? 'Check plan' : '核對原圖') : '3D'}
      </button>
      {model && !!layout?.openings?.length && !hidden.length && (
        <button className="pick-btn" aria-pressed={framed} onClick={() => { setFramed(!framed); setView('unit'); }}>
          {framed ? (english ? 'Walls only' : '只看牆身') : (english ? 'Show openings' : '顯示門窗')}
        </button>
      )}
      {model && framed && layout?.balcony && !hidden.length && (
        <div className="flex gap-1">
          {(['unit', 'doors', 'top', 'entrance', 'balcony'] as const).map(id =>
            (id !== 'doors' || layout.openings?.some(op => op.swing)) &&
            <button key={id} className="pick-btn" aria-pressed={view === id} onClick={() => setView(id)}>
              {english ? { unit: 'Overview', doors: 'Doors', top: 'Top', entrance: 'Entrance', balcony: 'Balcony' }[id]
                : { unit: '全屋', doors: '房門', top: '俯視', entrance: '大門', balcony: '露台' }[id]}
            </button>)}
        </div>
      )}
      {!model && <>
        <button className="pick-btn" onClick={() => setOverlay(!overlay)}>
          {overlay ? (english ? 'Original' : '只看原圖') : (english ? 'Overlay' : '顯示牆身')}
        </button>
        <button className="pick-btn" onClick={() => setHidden([])}>{english ? 'Reset' : '還原'} ({hidden.length})</button>
      </>}
      <span className="font-semibold text-[var(--accent)]">
        {layout && (layout.faces ? (english ? 'PDF vectors + dimensions' : '樓書向量＋尺寸')
          : layout.openings ? (english ? 'PDF vectors' : '樓書向量') : (english ? 'Image estimate' : '圖像估算'))}
      </span>
      <span>{model && view === 'doors' && framed && !hidden.length
        ? (english ? 'Walls lowered for visibility' : '已降低牆身方便睇房門')
        : model ? (english ? 'Drag to rotate · assumed height 2.6 m' : '拖動旋轉 · 假設牆高 2.6 米')
        : (english ? 'Estimated walls · tap coloured areas to toggle temporarily' : '估算牆身 · 點選色塊可暫時剔除或還原')}</span>
      {model && framed && !!layout?.openings?.length && !hidden.length && (
        <span>{english ? 'Assumed opening top 2.1 m · sill 0.9 m' : '假設門窗頂高 2.1 米 · 窗台高 0.9 米'}</span>
      )}
    </div>
    {!walls ? '…' : !walls.length ? (english ? 'No walls detected' : '未能識別牆身') :
      model && visible?.length && layout ? <Model {...layout} view={hidden.length ? 'unit' : view} walls={visible}
        openings={framed && !hidden.length ? layout.openings : undefined}/> :
      <svg className="min-h-0 w-full flex-1 bg-white" viewBox={[x,y,Math.max(...xs)-x+14,Math.max(...ys)-y+14].join(' ')}>
        <image href={import.meta.env.BASE_URL + image} />
        {overlay && layout?.balcony && <polygon points={layout.balcony.join(' ')}
          fill="#0284c733" stroke="#0284c7" strokeWidth={.65} />}
        {overlay && layout?.openings?.map((opening,i) => opening.kind &&
          <polygon key={i} points={opening.points.join(' ')}
            fill={opening.kind === 'entrance' ? '#b45309' : '#0284c7'} opacity=".85" />)}
        {overlay && walls.map((rings,i) => <path key={i} fillRule="evenodd"
          d={rings.map(r => 'M'+r.join('L')+'Z').join(' ')}
          fill={hidden.includes(i) ? '#ff4757' : '#00ceb6'} opacity=".8"
          className="cursor-pointer" onClick={() => setHidden(prev => prev.includes(i) ? prev.filter(n => n!==i) : [...prev,i])}/>)}
      </svg>}
  </section>;
}

import {
  Copy,
  Download,
  Move,
  RotateCcw,
  RotateCw,
  Ruler,
  Scale,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  estimateBlockPxPerMetre,
  formatMetresAndFeet,
  unitBoundingBox,
} from '../floorplanScale';
import { english, flatCode, formatAddress, t } from '../i18n';
import type {
  BlockFloorplanConfig,
  BlockId,
  BlockStyle,
  FlatStyle,
  MergedUnit,
} from '../types';

const WallPreview = lazy(() => import('./WallPreview'));

type Tool = 'select' | 'measure' | 'calibrate';

interface FurniturePreset {
  kind: string;
  labelKey:
    | 'furnSingleBed'
    | 'furnDoubleBed'
    | 'furnQueenBed'
    | 'furnWardrobe'
    | 'furnSofa2'
    | 'furnSofa3'
    | 'furnTvConsole'
    | 'furnDining4'
    | 'furnDesk'
    | 'furnPartition';
  widthCm: number;
  depthCm: number;
  color: string;
}

const FURNITURE_PRESETS: FurniturePreset[] = [
  { kind: 'singleBed', labelKey: 'furnSingleBed', widthCm: 92, depthCm: 183, color: '#3b82f6' },
  { kind: 'doubleBed', labelKey: 'furnDoubleBed', widthCm: 137, depthCm: 183, color: '#2563eb' },
  { kind: 'queenBed', labelKey: 'furnQueenBed', widthCm: 152, depthCm: 190, color: '#1d4ed8' },
  { kind: 'wardrobe', labelKey: 'furnWardrobe', widthCm: 120, depthCm: 60, color: '#8b5cf6' },
  { kind: 'sofa2', labelKey: 'furnSofa2', widthCm: 160, depthCm: 85, color: '#10b981' },
  { kind: 'sofa3', labelKey: 'furnSofa3', widthCm: 210, depthCm: 90, color: '#059669' },
  { kind: 'tvConsole', labelKey: 'furnTvConsole', widthCm: 150, depthCm: 40, color: '#64748b' },
  { kind: 'dining4', labelKey: 'furnDining4', widthCm: 120, depthCm: 75, color: '#d97706' },
  { kind: 'desk', labelKey: 'furnDesk', widthCm: 120, depthCm: 60, color: '#0891b2' },
  { kind: 'partition', labelKey: 'furnPartition', widthCm: 200, depthCm: 10, color: '#dc2626' },
];

interface PlacedItem {
  id: string;
  label: string;
  x: number;
  y: number;
  widthCm: number;
  depthCm: number;
  rotation: number;
  color: string;
}

interface RulerLine {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface SavedStudioState {
  items: PlacedItem[];
  rulers: RulerLine[];
}

export interface FloorplanStudioProps {
  estateSlug: string;
  estateName: string;
  block: BlockId;
  blockStyle?: BlockStyle;
  flatStyle?: FlatStyle;
  floor: number;
  unitNumber: number | null;
  config: BlockFloorplanConfig;
  blockUnits: MergedUnit[];
  onClose: () => void;
}

const STUDIO_STORAGE_KEY = 'hos2025.studio.v1';
const SCALE_STORAGE_KEY = 'hos2025.scaleOverrides.v1';

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) ?? fallback : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export default function FloorplanStudio({
  estateSlug,
  estateName,
  block,
  blockStyle,
  flatStyle,
  floor,
  unitNumber: initialUnitNumber,
  config,
  blockUnits,
  onClose,
}: FloorplanStudioProps) {
  const activeVariant = config.floorVariants?.find(
    (v) => floor >= v.minFloor && floor <= v.maxFloor,
  );
  const activeImage = activeVariant ? activeVariant.image : config.image;
  const imgW = activeVariant?.width ?? config.width;
  const imgH = activeVariant?.height ?? config.height;
  const activeUnits = activeVariant?.units ?? config.units;
  const removedOnFloor = useMemo(
    () => new Set<number>(activeVariant?.removedUnits ?? []),
    [activeVariant],
  );

  const availableUnitNums = useMemo(
    () =>
      Object.keys(activeUnits)
        .map(Number)
        .filter((n) => Number.isFinite(n) && !removedOnFloor.has(n) && (activeUnits[String(n)]?.points?.length ?? 0) >= 3)
        .sort((a, b) => a - b),
    [activeUnits, removedOnFloor],
  );

  const [focusUnitNum, setFocusUnitNum] = useState<number | null>(
    initialUnitNumber && availableUnitNums.includes(initialUnitNumber)
      ? initialUnitNumber
      : availableUnitNums[0] ?? null,
  );
  const [preview, setPreview] = useState(false);
  const [focusMode, setFocusMode] = useState<boolean>(initialUnitNumber !== null);
  const [tool, setTool] = useState<Tool>('select');
  const [zoom, setZoom] = useState(1);

  const storageUnitKey = `${estateSlug}:${block}:${focusMode && focusUnitNum !== null ? focusUnitNum : 'floor'}`;
  const scaleKey = `${estateSlug}:${block}`;

  const [items, setItems] = useState<PlacedItem[]>([]);
  const [rulers, setRulers] = useState<RulerLine[]>([]);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [scaleOverride, setScaleOverride] = useState<number | null>(null);
  const [draftLine, setDraftLine] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [exportErr, setExportErr] = useState('');

  const svgRef = useRef<SVGSVGElement>(null);
  const dragItemRef = useRef<{ id: string; ox: number; oy: number } | null>(null);
  const loadedKeyRef = useRef<string>('');

  // Load saved state for this unit
  useEffect(() => {
    const all = readJsonStorage<Record<string, SavedStudioState>>(STUDIO_STORAGE_KEY, {});
    const saved = all[storageUnitKey];
    setItems(saved?.items ?? []);
    setRulers(saved?.rulers ?? []);
    setSelectedItemId(null);
    setDraftLine(null);
    loadedKeyRef.current = storageUnitKey;
  }, [storageUnitKey]);

  // Persist changes
  useEffect(() => {
    if (loadedKeyRef.current !== storageUnitKey) return;
    const all = readJsonStorage<Record<string, SavedStudioState>>(STUDIO_STORAGE_KEY, {});
    all[storageUnitKey] = { items, rulers };
    writeJsonStorage(STUDIO_STORAGE_KEY, all);
  }, [items, rulers, storageUnitKey]);

  // Load scale override
  useEffect(() => {
    const overrides = readJsonStorage<Record<string, number>>(SCALE_STORAGE_KEY, {});
    setScaleOverride(overrides[scaleKey] ?? null);
  }, [scaleKey]);

  const autoScale = useMemo(
    () => estimateBlockPxPerMetre(config, blockUnits, floor),
    [config, blockUnits, floor],
  );
  const pxPerMetre = scaleOverride ?? autoScale.pxPerMetre;

  const focusedCoord = focusUnitNum !== null ? activeUnits[String(focusUnitNum)] : undefined;
  const viewBox = useMemo<[number, number, number, number]>(() => {
    if (focusMode && focusedCoord?.points?.length) {
      return unitBoundingBox(focusedCoord.points, imgW, imgH, 0.35);
    }
    return [0, 0, imgW, imgH];
  }, [focusMode, focusedCoord, imgW, imgH]);

  const selectedItem = items.find((it) => it.id === selectedItemId) ?? null;

  function toSvgPoint(e: ReactPointerEvent<SVGSVGElement>): [number, number] | null {
    const svg = svgRef.current;
    if (!svg) return null;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const res = pt.matrixTransform(ctm.inverse());
    return [res.x, res.y];
  }

  function addFurniture(preset: FurniturePreset) {
    const cx = viewBox[0] + viewBox[2] / 2;
    const cy = viewBox[1] + viewBox[3] / 2;
    const offset = (items.length % 5) * 14 - 28;
    const next: PlacedItem = {
      id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: t(preset.labelKey),
      x: cx + offset,
      y: cy + offset,
      widthCm: preset.widthCm,
      depthCm: preset.depthCm,
      rotation: 0,
      color: preset.color,
    };
    setItems((prev) => [...prev, next]);
    setSelectedItemId(next.id);
    setTool('select');
  }

  function patchSelected(change: Partial<PlacedItem>) {
    if (!selectedItemId) return;
    setItems((prev) => prev.map((it) => (it.id === selectedItemId ? { ...it, ...change } : it)));
  }

  function duplicateSelected() {
    if (!selectedItem) return;
    const copy: PlacedItem = {
      ...selectedItem,
      id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      x: selectedItem.x + 24,
      y: selectedItem.y + 24,
    };
    setItems((prev) => [...prev, copy]);
    setSelectedItemId(copy.id);
  }

  function deleteSelected() {
    if (!selectedItemId) return;
    setItems((prev) => prev.filter((it) => it.id !== selectedItemId));
    setSelectedItemId(null);
  }

  function handleSvgPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    const pt = toSvgPoint(e);
    if (!pt) return;
    if (tool === 'measure') {
      if (!draftLine) {
        setDraftLine({ x1: pt[0], y1: pt[1], x2: pt[0], y2: pt[1] });
      } else {
        const distPx = Math.hypot(pt[0] - draftLine.x1, pt[1] - draftLine.y1);
        if (distPx > 6) {
          setRulers((prev) => [
            ...prev,
            { id: `r-${Date.now()}`, x1: draftLine.x1, y1: draftLine.y1, x2: pt[0], y2: pt[1] },
          ]);
        }
        setDraftLine(null);
      }
      return;
    }
    if (tool === 'calibrate') {
      if (!draftLine) {
        setDraftLine({ x1: pt[0], y1: pt[1], x2: pt[0], y2: pt[1] });
      } else {
        const distPx = Math.hypot(pt[0] - draftLine.x1, pt[1] - draftLine.y1);
        setDraftLine(null);
        if (distPx > 10) {
          const raw = window.prompt(t('studioCalibratePrompt'), '5');
          const metres = Number(raw);
          if (Number.isFinite(metres) && metres > 0) {
            const nextScale = Number((distPx / metres).toFixed(2));
            setScaleOverride(nextScale);
            const overrides = readJsonStorage<Record<string, number>>(SCALE_STORAGE_KEY, {});
            overrides[scaleKey] = nextScale;
            writeJsonStorage(SCALE_STORAGE_KEY, overrides);
            setTool('measure');
          }
        }
      }
      return;
    }
    setSelectedItemId(null);
  }

  function handleSvgPointerMove(e: ReactPointerEvent<SVGSVGElement>) {
    const pt = toSvgPoint(e);
    if (!pt) return;
    if (dragItemRef.current && tool === 'select') {
      const { id, ox, oy } = dragItemRef.current;
      setItems((prev) =>
        prev.map((it) => (it.id === id ? { ...it, x: pt[0] - ox, y: pt[1] - oy } : it)),
      );
      return;
    }
    if ((tool === 'measure' || tool === 'calibrate') && draftLine) {
      setDraftLine((prev) => (prev ? { ...prev, x2: pt[0], y2: pt[1] } : null));
    }
  }

  function handleSvgPointerUp() {
    dragItemRef.current = null;
  }

  function resetScale() {
    setScaleOverride(null);
    const overrides = readJsonStorage<Record<string, number>>(SCALE_STORAGE_KEY, {});
    delete overrides[scaleKey];
    writeJsonStorage(SCALE_STORAGE_KEY, overrides);
  }

  async function handleExportPng() {
    setExportErr('');
    try {
      const [vx, vy, vw, vh] = viewBox;
      const outW = 1600;
      const outH = Math.round((outW * vh) / vw);
      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('canvas');

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, outW, outH);

      const s = outW / vw;
      if (activeImage) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('image'));
          img.src = `${import.meta.env.BASE_URL}${activeImage}`;
        });
        ctx.drawImage(img, -vx * s, -vy * s, imgW * s, imgH * s);
      }

      if (focusMode && focusedCoord?.points?.length) {
        ctx.save();
        ctx.beginPath();
        focusedCoord.points.forEach(([px, py], i) => {
          if (i === 0) ctx.moveTo((px - vx) * s, (py - vy) * s);
          else ctx.lineTo((px - vx) * s, (py - vy) * s);
        });
        ctx.closePath();
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
      }

      // Draw placed furniture
      for (const it of items) {
        const wPx = (it.widthCm / 100) * pxPerMetre * s;
        const dPx = (it.depthCm / 100) * pxPerMetre * s;
        ctx.save();
        ctx.translate((it.x - vx) * s, (it.y - vy) * s);
        ctx.rotate((it.rotation * Math.PI) / 180);
        ctx.fillStyle = it.color + 'cc';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.5;
        ctx.fillRect(-wPx / 2, -dPx / 2, wPx, dPx);
        ctx.strokeRect(-wPx / 2, -dPx / 2, wPx, dPx);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 14px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(it.label, 0, 0);
        ctx.restore();
      }

      // Draw ruler lines
      for (const r of rulers) {
        const x1 = (r.x1 - vx) * s;
        const y1 = (r.y1 - vy) * s;
        const x2 = (r.x2 - vx) * s;
        const y2 = (r.y2 - vy) * s;
        const m = Math.hypot(r.x2 - r.x1, r.y2 - r.y1) / pxPerMetre;
        const txt = formatMetresAndFeet(m);
        ctx.save();
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.font = 'bold 14px system-ui, sans-serif';
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        const tw = ctx.measureText(txt).width + 12;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.fillRect(mx - tw / 2, my - 12, tw, 24);
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, mx, my);
        ctx.restore();
      }

      // Watermark / scale bar footer
      const barPx = 2 * pxPerMetre * s;
      ctx.fillStyle = 'rgba(15,23,42,0.82)';
      ctx.fillRect(16, outH - 48, Math.max(barPx + 140, 320), 34);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(28, outH - 26);
      ctx.lineTo(28 + barPx, outH - 26);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.fillText(`2m · ${estateName} ${block}${floor}F`, 40 + barPx, outH - 22);

      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `${estateSlug}-${block}-${floor}F-${focusUnitNum ?? 'all'}-layout.png`;
      a.click();
    } catch {
      setExportErr(t('studioExportFailed'));
    }
  }

  const labelFontSize = Math.max(viewBox[2] / 65, 8);
  const strokeUnit = Math.max(viewBox[2] / 420, 1.2);
  const scaleBarMetres = viewBox[2] / pxPerMetre > 12 ? 2 : 1;
  const scaleBarPx = scaleBarMetres * pxPerMetre;

  const headerAddr = formatAddress({
    estate: estateName,
    block,
    floor,
    unit: focusMode && focusUnitNum !== null ? focusUnitNum : undefined,
    blockStyle,
    flatStyle,
  });

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[var(--surface-page)]"
      role="dialog"
      aria-modal="true"
      aria-label={t('studioTitle')}
    >
      {/* Top Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <Ruler className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
          <strong className="text-sm">{t('studioTitle')}</strong>
          <span className="text-xs text-[var(--text-muted)]">{headerAddr}</span>
          <select
            className="pick-input text-xs"
            aria-label={t('studioFocusUnit')}
            value={focusUnitNum ?? ''}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isFinite(n)) {
                setFocusUnitNum(n);
                setFocusMode(true);
              }
            }}
          >
            {availableUnitNums.map((n) => (
              <option key={n} value={n}>
                {flatCode(n, flatStyle)}
              </option>
            ))}
          </select>
          <button type="button" className="pick-btn text-xs" disabled={!focusedCoord}
            onClick={() => setPreview(true)}>{english ? '3D walls' : '3D 牆身'}</button>
          <button
            type="button"
            className="pick-btn text-xs"
            aria-pressed={focusMode}
            onClick={() => setFocusMode((v) => !v)}
          >
            {focusMode ? t('studioFullFloor') : t('studioFocusUnit')}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)] p-0.5">
            {([
              ['select', t('studioToolSelect'), Move],
              ['measure', t('studioToolMeasure'), Ruler],
              ['calibrate', t('studioToolCalibrate'), Scale],
            ] as const).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                aria-pressed={tool === id}
                onClick={() => {
                  setTool(id);
                  setDraftLine(null);
                }}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold ${
                  tool === id ? 'bg-[var(--surface-card)] text-[var(--accent)] shadow-xs' : 'text-[var(--text-muted)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            className="pick-btn text-xs"
            onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}
            aria-label={t('zoomOut')}
          >
            <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <span className="min-w-10 text-center text-xs font-semibold tabular-nums">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            className="pick-btn text-xs"
            onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
            aria-label={t('zoomIn')}
          >
            <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button type="button" className="pick-btn text-xs" onClick={handleExportPng}>
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('studioExportPng')}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="cursor-pointer rounded-lg border border-[var(--border-subtle)] p-1.5 hover:border-[var(--accent)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {preview && focusedCoord && focusUnitNum !== null && activeImage && (
        <Suspense fallback={<span>…</span>}>
          <WallPreview key={activeImage + ':' + focusUnitNum} estate={estateSlug}
            plan={block + '/' + activeImage} image={activeImage} unit={focusUnitNum}
            points={focusedCoord.points} scale={pxPerMetre} close={() => setPreview(false)} />
        </Suspense>
      )}
      {/* Main Split Workspace */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Canvas Viewport */}
        <div className="relative min-h-0 flex-1 overflow-auto bg-slate-100 dark:bg-slate-900">
          {!activeImage && (
            <p className="p-2 text-center text-xs text-[var(--text-muted)]">{t('studioNoImage')}</p>
          )}
          <div className="flex min-h-full items-center justify-center p-2">
            <svg
              ref={svgRef}
              viewBox={viewBox.join(' ')}
              style={{ width: `${Math.round(zoom * 100)}%`, maxWidth: 'none' }}
              className={`block h-auto max-h-none touch-none select-none bg-white shadow-md ${
                tool === 'measure' || tool === 'calibrate' ? 'cursor-crosshair' : 'cursor-default'
              }`}
              onPointerDown={handleSvgPointerDown}
              onPointerMove={handleSvgPointerMove}
              onPointerUp={handleSvgPointerUp}
              onPointerLeave={handleSvgPointerUp}
            >
              {activeImage && (
                <image
                  href={`${import.meta.env.BASE_URL}${activeImage}`}
                  x={0}
                  y={0}
                  width={imgW}
                  height={imgH}
                />
              )}

              {focusedCoord?.points?.length ? (
                <polygon
                  points={focusedCoord.points.map((p) => p.join(',')).join(' ')}
                  fill="rgba(220,38,38,0.06)"
                  stroke="#dc2626"
                  strokeWidth={strokeUnit * 1.5}
                  pointerEvents="none"
                />
              ) : null}

              {/* Placed Furniture */}
              {items.map((it) => {
                const wPx = (it.widthCm / 100) * pxPerMetre;
                const dPx = (it.depthCm / 100) * pxPerMetre;
                const selected = it.id === selectedItemId;
                return (
                  <g
                    key={it.id}
                    transform={`translate(${it.x} ${it.y}) rotate(${it.rotation})`}
                    onPointerDown={(e) => {
                      if (tool !== 'select') return;
                      e.stopPropagation();
                      const pt = toSvgPoint(e as unknown as ReactPointerEvent<SVGSVGElement>);
                      if (!pt) return;
                      setSelectedItemId(it.id);
                      dragItemRef.current = { id: it.id, ox: pt[0] - it.x, oy: pt[1] - it.y };
                    }}
                    className={tool === 'select' ? 'cursor-move' : 'pointer-events-none'}
                  >
                    <rect
                      x={-wPx / 2}
                      y={-dPx / 2}
                      width={wPx}
                      height={dPx}
                      rx={2}
                      fill={it.color}
                      fillOpacity={0.78}
                      stroke={selected ? '#facc15' : '#0f172a'}
                      strokeWidth={selected ? strokeUnit * 2.2 : strokeUnit}
                    />
                    <text
                      x={0}
                      y={0}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={Math.min(labelFontSize * 0.85, Math.max(wPx / 6, 5))}
                      fontWeight="700"
                      fill="#ffffff"
                      pointerEvents="none"
                    >
                      {it.label}
                    </text>
                  </g>
                );
              })}

              {/* Committed Rulers */}
              {rulers.map((r) => {
                const distM = Math.hypot(r.x2 - r.x1, r.y2 - r.y1) / pxPerMetre;
                const label = formatMetresAndFeet(distM);
                const mx = (r.x1 + r.x2) / 2;
                const my = (r.y1 + r.y2) / 2;
                return (
                  <g key={r.id} pointerEvents="none">
                    <line
                      x1={r.x1}
                      y1={r.y1}
                      x2={r.x2}
                      y2={r.y2}
                      stroke="#dc2626"
                      strokeWidth={strokeUnit * 1.6}
                    />
                    <circle cx={r.x1} cy={r.y1} r={strokeUnit * 2.5} fill="#dc2626" />
                    <circle cx={r.x2} cy={r.y2} r={strokeUnit * 2.5} fill="#dc2626" />
                    <rect
                      x={mx - label.length * labelFontSize * 0.34}
                      y={my - labelFontSize * 0.85}
                      width={label.length * labelFontSize * 0.68}
                      height={labelFontSize * 1.5}
                      rx={3}
                      fill="rgba(15,23,42,0.88)"
                    />
                    <text
                      x={mx}
                      y={my - labelFontSize * 0.1}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={labelFontSize * 0.85}
                      fontWeight="700"
                      fill="#ffffff"
                    >
                      {label}
                    </text>
                  </g>
                );
              })}

              {/* Draft Ruler / Calibration Line */}
              {draftLine && (() => {
                const distM = Math.hypot(draftLine.x2 - draftLine.x1, draftLine.y2 - draftLine.y1) / pxPerMetre;
                const label = formatMetresAndFeet(distM);
                const mx = (draftLine.x1 + draftLine.x2) / 2;
                const my = (draftLine.y1 + draftLine.y2) / 2;
                return (
                  <g pointerEvents="none">
                    <line
                      x1={draftLine.x1}
                      y1={draftLine.y1}
                      x2={draftLine.x2}
                      y2={draftLine.y2}
                      stroke={tool === 'calibrate' ? '#2563eb' : '#dc2626'}
                      strokeDasharray={`${strokeUnit * 4} ${strokeUnit * 3}`}
                      strokeWidth={strokeUnit * 1.6}
                    />
                    <text
                      x={mx}
                      y={my - labelFontSize}
                      textAnchor="middle"
                      fontSize={labelFontSize * 0.9}
                      fontWeight="800"
                      fill={tool === 'calibrate' ? '#1d4ed8' : '#b91c1c'}
                    >
                      {label}
                    </text>
                  </g>
                );
              })()}

              {/* Visual Scale Bar */}
              <g pointerEvents="none" transform={`translate(${viewBox[0] + viewBox[2] * 0.03} ${viewBox[1] + viewBox[3] * 0.95})`}>
                <rect x={-4} y={-labelFontSize * 1.3} width={scaleBarPx + 42} height={labelFontSize * 1.9} rx={3} fill="rgba(15,23,42,0.82)" />
                <line x1={4} y1={0} x2={4 + scaleBarPx} y2={0} stroke="#ffffff" strokeWidth={strokeUnit * 1.8} />
                <text x={12 + scaleBarPx} y={0} dominantBaseline="central" fontSize={labelFontSize * 0.85} fontWeight="700" fill="#ffffff">
                  {scaleBarMetres}m
                </text>
              </g>
            </svg>
          </div>
        </div>

        {/* Right Side Control Sidebar */}
        <aside className="flex w-full shrink-0 flex-col gap-3 overflow-y-auto border-t border-[var(--border-subtle)] bg-[var(--surface-card)] p-3 text-xs lg:w-80 lg:border-t-0 lg:border-l">
          {/* Status / Tool Hint */}
          <div className="rounded-lg bg-[var(--surface-muted)] p-2.5 text-[11px] leading-relaxed">
            <div className="flex items-center justify-between gap-2 font-semibold">
              <span>{scaleOverride ? t('studioScaleManual') : t('studioScaleAuto')}</span>
              <span className="tabular-nums text-[var(--accent)]">{pxPerMetre} px/m</span>
            </div>
            {scaleOverride && (
              <button type="button" onClick={resetScale} className="mt-1 cursor-pointer text-[var(--accent)] hover:underline">
                {t('studioResetScale')}
              </button>
            )}
            {tool === 'measure' && <p className="mt-1 text-[var(--text-muted)]">{t('studioMeasureHint')}</p>}
            {tool === 'calibrate' && (
              <p className="mt-1 font-medium text-blue-700 dark:text-blue-300">
                {draftLine ? t('studioCalibrateHint2') : t('studioCalibrateHint1')}
              </p>
            )}
            {exportErr && <p className="mt-1 text-rose-600">{exportErr}</p>}
          </div>

          {/* Furniture Palette */}
          <section className="space-y-2">
            <h3 className="font-bold">{t('studioFurniturePalette')}</h3>
            <div className="grid grid-cols-2 gap-1.5">
              {FURNITURE_PRESETS.map((preset) => (
                <button
                  key={preset.kind}
                  type="button"
                  onClick={() => addFurniture(preset)}
                  className="flex cursor-pointer flex-col items-start rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-page)] px-2 py-1.5 text-left transition-colors hover:border-[var(--accent)]"
                >
                  <span className="flex items-center gap-1.5 font-semibold">
                    <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: preset.color }} aria-hidden="true" />
                    <span className="truncate">{t(preset.labelKey)}</span>
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)] tabular-nums">
                    {preset.widthCm}×{preset.depthCm} cm
                  </span>
                </button>
              ))}
            </div>
          </section>

          {/* Selected Item Editor */}
          {selectedItem && (
            <section className="space-y-2 rounded-lg border border-[var(--accent)] p-2.5" style={{ backgroundColor: 'var(--accent-soft)' }}>
              <div className="flex items-center justify-between font-bold">
                <span>{t('studioSelectedItem')}: {selectedItem.label}</span>
                <span className="tabular-nums text-[var(--text-muted)]">{selectedItem.rotation}°</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-[var(--text-muted)]">{t('studioWidthCm')}</span>
                  <input
                    type="number"
                    min={5}
                    max={800}
                    value={selectedItem.widthCm}
                    onChange={(e) => patchSelected({ widthCm: Math.max(5, Number(e.target.value) || 50) })}
                    className="pick-input w-full tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-[var(--text-muted)]">{t('studioDepthCm')}</span>
                  <input
                    type="number"
                    min={5}
                    max={800}
                    value={selectedItem.depthCm}
                    onChange={(e) => patchSelected({ depthCm: Math.max(5, Number(e.target.value) || 50) })}
                    className="pick-input w-full tabular-nums"
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" className="pick-btn text-[11px]" onClick={() => patchSelected({ rotation: (selectedItem.rotation + 15) % 360 })}>
                  <RotateCw className="h-3 w-3" aria-hidden="true" />{t('studioRotate15')}
                </button>
                <button type="button" className="pick-btn text-[11px]" onClick={() => patchSelected({ rotation: (selectedItem.rotation + 90) % 360 })}>
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />{t('studioRotate90')}
                </button>
                <button type="button" className="pick-btn text-[11px]" onClick={duplicateSelected}>
                  <Copy className="h-3 w-3" aria-hidden="true" />{t('studioDuplicate')}
                </button>
                <button type="button" className="pick-btn text-[11px] text-rose-600" onClick={deleteSelected}>
                  <Trash2 className="h-3 w-3" aria-hidden="true" />{t('studioDelete')}
                </button>
              </div>
            </section>
          )}

          {/* Counts & Clear Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2">
            <span className="text-[11px] text-[var(--text-muted)]">
              {t('studioRulersCount', { n: rulers.length })} · {t('studioItemsCount', { n: items.length })}
            </span>
            <div className="flex gap-1.5">
              {rulers.length > 0 && (
                <button type="button" className="pick-btn text-[11px]" onClick={() => setRulers([])}>
                  {t('studioClearRulers')}
                </button>
              )}
              {items.length > 0 && (
                <button
                  type="button"
                  className="pick-btn text-[11px]"
                  onClick={() => {
                    setItems([]);
                    setSelectedItemId(null);
                  }}
                >
                  {t('studioClearItems')}
                </button>
              )}
            </div>
          </div>

          <p className="mt-auto text-[10px] leading-relaxed text-[var(--text-muted)]">
            {t('studioScaleDisclaimer')}
          </p>
        </aside>
      </div>
    </div>
  );
}

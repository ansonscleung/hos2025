import { t, english, blockName, compactPrice } from '../i18n';
import { HeatLegend, heatStyle } from './HeatLegend';
import { keyOf } from '../selection';
import { Eye, EyeOff, ExternalLink, Compass, Maximize2, Minimize2, ZoomIn, ZoomOut } from 'lucide-react';
import { useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type {
  BlockFloorplanConfig,
  BlockId,
  FloorplanMode,
  MergedUnit,
} from '../types';

const ZOOM_STEPS = [1, 1.5, 2, 2.5, 3];

type InteractiveFloorplanProps = ({
  mode: Exclude<FloorplanMode, 'estate'>;
  selectedFloor: number;
  unitsByKey: Map<string, MergedUnit>;
  onSelectUnit: (unit: MergedUnit) => void;
} | {
  mode: 'estate';
  selectedFloor?: never;
  unitsByKey?: never;
  onSelectUnit?: never;
}) & {
  estateSlug: string;
  estateName: string;
  block: BlockId;
  config: BlockFloorplanConfig;
  measure: string;
  filtered?: boolean;
  matching?: Set<string>;
  saved?: Set<string>;
  overview?: { targets: { block: string; unit: number }[]; brochure: string };
  northUp: boolean;
  onToggleNorthUp: () => void;
  expanded: boolean;
  onToggleExpanded: () => void;

  stackSummary: Map<
    number,
    { available: number; total: number; minPrice: number; areaSqft: number }
  >;
  selectedUnitStack: number | null;

  onToggleUnitStack: (unitNum: number) => void;
}

function centroid(points: [number, number][]): [number, number] {
  const n = points.length || 1;
  const x = points.reduce((s, p) => s + p[0], 0) / n;
  const y = points.reduce((s, p) => s + p[1], 0) / n;
  return [x, y];
}

export function InteractiveFloorplan({
  measure, filtered, matching, saved,
  overview,
  estateSlug,
  estateName,
  block,
  config,
  mode,
  northUp,
  onToggleNorthUp,
  expanded,
  onToggleExpanded,
  selectedFloor,
  unitsByKey,
  stackSummary,
  selectedUnitStack,
  onSelectUnit,
  onToggleUnitStack,
}: InteractiveFloorplanProps) {
  const [hoveredUnitNum, setHoveredUnitNum] = useState<number | null>(null);
  const [zoomIndex, setZoomIndex] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  }>({ active: false, startX: 0, startY: 0, scrollLeft: 0, scrollTop: 0 });
  const didDragRef = useRef(false);

  const [overlay, setOverlay] = useState(false);
  const showHeat = mode === 'floor' || overlay;
  const steps = overview ? [...ZOOM_STEPS, 3.5, 4] : ZOOM_STEPS;
  const zoom = steps[zoomIndex];
  const planName = estateName + (overview ? t("屋苑總圖") : blockName(block));
  const base = import.meta.env.BASE_URL;

  const activeVariant =
    mode === 'floor'
      ? config.floorVariants?.find(
          (v) => selectedFloor >= v.minFloor && selectedFloor <= v.maxFloor,
        )
      : undefined;
  const activeImage = activeVariant ? activeVariant.image : config.image;
  const activeWidth = activeVariant?.width ?? config.width;
  const activeHeight = activeVariant?.height ?? config.height;
  const activeCompassAngle = activeVariant?.compassAngle ?? config.compassAngle;
  const activeUnits = activeVariant?.units ?? config.units;
  const removedOnFloor = new Set<number>(activeVariant?.removedUnits ?? []);
  const hasVariants = Boolean(config.floorVariants && config.floorVariants.length > 0);
  const bandSummary = hasVariants
    ? config
        .floorVariants!.map((v) =>
          v.minFloor === v.maxFloor ? `${v.minFloor}${t("樓")}` : `${v.minFloor}–${v.maxFloor}${t("樓")}`,
        )
        .join('、')
    : '';
  const variantBadgePrefix =
    activeVariant?.kind === 'podium'
      ? t("最低層平台佈局")
      : activeVariant?.kind === 'roof'
        ? t("高層縮入佈局")
        : activeVariant?.kind === 'band'
          ? t("分層專屬佈局")
          : t("樓層專屬佈局");

  const normalizedCompass = ((activeCompassAngle % 360) + 360) % 360;
  const isAlreadyNorthUp = normalizedCompass === 0;
  const rawDelta = northUp && !isAlreadyNorthUp ? -normalizedCompass : 0;
  const rotDeg = ((((rawDelta + 180) % 360) + 360) % 360) - 180;

  const rad = (Math.abs(rotDeg) * Math.PI) / 180;
  const rotW =
    activeWidth * Math.abs(Math.cos(rad)) + activeHeight * Math.abs(Math.sin(rad));
  const rotH =
    activeWidth * Math.abs(Math.sin(rad)) + activeHeight * Math.abs(Math.cos(rad));
  const vbX = activeWidth / 2 - rotW / 2;
  const vbY = activeHeight / 2 - rotH / 2;

  const unitEntries = Object.entries(activeUnits);
  // Fit the rotated residential footprint, excluding the brochure margins.
  let viewBox = [vbX, vbY, rotW, rotH];
  if (overview && unitEntries.length) {
    const theta = rotDeg * Math.PI / 180;
    const xs: number[] = [], ys: number[] = [];
    for (const [, coord] of unitEntries) {
      const [x,y] = coord.labelPoint ?? centroid(coord.points);
      const dx = x - activeWidth/2, dy = y - activeHeight/2;
      xs.push(activeWidth/2 + dx*Math.cos(theta) - dy*Math.sin(theta));
      ys.push(activeHeight/2 + dx*Math.sin(theta) + dy*Math.cos(theta));
    }
    const left = Math.min(...xs)-210, top = Math.min(...ys)-210;
    viewBox = [left, top, Math.max(...xs)+210-left, Math.max(...ys)+210-top];
  }
  const dense = unitEntries.length > 24;
  // Scale SVG pill & font sizes relative to the image coordinate space so labels fit both 900px and 1600px images
  const scaleRef = Math.max(activeWidth, activeHeight) / 1400;
  // Keep badges inside the nearest neighbouring stack, even after rotation.
  const compact = overview && zoom < 2 && !expanded;
  const badgeSize = estateSlug === 'ying-fai' || estateSlug === 'long-fung' ? 46 : 53;
  const titleFontSize = Math.round((dense ? 15 : 18) * scaleRef);
  const subFontSize = Math.round((dense ? 12 : 14) * scaleRef);
  const pillW = Math.round((dense ? 64 : 74) * scaleRef);
  const pillH = Math.round((dense ? 36 : 42) * scaleRef);
  const titleOffset = Math.round((dense ? 8 : 9) * scaleRef);
  const subOffset = Math.round((dense ? 9 : 11) * scaleRef);

  const hoveredTarget = hoveredUnitNum === null ? undefined : overview?.targets[hoveredUnitNum];
  const hoveredUnitRecord =
    hoveredUnitNum !== null ? unitsByKey?.get(`${block}-${selectedFloor}-${hoveredUnitNum}`) : undefined;
  const hoveredCoord =
    hoveredUnitNum !== null ? activeUnits[String(hoveredUnitNum)] : undefined;
  const hoveredStack =
    hoveredUnitNum !== null ? stackSummary.get(hoveredUnitNum) : undefined;

  function handlePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.pointerType !== 'mouse' || zoom <= 1 || !scrollRef.current) return;
    didDragRef.current = false;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: scrollRef.current.scrollLeft,
      scrollTop: scrollRef.current.scrollTop,
    };
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!dragRef.current.active || !scrollRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
      didDragRef.current = true;
    }
    scrollRef.current.scrollLeft = dragRef.current.scrollLeft - dx;
    scrollRef.current.scrollTop = dragRef.current.scrollTop - dy;
  }

  function handlePointerUp() {
    dragRef.current.active = false;
    setTimeout(() => {
      didDragRef.current = false;
    }, 0);
  }

  function handleUnitAction(fn: () => void) {
    if (didDragRef.current) return;
    fn();
  }

  return (
    <section
      aria-label={`${planName}${english ? ' interactive floor plan' : '互動平面圖'}`}
      className="flex flex-col rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold">
            {estateName} {overview ? t("屋苑總圖 ·") : blockName(block)}
            {mode === 'floor' ? ` ${selectedFloor}${t("樓")} ${t("平面圖")}` : t("樓書原圖")}
          </h2>
          {showHeat && <p className="text-xs text-[var(--text-muted)]">
            {mode === 'floor' ? t("點選單位查看售價、首期及同室其他樓層。")
              : t("點選室號篩選列表，放大可查看各室伙數。")}
          </p>}
          {mode === 'floor' && activeVariant && (
            <p className="mt-1 inline-flex items-center rounded-md border border-[var(--accent)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]" style={{ backgroundColor: 'var(--accent-soft)' }}>
              {variantBadgePrefix}：{activeVariant.label}
            </p>
          )}
          {mode === 'floor' && !activeVariant && hasVariants && (
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              {t("本座設有分層平面圖（")}{bandSummary}{t("），切換樓層將自動對應顯示。")}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {mode !== 'floor' && (
            <button type="button" aria-pressed={showHeat} onClick={() => setOverlay(v => !v)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)] px-2.5 py-1.5 text-xs font-semibold hover:border-[var(--accent)]">
              {showHeat ? <EyeOff size={14} /> : <Eye size={14} />}
              {showHeat ? t("隱藏熱圖") : t("顯示熱圖")}
            </button>
          )}
          {/* Zoom Controls */}
          <div
            role="group"
            aria-label={t("平面圖縮放")}
            className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)]"
          >
            <button
              type="button"
              onClick={() => setZoomIndex((i) => Math.max(0, i - 1))}
              disabled={zoomIndex === 0}
              aria-label={t("縮小平面圖")}
              title={t("縮小")}
              className="cursor-pointer rounded-l-lg px-2 py-1.5 hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setZoomIndex(0)}
              title={t("重設至 100%")}
              className="min-w-[3.2rem] cursor-pointer border-x border-[var(--border-subtle)] px-2 py-1 text-center text-xs font-semibold hover:text-[var(--accent)]"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoomIndex((i) => Math.min(steps.length - 1, i + 1))}
              disabled={zoomIndex === steps.length - 1}
              aria-label={t("放大平面圖")}
              title={t("放大")}
              className="cursor-pointer rounded-r-lg px-2 py-1.5 hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* Desktop Wide-View Toggle */}
          <button
            type="button"
            onClick={onToggleExpanded}
            aria-pressed={expanded}
            title={expanded ? t("還原並排顯示") : t("放大平面圖至全寬顯示")}
            className={`hidden cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors lg:inline-flex ${
              expanded
                ? 'border-[var(--accent)] bg-[var(--surface-muted)] text-[var(--accent)]'
                : 'border-[var(--border-subtle)] bg-[var(--surface-muted)] hover:border-[var(--accent)]'
            }`}
          >
            {expanded ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("還原並排")}</span>
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("放大版面")}</span>
              </>
            )}
          </button>

          {/* North-Up / Original Angle Toggle */}
          <button
            type="button"
            onClick={onToggleNorthUp}
            disabled={isAlreadyNorthUp}
            aria-pressed={northUp && !isAlreadyNorthUp}
            title={
              isAlreadyNorthUp
                ? t("此平面圖正上方已為正北")
                : northUp
                  ? t("切換回售樓說明書原圖角度")
                  : t("旋轉平面圖至向上為正北 (0°)")
            }
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
              isAlreadyNorthUp
                ? 'cursor-default border-[var(--border-subtle)] bg-[var(--surface-muted)] text-[var(--text-muted)]'
                : northUp
                  ? 'cursor-pointer border-[var(--accent)] bg-[var(--surface-muted)] text-[var(--accent)]'
                  : 'cursor-pointer border-[var(--border-subtle)] bg-[var(--surface-muted)] hover:border-[var(--accent)]'
            }`}
          >
            <Compass
              className="h-4 w-4 text-[var(--accent)] transition-transform duration-300"
              style={{
                transform: `rotate(${northUp && !isAlreadyNorthUp ? 0 : normalizedCompass}deg)`,
              }}
              aria-hidden="true"
            />
            {isAlreadyNorthUp ? (
              <span>{t("指北 0°（已向上為北）")}</span>
            ) : northUp ? (
              <span>{t("向上為北 · 切回原圖")}</span>
            ) : (
              <span>{t("原圖")} {normalizedCompass}{t("° · 轉正北")}</span>
            )}
          </button>
        </div>
      </div>

      {/* Legend (WCAG 1.4.1: icon/pattern + color, never color alone) */}
      {mode === 'floor' ? (
        <div className="mb-3 flex flex-wrap gap-3 text-xs">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex h-4 w-4 items-center justify-center rounded border border-emerald-700 bg-emerald-500/35 text-[10px] font-bold text-emerald-900 dark:text-emerald-200">
              ✓
            </span>
            {t("符合條件的未售單位")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex h-4 w-4 items-center justify-center rounded border border-slate-500 bg-slate-400/35 text-[10px] font-bold">
              ✕
            </span>
            {t("已售出（斜線）")}
          </span>
          <span className="inline-flex items-center gap-1"><span className="h-3 w-3 rounded bg-violet-500"/>{t("已選")}
          </span>
          <span className="inline-flex items-center gap-1.5"><span className="h-3.5 w-3.5 rounded border border-amber-700 bg-amber-500/25"/>{t("未售但不符條件")}</span>
          <span className="inline-flex items-center gap-1.5">
            {t("★ 已收藏")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex h-4 w-4 items-center justify-center rounded border border-dashed border-slate-400 text-[10px]">
              —
            </span>
            {t("非居屋2025推售單位")}
          </span>
        </div>
      ) : (
        <div className="mb-3 flex flex-wrap gap-3 text-xs">
          {showHeat && <HeatLegend measure={measure} filtered={filtered}/>}
          {overview && <a className="ml-auto inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
            href={overview.brochure} target="_blank" rel="noreferrer">{t("樓書原頁")} <ExternalLink size={13} /></a>}
        </div>
      )}

      {/* Unified SVG (Floorplan Image + Interactive Polygons) with Zoom & Pan */}
      <div
        ref={scrollRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerUp}
        className={`relative w-full overflow-auto rounded-lg border border-[var(--border-subtle)] bg-white ${
          zoom > 1 ? 'max-h-[75vh] cursor-grab active:cursor-grabbing' : ''
        }`}
      >
        <svg
          viewBox={viewBox.join(" ")}
          style={{
            width: `${Math.round(zoom * 100)}%`,
            minWidth: `${Math.round(zoom * 100)}%`,
          }}
          className="block h-auto select-none"
          role={overview ? "group" : "img"}
          aria-label={`${planName}${english ? ' interactive flat layout' : '互動單位分佈圖'}${rotDeg !== 0 ? t("（向上為北）") : ''}`}
        >
          <defs>
            {/* Exclude coloured brochure headers and footers exposed by rotation. */}
            {overview && (
              <clipPath id={`layout-crop-${estateSlug}`}>
                <rect x={0} y={estateSlug === 'wui-hei' || estateSlug === 'ying-fai' ? 0 : 468}
                  width={activeWidth} height={estateSlug === 'wui-hei' || estateSlug === 'ying-fai' ? 3120 : 2652} />
              </clipPath>
            )}
            <pattern
              id={`sold-hatch-${estateSlug}-${block}`}
              width="12"
              height="12"
              patternTransform="rotate(45 0 0)"
              patternUnits="userSpaceOnUse"
            >
              <line x1="0" y1="0" x2="0" y2="12" stroke="#64748b" strokeWidth="2.5" strokeOpacity="0.4" />
            </pattern>
          </defs>

          <g
            transform={
              rotDeg !== 0 ? `rotate(${rotDeg} ${activeWidth / 2} ${activeHeight / 2})` : undefined
            }
          >
            <image
              href={`${base}${activeImage}`}
              clipPath={overview ? `url(#layout-crop-${estateSlug})` : undefined}
              x={0}
              y={0}
              width={activeWidth}
              height={activeHeight}
            />

            {showHeat && unitEntries.map(([unitKey, coord]) => {
              if (!coord.points || coord.points.length < 3) return null;
              const unitNum = Number(unitKey);
              if (mode === 'floor' && removedOnFloor.has(unitNum)) return null;
              const [cx, cy] = coord.labelPoint ?? centroid(coord.points);
              const pointsAttr = coord.points.map((p) => p.join(',')).join(' ');
              const isHovered = hoveredUnitNum === unitNum;
              const isStackSelected = selectedUnitStack === unitNum;
              const badgeTransform =
                rotDeg !== 0 ? `rotate(${-rotDeg} ${cx} ${cy})` : undefined;

              if (mode === 'floor') {
                const unitRec = unitsByKey.get(`${block}-${selectedFloor}-${unitNum}`);
                const isAvail = unitRec?.status === 'available';
                const isSold = unitRec?.status === 'sold';

                let fill = 'rgba(148, 163, 184, 0.14)';
                let stroke = '#94a3b8';
                let strokeDash = '6 4';
                let pillBg = 'rgba(255, 255, 255, 0.9)';
                let pillBorder = '#94a3b8';
                if (isAvail) {
                  fill = isHovered ? 'rgba(16, 185, 129, 0.42)' : 'rgba(16, 185, 129, 0.24)';
                  stroke = '#047857';
                  strokeDash = '';
                  pillBg = 'rgba(236, 253, 245, 0.94)';
                  pillBorder = '#059669';
                } else if (unitRec?.status === 'selected') {
                  fill = 'rgba(139,92,246,.35)';
                  stroke = pillBorder = '#7c3aed';
                  strokeDash = '';
                } else if (isSold) {
                  fill = `url(#sold-hatch-${estateSlug}-${block})`;
                  stroke = '#64748b';
                  strokeDash = '';
                  pillBg = 'rgba(241, 245, 249, 0.9)';
                  pillBorder = '#64748b';
                }

                const favorite = unitRec && saved?.has(keyOf(unitRec));
                const excluded = unitRec && matching && !matching.has(unitRec.id);
                if (excluded && isAvail) {
                  fill = 'rgba(245,158,11,.25)';
                  stroke = pillBorder = '#b45309';
                  pillBg = '#fffbeb';
                }
                if (favorite) pillBorder = '#2563eb';
                const hasSub = Boolean(unitRec);
                const boxH = hasSub ? pillH : Math.round(pillH * 0.68);

                return (
                  <g
                    opacity={excluded && isSold && !isHovered ? .42 : 1}
                    key={unitKey}
                    tabIndex={0}
                    role="button"
                    aria-label={
                      unitRec
                        ? english ? `${estateName} Block ${block}, ${selectedFloor}/F, Flat ${unitNum}, ${unitRec.areaSqft} sq ft, HK$${unitRec.price}, ${unitRec.status}` : `${estateName} ${block}座 ${selectedFloor}${t("樓")} ${unitNum}室，${unitRec.areaSqft}呎，售價 ${(unitRec.price / 10000).toFixed(2)} 萬，${isAvail ? t("未售") : isSold ? t("已售") : t("已選")}`
                        : english ? `${estateName} Block ${block}, ${selectedFloor}/F, Flat ${unitNum}, outside HOS 2025` : `${estateName} ${block}座 ${selectedFloor}${t("樓")} ${unitNum}室，非居屋2025單位`
                    }
                    onMouseEnter={() => setHoveredUnitNum(unitNum)}
                    onMouseLeave={() => setHoveredUnitNum(null)}
                    onFocus={() => setHoveredUnitNum(unitNum)}
                    onBlur={() => setHoveredUnitNum(null)}
                    onClick={() =>
                      handleUnitAction(() => {
                        if (unitRec) onSelectUnit(unitRec);
                        else onToggleUnitStack(unitNum);
                      })
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        if (unitRec) onSelectUnit(unitRec);
                        else onToggleUnitStack(unitNum);
                      }
                    }}
                    className="cursor-pointer focus:outline-none"
                  >
                    <polygon
                      points={pointsAttr}
                      fill={fill}
                      stroke={isHovered || isStackSelected ? '#0f172a' : stroke}
                      strokeWidth={isHovered || isStackSelected ? 3.5 : 2}
                      strokeDasharray={strokeDash || undefined}
                    />
                    <g transform={badgeTransform}>
                      <rect
                        x={cx - pillW / 2}
                        y={cy - boxH / 2}
                        width={pillW}
                        height={boxH}
                        rx={6}
                        fill={pillBg}
                        stroke={isHovered ? '#0f172a' : pillBorder}
                        strokeWidth={1.5}
                      />
                      <text
                        x={cx}
                        y={hasSub ? cy - titleOffset : cy}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize={titleFontSize}
                        fontWeight="800"
                        fill={isAvail ? '#064e3b' : '#334155'}
                      >
                        {favorite && '★'}{unitNum}{t("室")} {isAvail ? excluded ? '–' : '✓' : isSold ? '✕' : unitRec ? t("已選") : '—'}
                      </text>
                      {unitRec && (
                        <text
                          x={cx}
                          y={cy + subOffset}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={subFontSize * .86}
                          fontWeight="700"
                          fill={isAvail ? '#065f46' : '#475569'}
                        >
                          {compactPrice(unitRec.price)}
                        </text>
                      )}
                    </g>
                  </g>
                );
              }

              // Heatmap mode
              const target = overview?.targets[unitNum];
              const countOnly = compact && !isHovered && !isStackSelected;
              const badgeWidth = overview ? badgeSize : pillW;
              const badgeHeight = overview ? badgeSize * (countOnly ? .76 : .94) : pillH;
              const stack = stackSummary.get(unitNum);
              const avail = stack?.available ?? 0;
              const total = stack?.total ?? 0;
              const {fill, stroke, pillBg, opacity} = heatStyle(avail, total, measure);

              return (
                <g
                  key={unitKey}
                  tabIndex={0}
                  role="button"
                  aria-pressed={isStackSelected}
                  aria-label={english ? `${estateName} Block ${target?.block ?? block}, Flat ${target?.unit ?? unitNum}, ${measure} ${avail} / ${total}. Select to filter` : `${estateName} ${target?.block ?? block}座 ${target?.unit ?? unitNum}室，${measure} ${avail} / ${total} 伙，點擊篩選`}
                  onMouseEnter={() => setHoveredUnitNum(unitNum)}
                  onMouseLeave={() => setHoveredUnitNum(null)}
                  onFocus={() => setHoveredUnitNum(unitNum)}
                  onBlur={() => setHoveredUnitNum(null)}
                  onClick={() => handleUnitAction(() => onToggleUnitStack(unitNum))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onToggleUnitStack(unitNum);
                    }
                  }}
                  className="cursor-pointer focus:outline-none"
                >
                  <polygon
                    points={pointsAttr}
                    fill={fill}
                    fillOpacity={opacity}
                    stroke={isStackSelected ? '#dc2626' : isHovered ? '#0f172a' : stroke}
                    strokeWidth={isStackSelected || isHovered ? 3.5 : 2}
                  />
                  <g transform={badgeTransform}>
                    <rect
                      x={cx - badgeWidth / 2}
                      y={cy - badgeHeight / 2}
                      width={badgeWidth}
                      height={badgeHeight}
                      rx={6}
                      fill={pillBg}
                      stroke={isStackSelected ? '#dc2626' : stroke}
                      strokeWidth={1.5}
                    />
                    <text
                      x={cx}
                      y={countOnly ? cy : cy - (overview ? badgeSize * .19 : titleOffset)}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={overview ? badgeSize * (countOnly ? .62 : .35) : titleFontSize}
                      fontWeight="800"
                      fill="#0f172a"
                    >
                      {countOnly ? avail : target ? target.block + target.unit : unitNum + t("室")}
                    </text>
                    {!countOnly && <text
                      x={cx}
                      y={cy + (overview ? badgeSize * .2 : subOffset)}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={overview ? badgeSize * .29 : subFontSize}
                      fontWeight="700"
                      fill={avail > 0 ? '#065f46' : '#475569'}
                    >
                      {!overview && (measure === t("剩餘") ? t("餘") : measure + ' ')}{avail}/{total}
                    </text>}
                  </g>
                </g>
              );
            })}
          </g>
        </svg>
      </div>

      {/* Hover / Focus Live Readout Strip */}
      <div className="mt-3 min-h-[2.75rem] rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)] px-3 py-2 text-xs">
        {hoveredUnitNum !== null ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold">
              {estateName} {blockName(hoveredTarget?.block ?? block)} {mode === 'floor' ? `${selectedFloor}${t("樓")} ` : ''}
              {hoveredTarget?.unit ?? hoveredUnitNum}{t("室")}
              {hoveredCoord?.windowDir && hoveredCoord?.positionDir
                ? english ? `(Windows ${hoveredCoord.windowDir} · ${hoveredCoord.positionDir} side)` : `（窗向${hoveredCoord.windowDir} · 大廈${hoveredCoord.positionDir}面）`
                : hoveredCoord?.orientation
                  ? english ? hoveredCoord.orientation : `（座向：${hoveredCoord.orientation}）`
                  : ''}
            </span>
            {mode === 'floor' ? (
              hoveredUnitRecord ? (
                <span>
                  {hoveredUnitRecord.areaSqft} {t("呎 · HK$")}{hoveredUnitRecord.price.toLocaleString()} ·{' '}
                  <strong>{hoveredUnitRecord.status === 'available' ? t("未售") : hoveredUnitRecord.status === 'selected' ? t("已選") : t("已售")}</strong>
                </span>
              ) : (
                <span className="text-[var(--text-muted)]">{t("此樓層該室號不屬居屋2025價單")}</span>
              )
            ) : hoveredStack ? (
              <span>
                {hoveredStack.areaSqft} {t("呎 ·")} {measure} {hoveredStack.available}/{hoveredStack.total} {t("伙 ·")}
                {(!filtered || hoveredStack.available > 0) && (t("最低 HK$") + hoveredStack.minPrice.toLocaleString())}
              </span>
            ) : null}
            {hoveredCoord?.viewNote && (
              <span className="w-full text-[var(--text-muted)]">{hoveredCoord.viewNote}</span>
            )}
          </div>
        ) : (
          <span className="text-[var(--text-muted)]">
            {!showHeat ? t("目前顯示樓書原圖，按「顯示熱圖」查看各室統計。") : zoom > 1
              ? t("已放大顯示：可用滑鼠拖曳或觸控捲動平移平面圖，點按「100%」可重設縮放。")
              : t("將游標移到或聚焦任何單位，即時預覽座向、景觀備註與售價。")}
          </span>
        )}
      </div>
    </section>
  );
}

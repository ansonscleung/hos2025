import { useEffect, useRef, useState } from "react";
import { createScene } from "./windowRenderer";
import { loadWorld, rad, sun, clock, type Building } from "./windowScene";
import { english } from "./i18n";
import type { BlockFloorplanConfig } from "./types";

// Local east/north offsets from the existing terrain tiles. Approximate
// registration using the location plans (Sky p15, Sapphire p18) and adjacent
// Kai Yan and On Ying footprints. Site plans use different north arrows.
export default function Scene({
  sky,
  site,
  i,
  normal,
  plan,
  id,
  floor,
}: {
  sky: boolean;
  site: number[][];
  i: number;
  normal: number;
  plan: Omit<BlockFloorplanConfig, "compassAngle">;
  id: number;
  floor: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [render, setRender] = useState<ReturnType<typeof createScene>>();
  const [pan, turn] = useState(0),
    [pitch, tilt] = useState(-5),
    [time, setTime] = useState(840);
  const [message, tell] = useState("");
  const slug = sky ? "kai-yeung" : "ying-fai";
  const base = sky ? 16 : i < 2 ? 204.1 : 203.5;
  function position([x, y]: number[]) {
    const t = (sky ? -41 : 90) * rad,
      dx = (x - 450) / (sky ? 3.8 : 3.55),
      dy = (y - (sky ? 310 : 300)) / (sky ? 3.8 : 3.55);
    return [
      (sky ? 176 : -3378) + dx * Math.cos(t) + dy * Math.sin(t),
      (sky ? 175 : 337) - dy * Math.cos(t) + dx * Math.sin(t),
    ];
  }
  useEffect(() => {
    const controller = new AbortController();
    let scene: ReturnType<typeof createScene> | undefined;
    setRender(undefined);
    loadWorld(slug, controller.signal)
      .then((world) => {
        if (controller.signal.aborted || !canvas.current) return;
        const local: Building[] = site.flatMap((row, j) => {
          if (i === j) return [];
          const [x, y] = position(row),
            t = row[2] * rad;
          const points = [
            [-1, -1],
            [-1, 1],
            [1, 1],
            [1, -1],
          ].map(([a, b]) => {
            const u = a * (sky ? 22 : 14),
              v = b * 8;
            return [
              x + u * Math.cos(t) - v * Math.sin(t),
              y + u * Math.sin(t) + v * Math.cos(t),
            ];
          });
          const ground = sky ? 16 : j < 2 ? 204.1 : 203.5;
          return [
            {
              name: Math.floor(j / 2) + 1 + "AB"[j % 2],
              base: ground,
              top: ground + row[3] * 2.8,
              floors: row[3],
              points,
              local: true,
              estimated: true,
            },
          ];
        });
        scene = createScene(canvas.current, world, [
          ...world.buildings,
          ...local,
        ]);
        setRender(scene);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          tell(english ? "Check WebGL and network" : "請檢查 WebGL 及網絡連線");
      });
    return () => {
      controller.abort();
      scene?.dispose();
    };
  }, [slug, i]);
  useEffect(() => {
    turn(0);
    tell("");
  }, [i, id, floor]);
  useEffect(() => {
    if (!render) return;
    const [cx, cy] = position(site[i]),
      [px, py] = plan.units[id].labelPoint!;
    const t = site[i][2] * rad;
    const dx = (px - plan.width / 2) / (sky ? 20 : 25),
      dy = (py - plan.height / 2) / (sky ? 20 : 25);
    const x =
      cx + dx * Math.cos(t) + dy * Math.sin(t) + 3 * Math.sin(normal * rad);
    const y =
      cy + dx * Math.sin(t) - dy * Math.cos(t) + 3 * Math.cos(normal * rad);
    render.update(
      { x, y, eye: base + (floor - 1) * 2.8 + 1.55, normal },
      normal + pan,
      pitch,
      sun(
        slug,
        new Date(Date.now() + 28800000).toISOString().slice(0, 10),
        time,
      ),
    );
  }, [render, i, id, floor, normal, pan, pitch, time, plan]);
  return (
    <div className="space-y-2 text-sm">
      <canvas
        ref={canvas}
        className="aspect-[108/58] w-full rounded-xl bg-slate-800"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          tell(
            render?.pick(
              (2 * (e.clientX - r.left)) / r.width - 1,
              1 - (2 * (e.clientY - r.top)) / r.height,
            ) ?? "",
          );
        }}
      />
      <p>
        {message ||
          (!render
            ? "…"
            : english
              ? "Click a building for its height"
              : "點選樓宇查看高度")}
      </p>
      <label className="flex gap-3">
        {english ? "Direction" : "視向"}{" "}
        {Math.round((normal + pan + 360) % 360)}°
        <input
          className="flex-1"
          type="range"
          min="-90"
          max="90"
          value={pan}
          onChange={(e) => turn(+e.target.value)}
        />
      </label>
      <label className="flex gap-3">
        {english ? "Tilt" : "俯仰"} {pitch}°
        <input
          className="flex-1"
          type="range"
          min="-65"
          max="45"
          value={pitch}
          onChange={(e) => tilt(+e.target.value)}
        />
      </label>
      <label className="flex gap-3">
        {clock(time)}
        <input
          className="flex-1"
          type="range"
          min="360"
          max="1140"
          step="10"
          value={time}
          onChange={(e) => setTime(+e.target.value)}
        />
      </label>
      <p className="text-xs">
        {english
          ? "Approximate viewpoint from plan labels and façade directions. Estimated 2.8 m floors. Nearby buildings may be missing."
          : "按圖則室號位置及外牆方向估算視點，層高假設 2.8 米。苑內樓形簡化，附近樓宇或有缺漏，並非實測窗景。"}
      </p>
    </div>
  );
}

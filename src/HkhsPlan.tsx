import { useState } from "react";
import { english } from "./i18n";
import { calcMonthlyMortgage } from "./mortgage";
import data from "./planData.json";

type Unit = [string, string, number, string, number, number, number];
const tr = (z: string, e: string) => (english ? e : z);
const key = ([, b, f, u]: Unit) => b + "-" + f + u;
const sales: Record<string, string> = data.sold;
const plans: Record<string, Record<string, number[]>> = data.plans;
const states = [
  tr("未見成交", "No record"),
  tr("已售", "Sold"),
  tr("已簽臨約", "Preliminary"),
];
const state = (r: Unit) =>
  r[0] === "sky1" || !sales[key(r)] ? 0 : key(r) === "1A-7H" ? 2 : 1;
const colors = ["bg-slate-600", "bg-rose-700", "bg-amber-700"];
const blocks = ["1A", "1B", "2A", "2B", "3A", "3B", "4A", "4B", "5A", "5B"];
const fmt = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
function page(i: number, f: number, sky: boolean) {
  if (sky) return 127 + 4 * i + (f === 1 ? 0 : 2);
  if (i === 0 && f >= 18) return 35;
  if (i === 1 && f >= 19) return 42;
  if ((i === 4 || i === 5) && f >= 14) return i === 4 ? 56 : 62;
  return [30, 37, 44, 48, 52, 58, 64, 68, 72, 76][i] + (f === 1 ? 0 : 2);
}
// Approximate centres traced on layout pages 25 and 28 (PDF), in page pixels.
// Last values are the plan north arrow clockwise from up and residential levels.
const layouts = [
  [
    [548, 311, 17, 40],
    [449, 414, 17, 40],
    [189, 246, -110, 40],
    [271, 337, -110, 40],
  ],
  [
    [222, 330, 98, 21],
    [293, 354, 8, 21],
    [180, 264, 4, 15],
    [262, 245, 38, 15],
    [389, 206, 8, 15],
    [478, 201, -8, 15],
    [625, 279, -55, 15],
    [712, 337, -16, 15],
    [526, 364, -16, 21],
    [626, 378, 58, 21],
  ],
];
function bearing(i: number, u: string, sky: boolean) {
  const up = sky
    ? ["ACEGJL", "JL", "DFHK", "HKM"]
    : [
        "EFGHCD",
        "ABHJ",
        "ABF",
        "DEF",
        "BCDE",
        "CDEF",
        "ABCH",
        "EFGH",
        "ABGH",
        "CD",
      ];
  let angle = up[i].includes(u) ? 0 : 180;
  if (sky) {
    if (i === 1 || i === 3) {
      if ("ACE".includes(u)) angle = i === 1 ? 66 : 114;
      if ("BDFG".includes(u)) angle = i === 1 ? 246 : 294;
    }
    if (i === 2 && u === "B") angle = 90;
  } else {
    if (i === 0)
      angle = "AB".includes(u)
        ? 180
        : "JK".includes(u)
          ? 270
          : "FG".includes(u)
            ? 45
            : 0;
    if ((i === 1 && u === "G") || (i === 7 && "CD".includes(u))) angle = 90;
    if (
      (i === 2 && u === "C") ||
      (i === 8 && u === "C") ||
      (i === 9 && "EF".includes(u))
    )
      angle = 270;
  }
  return angle;
}
function View({ unit, sky, i }: { unit: Unit; sky: boolean; i: number }) {
  const [pan, setPan] = useState(0);
  const site = layouts[sky ? 0 : 1],
    [x, y, north] = site[i];
  const heading =
    (bearing(i, unit[3], sky) - north + (sky ? -41 : 90) + pan + 360) % 360;
  const a = (heading * Math.PI) / 180,
    scale = sky ? 3.8 : 3.55;
  const height = unit[2] * 3;
  const faces = site
    .flatMap(([cx, cy, , levels], j) => {
      const dx = (cx - x) / scale,
        dy = (cy - y) / scale;
      const depth = dx * Math.sin(a) - dy * Math.cos(a);
      if (j === i || depth < 5) return [];
      const k = 300 / depth;
      return [
        {
          j,
          k,
          left: 300 + k * (dx * Math.cos(a) + dy * Math.sin(a) - 14),
          top: 136 + (height - levels * 3) * k,
          levels,
        },
      ];
    })
    .sort((a, b) => a.k - b.k);
  return (
    <div className="space-y-2">
      <strong>
        {tr("窗外視線估算", "Window sightline")} ·{" "}
        {Math.round((heading + (sky ? 41 : -90) + 360) % 360)}°
      </strong>
      <svg
        viewBox="0 0 600 290"
        className="w-full rounded-xl"
        aria-label={tr("苑內樓宇遮擋", "On-site obstruction")}
      >
        <defs>
          <linearGradient id="sky" x2="0" y2="1">
            <stop stopColor="#75bce4" />
            <stop offset="1" stopColor="#f4fafc" />
          </linearGradient>
        </defs>
        <rect width="600" height="136" fill="url(#sky)" />
        <rect y="136" width="600" height="154" fill="#bbd3bf" />
        {faces.map(({ j, k, left, top, levels }) => (
          <g key={j}>
            <rect
              x={left}
              y={top}
              width={28 * k}
              height={levels * 3 * k}
              fill="#e2dfd6"
              stroke="#75808c"
            />
            {Array.from({ length: levels }, (_, f) => (
              <path
                key={f}
                d={`M${left + k} ${top + (f * 3 + 1.5) * k}h${26 * k}`}
                stroke="#627d8d"
                strokeWidth={1.5 * k}
                strokeDasharray={`${2 * k} ${k}`}
              />
            ))}
            <text
              x={left + 14 * k}
              y={Math.max(24, top + 22)}
              textAnchor="middle"
              fill="white"
              stroke="#183847"
              strokeWidth="5"
              paintOrder="stroke"
              fontSize="19"
            >
              {blocks[j]}
            </text>
          </g>
        ))}
        <path d="M0 136H600" stroke="white" strokeDasharray="5 5" />
      </svg>
      <label className="flex gap-3">
        −90°{" "}
        <input
          className="flex-1"
          aria-label="Pan"
          type="range"
          min="-90"
          max="90"
          value={pan}
          onChange={(e) => setPan(+e.target.value)}
        />{" "}
        +90°
      </label>
      <p className="text-xs">
        {tr(
          "從座中心按主要外牆方向估算，假設層高 3 米、樓寬 28 米。只示苑內座數，未計平台、地形及苑外樓宇。空白不代表開揚。",
          "Approximate from block centre, 3 m floors and 28 m façades. Excludes podiums, terrain and off-site buildings. Blank areas do not imply clear views.",
        )}
      </p>
    </div>
  );
}
export default function Plan({ units, sky }: { units: Unit[]; sky: boolean }) {
  const [b, setB] = useState("1A"),
    [floor, setFloor] = useState(2),
    [flat, setFlat] = useState("A");
  const [grid, toggle] = useState(false);
  const block = units.filter((r) => r[1] === b);
  const floors = [...new Set(block.map((r) => r[2]))].sort((a, b) => b - a);
  const columns = [...new Set(block.map((r) => r[3]))].sort();
  const level = block.filter((r) => r[2] === floor);
  const unit = level.find((r) => r[3] === flat) ?? level[0];
  const i = blocks.indexOf(b),
    n = page(i, floor, sky);
  const summary = (a: Unit[]) =>
    states
      .map((s, j) => s + " " + a.filter((r) => state(r) === j).length)
      .join(" · ");
  const input =
    "rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2";
  const brochure = sky
    ? "https://hemmasky.hkhs.com/api/uploads/Updates/Hemma%20Sky%20Sales%20Brochure.pdf"
    : "https://hemmasapphire.hkhs.com/download/brochure/Hemma%20Sapphire_SB_20261211.pdf";
  const cells = new Map(block.map((r) => [key(r), r]));
  return (
    <section className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4">
      <h2 className="text-xl font-bold">
        {sky
          ? tr("翱然", "Hemma Sky")
          : tr("灝然 · 合併兩份價單", "Hemma Sapphire · Both lists")}{" "}
        · {units.length}
      </h2>
      <p>{summary(units)}</p>
      <p className="text-sm">
        {sky ? (
          tr(
            "2026-12-17 未見公布成交冊，未售數待核實。",
            "No register found on 2026-12-17. Availability unknown.",
          )
        ) : (
          <a
            className="underline"
            href="https://hemmasapphire.hkhs.com/download/register/Hemma%20Sapphire_ROT_20261217.pdf"
          >
            {tr("成交紀錄冊", "Register")} ↗ 2026-12-17 17:00
          </a>
        )}{" "}
        {tr(
          "未見成交不等於未售或可選。",
          "No record does not confirm availability.",
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <select
          className={input}
          aria-label="Tower"
          value={b}
          onChange={(e) => {
            setB(e.target.value);
            setFloor(2);
            setFlat("A");
          }}
        >
          {blocks.slice(0, sky ? 4 : 10).map((x) => (
            <option key={x} value={x}>
              {x}
              {tr("座", "")}
            </option>
          ))}
        </select>
        <select
          className={input}
          aria-label="Floor"
          value={floor}
          onChange={(e) => {
            setFloor(+e.target.value);
            toggle(false);
          }}
        >
          {floors.map((x) => (
            <option key={x} value={x}>
              {x}/F
            </option>
          ))}
        </select>
        <button className={input} onClick={() => toggle(!grid)}>
          {grid
            ? tr("返回平面圖", "Floor plan")
            : tr("全座銷售分布", "Block grid")}
        </button>
        <a
          className="self-center underline"
          href={brochure + "#page=" + (sky ? n - 100 : n)}
        >
          {tr("原圖", "Plan")} ↗
        </a>
      </div>
      <p className="text-sm">
        {b} · {block.length} ｜ {summary(block)}
      </p>
      <div className="grid gap-5 lg:grid-cols-[3fr_2fr]">
        <div className="min-w-0">
          <div className="flex gap-3 text-sm">
            {states.map((s, j) => (
              <span key={s}>
                <i
                  className={"inline-block size-3 rounded-full " + colors[j]}
                />{" "}
                {s}
              </span>
            ))}
          </div>
          <div className="mt-2 max-h-[65vh] overflow-auto rounded-xl">
            {grid ? (
              <table className="w-full text-center">
                <thead className="sticky top-0 bg-[var(--surface-card)]">
                  <tr>
                    <th>F</th>
                    {columns.map((c) => (
                      <th key={c}>{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {floors.map((f) => (
                    <tr key={f}>
                      <th>{f}</th>
                      {columns.map((c) => {
                        const r = cells.get(b + "-" + f + c);
                        return (
                          <td key={c}>
                            {r ? (
                              <button
                                className={
                                  "size-9 rounded text-white " +
                                  colors[state(r)]
                                }
                                title={states[state(r)]}
                                onClick={() => {
                                  setFloor(f);
                                  setFlat(c);
                                  toggle(false);
                                }}
                              >
                                {c}
                              </button>
                            ) : (
                              "–"
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="relative min-w-[660px]">
                <img
                  className="w-full"
                  src={import.meta.env.BASE_URL + "hkhs/" + n + ".webp"}
                  alt={b + " " + floor + "/F"}
                />
                {level.map((r) => {
                  const [x, y] = plans[n][r[3]];
                  return (
                    <button
                      key={r[3]}
                      aria-label={key(r) + " " + states[state(r)]}
                      onClick={() => setFlat(r[3])}
                      style={{ left: x + "%", top: y + "%" }}
                      className={
                        "absolute -translate-x-1/2 -translate-y-1/2 size-8 rounded-full border-2 border-white font-bold text-white shadow " +
                        colors[state(r)] +
                        (unit === r ? " ring-4 ring-teal-400" : "")
                      }
                    >
                      {r[3]}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <p className="mt-2 text-sm">
            {floor}/F · {summary(level)}
          </p>
          <div className="mt-2 flex flex-wrap gap-1">
            {level
              .slice()
              .sort((a, b) => a[3].localeCompare(b[3]))
              .map((r) => (
                <button
                  key={r[3]}
                  className={
                    input + (r === unit ? " ring-2 ring-teal-500" : "")
                  }
                  onClick={() => {
                    setFlat(r[3]);
                    toggle(false);
                  }}
                >
                  {r[3]}
                </button>
              ))}
          </div>
        </div>
        <div className="space-y-3">
          <h3 className="text-lg font-bold">
            {key(unit)} · {states[state(unit)]} · {unit[4]} ft²
          </h3>
          <p className="text-2xl font-semibold">
            {fmt(unit[5])}{" "}
            <small className="text-sm">№{unit[0].slice(-1)}</small>
          </p>
          <p>
            {tr("首期", "Deposit")} {fmt(unit[5] * 0.1)} ·{" "}
            {tr("月供", "Monthly")}{" "}
            {fmt(calcMonthlyMortgage(unit[5] * 0.9, 0.035, 30))}
          </p>
          <small>
            {tr("九成按揭估算", "90% loan estimate")} · 3.5% · 30{" "}
            {tr("年", "years")}
          </small>
          <View key={key(unit)} unit={unit} i={i} sky={sky} />
        </div>
      </div>
    </section>
  );
}

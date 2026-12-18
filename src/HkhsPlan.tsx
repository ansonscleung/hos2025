import { useState, useEffect, lazy, Suspense } from "react";
import { english } from "./i18n";
import { calcMonthlyMortgage } from "./mortgage";
import data from "./planData.json";

type Unit = [string, string, number, string, number, number, number];
const tr = (z: string, e: string) => (english ? e : z);
const key = ([, b, f, u]: Unit) => b + "-" + f + u;
import { InteractiveFloorplan } from "./components/InteractiveFloorplan";
import type { BlockFloorplanConfig } from "./types";
const Scene = lazy(() => import("./HkhsScene"));
const plans = data as unknown as Record<
  number,
  Omit<BlockFloorplanConfig, "compassAngle">
>;
type Register = {
  url: string | null;
  updated: string;
  records: Record<string, { status: number; date: string; page: number }>;
};
const states = [
  tr("未見成交", "No record"),
  tr("已售", "Sold"),
  tr("已簽臨約", "Preliminary"),
];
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
    [222, 330, 188, 21],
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
export default function Plan({ units, sky }: { units: Unit[]; sky: boolean }) {
  const [b, setB] = useState("1A"),
    [floor, setFloor] = useState(2),
    [flat, setFlat] = useState("A");
  const [grid, toggle] = useState(false);
  const [register, setRegister] = useState<Register>();
  const [failed, fail] = useState(false);
  const [north, rotate] = useState(false),
    [expanded, expand] = useState(false),
    [heat, setHeat] = useState(false);
  const [showScene, show] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      try {
        const res = await fetch(
          import.meta.env.BASE_URL +
            "data/hkhs/" +
            (sky ? "sky" : "sapphire") +
            ".json",
          { cache: "no-cache", signal: controller.signal },
        );
        if (!res.ok) throw Error();
        const result = await res.json();
        if (!result.records) throw Error();
        setRegister(result);
        fail(false);
      } catch {
        if (!controller.signal.aborted) fail(true);
      }
    }
    refresh();
    const timer = setInterval(refresh, 300000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [sky]);
  const state = (r: Unit) => register?.records[key(r)]?.status ?? 0;
  const block = units.filter((r) => r[1] === b);
  const floors = [...new Set(block.map((r) => r[2]))].sort((a, b) => b - a);
  const columns = [...new Set(block.map((r) => r[3]))].sort();
  const level = block.filter((r) => r[2] === floor);
  const unit = level.find((r) => r[3] === flat) ?? level[0];
  const i = blocks.indexOf(b),
    n = page(i, floor, sky);
  const summary = (a: Unit[]) => !register?.url ? tr("成交數待核實","Sales unverified") :
    states
      .map((s, j) => s + " " + a.filter((r) => state(r) === j).length)
      .join(" · ");
  const input =
    "rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2";
  const brochure = sky
    ? "https://hemmasky.hkhs.com/api/uploads/Updates/Hemma%20Sky%20Sales%20Brochure.pdf"
    : "https://hemmasapphire.hkhs.com/download/brochure/Hemma%20Sapphire_SB_20261211.pdf";
  const code = (r: Unit) => r[3].charCodeAt(0) - 64;
  const site = layouts[sky ? 0 : 1];
  const config = {
    ...plans[heat ? page(i, 2, sky) : n],
    compassAngle: site[i][2],
  };
  const records = new Map(
    level.map((r) => [
      b + "-" + floor + "-" + code(r),
      {
        id: key(r),
        unit: code(r),
        price: r[5],
        areaSqft: r[4],
        status: (["unknown", "sold", "selected"] as const)[state(r)],
      },
    ]),
  );
  const stacks = new Map(
    columns.map((c) => {
      const rows = block.filter((r) => r[3] === c);
      const sold = rows.filter((r) => state(r) === 1);
      return [
        code(rows[0]),
        {
          total: rows.length,
          available: sold.length,
          minPrice: sold.length ? Math.min(...sold.map((r) => r[5])) : 0,
          areaSqft: rows[0][4],
        },
      ];
    }),
  );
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
        {register?.url ? (
          <a className="underline" href={register.url}>
            {tr("成交紀錄冊", "Register")} ↗{" "}
            {register.updated.replace("T", " ")}
          </a>
        ) : (
          tr("未能核實成交冊", "Register unverified")
        )}{" "}
        {failed && tr("讀取失敗", "Refresh failed")}{" "}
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
        <button
          disabled={!register?.url} className={input+" disabled:opacity-40"}
          onClick={() => {
            toggle(false);
            setHeat(!heat);
          }}
        >
          {heat ? tr("單層", "Floor") : tr("已售熱圖", "Sales heatmap")}
        </button>
        <button
          className={input}
          onClick={() => {
            setHeat(false);
            toggle(!grid);
          }}
        >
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
      <div
        className={expanded ? "space-y-4" : "grid gap-5 lg:grid-cols-[3fr_2fr]"}
      >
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
          <div className={grid ? "mt-2 max-h-[65vh] overflow-auto" : "mt-2"}>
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
              <InteractiveFloorplan
                registerOnly
                mode={heat && register?.url ? "heatmap" : "floor"}
                estateSlug={sky ? "sky" : "sapphire"}
                estateName={
                  sky ? tr("翱然", "Hemma Sky") : tr("灝然", "Hemma Sapphire")
                }
                block={b}
                config={config}
                measure={states[1]}
                filtered
                northUp={north}
                onToggleNorthUp={() => rotate(!north)}
                expanded={expanded}
                onToggleExpanded={() => expand(!expanded)}
                selectedFloor={floor}
                unitsByKey={records}
                stackSummary={stacks}
                selectedUnitStack={code(unit)}
                onSelectUnit={(r) => setFlat(String.fromCharCode(64 + r.unit))}
                onToggleUnitStack={(id) => {
                  const r =
                    block.find((r) => code(r) === id && r[2] === floor) ??
                    block.find((r) => code(r) === id);
                  if (r) {
                    setFloor(r[2]);
                    setFlat(r[3]);
                    setHeat(false);
                  }
                }}
              />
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
          {register?.records[key(unit)]&&<a className="block underline" href={register.url+'#page='+register.records[key(unit)].page}>{tr('合約日期','Contract date')} {register.records[key(unit)].date} ↗</a>}
          <button className={input} onClick={() => show(!showScene)}>
            {tr("窗外景觀模擬", "Window view")} {showScene ? "−" : "+"}
          </button>
          {showScene && (
            <Suspense fallback="…">
              <Scene
                site={site}
                i={i}
                sky={sky}
                floor={floor}
                normal={(bearing(i, unit[3], sky) - site[i][2] + 360) % 360}
                plan={plans[n]}
                id={code(unit)}
              />
            </Suspense>
          )}
        </div>
      </div>
    </section>
  );
}

import Plan from "./HkhsPlan";
import { useState } from "react";
import { english, switchLanguage } from "./i18n";
import { calcMonthlyMortgage } from "./mortgage";
import data from "./hkhs.json";

const label = (zh: string, en: string) => (english ? en : zh);
const lists = [
  [
    "sky1",
    label("啟德 · 翱然 №1", "Hemma Sky №1"),
    "https://hemmasky.hkhs.com/api/uploads/Updates/Hemma%20Sky_Price%20List%20No.1.pdf",
  ],
  ...[2, 1].map((n) => [
    "sapphire" + n,
    label("安達臣道 · 灝然", "Hemma Sapphire") + " №" + n,
    "https://hemmasapphire.hkhs.com/download/pricelist/Hemma%20Sapphire_PL" +
      n +
      ".pdf",
  ]),
];
const units = (
  data as [string, string, number, string, number, number, number][]
).sort((a, b) => a[5] - b[5]);
const money = (x: number) => "$" + Math.round(x).toLocaleString("en-US");

export default function HousingSociety() {
  const [index, select] = useState(0);
  const [limit, setLimit] = useState("");
  const [stack, setStack] = useState("");
  const [source, title, url] = lists[index];
  const all = units.filter((u) => u[0] === source);
  const stacks = [...new Set(all.map((u) => u[1] + " · " + u[3]))].sort();
  const rows = all.filter(
    (u) =>
      (!limit || u[5] <= Number(limit) * 10000) &&
      (!stack || stack === u[1] + " · " + u[3]),
  );
  if (stack) rows.sort((a, b) => a[2] - b[2]);
  return (
    <main className="mx-auto max-w-6xl space-y-5 p-4 tabular-nums">
      <button className="float-right underline" onClick={switchLanguage}>
        {english ? "繁體中文" : "English"}
      </button>
      <h1 className="text-2xl font-bold">
        {label("房協 2026 ｜逐伙價單", "HKHS 2026 · Price lists")}
      </h1>
      <p>
        {label(
          "只列官方定價，未核實可揀單位。灝然第 1 號為較早價單。",
          "List prices only. Availability unverified. Sapphire №1 is an earlier list.",
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        {lists.map(([id, name], i) => (
          <button
            key={id}
            aria-pressed={index === i}
            className="rounded-lg border px-3 py-2 aria-pressed:bg-teal-800 aria-pressed:text-white"
            onClick={() => {
              select(i);
              setStack("");
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <Plan
        key={index === 0 ? "sky" : "sapphire"}
        sky={index === 0}
        units={units.filter((r) => (r[0] === "sky1") === (index === 0))}
      />
      <h2 className="text-xl font-bold">
        {label("按價單篩選", "Filter by price list")}
      </h2>
      <section className="rounded-xl bg-teal-900 p-5 text-white">
        <a href={url} className="underline">
          {title} ↗ PDF
        </a>{" "}
        · {index === 2 ? "2026-08-20" : "2026-12-17"}
        <p className="mt-2 text-xl font-semibold">
          {money(all[0][5])} – {money(all.at(-1)![5])}
        </p>
      </section>
      <div className="flex flex-wrap items-center gap-4">
        <label>
          {label("樓價上限（萬）", "Max (HK$10k)")}{" "}
          <input
            className="w-24 rounded border p-2"
            type="number"
            min="0"
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
          />
        </label>
        <select
          aria-label={label("座及室", "Tower and flat")}
          className="rounded border bg-[var(--surface-card)] p-2"
          value={stack}
          onChange={(e) => setStack(e.target.value)}
        >
          <option value="">{label("全部座室", "All stacks")}</option>
          {stacks.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <strong>
          {rows.length} / {all.length} {label("伙", "flats")}
        </strong>
      </div>
      <p className="text-sm">
        {label(
          "假設九成按揭、年息 3.5%、30 年，未計稅費，貸款以銀行批核為準。點選樓層可查原頁。",
          "Assumes 90% financing at 3.5% for 30 years, subject to approval. Excludes fees and taxes. Select a floor for the PDF.",
        )}
      </p>
      <div className="max-h-[55vh] overflow-auto rounded-xl border border-[var(--border-subtle)]">
        <table className="w-full whitespace-nowrap text-right text-sm [&_td]:p-3 [&_th]:p-3">
          <thead className="sticky top-0 bg-[var(--surface-muted)]">
            <tr>
              {(english
                ? [
                    "Tower / Floor / Flat",
                    "ft²",
                    "Price",
                    "$/ft²",
                    "Deposit 10%",
                    "Monthly",
                  ]
                : [
                    "座 / 樓 / 室",
                    "實呎",
                    "售價",
                    "呎價",
                    "一成首期",
                    "估算月供",
                  ]
              ).map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody key={source}>
            {rows.map(([, b, f, u, a, p, page]) => (
              <tr className="even:bg-[var(--surface-muted)]" key={b + f + u}>
                <td>
                  <a className="underline" href={url + "#page=" + page}>
                    {b} / {f} / {u}
                  </a>
                </td>
                <td>{a}</td>
                <td>{money(p)}</td>
                <td>{money(p / a)}</td>
                <td>{money(p * 0.1)}</td>
                <td>{money(calcMonthlyMortgage(p * 0.9, 0.035, 30))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <p className="p-5">
            {label("沒有符合條件的單位", "No matching flats")}
          </p>
        )}
      </div>
    </main>
  );
}

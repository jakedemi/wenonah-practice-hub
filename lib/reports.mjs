// Builds click-through detail for a report from a QuickBooks GeneralLedger report (connector JSON).
// Same rules as tools/build_package.py: each GL line is filed under its account and under every
// column whose title covers its date ("Nov 2026", "Nov 30, 2026", "Jan - Nov, 2026", "Total").
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const iso = (y, m, d) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const monthEnd = (y, m) => iso(y, m, new Date(Date.UTC(y, m, 0)).getUTCDate());

export function glLines(gl) {
  const byCk = {};
  for (const c of gl.columns || []) byCk[c.col_key || c.key] = c.key;
  const k = (ck, dflt) => byCk[ck] || dflt;
  const out = {};
  let stack = [];
  for (const r of gl.rows || []) {
    const lvl = r.level || 0;
    if (r.kind === "Header") { stack = stack.filter(s => s.lvl < lvl).concat({ lvl, id: r.id }); continue; }
    if (r.kind !== "Data") continue;
    const cells = r.cells || {};
    const date = cells[k("tx_date", "Date")] || "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const acct = [...stack].reverse().find(s => s.lvl < lvl && s.id)?.id;
    if (!acct) continue;
    (out[acct] ||= []).push({
      date, type: cells[k("txn_type", "Transaction Type")] || "", num: cells[k("doc_num", "Num")] || "",
      name: cells[k("name", "Name")] || "", memo: cells[k("memo", "Memo/Description")] || "",
      amount: r.values?.[k("subt_nat_amount", "Amount")] ?? null,
    });
  }
  return out;
}

function colRange(title) {
  const t = String(title || "").trim().toLowerCase();
  if (t === "total") return "all";
  if (t.includes("change") || t.includes("%")) return null;
  const years = (t.match(/(?:19|20)\d{2}/g) || []).map(Number);
  const mons = [...t.matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*/g)].map(m => MON[m[1]]);
  if (!years.length) return null;
  const y = years[years.length - 1];
  if (mons.length >= 2) return [iso(y, mons[0], 1), monthEnd(y, mons[mons.length - 1])];
  if (mons.length === 1) return [iso(y, mons[0], 1), monthEnd(y, mons[0])];
  return [iso(y, 1, 1), iso(y, 12, 31)];
}

export function buildDetails(report, linesByAcct) {
  const cols = (report.columns || []).slice(1);
  const ranges = Object.fromEntries(cols.map(c => [c.key, colRange(c.title)]));
  const dated = Object.values(ranges).filter(Array.isArray);
  const span = dated.length ? [dated.map(r => r[0]).sort()[0], dated.map(r => r[1]).sort().at(-1)] : null;
  const ids = new Set((report.rows || []).map(r => r.id).filter(Boolean));
  const details = {};
  for (const [acct, lines] of Object.entries(linesByAcct)) {
    if (!ids.has(acct)) continue;
    for (const [key, rng] of Object.entries(ranges)) {
      if (!rng || (rng === "all" && !span)) continue;
      const [lo, hi] = rng === "all" ? span : rng;
      const sel = lines.filter(l => l.date >= lo && l.date <= hi).sort((a, b) => a.date.localeCompare(b.date));
      if (sel.length) details[`${acct}|${key}`] = sel;
    }
  }
  return details;
}

// Red flags for clients: ONLY unusual spending (never bookkeeping or reconciliation issues).
// In a by-month P&L, an expense line whose latest month is well above its usual level gets flagged.
const usd0 = n => "$" + Math.round(n).toLocaleString("en-US");
export function spendFlags(report, { ratio = 1.5, minDiff = 250 } = {}) {
  const cols = (report.columns || []).slice(1).filter(c => !/total|change|%/i.test(c.title || c.key));
  if (cols.length < 3) return {};
  const last = cols[cols.length - 1], prior = cols.slice(0, -1);
  const flags = {};
  for (const r of report.rows || []) {
    if (r.kind !== "Data" || !r.id) continue;
    const g = String(r.group || "") + " " + (r.path || []).join(" ");
    if (!/expense|cogs|cost of goods/i.test(g)) continue;
    const latest = Number(r.values?.[last.key] || 0);
    const vals = prior.map(c => Number(r.values?.[c.key] || 0));
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    if (latest > avg * ratio && latest - avg >= minDiff)
      flags[`${r.id}|${last.key}`] = `Higher than usual: ${usd0(latest)} in ${last.title}, compared with about ${usd0(avg)} a month before that.`;
  }
  return flags;
}

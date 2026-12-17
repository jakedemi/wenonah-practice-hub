// Builds click-through detail for a report from a QuickBooks GeneralLedger report (connector JSON).
// Same rules as tools/build_package.py: each GL line is filed under its account and under every
// column whose title covers its date ("Nov 2026", "Nov 30, 2026", "Jan - Nov, 2026", "Total").
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const iso = (y, m, d) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const monthEnd = (y, m) => iso(y, m, new Date(Date.UTC(y, m, 0)).getUTCDate());

// Dates come back as 2026-11-02 (api source) or 11/02/2026 (web source, the one with amounts).
const toIso = d => {
  d = String(d || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
  const m = d.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? iso(+m[3], +m[1], +m[2]) : "";
};
// Clients see the original bank text only: anything we add after " | " (our notes) is dropped.
const clientMemo = m => String(m || "").split(" | ")[0].trim();
const num = v => (v === null || v === undefined || v === "" ? null : Number(String(v).replace(/[$,\s]/g, "")));

// Accepts a GeneralLedger result (columns + rows) or a compact form:
//   { lines: { "<account id>": [[date, type, num, name, memo, amount], ...] } }
export function glLines(gl) {
  const out = {};
  const add = (acct, date, type, n, name, memo, amount) => {
    date = toIso(date); amount = num(amount);
    if (!acct || !date || amount === null || !Number.isFinite(amount) || Math.abs(amount) < 0.005) return;
    (out[acct] ||= []).push({ date, type: type || "", num: n || "", name: name || "", memo: clientMemo(memo), amount });
  };
  if (gl && gl.lines && !Array.isArray(gl.rows)) {
    for (const [acct, ls] of Object.entries(gl.lines)) for (const l of ls || []) {
      if (Array.isArray(l)) add(String(acct), ...l);
      else add(String(acct), l.date, l.type, l.num, l.name, l.memo, l.amount);
    }
    return out;
  }
  const byCk = {};
  for (const c of gl.columns || []) byCk[c.col_key || c.key] = c.key;
  const k = (ck, dflt) => byCk[ck] || dflt;
  const amtKey = byCk.subt_nat_amount || byCk.subt_nat_home_amount || "Amount";
  let stack = [];
  for (const r of gl.rows || []) {
    const lvl = r.level || 0;
    if (r.kind === "Header") { stack = stack.filter(s => s.lvl < lvl).concat({ lvl, id: r.id }); continue; }
    if (r.kind !== "Data") continue;
    const cells = r.cells || {};
    const acct = [...stack].reverse().find(s => s.lvl < lvl && s.id)?.id;
    add(acct, cells[k("tx_date", "Date")], cells[k("txn_type", "Transaction Type")], cells[k("doc_num", "Num")],
      cells[k("name", "Name")], cells[k("memo", "Memo/Description")], r.values?.[amtKey] ?? cells[amtKey]);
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

const isAsOf = title => /\b\d{1,2},\s*(19|20)\d{2}\b|^as of/i.test(String(title || "").trim());

// Click-through detail for every number we can explain:
//  - P&L cells: the transactions in that column's period.
//  - Balance sheet cells (as-of columns like "Nov 30, 2026"): that month's transactions plus a
//    "Balance at start of month" line, so the lines always add up to the number shown.
//  - "Total ..." rows: every transaction from the accounts under that total.
export function buildDetails(report, linesByAcct) {
  const cols = (report.columns || []).slice(1);
  const ranges = Object.fromEntries(cols.map(c => [c.key, colRange(c.title)]));
  const asOf = Object.fromEntries(cols.map(c => [c.key, isAsOf(c.title)]));
  const dated = Object.values(ranges).filter(Array.isArray);
  const span = dated.length ? [dated.map(r => r[0]).sort()[0], dated.map(r => r[1]).sort().at(-1)] : null;
  const rows = report.rows || [];
  const details = {};
  const round = n => Math.round(n * 100) / 100;
  for (const r of rows) {
    if (r.kind !== "Data" || !r.id) continue;
    const lines = linesByAcct[r.id] || [];
    for (const [key, rng] of Object.entries(ranges)) {
      if (!rng || (rng === "all" && !span)) continue;
      const [lo, hi] = rng === "all" ? span : rng;
      const sel = lines.filter(l => l.date >= lo && l.date <= hi).sort((a, b) => a.date.localeCompare(b.date));
      const val = Number(r.values?.[key]);
      if (asOf[key] && Number.isFinite(val) && Math.abs(val) >= 0.005) {
        const act = sel.reduce((t, l) => t + (Number(l.amount) || 0), 0);
        const open = round(val - act);
        const out = Math.abs(open) >= 0.005 ? [{ date: lo, type: "", num: "", name: "", memo: "Balance at start of month", amount: open, opening: true }, ...sel] : sel;
        if (out.length) details[`${r.id}|${key}`] = out;
      } else if (sel.length) details[`${r.id}|${key}`] = sel;
    }
  }
  // Totals: roll up the accounts underneath ("Total Expenses" covers every row whose path includes "Expenses").
  rows.forEach((r, i) => {
    if (r.kind !== "Summary" || !/^total\s+/i.test(r.label || "")) return;
    const parent = r.label.replace(/^total\s+/i, "").trim();
    let kids = rows.filter(x => x.kind === "Data" && x.id && (x.path || []).includes(parent));
    if (!kids.length) { // no paths: take the rows between the matching header and this total
      let h = i - 1;
      while (h >= 0 && !(rows[h].kind === "Header" && String(rows[h].label).trim().toLowerCase() === parent.toLowerCase())) h--;
      if (h >= 0) kids = rows.slice(h + 1, i).filter(x => x.kind === "Data" && x.id);
    }
    if (!kids.length) return;
    const key0 = r.id || `sum:${i}`;
    if (!r.id) r.id = key0;
    for (const key of Object.keys(ranges)) {
      const all = kids.flatMap(k => (details[`${k.id}|${key}`] || []).map(l => ({ ...l, account: k.label })));
      if (all.length) details[`${key0}|${key}`] = all.sort((a, b) => a.date.localeCompare(b.date));
    }
  });
  return details;
}

// Merge two sets of GL lines (account -> lines), dropping exact duplicates.
export function mergeLines(a = {}, b = {}) {
  const out = {};
  for (const src of [a, b]) for (const [acct, ls] of Object.entries(src)) {
    const seen = new Set((out[acct] ||= []).map(l => [l.date, l.type, l.num, l.name, l.memo, l.amount].join("|")));
    for (const l of ls) { const k = [l.date, l.type, l.num, l.name, l.memo, l.amount].join("|"); if (!seen.has(k)) { seen.add(k); out[acct].push(l); } }
  }
  return out;
}

// How many nonzero numbers on a report can be clicked, and how many of those don't add up
// (detail total differs from the number shown, e.g. the books changed after the report was pulled).
export function coverage(report, details) {
  const cols = (report.columns || []).slice(1).filter(c => colRange(c.title));
  let total = 0, have = 0, off = 0;
  for (const r of report.rows || []) {
    if (r.kind !== "Data" || !r.id) continue;
    for (const c of cols) {
      const v = Number(r.values?.[c.key]);
      if (!Number.isFinite(v) || Math.abs(v) < 0.005) continue;
      total++;
      const d = details[`${r.id}|${c.key}`];
      if (!d) continue;
      have++;
      const sum = d.reduce((t, l) => t + (Number(l.amount) || 0), 0);
      if (Math.abs(sum - v) >= 0.01) off++;
    }
  }
  return { total, have, off };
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

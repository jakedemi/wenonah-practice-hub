#!/usr/bin/env python3
"""Turn QuickBooks connector report JSON into a Practice Hub report package, and optionally post it.

Claude saves each connector result (reports_profit_and_loss / reports_balance_sheet / reports_run)
to a .json file, then runs:

  python tools/build_package.py --client "Coats Painting" --title "November 2026" --period 2026-11 \
      --report "Balance Sheet|As of November 30, 2026 compared with October 31, 2026|bs.json" \
      --report "Profit and Loss by Month|July – November 2026|pl_by_month.json" \
      --report "Profit and Loss vs Prior Year|January – November 2026 vs 2025|pl_vs_py.json" \
      --report "A/R Aging Summary|As of November 30, 2026|ar.json" \
      --gl gl_jul_nov.json  [--gl more.json] \
      --out package.json  [--post https://hub.example.com --key $HUB_API_KEY] [--publish]

--gl files are GeneralLedger results (columns tx_date, txn_type, doc_num, name, memo, subt_nat_amount).
They become the click-through detail behind every number: each line is filed under its account and
under every column whose title covers its date ("Nov 2026", "Nov 30, 2026", "Jan - Nov, 2026",
"Total"...). Balance sheet columns show that month's activity. A report with no matching lines
simply has no clickable numbers.
"""
import argparse, json, re, sys, urllib.request, datetime

MON = {m: i for i, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}


def load(p):
    with open(p, encoding="utf-8") as f:
        d = json.load(f)
    # accept either the bare report or a tool result wrapper {"structuredContent": {...}}
    return d.get("structuredContent", d) if isinstance(d, dict) else d


def gl_lines(gl):
    """Yield (account_id, line) from a GeneralLedger report."""
    stack = []  # (level, id)
    cols = {c["key"]: c.get("col_key", c["key"]) for c in gl["columns"]}
    by_ck = {v: k for k, v in cols.items()}
    for r in gl["rows"]:
        lvl = r.get("level", 0)
        if r["kind"] == "Header":
            stack = [s for s in stack if s[0] < lvl] + [(lvl, r.get("id"))]
            continue
        if r["kind"] != "Data":
            continue
        cells = r.get("cells", {})
        date = cells.get(by_ck.get("tx_date", "Date"), "")
        if not re.match(r"\d{4}-\d{2}-\d{2}$", date or ""):
            continue  # Beginning Balance etc.
        acct = next((sid for l, sid in reversed(stack) if l < lvl and sid), None)
        if not acct:
            continue
        amt = r.get("values", {}).get(by_ck.get("subt_nat_amount", "Amount"))
        yield acct, {
            "date": date,
            "type": cells.get(by_ck.get("txn_type", "Transaction Type"), ""),
            "num": cells.get(by_ck.get("doc_num", "Num"), ""),
            "name": cells.get(by_ck.get("name", "Name"), ""),
            "memo": cells.get(by_ck.get("memo", "Memo/Description"), ""),
            "amount": amt,
        }


def col_range(title, latest):
    """Date range a column covers, from its title. None = not drillable."""
    t = (title or "").strip().lower()
    if t == "total":
        return "all"
    if "change" in t or "%" in t:
        return None  # differences have no transactions of their own
    years = [int(y) for y in re.findall(r"(?:19|20)\d{2}", t)]
    mons = [MON[m[:3]] for m in re.findall(r"\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*", t)]
    if not years:
        return None
    y = years[-1]
    if len(mons) >= 2:  # "Jan - Nov, 2026"
        return (datetime.date(y, mons[0], 1), month_end(y, mons[-1]))
    if len(mons) == 1:  # "Nov 2026" or "Nov 30, 2026" (balance sheet: that month's activity)
        return (datetime.date(y, mons[0], 1), month_end(y, mons[0]))
    return (datetime.date(y, 1, 1), datetime.date(y, 12, 31))


def month_end(y, m):
    return (datetime.date(y + (m == 12), m % 12 + 1, 1) - datetime.timedelta(days=1))


def build_details(report, lines_by_acct):
    cols = report["columns"][1:]
    ranges = {}
    dated = [col_range(c.get("title"), None) for c in cols]
    latest = max((r for r in dated if isinstance(r, tuple)), key=lambda r: r[1], default=None)
    for c in cols:
        ranges[c["key"]] = col_range(c.get("title"), latest)
    all_rng = [r for r in ranges.values() if isinstance(r, tuple)]
    span = (min(r[0] for r in all_rng), max(r[1] for r in all_rng)) if all_rng else None
    details = {}
    ids = {r.get("id") for r in report["rows"] if r.get("id")}
    for acct, lines in lines_by_acct.items():
        if acct not in ids:
            continue
        for key, rng in ranges.items():
            if rng is None:
                continue
            lo, hi = span if rng == "all" else rng
            if not span and rng == "all":
                continue
            sel = [l for l in lines if lo <= datetime.date.fromisoformat(l["date"]) <= hi]
            if sel:
                details[f"{acct}|{key}"] = sorted(sel, key=lambda l: l["date"])
    return details


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--client", required=True)
    ap.add_argument("--title", required=True)
    ap.add_argument("--period", required=True, help="YYYY-MM (or YYYY for an annual package)")
    ap.add_argument("--kind", default="monthly", choices=["monthly", "annual"])
    ap.add_argument("--report", action="append", default=[], help='"Title|Subtitle|file.json"')
    ap.add_argument("--gl", action="append", default=[])
    ap.add_argument("--note", default="")
    ap.add_argument("--out", required=True)
    ap.add_argument("--post", help="Hub base URL, e.g. https://portal.wenonahbk.com")
    ap.add_argument("--key", help="HUB_API_KEY")
    ap.add_argument("--publish", action="store_true", help="Publish immediately (default: draft for team review)")
    a = ap.parse_args()

    lines_by_acct = {}
    for g in a.gl:
        for acct, line in gl_lines(load(g)):
            lines_by_acct.setdefault(acct, []).append(line)

    reports = []
    for spec in a.report:
        title, subtitle, path = spec.split("|", 2)
        rep = load(path)
        reports.append({
            "title": title, "subtitle": subtitle,
            "report": {"columns": rep["columns"], "rows": rep["rows"], "meta": rep.get("meta", {})},
            "details": build_details(rep, lines_by_acct),
        })

    pkg = {"client": a.client, "title": a.title, "period": a.period, "kind": a.kind, "note": a.note,
           "status": "published" if a.publish else "draft", "reports": reports}
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(pkg, f)
    size = len(json.dumps(pkg)) / 1e6
    print(f"Built {a.out}: {len(reports)} reports, {sum(len(r['details']) for r in reports)} drillable cells, {size:.2f} MB")
    if size > 5.5:
        sys.exit("Package is over 5.5 MB — narrow the GL detail (fewer months) and rebuild.")

    if a.post:
        req = urllib.request.Request(a.post.rstrip("/") + "/api/ext/reports", data=json.dumps(pkg).encode(),
                                     headers={"content-type": "application/json", "x-api-key": a.key or ""})
        with urllib.request.urlopen(req) as r:
            print("Posted:", r.read().decode())


if __name__ == "__main__":
    main()

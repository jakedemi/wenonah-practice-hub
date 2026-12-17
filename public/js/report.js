// Financial report viewer. Reports are the QuickBooks connector's own JSON ({columns, rows}),
// with optional drill-down detail keyed "<row id>|<column key>".
function finTable(rep, details = {}, drillable = true, flags = {}) {
  const cols = rep.report?.columns || [];
  const valCols = cols.slice(1);
  const rows = (rep.report?.rows || []).filter(r => {
    if (r.kind === "Header") return true;
    return valCols.some(c => { const v = r.values?.[c.key]; return v !== null && v !== undefined && Math.abs(v) >= 0.005; });
  });
  // drop headers whose whole section is now empty
  const keep = rows.filter((r, i) => {
    if (r.kind !== "Header") return true;
    const nxt = rows[i + 1];
    return nxt && (nxt.level > r.level || (nxt.kind !== "Header" && nxt.path?.includes(r.label)));
  });
  const isTotalCol = c => /^total$/i.test(c.title || c.key);
  const head = `<tr><th>${esc(cols[0]?.title || "")}</th>${valCols.map(c => `<th class="${isTotalCol(c) ? "tot" : ""}">${esc(c.title)}</th>`).join("")}</tr>`;
  const body = keep.map(r => {
    const k = r.kind === "Header" ? "k-header" : r.kind === "Summary" ? "k-summary" + (/NetIncome|NetAssets|TotalLiabilitiesAndEquity|^Total Assets$|LiabilitiesAndEquity/.test(r.group + "|" + r.label) && r.level === 0 ? " top" : "") : "k-data";
    const pad = 10 + (r.level || 0) * 14;
    const cells = valCols.map(c => {
      const v = r.values?.[c.key];
      const showHeaderVal = r.kind === "Header" && v && Math.abs(v) >= 0.005;
      if (r.kind === "Header" && !showHeaderVal) return `<td class="${isTotalCol(c) ? "tot" : ""}"></td>`;
      const txt = v === null || v === undefined ? "" : amt(v);
      const key = `${r.id}|${c.key}`;
      const flag = r.id && flags[key];
      const has = drillable && r.id && (details[key]?.length || flag);
      const inner = has ? `<a class="n" data-k="${esc(key)}" data-row="${esc(r.label)}" data-col="${esc(c.title)}"${flag ? ` title="${esc(flag)}"` : ""}>${txt}</a>` : txt;
      return `<td class="${isTotalCol(c) ? "tot" : ""}">${flag ? `<span class="flag">${inner}</span>` : inner}</td>`;
    }).join("");
    return `<tr class="${k}"><td style="padding-left:${pad}px">${esc(r.label)}</td>${cells}</tr>`;
  }).join("");
  return `<div class="rep-scroll"><table class="fin"><thead>${head}</thead><tbody>${body || `<tr><td colspan="${cols.length}" class="faint">No activity.</td></tr>`}</tbody></table></div>`;
}

function showDetail(details, key, rowLabel, colTitle, flag) {
  const lines = details[key] || [];
  const total = lines.reduce((s, l) => s + (toNum(l.amount) || 0), 0);
  modal(`<div class="spread mb"><div><h2 style="margin:0">${esc(rowLabel)}</h2><div class="small muted">${esc(colTitle)} · ${plural(lines.length, "transaction")}</div></div><button class="btn sm" data-x>Close</button></div>
    ${flag ? `<div class="flag-note">${esc(flag)}</div>` : ""}
    <div style="overflow-x:auto"><table class="det"><thead><tr><th>Date</th><th>Type</th><th>No.</th><th>Name</th><th>Description</th><th class="num">Amount</th></tr></thead>
    <tbody>${lines.map(l => `<tr><td style="white-space:nowrap">${fdate(l.date)}</td><td>${esc(l.type)}</td><td>${esc(l.num)}</td><td>${esc(l.name)}</td><td class="memo">${esc(l.memo)}</td><td class="num">${amt(l.amount)}</td></tr>`).join("")}</tbody>
    <tfoot><tr><td colspan="5">Total</td><td class="num">${amt(total)}</td></tr></tfoot></table></div>`,
    (m, close) => $("[data-x]", m).onclick = close, "wide");
}

function renderPackage(el, pkg, opts = {}) {
  let cur = 0;
  const pdf = pkg.pdfFileId ? `/api/files/${pkg.clientId}/${pkg.pdfFileId}` : "";
  const draw = () => {
    const rep = pkg.reports[cur];
    el.innerHTML = `
      ${opts.back ? `<a href="#" data-back class="small">← All reports</a>` : ""}
      <div class="rep-head" style="margin-top:${opts.back ? 8 : 0}px"><div><h3>${esc(pkg.title)}</h3><div class="small muted">${esc(opts.clientName || "")}${pkg.publishedAt ? " · posted " + fdate(pkg.publishedAt) : ""}${pkg.status === "draft" ? ` <span class="pill warn">Draft — client can't see this yet</span>` : ""}</div></div>
        <div class="row">${pdf ? `<a class="btn sm" href="${pdf}" target="_blank">${ICON.file} PDF</a>` : ""}${pkg.reports.length ? `<button class="btn sm" data-print>Download PDF</button>` : ""}</div></div>
      ${(pkg.notices || []).map(n => `<div class="notice-red">${esc(n)}</div>`).join("")}
      ${pkg.note ? `<p class="small" style="white-space:pre-wrap;margin:0 0 10px">${esc(pkg.note)}</p>` : ""}
      ${pkg.reports.length > 1 ? `<div class="rep-tabs">${pkg.reports.map((r, i) => `<a data-i="${i}" class="${i === cur ? "on" : ""}">${esc(r.title)}</a>`).join("")}</div>` : ""}
      ${rep ? `<div class="rep-title"><div class="t">${esc(rep.title)}</div><div class="s">${esc(rep.subtitle || "")}</div></div>
        ${finTable(rep, rep.details, true, rep.flags || {})}
        ${Object.keys(rep.details || {}).length ? `<p class="small faint" style="margin:8px 2px 0">Tap any underlined number to see the transactions behind it.${Object.keys(rep.flags || {}).length ? ` Numbers shaded red are worth a look.` : ""}</p>` : ""}` : pdf ? `<div class="empty"><a class="btn pri" href="${pdf}" target="_blank">Open PDF</a></div>` : ""}`;
    $$("[data-i]", el).forEach(a => a.onclick = () => { cur = +a.dataset.i; draw(); });
    $$("a.n", el).forEach(a => a.onclick = () => showDetail(rep.details, a.dataset.k, a.dataset.row, a.dataset.col, (rep.flags || {})[a.dataset.k]));
    $("[data-print]", el) && ($("[data-print]", el).onclick = () => printPackage(pkg, opts.clientName));
    $("[data-back]", el) && ($("[data-back]", el).onclick = e => { e.preventDefault(); opts.back(); });
  };
  draw();
}

function printPackage(pkg, clientName) {
  if (DEMO) return toast("In the live hub this saves the whole package as a PDF.");
  // Each report is split into fixed-size pages so the table of contents can show real page numbers.
  const ROWS = 28;
  const firm = BRAND?.firm || "Wenonah Bookkeeping";
  const sections = pkg.reports.map(r => {
    const tpl = document.createElement("div");
    tpl.innerHTML = finTable(r, {}, false, r.flags || {});
    const head = tpl.querySelector("thead")?.outerHTML || "";
    const rows = [...tpl.querySelectorAll("tbody tr")].map(tr => tr.outerHTML);
    const chunks = [];
    for (let i = 0; i < Math.max(rows.length, 1); i += ROWS) chunks.push(rows.slice(i, i + ROWS));
    return { r, head, chunks };
  });
  let page = 3; // 1 = cover, 2 = contents
  sections.forEach(sec => { sec.start = page; page += sec.chunks.length; });
  const total = page - 1;
  const foot = n => `<div class="pr-foot"><span>${esc(clientName || "")} · ${esc(pkg.title)}</span><span>Page ${n} of ${total}</span></div>`;
  const cover = `<div class="pr-page pr-cover"><img src="${BRAND?.hasLogo ? logoURL() : IMG.logo}" alt="" style="height:120px;margin-bottom:40px"><div style="font-size:22px;font-weight:600">${esc(clientName || "")}</div>
      <div style="font-size:16px;margin-top:6px">${esc(pkg.title)}</div><div style="margin-top:30px;color:#666">Prepared by ${esc(firm)}</div></div>`;
  const toc = `<div class="pr-page pr-toc"><div class="rep-title"><div class="t">${esc(clientName || "")}</div><div class="t">Table of Contents</div><div class="s">${esc(pkg.title)}</div></div>
      <table class="toc">${sections.map((sec, i) => `<tr><td class="no">${i + 1}.</td><td class="nm"><a href="#pr-sec-${i}">${esc(sec.r.title)}</a>${sec.r.subtitle ? `<div class="sub">${esc(sec.r.subtitle)}</div>` : ""}</td><td class="dots"></td><td class="pg">${sec.start}</td></tr>`).join("")}</table>${foot(2)}</div>`;
  const body = sections.map((sec, i) => sec.chunks.map((ch, j) => `<div class="pr-page"${j === 0 ? ` id="pr-sec-${i}"` : ""}>
      <div class="rep-title"><div class="t">${esc(clientName || "")}</div><div class="t">${esc(sec.r.title)}${j ? " (continued)" : ""}</div><div class="s">${esc(sec.r.subtitle || "")}</div></div>
      <div class="rep-scroll"><table class="fin">${sec.head}<tbody>${ch.join("") || `<tr><td class="faint">No activity.</td></tr>`}</tbody></table></div>${foot(sec.start + j)}</div>`).join("")).join("");
  $("#print").innerHTML = cover + toc + body;
  const old = document.title;
  document.title = `${clientName || ""} ${pkg.title}`.trim();
  window.print();
  setTimeout(() => { document.title = old; }, 500);
}

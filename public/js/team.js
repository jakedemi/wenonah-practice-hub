// ================= TEAM SIDE =================
function teamShell(active, inner) {
  document.body.classList.remove("portal");
  app.innerHTML = `
  <header class="top"><span class="brand"><img src="${IMG.logo}" alt="Wenonah Bookkeeping" style="height:40px"></span>
    <nav>
      <a href="/team" data-go class="${active === "board" ? "on" : ""}">Board</a>
      <a href="/team/ask" data-go class="${active === "ask" ? "on" : ""}">Ask<span id="askCount"></span></a>
      <a href="/team/settings" data-go class="${active === "settings" ? "on" : ""}">Settings</a>
    </nav>
    <span class="who"><span class="nm">${esc(ME.name)}</span><a href="#" id="signout">Sign out</a></span>
  </header><main class="team">${inner}</main>`;
  $("#signout").onclick = async e => { e.preventDefault(); await api("/auth/logout", { method: "POST" }); ME = null; go("/"); };
}

// ---------- board (spreadsheet style) ----------
let OV = null, boardFilter = LS.getItem("hubFilter") || "all", MONTH = LS.getItem("hubMonth") || "";
const monthName = m => { const [y, mo] = m.split("-").map(Number); return new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }); };
const PALETTE = {
  gray: ["#F1F3F2", "#4A564F"], green: ["#E6F4EA", "#1E6B3A"], teal: ["#DCEBE1", "#14402A"], blue: ["#E8F0FE", "#1A4B8C"],
  purple: ["#F1EAFB", "#5B2A86"], pink: ["#FCE7F3", "#9D174D"], red: ["#FDE7E7", "#A50E0E"], orange: ["#FFEDD5", "#9A3412"],
  amber: ["#FEF3C7", "#8A4B06"], slate: ["#EEF0F2", "#80868B"],
};
const stepColor = st => PALETTE[OV.stepColors?.[st]] || PALETTE.gray;
async function loadOverview() {
  OV = await api("/team/overview" + (MONTH ? "?month=" + MONTH : ""));
  MONTH = OV.month;
  const open = OV.threads.filter(t => t.status === "open" && t.to === ME.key).length;
  const el = $("#askCount"); if (el) el.innerHTML = open ? ` (${open})` : "";
  return OV;
}
function monthPicker(id = "monthSel") {
  const byYear = {};
  OV.months.forEach(m => (byYear[m.slice(0, 4)] ||= []).push(m));
  return `<label class="month-pick"><span>Close month</span><select id="${id}">${Object.keys(byYear).sort().reverse().map(y => `<optgroup label="${y}">${byYear[y].map(m => `<option value="${m}" ${m === OV.month ? "selected" : ""}>${monthName(m)}${m === OV.defaultMonth ? " (current close)" : ""}</option>`).join("")}</optgroup>`).join("")}</select></label>`;
}
function wireMonth(after) {
  $("#monthSel").onchange = async e => { MONTH = e.target.value; LS.setItem("hubMonth", MONTH); await loadOverview(); after(); };
}
const COLS = [["name", "Client"], ["status", "Status"], ["who", "Who"], ["due", "Due"], ["review", "Review"], ["q", "Questions"], ["note", "Note"]];
const COLW_DEF = { name: 230, status: 170, who: 110, due: 130, review: 110, q: 300, note: 300 };
let COLW = JSON.parse(LS.getItem("hubColW") || "{}");
const colW = k => COLW[k] || COLW_DEF[k];
let RZ_AT = 0;
let SORT = JSON.parse(LS.getItem("hubSort") || '["name","asc"]');
async function boardPage() {
  teamShell("board", `<div class="empty">Loading…</div>`);
  await loadOverview();
  renderBoard();
}
// "1 question from Jia · 9 client answers · 1 question from the client · 1 question from Jake"
function questionSummary(c) {
  const open = OV.threads.filter(t => t.status === "open" && t.clientId === c.id);
  const by = {};
  open.forEach(t => { by[t.from] = (by[t.from] || 0) + 1; });
  const name = k => OV.team.find(t => t.key === k)?.name || (k === "claude" ? "Claude" : k);
  const parts = Object.entries(by).map(([k, n]) => `<a href="/team/client/${c.id}" data-go class="q-team" data-tab="notes">${plural(n, "question")} from ${esc(name(k))}</a>`);
  const link = txt => `<a href="/team/client/${c.id}" data-go class="q-client" data-tab="comm">${txt}</a>`;
  const client = [];
  if (c.counts.answered) client.push(link(`${c.counts.answered} client answer${c.counts.answered === 1 ? "" : "s"}`));
  if (c.counts.fromClient) client.push(link(`${plural(c.counts.fromClient, "question")} from the client`));
  parts.splice(1, 0, ...client);
  return parts.join(`<span class="q-sep">·</span>`);
}
function renderBoard() {
  if (boardFilter === "mine") boardFilter = "all";
  const { clients, steps, team } = OV;
  const active = clients.filter(c => c.active !== false);
  let rows = active;
  if (boardFilter === "mine") rows = rows.filter(c => c.assignee === ME.key);
  else if (team.some(t => t.key === boardFilter)) rows = rows.filter(c => c.assignee === boardFilter);
  else if (steps.includes(boardFilter)) rows = rows.filter(c => c.status === boardFilter);
  else if (boardFilter === "ready") rows = rows.filter(c => c.counts.answered + c.counts.fromClient > 0);
  const [sk, sd] = SORT; const dir = sd === "desc" ? -1 : 1;
  const sval = c => sk === "status" ? steps.indexOf(c.status) : sk === "due" ? (c.due || "9999") : sk === "who" ? (team.find(t => t.key === c.assignee)?.name || "") : sk === "review" ? (c.reviewUrl ? 0 : 1) : sk === "q" ? -(c.counts.answered + c.counts.fromClient + OV.threads.filter(t => t.status === "open" && t.clientId === c.id).length) : c.name.toLowerCase();
  rows = [...rows].sort((a, b) => { const x = sval(a), y = sval(b); return (x < y ? -1 : x > y ? 1 : a.name.localeCompare(b.name)) * dir; });
  const today = new Date().toISOString().slice(0, 10);
  const lastStep = steps[steps.length - 1];
  const chips = [["all", "All"], ...team.map(t => [t.key, t.name]), ["ready", "Client responded"]];

  $("main").innerHTML = `
    <div class="sheet-bar">
      ${monthPicker()}
      <span class="sep"></span>
      ${chips.map(([k, l]) => `<button class="sb ${boardFilter === k ? "on" : ""}" data-f="${esc(k)}">${esc(l)}</button>`).join("")}
      <span class="sep"></span>
      <select id="stepF" class="sb-sel" aria-label="Status filter"><option value="">Any status</option>${steps.map(s => `<option ${boardFilter === s ? "selected" : ""}>${esc(s)}</option>`).join("")}</select>
      <span class="grow"></span>
      <label class="sb-search">${ICON.search}<input id="srch" placeholder="Search clients"></label>
      <button class="sb-add" id="addC">+ Client</button>
    </div>
    <div style="height:10px"></div>
    <div class="sheet-wrap"><table class="sheet" id="bt" style="width:${COLS.reduce((a, c) => a + colW(c[0]), 0)}px">
      <colgroup>${COLS.map(([k]) => `<col data-c="${k}" style="width:${colW(k)}px">`).join("")}</colgroup>
      <thead>
        <tr class="hdr">${COLS.map(([k, l]) => `<th data-sort="${k}" class="${sk === k ? "sorted" : ""}" title="Sort by ${l.toLowerCase()}">${l}${sk === k ? `<span class="sarr">${sd === "desc" ? "▼" : "▲"}</span>` : ""}<span class="rz" data-rz="${k}" title="Drag to resize"></span></th>`).join("")}</tr>
      </thead>
      <tbody>
      ${rows.map((c, i) => { const [bg, fg] = stepColor(c.status); const late = c.due && c.due < today && c.status !== lastStep; const fill = (OV.stepRowFill || []).includes(c.status); return `<tr data-id="${c.id}" class="${fill ? "row-fill" : ""}" style="${fill ? `--fill:${bg}` : ""}">
        <td class="c-name"><a href="/team/client/${c.id}" data-go>${esc(c.name)}</a></td>
        <td><select data-k="status" class="pill-sel" style="background-color:${bg};color:${fg}">${steps.map(s => `<option ${s === c.status ? "selected" : ""}>${esc(s)}</option>`).join("")}${steps.includes(c.status) ? "" : `<option selected>${esc(c.status)}</option>`}</select></td>
        <td><select data-k="assignee">${team.map(t => `<option value="${t.key}" ${t.key === c.assignee ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select></td>
        <td class="num"><input type="date" data-k="due" value="${esc(c.due)}" class="${late ? "late" : ""} ${c.dueAuto ? "" : "due-set"}" title="${c.dueAuto ? (c.dueDays ? `${c.dueDays} business days after month end` : "No due rule — set one on the client") : "Changed for this month only"}"></td>
        <td class="rv">${c.reviewUrl ? `<a href="${esc(c.reviewUrl)}" target="_blank" rel="noopener" class="rv-link">${ICON.eye} Open</a><button class="rv-x" data-rvset="${c.id}" title="Change link">✎</button>` : `<button class="rv-add" data-rvset="${c.id}" title="Paste a close review link">+</button>`}</td>
        <td class="qs">${questionSummary(c)}</td>
        <td class="note"><input data-k="note" value="${esc(c.note)}" placeholder=""></td></tr>`; }).join("") || `<tr><td colspan="6"><div class="empty">${active.length ? "No clients match." : "No clients yet — add your first one."}</div></td></tr>`}
      </tbody></table></div>`;
  wireMonth(renderBoard);
  $$("[data-rvset]").forEach(b => b.onclick = async e => {
    e.stopPropagation();
    const c = OV.clients.find(x => x.id === b.dataset.rvset);
    const url = await askText(`Close review link for ${c.name} (${OV.month}). Leave blank to remove it.`, c.reviewUrl || "");
    if (url === null) return;
    if (url && !/^https:\/\//.test(url)) return toast("Paste a link that starts with https://");
    await api("/team/close", { method: "POST", body: { clientId: c.id, month: OV.month, reviewUrl: url || "" } });
    await loadOverview(); renderBoard(); toast(url ? "Review link saved" : "Review link removed");
  });
  $$("#bt th[data-sort]").forEach(th => th.onclick = e => {
    if (e.target.closest(".rz") || Date.now() - RZ_AT < 400) return;
    const k = th.dataset.sort; SORT = [k, SORT[0] === k && SORT[1] === "asc" ? "desc" : "asc"]; LS.setItem("hubSort", JSON.stringify(SORT)); renderBoard();
  });
  $$("#bt .rz").forEach(h => h.onmousedown = h.ontouchstart = e => {
    e.preventDefault(); e.stopPropagation();
    const k = h.dataset.rz, col = $(`#bt col[data-c="${k}"]`), tbl = $("#bt");
    const x0 = (e.touches ? e.touches[0] : e).clientX, w0 = colW(k), t0 = tbl.offsetWidth;
    document.body.classList.add("resizing");
    const mv = ev => { const w = Math.max(60, w0 + (ev.touches ? ev.touches[0] : ev).clientX - x0); col.style.width = w + "px"; tbl.style.width = (t0 + w - w0) + "px"; COLW[k] = w; };
    const up = () => { document.removeEventListener("mousemove", mv); document.removeEventListener("mouseup", up); document.removeEventListener("touchmove", mv); document.removeEventListener("touchend", up); document.body.classList.remove("resizing"); RZ_AT = Date.now(); LS.setItem("hubColW", JSON.stringify(COLW)); };
    document.addEventListener("mousemove", mv); document.addEventListener("mouseup", up); document.addEventListener("touchmove", mv); document.addEventListener("touchend", up);
  });
  $$("#bt .rz").forEach(h => h.ondblclick = e => { e.stopPropagation(); delete COLW[h.dataset.rz]; LS.setItem("hubColW", JSON.stringify(COLW)); renderBoard(); });
  $$(".sb[data-f]").forEach(ch => ch.onclick = () => { boardFilter = ch.dataset.f; LS.setItem("hubFilter", boardFilter); renderBoard(); });
  $("#stepF").onchange = e => { boardFilter = e.target.value || "all"; renderBoard(); };
  $("#addC").onclick = () => newClient();
  $$("#bt .qs a[data-tab]").forEach(a => a.addEventListener("click", () => { CTAB = a.dataset.tab; SS.setItem("ctab", CTAB); }));
  $("#srch").oninput = e => { const q = e.target.value.toLowerCase(); $$("#bt tbody tr[data-id]").forEach(tr => tr.style.display = tr.querySelector(".c-name").textContent.toLowerCase().includes(q) ? "" : "none"); };
  $$("#bt [data-k]").forEach(el => el.onchange = async () => {
    const tr = el.closest("tr"); const c = OV.clients.find(x => x.id === tr.dataset.id);
    c[el.dataset.k] = el.value;
    await api("/team/close", { method: "POST", body: { clientId: c.id, month: OV.month, [el.dataset.k]: el.value } });
    if (el.dataset.k === "due") { await loadOverview(); return renderBoard(), toast("Saved"); }
    if (el.dataset.k === "status") {
      const [bg, fg] = stepColor(el.value); el.style.backgroundColor = bg; el.style.color = fg;
      const fill = (OV.stepRowFill || []).includes(el.value); tr.classList.toggle("row-fill", fill); tr.style.setProperty("--fill", fill ? bg : "");
    }
    toast("Saved");
  });
}
function newClient() {
  modal(`<h2>New client</h2><div class="field"><label>Business name</label><input id="cn"></div>
    <div class="row" style="flex-wrap:nowrap"><div class="field" style="flex:1"><label>Contact first name</label><input id="cf"></div><div class="field" style="flex:1"><label>Last name</label><input id="cl"></div></div>
    <div class="field"><label>Contact email (they sign in with this)</label><input id="ce" type="email"></div>
    <div class="field"><label>Close due</label><select id="cdd">${[3, 5, 7, 10, 15, 20].map(n => `<option value="${n}" ${n === 10 ? "selected" : ""}>${n} business days after month end</option>`).join("")}</select></div>
    <p class="small muted">Add more contacts later under Portal settings.</p>
    <div class="row" style="justify-content:flex-end"><button class="btn" data-x>Cancel</button><button class="btn pri" data-s>Create</button></div>`,
    (m, close) => {
      $("[data-x]", m).onclick = close;
      $("[data-s]", m).onclick = async () => {
        const name = $("#cn", m).value.trim(); if (!name) return toast("Add a name");
        const contacts = $("#ce", m).value ? [{ first: $("#cf", m).value, last: $("#cl", m).value, email: $("#ce", m).value }] : [];
        const c = await api("/team/clients", { method: "POST", body: { name, contacts, dueDays: +$("#cdd", m).value } });
        close(); OV = null; go("/team/client/" + c.id);
      };
    });
}

// ---------- client page (mirrors Double's client panel) ----------
const DUE_OPTS = [3, 5, 7, 10, 15, 20, ""];
let CTAB = SS.getItem("ctab") || "comm", QTAB = "txn";
const QFILTER = JSON.parse(LS.getItem("qfilter") || '{"draft":true,"open":true,"answered":true,"resolved":false}');
let CD = null; // current client data
const SEL = new Set(), OPEN = new Set();

async function clientPage(cid, keepScroll) {
  if (!$("header.top")) teamShell("board", "");
  const y = window.scrollY;
  if (!keepScroll) $("main").innerHTML = `<div class="empty">Loading…</div>`;
  if (!OV) await loadOverview();
  const d = await api("/team/clients/" + cid + "?month=" + OV.month);
  if (CD?.client.id !== cid) { SEL.clear(); OPEN.clear(); }
  CD = d;
  const c = d.client, qs = d.questions;
  const ready = k => qs.filter(q => q.kind === k && q.status === "answered").length;
  const fromClientOpen = qs.filter(q => q.kind === "client" && q.status === "open").length;
  const threads = OV.threads.filter(t => t.clientId === cid);
  const tabs = [
    ["comm", ICON.q, `Client communication${ready("txn") + ready("other") + fromClientOpen ? ` <span class="pill acc">${ready("txn") + ready("other") + fromClientOpen}</span>` : ""}`],
    ["uploads", ICON.up, `Client uploads`],
    ["reports", ICON.chart, `Reports`],
    ["settings", ICON.gear, `Portal settings`],
    ["message", ICON.mail, `Message client`],
    ["history", ICON.mail, `Email history`],
    ["remind", ICON.mail, `Reminders`],
    ["notes", ICON.note, `Team notes${threads.filter(t => t.status === "open").length ? ` <span class="pill">${threads.filter(t => t.status === "open").length}</span>` : ""}`],
  ];
  $("main").innerHTML = `
    <div class="spread" style="margin-bottom:6px"><div><div class="small"><a href="/team" data-go>← Board</a></div><h1 style="margin-top:4px">${esc(c.name)}</h1></div>
      <div class="row">
        ${monthPicker()}
        <select id="st">${OV.steps.map(s => `<option ${s === d.close.status ? "selected" : ""}>${esc(s)}</option>`).join("")}</select>
        <select id="as">${OV.team.map(t => `<option value="${t.key}" ${t.key === d.close.assignee ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select>
        <input type="date" id="du" value="${esc(d.close.due)}" title="${d.close.dueAuto ? "From the due rule" : "Changed for this month only"}">
        <select id="dr" title="Due rule: remembered every month">${DUE_OPTS.map(n => `<option value="${n}" ${String(n) === String(c.dueDays === undefined ? 10 : (c.dueDays || "")) ? "selected" : ""}>${n ? `Due ${n} business days after month end` : "No due rule"}</option>`).join("")}</select>
        <button class="btn" id="pv">${ICON.eye} Preview portal</button>
      </div></div>
    <div class="dtabs">${tabs.map(([k, ic, l]) => `<a data-t="${k}" class="${CTAB === k ? "on" : ""}">${ic} ${l}</a>`).join("")}</div>
    <div id="tab" style="padding-top:12px"></div>`;
  const save = async (k, v) => { await api("/team/close", { method: "POST", body: { clientId: c.id, month: OV.month, [k]: v } }); const o = OV.clients.find(x => x.id === c.id); if (o) o[k] = v; toast("Saved"); };
  wireMonth(() => clientPage(cid, true));
  $("#st").onchange = e => save("status", e.target.value);
  $("#as").onchange = e => save("assignee", e.target.value);
  $("#du").onchange = async e => { await save("due", e.target.value); OV = null; clientPage(cid, true); };
  $("#dr").onchange = async e => { await api("/team/clients", { method: "POST", body: { id: c.id, dueDays: +e.target.value || null } }); OV = null; toast("Due rule saved — applies every month"); clientPage(cid, true); };
  $("#pv").onclick = () => previewPortal(c.id);
  $$(".dtabs a[data-t]").forEach(a => a.onclick = () => { CTAB = a.dataset.t; SS.setItem("ctab", CTAB); clientPage(cid, true); });
  const tab = $("#tab");
  ({ comm: tabComm, uploads: tabUploads, reports: tabReports, settings: tabSettings, message: tabMessage, history: tabHistory, remind: tabReminders, notes: tabNotes })[CTAB]?.(tab, d);
  if (keepScroll) window.scrollTo(0, y);
}

function previewPortal(cid) {
  if (DEMO) return go(`/portal?clientId=${cid}`);
  modal(`<div class="spread" style="margin-bottom:10px"><h2 style="margin:0">Preview</h2><button class="btn sm" data-x>Close</button></div>
    <iframe src="/portal?clientId=${cid}&preview=1" style="width:100%;height:72vh;border:1px solid var(--line);border-radius:6px;background:#f3f4f6"></iframe>`,
    (m, close) => $("[data-x]", m).onclick = close, "wide");
}

// ----- Client communication -----
const STATUS = {
  draft: ["Not sent", ""], open: ["Waiting on client", "warn"], answered: ["Client responded", "ok"], resolved: ["Resolved", ""],
};
function tabComm(tab, d) {
  const qs = d.questions, c = d.client;
  const of = k => qs.filter(q => q.kind === k);
  const rd = k => of(k).filter(q => q.status === "answered").length;
  const nOpen = k => of(k).filter(q => q.status !== "resolved").length;
  const fromOpen = of("client").filter(q => q.status === "open").length;
  tab.innerHTML = `
    <div class="stabs">
      <a data-q="txn" class="${QTAB === "txn" ? "on" : ""}">Transaction questions (${nOpen("txn")}) ${rd("txn") ? `<span class="pill acc">${rd("txn")} ready</span>` : ""}</a>
      <a data-q="other" class="${QTAB === "other" ? "on" : ""}">Non-transaction questions (${nOpen("other")}) ${rd("other") ? `<span class="pill acc">${rd("other")} ready</span>` : ""}</a>
      <a data-q="client" class="${QTAB === "client" ? "on" : ""}">Questions from client (${fromOpen})</a>
    </div><div id="qbody"></div>`;
  $$(".stabs a[data-q]", tab).forEach(a => a.onclick = () => { QTAB = a.dataset.q; SEL.clear(); tabComm(tab, d); });
  const body = $("#qbody", tab);
  if (QTAB === "client") return fromClientTable(body, d);
  const list = of(QTAB);
  const cnt = s => list.filter(q => q.status === s).length;
  let filterText = "";
  const draw = () => {
    const shown = list.filter(q => QFILTER[q.status]).filter(q => !filterText || JSON.stringify([q.payee, q.description, q.amount, q.question, q.answer, q.split, q.account]).toLowerCase().includes(filterText));
    [...SEL].forEach(id => { if (!shown.some(q => q.id === id)) SEL.delete(id); });
    const selQ = list.filter(q => SEL.has(q.id));
    body.innerHTML = `
      <div class="tool">
        <input id="qf" placeholder="Filter ${QTAB === "txn" ? "transactions" : "questions"}…" value="${esc(filterText)}" style="width:210px">
        <button class="btn" id="addq">+ Add question</button>${QTAB === "txn" ? `<button class="btn" id="paste">Paste many</button>` : ""}
        ${qs.some(q => q.status === "open") ? `<button class="btn" id="mailq" title="Email the client that questions are waiting in their portal">${ICON.mail} Email client about questions</button>` : ""}
        <span class="grow"></span>
        <div class="statusbox">${Object.entries(STATUS).map(([k, [l]]) => `<label><input type="checkbox" data-sf="${k}" ${QFILTER[k] ? "checked" : ""}> ${l} (${cnt(k)})</label>`).join("")}</div>
      </div>
      ${selQ.length ? `<div class="bulk"><b>${selQ.length} selected</b>
        ${selQ.some(q => q.status === "draft") ? `<button class="btn sm pri" data-b="send">Queue for client</button><label class="row small"><input type="checkbox" id="bn"> also email them now</label>` : ""}
        ${selQ.some(q => q.status === "answered" || q.status === "open") ? `<button class="btn sm" data-b="resolve">Mark resolved</button>` : ""}
        ${selQ.some(q => q.status === "open") ? `<button class="btn sm" data-b="unsend">Pull back (not sent)</button>` : ""}
        ${selQ.some(q => q.status === "resolved") ? `<button class="btn sm" data-b="reopen">Reopen</button>` : ""}
        <button class="btn sm danger" data-b="delete">Delete</button><button class="btn sm ghost" data-b="clear">Clear</button></div>` : ""}
      <div class="tbl-wrap"><table class="dt">${QTAB === "txn" ? txnHead() : otherHead()}<tbody>
        ${shown.map(q => (QTAB === "txn" ? txnRow(q) : otherRow(q)) + (OPEN.has(q.id) ? `<tr><td colspan="13" class="detail">${qDetail(q)}</td></tr>` : "")).join("")
          || `<tr><td colspan="13"><div class="empty">${list.length ? "Nothing matches these filters." : QTAB === "txn" ? "No transaction questions. Claude adds them after a close, or use + Add question." : "No non-transaction questions yet."}</div></td></tr>`}
      </tbody></table></div>`;
    wire(shown);
  };
  const txnHead = () => `<thead><tr><th class="x"></th><th class="x"><input type="checkbox" id="all"></th><th>Date</th><th>Vendor/Payee</th><th>Description</th><th>Type</th><th>Account</th><th>Split</th><th class="num">Amount</th><th>Comments</th><th>Question</th><th>Files</th><th></th></tr></thead>`;
  const otherHead = () => `<thead><tr><th class="x"></th><th class="x"><input type="checkbox" id="all"></th><th>Created</th><th>Question</th><th>Comments</th><th>Response</th><th>Files</th><th></th></tr></thead>`;
  const act = q => `<td class="qact">${q.status === "draft" ? `<button class="btn sm pri" data-send1="${q.id}" title="Put it in the client's portal. No email.">Queue</button>` : q.status === "answered" ? `<button class="btn sm" data-res1="${q.id}">Resolve</button>` : ""}</td>`;
  const pill = q => `<span class="pill ${STATUS[q.status][1]}">${q.status === "answered" || q.status === "resolved" ? ICON.check : ""}${STATUS[q.status][0]}</span>`;
  const comm = q => `<button class="ibtn" data-open="${q.id}" title="Comments">${ICON.chat}${q.comments?.length ? q.comments.length : ""}</button>`;
  const filesB = q => `<button class="ibtn" data-open="${q.id}">${ICON.file}${q.answerFiles?.length ? q.answerFiles.length : ""}</button>`;
  const qcell = q => `<div>${pill(q)}</div><div style="margin-top:3px">${q.answer ? esc(q.answer) : `<span class="faint">${esc(q.question)}</span>`}</div>`;
  const lead = q => `<td class="x"><button class="chev ${OPEN.has(q.id) ? "open" : ""}" data-open="${q.id}">${ICON.chev}</button></td><td class="x"><input type="checkbox" data-sel="${q.id}" ${SEL.has(q.id) ? "checked" : ""}></td>`;
  const txnRow = q => `<tr class="q ${SEL.has(q.id) ? "sel" : ""}">${lead(q)}<td style="white-space:nowrap">${fdate(q.date)}</td><td>${esc(q.payee)}</td><td class="wrap">${esc(q.description)}</td><td>${esc(q.type)}</td><td>${esc(q.account)}</td><td>${esc(q.split)}</td><td class="num">${money(q.amount)}</td><td>${comm(q)}</td><td class="wrap">${qcell(q)}</td><td>${filesB(q)}</td>${act(q)}</tr>`;
  const otherRow = q => `<tr class="q ${SEL.has(q.id) ? "sel" : ""}">${lead(q)}<td style="white-space:nowrap">${fdate(q.createdAt)}</td><td class="wrap" style="max-width:420px">${esc(q.question)}</td><td>${comm(q)}</td><td class="wrap"><div>${pill(q)}</div>${q.answer ? `<div style="margin-top:3px">${esc(q.answer)}</div>` : ""}</td><td>${filesB(q)}</td>${act(q)}</tr>`;
  const wire = shown => {
    $("#qf", body).oninput = e => { filterText = e.target.value.toLowerCase(); const pos = e.target.selectionStart; draw(); const f = $("#qf", body); f.focus(); f.setSelectionRange(pos, pos); };
    $$("[data-sf]", body).forEach(cb => cb.onchange = () => { QFILTER[cb.dataset.sf] = cb.checked; LS.setItem("qfilter", JSON.stringify(QFILTER)); draw(); });
    $$("[data-sel]", body).forEach(cb => cb.onchange = () => { cb.checked ? SEL.add(cb.dataset.sel) : SEL.delete(cb.dataset.sel); draw(); });
    $("#all", body).checked = shown.length && shown.every(q => SEL.has(q.id));
    $("#all", body).onchange = e => { shown.forEach(q => e.target.checked ? SEL.add(q.id) : SEL.delete(q.id)); draw(); };
    $$("[data-open]", body).forEach(b => b.onclick = () => { const id = b.dataset.open; OPEN.has(id) ? OPEN.delete(id) : OPEN.add(id); draw(); });
    $$("[data-b]", body).forEach(b => b.onclick = async () => {
      const action = b.dataset.b;
      if (action === "clear") { SEL.clear(); return draw(); }
      if (action === "delete" && !(await ask(`Delete ${plural(SEL.size, "question")}?`))) return;
      const r = await api("/team/questions/bulk", { method: "POST", body: { clientId: c.id, ids: [...SEL], action, notify: $("#bn", body)?.checked } });
      toast(`${r.changed} updated` + (r.mailed ? ` · emailed ${plural(r.mailed.filter(x => x.sent).length, "contact")}` + (r.mailed.some(x => !x.sent) ? " (email not connected — logged only)" : "") : ""));
      SEL.clear(); clientPage(c.id, true);
    });
    $$("[data-send1],[data-res1]", body).forEach(b => b.onclick = async () => {
      const send = !!b.dataset.send1, id = b.dataset.send1 || b.dataset.res1;
      b.disabled = true;
      await api("/team/questions/bulk", { method: "POST", body: { clientId: c.id, ids: [id], action: send ? "send" : "resolve", notify: false } });
      toast(send ? "Queued in the client's portal (no email sent)" : "Resolved");
      clientPage(c.id, true);
    });
    $("#mailq", body) && ($("#mailq", body).onclick = async () => {
      if (!c.contacts.length) return toast("Add a contact under Portal settings first");
      const n = qs.filter(q => q.status === "open").length;
      if (!(await ask(`Email ${c.contacts.map(x => x.email).join(", ")} that ${plural(n, "question")} ${n === 1 ? "is" : "are"} waiting in their portal?`))) return;
      const r = await api("/team/email", { method: "POST", body: { clientId: c.id, key: "new_questions" } }).catch(() => null);
      if (r) toast("Email sent");
    });
    $("#addq", body).onclick = () => addQuestionModal(c, QTAB);
    $("#paste", body) && ($("#paste", body).onclick = () => pasteModal(c));
    $$("[data-qd]", body).forEach(el => wireDetail(el, c));
  };
  draw();
}

function qDetail(q) {
  const thread = (q.thread || []).map(t => `<div class="msg ${t.fromClient ? "client" : ""}"><div class="meta">${esc(t.by)} · ${t.fromClient ? "client" : "sent to client"} · ${ago(t.at)}</div><div style="white-space:pre-wrap">${esc(t.text)}</div></div>`).join("");
  const comments = (q.comments || []).map(t => `<div class="msg internal"><div class="meta">${esc(t.by)} · team only · ${ago(t.at)}</div><div style="white-space:pre-wrap">${esc(t.text)}</div></div>`).join("");
  const files = (q.answerFiles || []).map(f => `<a class="btn sm" target="_blank" href="/api/files/${q.clientId}/${f}">${ICON.file} attachment</a>`).join(" ");
  return `<div data-qd="${q.id}" style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px">
    <div>
      <div class="small muted" style="margin-bottom:4px">Question the client sees</div>
      <div class="row" style="flex-wrap:nowrap"><input data-f="question" value="${esc(q.question)}" style="flex:1"><button class="btn sm" data-a="saveq">Save</button></div>
      <div class="small muted" style="margin:12px 0 4px">Conversation with client</div>
      <div class="thread">${thread || `<span class="small faint">${q.status === "draft" ? "Not sent yet — select it and click Send to client." : "No reply yet."}</span>`}</div>
      ${files ? `<div class="mt" style="margin-top:8px">${files}</div>` : ""}
      ${q.status !== "draft" ? `<div class="row" style="margin-top:8px;flex-wrap:nowrap"><input data-f="follow" placeholder="Follow-up to the client…" style="flex:1"><button class="btn sm" data-a="follow">Send follow-up</button></div>` : ""}
    </div>
    <div>
      <div class="small muted" style="margin-bottom:4px">Comments (team only — the client never sees these)</div>
      <div class="thread">${comments || `<span class="small faint">No comments.</span>`}</div>
      <div class="row" style="margin-top:8px;flex-wrap:nowrap"><input data-f="comment" placeholder="Add a comment for the team…" style="flex:1"><button class="btn sm" data-a="comment">Add</button></div>
      <div class="row" style="margin-top:14px">${q.status === "answered" ? `<button class="btn sm pri" data-a="resolve">Mark resolved</button>` : ""}<button class="btn sm danger" data-a="del">Delete</button></div>
    </div></div>`;
}
function wireDetail(el, c) {
  const qid = el.dataset.qd, url = `/team/questions/${c.id}/${qid}`;
  const val = f => $(`[data-f=${f}]`, el)?.value.trim();
  $$("[data-a]", el).forEach(b => b.onclick = async () => {
    const a = b.dataset.a;
    if (a === "saveq") await api(url, { method: "PATCH", body: { question: val("question") } });
    if (a === "comment") { if (!val("comment")) return; await api(url, { method: "PATCH", body: { comment: val("comment") } }); }
    if (a === "follow") { if (!val("follow")) return; await api(url, { method: "PATCH", body: { followUp: val("follow") } }); }
    if (a === "resolve") await api(url, { method: "PATCH", body: { status: "resolved" } });
    if (a === "del") { if (!(await ask("Delete this question?"))) return; await api(url, { method: "DELETE" }); }
    toast("Saved"); clientPage(c.id, true);
  });
  $$("input[data-f]", el).forEach(i => i.onkeydown = e => { if (e.key === "Enter") $(`[data-a=${i.dataset.f === "question" ? "saveq" : i.dataset.f}]`, el)?.click(); });
}

function addQuestionModal(c, kind) {
  const txn = kind === "txn";
  modal(`<h2>Add ${txn ? "transaction" : "non-transaction"} question</h2>
    ${txn ? `<div class="row" style="flex-wrap:nowrap"><div class="field" style="flex:1"><label>Date</label><input type="date" id="qd"></div><div class="field" style="flex:1"><label>Amount</label><input id="qa" inputmode="decimal"></div></div>
      <div class="row" style="flex-wrap:nowrap"><div class="field" style="flex:1"><label>Vendor/Payee</label><input id="qp"></div><div class="field" style="flex:1"><label>Type</label><select id="qt"><option>Expense</option><option>Deposit</option><option>Transfer</option><option>Check</option><option>Credit card credit</option></select></div></div>
      <div class="field"><label>Description (bank text)</label><input id="qde"></div>
      <div class="row" style="flex-wrap:nowrap"><div class="field" style="flex:1"><label>Account</label><input id="qac" placeholder="1100 - Checking (4040)"></div><div class="field" style="flex:1"><label>Split</label><input id="qs" placeholder="9999 - Uncategorized Expense"></div></div>
      <div class="field"><label>Question</label><input id="qq" value="What is this for?"></div>`
    : `<div class="field"><label>Question</label><textarea id="qq" rows="4" placeholder="e.g. Did you buy or sell any equipment this year?"></textarea></div>`}
    <div class="row" style="justify-content:flex-end;margin-top:6px"><button class="btn ghost" data-x>Cancel</button><button class="btn" data-s="draft">Save as not sent</button><button class="btn pri" data-s="send">Queue for client</button></div>`,
    (m, close) => {
      $("[data-x]", m).onclick = close;
      $$("[data-s]", m).forEach(btn => btn.onclick = async () => {
        const send = btn.dataset.s === "send";
        const v = s => $(s, m)?.value.trim() || "";
        const item = txn ? { kind: "txn", date: v("#qd"), amount: v("#qa").replace(/[$,]/g, ""), payee: v("#qp"), type: v("#qt"), description: v("#qde"), account: v("#qac"), split: v("#qs"), question: v("#qq") } : { kind: "other", question: v("#qq") };
        if (txn ? !item.description && !item.amount : !item.question) return toast("Fill in the question");
        await api("/team/questions", { method: "POST", body: { clientId: c.id, items: [item], send, notify: false } });
        toast(send ? "Queued in the client's portal (no email sent)" : "Saved as not sent"); close(); clientPage(c.id, true);
      });
    });
}
function pasteModal(c) {
  modal(`<h2>Paste transactions</h2>
    <p class="small muted" style="margin-top:-6px">One per line, straight from Excel or a QuickBooks export (tabs or commas):<br><b>Date, Vendor/Payee, Description, Amount, Account, Split</b></p>
    <textarea id="pt" rows="10" style="width:100%;font-size:12px" placeholder="10/05/2026	LeighFlorist.com	LEIGHFLORIST.COM AUDUBON NJ	265.66	2000 - Wells Fargo CC (9243)	9999 - Uncategorized Expense"></textarea>
    <div class="row mt" style="justify-content:flex-end"><button class="btn" data-x>Cancel</button><button class="btn pri" data-s>Add as Not sent</button></div>`,
    (m, close) => {
      $("[data-x]", m).onclick = close;
      $("[data-s]", m).onclick = async () => {
        const items = parsePaste($("#pt", m).value);
        if (!items.length) return toast("Nothing to add");
        const r = await api("/team/questions", { method: "POST", body: { clientId: c.id, items } });
        toast(`Added ${r.added}`); close(); clientPage(c.id, true);
      };
    });
}
function parsePaste(text) {
  return text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
    const p = (l.includes("\t") ? l.split("\t") : l.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)).map(x => x.replace(/^"|"$/g, "").trim());
    if (/^date$/i.test(p[0])) return null;
    let [d, payee, desc, amount, account, split] = p;
    if (p.length === 3) [d, desc, amount, payee] = [p[0], p[1], p[2], ""]; // date, description, amount
    let iso = d; const m = String(d).match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (m) iso = `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
    const n = toNum(amount);
    return { kind: "txn", date: iso, payee: payee || "", description: desc || "", amount: n === null ? "" : String(Math.abs(n)), type: n !== null && n > 0 && /deposit/i.test(l) ? "Deposit" : "Expense", account: account || "", split: split || "" };
  }).filter(Boolean);
}

function fromClientTable(body, d) {
  const list = d.questions.filter(q => q.kind === "client").sort((a, b) => (a.status === "resolved") - (b.status === "resolved") || b.createdAt.localeCompare(a.createdAt));
  body.innerHTML = `<p class="small muted" style="margin-top:0">Questions the client asked you from the portal (“Questions for Us”).</p>
    <div class="tbl-wrap"><table class="dt"><thead><tr><th>Asked</th><th>From</th><th>Question / conversation</th><th>Status</th><th></th></tr></thead><tbody>
    ${list.map(q => `<tr><td style="white-space:nowrap;vertical-align:top">${fdate(q.createdAt)}</td><td style="vertical-align:top">${esc(q.createdBy)}</td>
      <td><div class="thread">${q.thread.map(t => `<div class="msg ${t.fromClient ? "client" : ""}"><div class="meta">${esc(t.by)} · ${ago(t.at)}</div><div style="white-space:pre-wrap">${esc(t.text)}</div></div>`).join("")}</div>
        ${q.status !== "resolved" ? `<div class="row" style="margin-top:8px;flex-wrap:nowrap" data-fc="${q.id}"><input placeholder="Reply to the client…" style="flex:1"><button class="btn sm pri" data-r>Reply</button></div>` : ""}</td>
      <td style="vertical-align:top">${q.status === "open" ? `<span class="pill warn">Waiting on us</span>` : q.status === "answered" ? `<span class="pill ok">Replied</span>` : `<span class="pill">Resolved</span>`}</td>
      <td style="vertical-align:top">${q.status !== "resolved" ? `<button class="btn sm" data-res="${q.id}">Resolve</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="5"><div class="empty">No questions from the client.</div></td></tr>`}
    </tbody></table></div>`;
  $$("[data-fc]", body).forEach(el => $("[data-r]", el).onclick = async () => {
    const t = $("input", el).value.trim(); if (!t) return;
    await api(`/team/questions/${d.client.id}/${el.dataset.fc}`, { method: "PATCH", body: { followUp: t } }); toast("Reply posted to the portal"); clientPage(d.client.id, true);
  });
  $$("[data-res]", body).forEach(b => b.onclick = async () => { await api(`/team/questions/${d.client.id}/${b.dataset.res}`, { method: "PATCH", body: { status: "resolved" } }); clientPage(d.client.id, true); });
}

// ----- Client uploads -----
function tabUploads(tab, d) { filesView(tab, d.client, d.files, () => clientPage(d.client.id, true), false); }
function filesView(tab, c, files, refresh, isClient) {
  const folders = [...new Set([...(c.folders || []), ...files.map(f => f.folder)])];
  let cur = SS.getItem("fold-" + c.id) || "All";
  const draw = () => {
    const list = cur === "All" ? files : files.filter(f => f.folder === cur);
    tab.innerHTML = `
      <div class="spread mb"><div class="chips">${["All", ...folders].map(f => `<span class="chip ${f === cur ? "on" : ""}" data-fo="${esc(f)}">${esc(f)} <span class="${f === cur ? "" : "faint"}">${f === "All" ? files.length : files.filter(x => x.folder === f).length}</span></span>`).join("")}<span class="chip" id="nf">+ Folder</span></div>
      <label class="btn pri">Upload<input type="file" multiple hidden id="up"></label></div>
      <div class="${isClient ? "box" : "card"}" style="margin-top:0"><div class="list">${list.map(f => `<div class="item spread" style="flex-wrap:nowrap"><div style="min-width:0"><a target="_blank" href="/api/files/${c.id}/${f.id}" style="overflow-wrap:anywhere">${esc(f.name)}</a><div class="small faint">${esc(f.folder)} · ${fsize(f.size)} · ${esc(f.uploadedBy)}${f.byClient && !isClient ? ` <span class="pill ok">from client</span>` : ""} · ${fdate(f.at)}</div></div>${isClient ? "" : `<button class="btn ghost sm" data-del="${f.id}">✕</button>`}</div>`).join("") || `<div class="empty">No files ${cur === "All" ? "yet" : "in this folder"}.</div>`}</div></div>`;
    $$("[data-fo]", tab).forEach(ch => ch.onclick = () => { cur = ch.dataset.fo; SS.setItem("fold-" + c.id, cur); draw(); });
    $("#up", tab).onchange = async e => { await uploadFiles(e.target.files, c.id, cur === "All" ? "Other" : cur); refresh(); };
    $("#nf", tab).onclick = async () => { const n = await askText("New folder name"); if (!n) return; const r = await api("/portal/folder", { method: "POST", body: { clientId: c.id, name: n } }); c.folders = r.folders; cur = n.trim(); if (!folders.includes(cur)) folders.push(cur); draw(); };
    $$("[data-del]", tab).forEach(b => b.onclick = async () => { if (!(await ask("Delete this file?"))) return; await api(`/files/${c.id}/${b.dataset.del}`, { method: "DELETE" }); refresh(); });
  };
  draw();
}

// ----- Reports -----
function tabReports(tab, d) {
  const c = d.client, P = d.reportPrefs;
  tab.innerHTML = `
    <div class="card pad mb" style="max-width:760px">
      <h2>What ${esc(c.name)} gets each month</h2>
      <p class="small muted" style="margin-top:-6px">Claude follows these when it posts this client's financials. Every number stays clickable to the transactions behind it.</p>
      <div class="rep-opts">${d.reportOptions.map(o => `<label class="row small"><input type="checkbox" data-rk="${o.key}" ${P.include.includes(o.key) ? "checked" : ""}> ${esc(o.label)}${o.key === "pl_by_month" ? ` — last <input type="number" id="rmonths" min="2" max="12" value="${P.months}" style="width:52px;padding:2px 6px"> months` : ""}</label>`).join("")}</div>
      <label class="row small mt"><input type="checkbox" id="rflags" ${P.flags ? "checked" : ""}> Red flags for the client: shade unusual spending in red, and note any missing statements <span class="faint">(never bookkeeping issues)</span></label>
      <label class="row small" style="margin-top:6px"><input type="checkbox" id="ryear" ${P.yearEnd ? "checked" : ""}> Year-end package in January: P&amp;L vs. last year, P&amp;L for every month, year-end balance sheet</label>
      <div class="field mt"><label>Anything else for Claude (optional)</label><input id="rnote" value="${esc(P.note)}" placeholder="e.g. split revenue by location; skip the A/R aging in summer"></div>
      <button class="btn pri" id="rsave">Save report choices</button>
    </div>
    <div class="tool"><div class="grow small muted">Claude pulls these from QuickBooks and posts them here as drafts. Publish to show them in the client's portal under Financials.</div>
      <label class="btn">Upload PDF report<input type="file" accept="application/pdf" hidden id="pdfup"></label></div>
    <div class="tbl-wrap"><table class="dt"><thead><tr><th>Title</th><th>Period</th><th>Reports</th><th>Status</th><th>Updated</th><th></th></tr></thead><tbody>
    ${d.reports.map(r => `<tr><td><a href="#" data-view="${r.id}">${esc(r.title)}</a></td><td>${esc(r.period || "")}</td><td class="small">${esc(r.names.join(" · ") || (r.pdfFileId ? "PDF" : "—"))}</td>
      <td>${r.status === "published" ? `<span class="pill ok">Published ${fdate(r.publishedAt)}</span>` : `<span class="pill warn">Draft</span>`}</td><td class="small">${ago(r.updatedAt)} · ${esc(r.createdBy)}</td>
      <td style="white-space:nowrap"><button class="btn sm" data-view="${r.id}">Preview</button> ${r.status === "published" ? `<button class="btn sm" data-st="${r.id}" data-v="draft">Unpublish</button>` : `<button class="btn sm pri" data-st="${r.id}" data-v="published">Publish</button>`} <button class="btn sm ghost danger" data-del="${r.id}">✕</button></td></tr>`).join("")
      || `<tr><td colspan="6"><div class="empty">No reports yet. Ask Claude: “Publish ${esc(c.name)}'s November financials to the hub.”</div></td></tr>`}
    </tbody></table></div>`;
  $("#rsave", tab).onclick = async () => {
    const reportPrefs = { include: $$("[data-rk]", tab).filter(x => x.checked).map(x => x.dataset.rk), months: Math.max(2, Math.min(12, +$("#rmonths", tab).value || 5)), flags: $("#rflags", tab).checked, yearEnd: $("#ryear", tab).checked, note: $("#rnote", tab).value.trim() };
    await api("/team/clients", { method: "POST", body: { id: c.id, reportPrefs } }); toast("Report choices saved");
  };
  $$("[data-view]", tab).forEach(b => b.onclick = async e => {
    e.preventDefault();
    const pkg = await api(`/team/reports/${c.id}/${b.dataset.view}`);
    modal(`<div class="spread mb"><span class="small muted">Preview — exactly what the client will see</span><button class="btn sm" data-x>Close</button></div><div id="rp"></div>`, (m, close) => { $("[data-x]", m).onclick = close; renderPackage($("#rp", m), pkg, { clientName: c.name }); }, "wide");
  });
  $$("[data-st]", tab).forEach(b => b.onclick = async () => { await api("/team/reports", { method: "POST", body: { clientId: c.id, id: b.dataset.st, status: b.dataset.v } }); toast(b.dataset.v === "published" ? "Published to the portal" : "Unpublished"); clientPage(c.id, true); });
  $$("[data-del]", tab).forEach(b => b.onclick = async () => { if (!(await ask("Delete this report package?"))) return; await api(`/team/reports/${c.id}/${b.dataset.del}`, { method: "DELETE" }); clientPage(c.id, true); });
  $("#pdfup", tab).onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    const title = await askText("Title shown to the client", f.name.replace(/\.pdf$/i, "")); if (!title) return;
    const qs = new URLSearchParams({ clientId: c.id, folder: "Financials", name: f.name });
    const meta = await fetch("/api/files?" + qs, { method: "POST", body: f, headers: { "content-type": "application/pdf" } }).then(r => r.json());
    if (!meta.id) return toast(meta.error || "Upload failed");
    await api("/team/reports", { method: "POST", body: { clientId: c.id, title, period: new Date().toISOString().slice(0, 7), kind: "pdf", pdfFileId: meta.id, reports: [] } });
    toast("Added as a draft"); clientPage(c.id, true);
  };
}

// ----- Portal settings -----
function tabSettings(tab, d) {
  const c = d.client;
  const contacts = c.contacts.map(x => ({ ...x }));
  tab.innerHTML = `
    <div class="stabs"><a class="on">Contacts</a></div>
    <div class="small" style="margin-bottom:10px">Link: <a href="${esc(d.portalUrl)}" target="_blank">${esc(d.portalUrl)}</a> <button class="ibtn" id="cp" title="Copy">${ICON.copy}</button></div>
    <div class="row mb"><div class="field" style="margin:0"><label>Client name</label><input id="nm" value="${esc(c.name)}" style="width:260px"></div>
      <label class="row small" style="margin-top:18px"><input type="checkbox" id="act" ${c.active !== false ? "checked" : ""}> Active (unchecked hides the client and blocks portal sign-in)</label></div>
    <div class="tbl-wrap"><table class="dt"><thead><tr><th>First name</th><th>Last name</th><th>Email</th><th>Last seen</th><th>Preview</th><th>Actions</th></tr></thead><tbody id="ctb"></tbody></table></div>
    <div class="row mt"><button class="btn" id="addct">Add contact</button><button class="btn pri" id="savec">Save changes</button></div>
    <div class="danger-zone"><div><b>Delete this client</b><div class="small muted">Permanently removes ${esc(c.name)} and all of its questions, files, reports and history. This can't be undone. To just hide them, uncheck Active instead.</div></div>
      <button class="btn btn-del" id="delc">Delete client</button></div>`;
  const draw = () => $("#ctb", tab).innerHTML = contacts.map((x, i) => `<tr>
      <td><input data-i="${i}" data-f="first" value="${esc(x.first)}" style="width:100%"></td><td><input data-i="${i}" data-f="last" value="${esc(x.last)}" style="width:100%"></td>
      <td><input data-i="${i}" data-f="email" type="email" value="${esc(x.email)}" style="width:100%;min-width:200px"></td>
      <td class="small" style="white-space:nowrap">${d.seen[x.email] ? fdt(d.seen[x.email]) : `<span class="faint">never</span>`}</td>
      <td style="text-align:center"><button class="ibtn" data-pv title="Preview portal">${ICON.eye}</button></td>
      <td><button class="btn sm ghost danger" data-rm="${i}">Remove</button></td></tr>`).join("") || `<tr><td colspan="6"><div class="empty">No contacts — add one so the client can sign in.</div></td></tr>`;
  draw();
  tab.addEventListener("input", e => { if (e.target.dataset.i) contacts[e.target.dataset.i][e.target.dataset.f] = e.target.value; });
  tab.addEventListener("click", e => {
    if (e.target.closest("[data-rm]")) { contacts.splice(+e.target.closest("[data-rm]").dataset.rm, 1); draw(); }
    if (e.target.closest("[data-pv]")) previewPortal(c.id);
  });
  $("#cp", tab).onclick = () => { navigator.clipboard?.writeText(d.portalUrl); toast("Link copied"); };
  $("#addct", tab).onclick = () => { contacts.push({ first: "", last: "", email: "" }); draw(); };
  $("#savec", tab).onclick = async () => {
    await api("/team/clients", { method: "POST", body: { id: c.id, name: $("#nm", tab).value.trim() || c.name, active: $("#act", tab).checked, contacts: contacts.filter(x => x.email) } });
    toast("Saved"); OV = null; clientPage(c.id, true);
  };
  $("#delc", tab).onclick = async () => {
    const typed = await askText(`This permanently deletes ${c.name} and all of its questions, files, reports and history. Type DELETE to confirm.`);
    if (!typed) return;
    if (String(typed).trim().toUpperCase() !== "DELETE") return toast("Not deleted — you need to type DELETE");
    await api(`/team/clients/${c.id}`, { method: "DELETE" });
    OV = null; toast(`${c.name} deleted`); go("/team");
  };
}

// ----- Message client -----
async function tabMessage(tab, d) {
  const c = d.client;
  const s = await api("/team/settings");
  tab.innerHTML = `<div class="card pad" style="max-width:720px">
    ${s.mailOn ? "" : `<div class="fu mb">Email isn't connected yet, so this is logged but not sent. See README → Email.</div>`}
    <div class="field"><label>Template</label><select id="tk">${Object.entries(s.templates).filter(([k]) => k !== "magic_link").map(([k, t]) => `<option value="${k}">${esc(t.name)}</option>`).join("")}</select></div>
    <div class="field"><label>To</label><div id="tos">${c.contacts.map(x => `<label class="row small" style="margin-bottom:3px"><input type="checkbox" value="${esc(x.email)}" checked> ${esc(cname(x))} &lt;${esc(x.email)}&gt;</label>`).join("") || `<span class="small faint">Add a contact under Portal settings first.</span>`}</div></div>
    <div class="field"><label>Subject</label><input id="es"></div>
    <div class="field"><label>Message <span class="faint">— {{portal_link}} becomes each contact's own one-click sign-in link</span></label><textarea id="eb" rows="12"></textarea></div>
    <button class="btn pri" id="send" ${c.contacts.length ? "" : "disabled"}>Send from jake@wenonahbk.com</button></div>`;
  const load = async () => { const p = await api(`/team/email/preview?clientId=${c.id}&key=${$("#tk", tab).value}`); $("#es", tab).value = p.subject; $("#eb", tab).value = p.body; };
  $("#tk", tab).onchange = load; await load();
  $("#send", tab).onclick = async () => {
    const to = $$("#tos input:checked", tab).map(i => i.value); if (!to.length) return toast("Pick a recipient");
    const r = await api("/team/email", { method: "POST", body: { clientId: c.id, key: $("#tk", tab).value, subject: $("#es", tab).value, body: $("#eb", tab).value, to } });
    toast(r.results.every(x => x.sent) ? "Sent" : "Logged — email not connected yet"); CTAB = "history"; SS.setItem("ctab", CTAB); clientPage(c.id, true);
  };
}
function tabHistory(tab, d) {
  tab.innerHTML = `<div class="tbl-wrap"><table class="dt"><thead><tr><th>Sent</th><th>Template</th><th>Subject</th><th>To</th><th>Status</th></tr></thead><tbody>
    ${d.mail.map(m => `<tr><td style="white-space:nowrap">${fdt(m.at)}</td><td>${esc(m.template)}</td><td>${esc(m.subject || "")}</td><td class="small">${esc(m.to.join(", "))}</td><td>${m.sent ? `<span class="pill ok">Sent</span>` : `<span class="pill warn">Not sent</span>`}</td></tr>`).join("") || `<tr><td colspan="5"><div class="empty">No emails yet.</div></td></tr>`}
    </tbody></table></div>`;
}

// ----- Team notes (Ask threads for this client) -----
function tabNotes(tab, d) {
  const threads = OV.threads.filter(t => t.clientId === d.client.id);
  tab.innerHTML = `<div class="split"><div class="card pad" style="align-self:start"><h2>Ask about ${esc(d.client.name)}</h2>${newThreadForm(d.client.id)}</div>
    <div>${threads.map(threadCard).join("") || `<div class="card empty">No team notes for this client yet.</div>`}</div></div>`;
  const after = async () => { await loadOverview(); clientPage(d.client.id, true); };
  wireThreadForm(tab, d.client.id, after); wireThreads(tab, after);
}

// ---------- Ask (internal questions) ----------
function newThreadForm(clientId) {
  return `<div class="field"><label>To</label><select id="nt-to">${OV.team.filter(t => t.key !== ME.key).concat(OV.team.filter(t => t.key === ME.key)).map(t => `<option value="${t.key}">${esc(t.name)}${t.key === ME.key ? " (note to self)" : ""}</option>`).join("")}</select></div>
    ${clientId ? "" : `<div class="field"><label>Client (optional)</label><select id="nt-c"><option value="">—</option>${OV.clients.filter(c => c.active !== false).map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}</select></div>`}
    <div class="field"><label>Subject</label><input id="nt-s" placeholder="e.g. Loan payment split for October"></div>
    <div class="field"><label>Question</label><textarea id="nt-x" rows="4"></textarea></div>
    <button class="btn pri" id="nt-go" style="width:100%;justify-content:center">Send</button>`;
}
function wireThreadForm(root, clientId, after) {
  $("#nt-go", root).onclick = async () => {
    const text = $("#nt-x", root).value.trim(); if (!text) return toast("Type a question");
    await api("/team/threads", { method: "POST", body: { to: $("#nt-to", root).value, clientId: clientId || $("#nt-c", root)?.value || "", subject: $("#nt-s", root).value.trim() || text.slice(0, 60), text } });
    toast("Sent"); await loadOverview(); after();
  };
}
function threadCard(t) {
  const c = OV.clients.find(x => x.id === t.clientId);
  const to = OV.team.find(x => x.key === t.to)?.name || t.to;
  return `<div class="card mb" data-th="${t.id}" id="th-${t.id}"><div class="pad">
    <div class="spread"><div><b style="font-weight:600">${esc(t.subject)}</b> ${t.status === "done" ? `<span class="pill ok">done</span>` : t.to === ME.key ? `<span class="pill bad">for you</span>` : `<span class="pill">open</span>`}</div><span class="small faint">${ago(t.updatedAt)}</span></div>
    <div class="small muted">${c ? `<a href="/team/client/${c.id}" data-go>${esc(c.name)}</a> · ` : ""}to ${esc(to)}</div>
    <div style="margin-top:6px">${t.messages.map(m => `<div class="thread-msg"><span class="small muted">${esc(m.by)} · ${ago(m.at)}</span><div style="white-space:pre-wrap">${esc(m.text)}</div></div>`).join("")}</div>
    <div class="row" style="margin-top:8px;flex-wrap:nowrap"><input class="rep" placeholder="Reply…" style="flex:1"><button class="btn sm" data-r>Reply</button>${t.status === "open" ? `<button class="btn sm" data-d>Done</button>` : `<button class="btn sm ghost" data-o>Reopen</button>`}</div>
  </div></div>`;
}
function wireThreads(root, after) {
  $$("[data-th]", root).forEach(el => {
    const tid = el.dataset.th;
    const send = async body => { await api("/team/threads/" + tid, { method: "POST", body }); await loadOverview(); after(); };
    $("[data-r]", el).onclick = () => { const v = $(".rep", el).value.trim(); if (v) send({ text: v }); };
    $(".rep", el).onkeydown = e => { if (e.key === "Enter" && e.target.value.trim()) send({ text: e.target.value.trim() }); };
    $("[data-d]", el) && ($("[data-d]", el).onclick = () => send({ status: "done" }));
    $("[data-o]", el) && ($("[data-o]", el).onclick = () => send({ status: "open" }));
  });
}
let askFilter = "mine";
async function threadsPage() {
  teamShell("ask", `<div class="empty">Loading…</div>`);
  await loadOverview();
  const draw = () => {
    let list = OV.threads;
    if (askFilter === "open") list = list.filter(t => t.status === "open");
    if (askFilter === "mine") list = list.filter(t => t.status === "open" && t.to === ME.key);
    if (askFilter === "done") list = list.filter(t => t.status === "done");
    $("main").innerHTML = `<div class="spread mb"><div><h1>Ask</h1><div class="muted small">Questions between Jake and the team. Clients never see these.</div></div></div>
      <div class="split"><div class="card pad" style="align-self:start"><h2>New question</h2>${newThreadForm()}</div>
      <div><div class="chips mb">${[["mine", "For me"], ["open", "All open"], ["done", "Done"]].map(([k, l]) => `<span class="chip ${askFilter === k ? "on" : ""}" data-af="${k}">${l}</span>`).join("")}</div>
      ${list.map(threadCard).join("") || `<div class="card empty">Nothing here.</div>`}</div></div>`;
    $$("[data-af]").forEach(ch => ch.onclick = () => { askFilter = ch.dataset.af; draw(); });
    wireThreadForm($("main"), null, draw); wireThreads($("main"), draw);
    const t = new URLSearchParams(curURL().search).get("t"); if (t) $("#th-" + t)?.scrollIntoView({ block: "center" });
  };
  draw();
}

// ---------- settings ----------
async function settingsPage() {
  teamShell("settings", `<div class="empty">Loading…</div>`);
  const s = await api("/team/settings");
  $("main").innerHTML = `<h1 class="mb">Settings</h1>
  <div class="split">
    <div>
      <div class="card pad mb"><h2>Logo</h2><p class="small muted" style="margin-top:-6px">Shown at the top of the client portal, the sign-in page and PDF cover pages. Your Wenonah Bookkeeping logo is built in; upload only to replace it.</p>
        <div style="background:var(--portal-bar);padding:10px;border-radius:6px;margin-bottom:8px" class="row"><span class="row" style="color:#1f2a37">${logoHTML()}</span></div>
        <label class="btn">Upload logo (PNG/SVG)<input type="file" accept="image/*" hidden id="lg"></label></div>
      <div class="card pad mb"><h2>Close steps</h2><p class="small muted" style="margin-top:-6px">The statuses on the board, in order. Pick a color for each.</p>
        <div id="stepRows"></div>
        <div class="row mt"><button class="btn" id="addStep">+ Add step</button><span class="grow" style="flex:1"></span><button class="btn pri" id="ss">Save steps</button></div></div>
      <div class="card pad mb"><h2>Email</h2><p class="small">${s.mailOn ? `<span class="pill ok">Connected</span> Sending as jake@wenonahbk.com.` : `<span class="pill warn">Not connected</span> Emails are logged but not sent until SMTP is set in Netlify (README → Email).`}</p>
</div>
      <div class="card pad mb"><h2>Weekly reminders</h2><p class="small muted" style="margin-top:-6px">Goes to clients with questions waiting on them. Turn it on or off per client, edit the email and see history on each client's Reminders tab.</p>
        <label class="row small mb"><input type="checkbox" id="rOn"> Send reminders automatically</label>
        <div class="row" style="gap:8px;flex-wrap:wrap">Every <select id="rDay"></select> at <select id="rHour"></select> <span class="faint small">Eastern</span></div>
        <div class="small muted mt" id="rNext"></div></div>
    </div>
    <div class="card pad"><h2>Email templates</h2>
      <p class="small muted" style="margin-top:-6px">Placeholders: <code>{{first_name}}</code> <code>{{client_name}}</code> <code>{{open_count}}</code> <code>{{questions_list}}</code> <code>{{portal_link}}</code> (sign-in template uses <code>{{link}}</code>)</p>
      <select id="tsel" class="mb">${Object.entries(s.templates).map(([k, t]) => `<option value="${k}">${esc(t.name)}</option>`).join("")}<option value="__new">+ New template</option></select>
      <div class="field"><label>Name</label><input id="tn"></div>
      <div class="field"><label>Subject</label><input id="tsu"></div>
      <div class="field"><label>Body</label><textarea id="tb" rows="12"></textarea></div>
      <div class="row"><button class="btn pri" id="ts">Save template</button><button class="btn ghost" id="tr">Reset to default</button></div>
    </div>
  </div>`;
  const T = s.templates;
  const show = () => { const k = $("#tsel").value; if (k === "__new") { const nk = "custom_" + Date.now().toString(36); T[nk] = { name: "New template", subject: "", body: "" }; $("#tsel").insertAdjacentHTML("afterbegin", `<option value="${nk}">New template</option>`); $("#tsel").value = nk; } const t = T[$("#tsel").value]; $("#tn").value = t.name; $("#tsu").value = t.subject; $("#tb").value = t.body; };
  $("#tsel").onchange = show; show();
  $("#ts").onclick = async () => { T[$("#tsel").value] = { name: $("#tn").value, subject: $("#tsu").value, body: $("#tb").value }; await api("/team/settings", { method: "POST", body: { templates: T } }); toast("Template saved"); };
  $("#tr").onclick = () => { const d = s.defaults[$("#tsel").value]; if (!d) return toast("Custom template — no default"); $("#tn").value = d.name; $("#tsu").value = d.subject; $("#tb").value = d.body; };
  const ST = s.steps.map(n => ({ name: n, color: s.stepColors[n] || "gray", fill: (s.stepRowFill || []).includes(n) }));
  const drawSteps = () => {
    $("#stepRows").innerHTML = ST.map((st, i) => `<div class="step-row" data-i="${i}">
      <span class="step-prev" style="background:${PALETTE[st.color][0]};color:${PALETTE[st.color][1]}">${esc(st.name || "New step")}</span>
      <input data-n value="${esc(st.name)}" placeholder="Step name">
      <span class="swatches">${Object.keys(PALETTE).map(k => `<button class="sw ${k === st.color ? "on" : ""}" data-c="${k}" title="${k}" aria-label="${k}" style="background:${PALETTE[k][0]};border-color:${PALETTE[k][1]}"></button>`).join("")}</span>
      <label class="row small" title="Shade the whole row on the board in this color"><input type="checkbox" data-fill ${st.fill ? "checked" : ""}> Fill row</label>
      <button class="btn ghost sm" data-up title="Move up" ${i ? "" : "disabled"}>↑</button><button class="btn ghost sm danger" data-del title="Remove">✕</button></div>`).join("");
    $$("#stepRows .step-row").forEach(r => {
      const st = ST[+r.dataset.i];
      $("[data-n]", r).oninput = e => { st.name = e.target.value; $(".step-prev", r).textContent = st.name || "New step"; };
      $$(".sw", r).forEach(b => b.onclick = () => { st.color = b.dataset.c; drawSteps(); });
      $("[data-fill]", r).onchange = e => { st.fill = e.target.checked; };
      $("[data-up]", r).onclick = () => { const i = +r.dataset.i; [ST[i - 1], ST[i]] = [ST[i], ST[i - 1]]; drawSteps(); };
      $("[data-del]", r).onclick = () => { ST.splice(+r.dataset.i, 1); drawSteps(); };
    });
  };
  drawSteps();
  $("#addStep").onclick = () => { ST.push({ name: "", color: "gray" }); drawSteps(); $$("#stepRows [data-n]").pop().focus(); };
  $("#ss").onclick = async () => {
    const list = ST.filter(x => x.name.trim());
    await api("/team/settings", { method: "POST", body: { steps: list.map(x => x.name.trim()), stepColors: Object.fromEntries(list.map(x => [x.name.trim(), x.color])), stepRowFill: list.filter(x => x.fill).map(x => x.name.trim()) } });
    toast("Steps saved"); OV = null;
  };
  wireReminderSchedule();
  $("#lg").onchange = async e => { const f = e.target.files[0]; if (!f) return; await api("/team/logo", { method: "POST", body: f, headers: { "content-type": f.type } }); BRAND = null; await brand(); toast("Logo saved"); settingsPage(); };
}

// ---------- reminders ----------
const hourLabel = h => `${((h + 11) % 12) + 1}:00 ${h < 12 ? "am" : "pm"}`;
async function wireReminderSchedule() {
  const d = await api("/team/reminders");
  $("#rOn").checked = d.cfg.on;
  $("#rDay").innerHTML = d.days.map((n, i) => `<option value="${i}" ${i === d.cfg.day ? "selected" : ""}>${n}</option>`).join("");
  $("#rHour").innerHTML = Array.from({ length: 16 }, (_, i) => i + 6).map(h => `<option value="${h}" ${h === d.cfg.hour ? "selected" : ""}>${hourLabel(h)}</option>`).join("");
  const setNext = (next, on) => $("#rNext").innerHTML = on && next ? `Next send: <b>${fdt(next)}</b>` : `Automatic reminders are off.`;
  setNext(d.next, d.cfg.on);
  const save = async () => { const r = await api("/team/reminders/settings", { method: "POST", body: { on: $("#rOn").checked, day: +$("#rDay").value, hour: +$("#rHour").value } }); setNext(r.next, r.cfg.on); toast("Reminder schedule saved"); };
  $("#rOn").onchange = save; $("#rDay").onchange = save; $("#rHour").onchange = save;
}

async function tabReminders(tab, d) {
  const c = d.client;
  tab.innerHTML = `<div class="empty">Loading…</div>`;
  const r = await api("/team/reminders");
  const me = r.clients.find(x => x.id === c.id) || { open: 0, contacts: [], remindersOn: c.remindersOn };
  const hist = r.log.filter(x => x.sent.some(y => y.clientId === c.id || y.client === c.name)).map(x => ({ ...x, me: x.sent.find(y => y.clientId === c.id || y.client === c.name) }));
  const status = !r.cfg.on ? "Automatic reminders are off for everyone (Settings)." : !me.remindersOn ? "Off for this client." : !me.contacts.length ? "No email on file, so nothing will send." : !me.open ? `Nothing waiting on ${esc(c.name)}, so they'll be skipped until there is.` : `Next one goes out <b>${fdt(r.next)}</b> with ${plural(me.open, "question")}.`;
  tab.innerHTML = `<div class="rem-grid">
    <div>
      <div class="card pad mb">
        <div class="spread"><b>Weekly reminder for ${esc(c.name)}</b><label class="switch" title="On/off for this client"><input type="checkbox" id="rcOn" ${me.remindersOn ? "checked" : ""}><span></span></label></div>
        <div class="rem-next mt">${ICON.mail} <span>${status}</span></div>
        <div class="small muted">Goes out ${r.cfg.on ? `every ${r.days[r.cfg.day]} at ${hourLabel(r.cfg.hour)}` : "only when you send it"}, and only while questions are waiting on the client. Change the day and time in Settings.</div>
        <button class="btn mt" id="rcNow" ${me.open && me.contacts.length ? "" : "disabled"}>Send reminder now</button>
      </div>
      <div class="card pad"><h2>History</h2>
        ${hist.length ? hist.slice(0, 15).map(x => `<div class="rem-log"><div class="spread"><b>${fdt(x.at)}</b><span class="faint small">${x.how === "schedule" ? "Automatic" : "Sent by " + esc(x.by || "team")}</span></div>
          <div class="small">${plural(x.me.open, "question")} waiting${x.me.to ? ` · to ${esc(x.me.to.join(", "))}` : ""}${x.me.sent === false ? ` <span class="pill warn">not sent</span>` : ""}</div></div>`).join("")
          : `<div class="faint small">No reminders sent to this client yet.</div>`}
      </div>
    </div>
    <div class="card pad"><h2>The email</h2><p class="small muted" style="margin-top:-6px">Same wording for every client; the preview fills in ${esc(c.name)}'s details.</p>
      <div class="field"><label>Subject</label><input id="rSub"></div>
      <div class="field"><label>Body</label><textarea id="rBody" rows="11"></textarea></div>
      <div class="row mb"><button class="btn pri" id="rSave">Save email</button><button class="btn ghost" id="rReset">Reset to default</button></div>
      <div class="mail-prev"><div class="mp-head"><div><span class="faint">From</span> Jake Demi &lt;jake@wenonahbk.com&gt;</div><div><span class="faint">To</span> <span id="pvTo"></span></div><div class="mp-sub" id="pvSub"></div></div><div class="mp-body" id="pvBody"></div></div>
    </div></div>`;
  $("#rSub", tab).value = r.template.subject; $("#rBody", tab).value = r.template.body;
  let tmr;
  const preview = async () => {
    const p = await api("/team/reminders/preview", { method: "POST", body: { clientId: c.id, subject: $("#rSub", tab).value, body: $("#rBody", tab).value } });
    $("#pvTo", tab).textContent = p.to.join(", ") || "(no email on file)";
    $("#pvSub", tab).textContent = p.subject;
    $("#pvBody", tab).innerHTML = esc(p.body).replace(/\[\[LINK\]\]/g, `<span class="mp-link">Open your portal →</span>`);
  };
  $("#rSub", tab).oninput = $("#rBody", tab).oninput = () => { clearTimeout(tmr); tmr = setTimeout(preview, 250); };
  preview();
  $("#rSave", tab).onclick = async () => { await api("/team/reminders/settings", { method: "POST", body: { template: { subject: $("#rSub", tab).value, body: $("#rBody", tab).value } } }); toast("Email saved"); };
  $("#rReset", tab).onclick = () => { $("#rSub", tab).value = r.defaultTemplate.subject; $("#rBody", tab).value = r.defaultTemplate.body; preview(); toast("Default restored — Save email to keep it"); };
  $("#rcOn", tab).onchange = async e => { await api("/team/clients", { method: "POST", body: { id: c.id, remindersOn: e.target.checked } }); toast(e.target.checked ? "Reminders on" : "Reminders off"); tabReminders(tab, d); };
  $("#rcNow", tab).onclick = async () => {
    if (!(await ask(`Email the reminder to ${c.name} now (${me.contacts.join(", ")})?`))) return;
    const x = await api("/team/reminders/client", { method: "POST", body: { clientId: c.id } });
    toast(x.sent.length ? "Reminder sent" : "Nothing to send"); tabReminders(tab, d);
  };
}

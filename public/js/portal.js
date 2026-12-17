// ================= CLIENT PORTAL (mirrors Double's client portal) =================
let PTAB = "dashboard", PD = null, PREPORT = null;
async function portalPage() {
  document.body.classList.add("portal");
  const qp = new URLSearchParams(curURL().search);
  const want = qp.get("clientId") || SS.getItem("pc") || "";
  PD = await api("/portal" + (want ? "?clientId=" + encodeURIComponent(want) : ""));
  if (PD.clientId) SS.setItem("pc", PD.clientId);
  const tab = qp.get("tab"); if (tab) PTAB = tab;
  drawPortal();
}
function pCounts() {
  const q = PD.questions;
  return {
    txn: q.filter(x => x.kind === "txn" && x.status === "open").length,
    other: q.filter(x => x.kind === "other" && x.status === "open").length,
    replies: q.filter(x => x.kind === "client" && x.status === "answered").length,
  };
}
function drawPortal() {
  const d = PD, n = pCounts();
  const preview = ME.role === "team";
  const total = n.txn + n.other;
  app.innerHTML = `
  <div class="pbar"><span class="logo">${logoHTML()}</span>
    <div class="pmenu"><button id="pm">${ICON.menu} <span>${esc(d.clientName || "")}</span> ${total ? `<span class="bubble">${total}</span>` : ""}</button></div></div>
  <div class="pwrap">${!d.clientId ? `<div class="pcard empty">Your portal isn't set up yet. Contact jake@wenonahbk.com.</div>` : `
    <div class="pcard">
      <div class="ptabs">
        ${[["dashboard", "Dashboard"], ["financials", "Financials"], ["txn", "Transaction Questions", n.txn], ["other", "Non-transaction Questions", n.other], ["ask", "Questions for Us", n.replies], ["files", "Files"]]
          .map(([k, l, c]) => `<a data-p="${k}" class="${PTAB === k ? "on" : ""}">${l}${c ? ` <span class="count">${c}</span>` : ""}</a>`).join("")}
      </div>
      <div class="pbody" id="pb"></div>
    </div>`}
  </div>`;
  $("#pm").onclick = e => {
    e.stopPropagation();
    const old = $(".pmenu .drop"); if (old) return old.remove();
    $(".pmenu").insertAdjacentHTML("beforeend", `<div class="drop">
      ${d.clients.length > 1 ? d.clients.map(c => `<a href="#" data-cl="${c.id}">${c.id === d.clientId ? "✓ " : ""}${esc(c.name)}</a>`).join("") + "<hr>" : ""}
      ${preview ? `<a href="#" class="faint">Team preview</a>` : `<a href="#" id="so">Sign out</a>`}</div>`);
    $$("[data-cl]").forEach(a => a.onclick = ev => { ev.preventDefault(); SS.setItem("pc", a.dataset.cl); setPath("/portal"); PTAB = "dashboard"; portalPage(); });
    $("#so") && ($("#so").onclick = async ev => { ev.preventDefault(); await api("/auth/logout", { method: "POST" }); ME = null; SS.clear(); go("/"); });
    document.addEventListener("click", () => $(".pmenu .drop")?.remove(), { once: true });
  };
  if (!d.clientId) return;
  $$("[data-p]").forEach(a => a.onclick = () => { PTAB = a.dataset.p; PREPORT = null; drawPortal(); });
  const pb = $("#pb");
  ({ dashboard: pDashboard, financials: pFinancials, txn: pQuestions, other: pQuestions, ask: pAsk, files: pFiles })[PTAB](pb);
}

function dropZone(pb, folder) {
  const z = $(".drop-zone", pb), inp = $("#dz", pb);
  const up = async fl => { if (fl.length && await uploadFiles(fl, PD.clientId, folder)) portalPage(); };
  $("u", z).onclick = e => { e.stopPropagation(); inp.click(); };
  z.onclick = () => inp.click();
  inp.onchange = () => up(inp.files);
  z.ondragover = e => { e.preventDefault(); z.classList.add("over"); };
  z.ondragleave = () => z.classList.remove("over");
  z.ondrop = e => { e.preventDefault(); z.classList.remove("over"); up(e.dataTransfer.files); };
}
const DZ = `<div class="drop-zone"><div class="ico">${ICON.up}</div><div>Share files by drag &amp; dropping them here, or <u>select a file to upload</u></div><input type="file" multiple hidden id="dz"></div>`;

function pDashboard(pb) {
  const n = pCounts();
  const items = [["txn", "Transaction Questions", n.txn], ["other", "Non-Transaction Questions", n.other], ["ask", "Replies from us", n.replies]].filter(x => x[2]);
  pb.innerHTML = `${DZ}
    ${items.length ? `<div class="action"><div class="ttl">${ICON.chat} Action required</div>
      ${items.map(([k, l, c]) => `<div class="it" data-go-tab="${k}"><span class="circ"></span><span class="grow">${l}</span><span class="count">${c}</span>${ICON.chev}</div>`).join("")}</div>`
      : `<div class="action done"><div class="ttl" style="margin:0">${ICON.check} You're all caught up — nothing needs your attention.</div></div>`}
    <div class="box"><div class="ttl">${ICON.chart} Financial Reports</div>
      ${PD.reports.slice(0, 6).map(r => `<a class="li" data-rep="${r.id}"><span>${esc(r.title)}</span>${ICON.chev}</a>`).join("") || `<div class="li faint" style="cursor:default">No reports yet.</div>`}</div>
    <div class="askbar" data-go-tab="ask">${ICON.chat} Need something from us? <span>Ask us a question</span></div>`;
  dropZone(pb, "Uploads");
  $$("[data-go-tab]", pb).forEach(el => el.onclick = () => { PTAB = el.dataset.goTab; drawPortal(); });
  $$("[data-rep]", pb).forEach(el => el.onclick = () => { PTAB = "financials"; PREPORT = el.dataset.rep; drawPortal(); });
}

async function pFinancials(pb) {
  if (PREPORT) {
    pb.innerHTML = `<div class="empty">Loading…</div>`;
    const pkg = await api(`/portal/report/${PD.clientId}/${PREPORT}`);
    return renderPackage(pb, pkg, { clientName: PD.clientName, back: () => { PREPORT = null; drawPortal(); } });
  }
  pb.innerHTML = `<div class="box" style="margin-top:0"><div class="ttl">${ICON.chart} Financial Reports</div>
    ${PD.reports.map(r => `<a class="li" data-rep="${r.id}"><span>${esc(r.title)}<div class="small faint">${esc(r.names.join(" · ") || "PDF")}</div></span>${ICON.chev}</a>`).join("") || `<div class="li faint" style="cursor:default">No reports yet.</div>`}</div>`;
  $$("[data-rep]", pb).forEach(el => el.onclick = () => { PREPORT = el.dataset.rep; drawPortal(); });
}

// ----- Transaction / Non-transaction questions: Double-style list + conversation -----
const PQ = { filter: { open: true, answered: false, resolved: false }, text: "", sel: null, checked: new Set(), asc: false, mobileThread: false };
const longDate = d => { if (!d) return ""; const x = new Date(d.length === 10 ? d + "T12:00" : d); return isNaN(x) ? esc(d) : x.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }); };
const acctName = a => String(a || "").replace(/^\s*\d+\s*-\s*/, "");
const signed = q => { const n = toNum(q.amount); if (n === null) return null; return /deposit|credit|refund/i.test(q.type || "") ? Math.abs(n) : -Math.abs(n); };
const PSTAT = { open: ["Needs your input", "warn"], answered: ["Answered", "ok"], resolved: ["Resolved", ""] };
function pQuestions(pb) {
  const kind = PTAB, txn = kind === "txn";
  const all = PD.questions.filter(q => q.kind === kind);
  const cnt = st => all.filter(q => q.status === st).length;
  const shown = all.filter(q => PQ.filter[q.status])
    .filter(q => !PQ.text || [q.payee, q.description, q.amount, q.question, q.answer, q.account].join(" ").toLowerCase().includes(PQ.text))
    .sort((a, b) => { const k = x => (txn ? x.date : x.sentAt || x.createdAt) || ""; return PQ.asc ? k(a).localeCompare(k(b)) : k(b).localeCompare(k(a)); });
  if (!shown.some(q => q.id === PQ.sel)) PQ.sel = shown[0]?.id || null;
  [...PQ.checked].forEach(id => { if (!shown.some(q => q.id === id && q.status !== "resolved")) PQ.checked.delete(id); });
  const sel = all.find(q => q.id === PQ.sel);
  const mobile = matchMedia("(max-width:760px)").matches;
  const lastFrom = q => { const t = q.thread.slice(-1)[0]; return t ? (t.fromClient ? "You" : t.by || BRAND.firm) + ": " + t.text : BRAND.firm; };
  const card = q => txn ? `<div class="tcard"><div class="thumb">${q.answerFiles?.length ? `${ICON.file}<span>${q.answerFiles.length} file${q.answerFiles.length > 1 ? "s" : ""}</span>` : `${ICON.file}<span>No file</span>`}</div>
      <div class="tinfo"><div class="spread" style="gap:0 8px"><span class="tdate">${longDate(q.date)}</span><span class="tamt ${signed(q) < 0 ? "neg" : "pos"}">${signed(q) === null ? "" : (signed(q) < 0 ? "-" : "+") + money(Math.abs(signed(q)))}</span></div>
      <div class="tdesc">${esc([q.payee, q.description].filter(Boolean).join(" - "))}</div>${q.account ? `<div class="tdesc">From: ${esc(acctName(q.account))}</div>` : ""}</div></div>`
    : `<div class="tcard"><div class="tinfo"><div class="tdate">${fdate(q.sentAt || q.createdAt)}</div></div></div>`;
  const row = q => `<div class="qrow ${q.id === PQ.sel ? "on" : ""}" data-q="${q.id}">
      <input type="checkbox" data-ck="${q.id}" ${PQ.checked.has(q.id) ? "checked" : ""} ${q.status === "resolved" ? "disabled" : ""}>
      ${txn ? card(q) : ""}
      <div class="qmid"><span class="pill ${PSTAT[q.status][1]}">${PSTAT[q.status][0]}</span><div class="qq">${esc(q.question)}</div><div class="qlast">${esc(lastFrom(q))}</div></div>
      <div class="qend">${q.answerFiles?.length ? `<span class="ibtn">${ICON.file}${q.answerFiles.length}</span>` : `<span class="ibtn">${ICON.file}</span>`}<span class="faint">${ICON.chev}</span></div></div>`;
  const thread = q => {
    const msgs = [{ by: BRAND.firm, text: q.question, at: q.sentAt || q.createdAt, fromClient: false }, ...q.thread];
    return `${txn ? `<div class="tcard big">${card(q).replace(/^<div class="tcard">|<\/div>$/g, "")}</div>` : `<div class="tcard big"><div class="tinfo"><b>${esc(q.question)}</b></div></div>`}
      <div class="msgs">${msgs.map(m => `<div class="pmsg ${m.fromClient ? "me" : ""}"><div><b>${esc(m.fromClient ? (m.by || "You") : m.by || BRAND.firm)}</b> <span class="faint">• ${fdate(m.at)}</span></div>
        <div style="white-space:pre-wrap">${m.fileId ? `<a href="/api/files/${PD.clientId}/${m.fileId}" target="_blank">${ICON.file} ${esc(m.text)}</a>` : esc(m.text)}</div></div>`).join("")}</div>
      ${q.status === "resolved" ? `<div class="small faint" style="padding:12px 14px">This question is resolved. Need to change something? Use Questions for Us.</div>` : `
      <div class="composer"><textarea id="ans" rows="2" placeholder="Answer here..."></textarea>
        <div class="row" style="justify-content:flex-end;margin-top:8px"><label class="btn">${ICON.up} Upload<input type="file" hidden id="upq" accept="image/*,application/pdf"></label><button class="btn pri" id="send" disabled>${ICON.chev} Answer</button></div></div>`}`;
  };
  pb.innerHTML = `
    <div class="tool" style="margin-bottom:12px">
      <input id="qf" placeholder="Filter questions..." value="${esc(PQ.text)}" style="width:220px"><button class="btn" id="rf">Refresh</button>
      <span class="grow"></span>
      <div class="statusbox">${Object.entries(PSTAT).map(([k, [l]]) => `<label><input type="checkbox" data-sf="${k}" ${PQ.filter[k] ? "checked" : ""}> ${l} (${cnt(k)})</label>`).join("")}</div>
    </div>
    ${PQ.checked.size > 1 ? `<div class="bulk"><b>${PQ.checked.size} selected</b><input id="bulkt" placeholder="One answer for all selected (e.g. personal)" style="flex:1;min-width:180px"><button class="btn sm pri" id="bulkgo">Answer all</button><button class="btn sm ghost" id="bulkx">Clear</button></div>` : ""}
    ${!all.length ? `<div class="empty">No ${txn ? "transaction" : "non-transaction"} questions right now.</div>` : `
    <div class="qwrap ${mobile && PQ.mobileThread ? "show-thread" : ""}">
      <div class="qlist">
        <div class="qhead"><input type="checkbox" id="ckall"><b>${txn ? "Transaction questions" : "Questions"}</b><span class="grow"></span><button class="chev" id="sort" title="Sort by date" style="transform:rotate(${PQ.asc ? -90 : 90}deg)">${ICON.chev}</button></div>
        ${shown.map(row).join("") || `<div class="empty">Nothing here. ${PQ.filter.open ? "" : "Tick “Needs your input” to see open questions."}</div>`}
      </div>
      <div class="qthread"><div class="qhead">${mobile ? `<a href="#" id="back">← Back</a>` : `<b>Messages</b>`}</div>${sel ? thread(sel) : `<div class="empty">Select a question.</div>`}</div>
    </div>`}`;
  const redraw = () => pQuestions(pb);
  $("#qf", pb).oninput = e => { PQ.text = e.target.value.toLowerCase(); const pos = e.target.selectionStart; redraw(); const f = $("#qf", pb); f.focus(); f.setSelectionRange(pos, pos); };
  $("#rf", pb).onclick = () => portalPage();
  $$("[data-sf]", pb).forEach(cb => cb.onchange = () => { PQ.filter[cb.dataset.sf] = cb.checked; redraw(); });
  $$(".qrow", pb).forEach(r => r.onclick = e => { if (e.target.closest("input")) return; PQ.sel = r.dataset.q; PQ.mobileThread = true; redraw(); if (mobile) window.scrollTo(0, 0); });
  $$("[data-ck]", pb).forEach(cb => cb.onchange = () => { cb.checked ? PQ.checked.add(cb.dataset.ck) : PQ.checked.delete(cb.dataset.ck); redraw(); });
  const open = shown.filter(q => q.status !== "resolved");
  if ($("#ckall", pb)) { $("#ckall", pb).checked = open.length && open.every(q => PQ.checked.has(q.id)); $("#ckall", pb).onchange = e => { open.forEach(q => e.target.checked ? PQ.checked.add(q.id) : PQ.checked.delete(q.id)); redraw(); }; }
  $("#sort", pb) && ($("#sort", pb).onclick = () => { PQ.asc = !PQ.asc; redraw(); });
  $("#back", pb) && ($("#back", pb).onclick = e => { e.preventDefault(); PQ.mobileThread = false; redraw(); });
  $("#bulkx", pb) && ($("#bulkx", pb).onclick = () => { PQ.checked.clear(); redraw(); });
  $("#bulkgo", pb) && ($("#bulkgo", pb).onclick = async () => {
    const t = $("#bulkt", pb).value.trim(); if (!t) return toast("Type an answer");
    for (const qid of PQ.checked) await api("/portal/answer", { method: "POST", body: { clientId: PD.clientId, qid, answer: t } });
    toast(`Answered ${plural(PQ.checked.size, "question")} — thank you!`); PQ.checked.clear(); portalPage();
  });
  if (sel && $("#ans", pb)) {
    const ta = $("#ans", pb), btn = $("#send", pb);
    ta.oninput = () => btn.disabled = !ta.value.trim();
    const send = async () => {
      if (!ta.value.trim()) return;
      btn.disabled = true;
      try {
        await api("/portal/answer", { method: "POST", body: { clientId: PD.clientId, qid: sel.id, answer: ta.value.trim() } });
        // move to the next question that still needs input
        const next = shown.find(q => q.status === "open" && q.id !== sel.id);
        toast("Answer sent"); if (next) PQ.sel = next.id; else PQ.mobileThread = false;
        portalPage();
      } catch { btn.disabled = false; }
    };
    btn.onclick = send;
    ta.onkeydown = e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send(); };
    $("#upq", pb).onchange = async e => { if (await uploadFiles(e.target.files, PD.clientId, "Receipts", sel.id)) portalPage(); };
  }
}
function pAsk(pb) {
  const list = PD.questions.filter(q => q.kind === "client").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  pb.innerHTML = `<div class="box" style="margin-top:0"><div class="ttl">${ICON.chat} Ask us a question</div>
      <div style="padding:12px 14px"><textarea id="ask" rows="3" style="width:100%" placeholder="Type your question for the Wenonah Bookkeeping team…"></textarea>
      <div class="row" style="justify-content:flex-end;margin-top:8px"><button class="btn pri" id="askgo">Send</button></div></div></div>
    ${list.length ? `<div class="sec-h">Your questions</div>` : ""}
    ${list.map(q => `<div class="box" style="margin-top:0;margin-bottom:10px"><div style="padding:12px 14px">
        <div class="spread small faint" style="margin-bottom:6px"><span>Asked ${fdate(q.createdAt)}</span>${q.status === "answered" ? `<span class="pill ok">We replied</span>` : q.status === "resolved" ? `<span class="pill">Closed</span>` : `<span class="pill warn">Waiting on us</span>`}</div>
        <div class="thread">${q.thread.map(t => `<div class="msg ${t.fromClient ? "" : "client"}"><div class="meta">${esc(t.fromClient ? "You" : t.by)} · ${ago(t.at)}</div><div style="white-space:pre-wrap">${esc(t.text)}</div></div>`).join("")}</div>
        ${q.status !== "resolved" ? `<div class="row" style="margin-top:8px;flex-wrap:nowrap" data-rq="${q.id}"><input placeholder="Reply…" style="flex:1"><button class="btn sm">Reply</button></div>` : ""}
      </div></div>`).join("")}`;
  $("#askgo", pb).onclick = async () => {
    const t = $("#ask", pb).value.trim(); if (!t) return toast("Type your question");
    await api("/portal/ask", { method: "POST", body: { clientId: PD.clientId, text: t } }); toast("Sent — we'll get back to you"); portalPage();
  };
  $$("[data-rq]", pb).forEach(el => $("button", el).onclick = async () => {
    const t = $("input", el).value.trim(); if (!t) return;
    await api("/portal/reply", { method: "POST", body: { clientId: PD.clientId, qid: el.dataset.rq, text: t } }); portalPage();
  });
}

function pFiles(pb) {
  pb.innerHTML = `${DZ}<div id="fv" style="margin-top:14px"></div>`;
  dropZone(pb, "Uploads");
  filesView($("#fv", pb), { id: PD.clientId, folders: PD.folders }, PD.files, portalPage, true);
}

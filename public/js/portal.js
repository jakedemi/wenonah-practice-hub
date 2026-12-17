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

// ----- Transaction / Non-transaction questions: one simple list, answer right on each question -----
const PQ = { view: "open", text: "", multi: false, checked: new Set() };
const longDate = d => { if (!d) return ""; const x = new Date(d.length === 10 ? d + "T12:00" : d); return isNaN(x) ? esc(d) : x.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); };
const acctName = a => String(a || "").replace(/^\s*\d+\s*-\s*/, "");
const signed = q => { const n = toNum(q.amount); if (n === null) return null; return /deposit|credit|refund/i.test(q.type || "") ? Math.abs(n) : -Math.abs(n); };
const PVIEWS = [["open", "Needs your answer"], ["answered", "Answered"], ["resolved", "Done"]];
function pQuestions(pb) {
  const kind = PTAB, txn = kind === "txn";
  const all = PD.questions.filter(q => q.kind === kind);
  const cnt = st => all.filter(q => q.status === st).length;
  if (PQ.view === "open" && !cnt("open") && all.length && !PQ.text) PQ.view = cnt("answered") ? "answered" : "resolved";
  const shown = all.filter(q => q.status === PQ.view)
    .filter(q => !PQ.text || [q.payee, q.description, q.amount, q.question, q.answer, q.account].join(" ").toLowerCase().includes(PQ.text))
    .sort((a, b) => { const k = x => (txn ? x.date : x.sentAt || x.createdAt) || ""; return k(b).localeCompare(k(a)); });
  [...PQ.checked].forEach(id => { if (!shown.some(q => q.id === id)) PQ.checked.delete(id); });
  const amt = q => { const n = signed(q); return n === null ? "" : `<span class="qx-amt ${n < 0 ? "neg" : "pos"}">${n < 0 ? "−" : "+"}${money(Math.abs(n))}</span>`; };
  const history = q => q.thread.length ? `<div class="qx-thread">${q.thread.map(m => `<div class="qx-msg ${m.fromClient ? "me" : ""}"><b>${esc(m.fromClient ? "You" : m.by || BRAND.firm)}</b> ${m.fileId ? `<a href="/api/files/${PD.clientId}/${m.fileId}" target="_blank">${ICON.file} ${esc(m.text)}</a>` : esc(m.text)}</div>`).join("")}</div>` : "";
  const item = q => {
    const open = q.status === "open";
    return `<div class="qx ${open ? "" : "qx-done"}" data-q="${q.id}">
      ${PQ.multi && open ? `<input type="checkbox" class="qx-ck" data-ck="${q.id}" ${PQ.checked.has(q.id) ? "checked" : ""}>` : ""}
      <div class="qx-main">
        ${txn ? `<div class="qx-top"><span class="qx-date">${longDate(q.date)}${q.account ? ` · ${esc(acctName(q.account))}` : ""}</span>${amt(q)}</div>
          <div class="qx-desc">${esc([q.payee, q.description].filter(Boolean).join(" — "))}</div>
          <div class="qx-q">${ICON.chat} ${esc(q.question)}</div>`
        : `<div class="qx-top"><span class="qx-date">${longDate(q.sentAt || q.createdAt)}</span></div><div class="qx-desc">${esc(q.question)}</div>`}
        ${history(q)}
        ${open ? `<div class="qx-answer"><textarea rows="1" placeholder="Type your answer…" data-ans="${q.id}"></textarea>
            <label class="qx-btn" title="Attach a receipt or file">${ICON.clip}<input type="file" hidden data-up="${q.id}" accept="image/*,application/pdf"></label>
            <button class="qx-send" data-send="${q.id}" disabled>Send</button></div>`
        : q.status === "answered" ? `<div class="qx-status">${ICON.check} Answered — we'll take it from here. <a href="#" data-more="${q.id}">Add more</a></div>`
        : `<div class="qx-status faint">${ICON.check} Done</div>`}
      </div></div>`;
  };
  pb.innerHTML = `
    <div class="qx-bar">
      <div class="qx-seg">${PVIEWS.map(([k, l]) => `<button data-v="${k}" class="${PQ.view === k ? "on" : ""}">${l}${cnt(k) ? ` <span>${cnt(k)}</span>` : ""}</button>`).join("")}</div>
      <span class="grow"></span>
      ${all.length > 5 ? `<div class="qx-search">${ICON.search}<input id="qf" placeholder="Search" value="${esc(PQ.text)}"></div>` : ""}
    </div>
    ${PQ.view === "open" && cnt("open") > 1 ? `<div class="qx-multi">${PQ.multi
      ? `<b>${PQ.checked.size || "None"} selected</b><input id="bulkt" placeholder="One answer for all selected (e.g. personal)"><button class="qx-send" id="bulkgo">Send to all</button><a href="#" id="bulkx">Cancel</a>`
      : `<a href="#" id="multi">Same answer for several? Select them</a>`}</div>` : ""}
    <div class="qx-list">${!all.length ? `<div class="qx-empty">${ICON.check} No ${txn ? "transaction" : ""} questions right now.</div>`
      : shown.map(item).join("") || `<div class="qx-empty">${PQ.view === "open" ? `${ICON.check} You're all caught up. Thank you!` : "Nothing here yet."}</div>`}</div>`;
  const redraw = () => pQuestions(pb);
  $$("[data-v]", pb).forEach(b => b.onclick = () => { PQ.view = b.dataset.v; PQ.multi = false; PQ.checked.clear(); redraw(); });
  $("#qf", pb) && ($("#qf", pb).oninput = e => { PQ.text = e.target.value.toLowerCase(); const pos = e.target.selectionStart; redraw(); const f = $("#qf", pb); f.focus(); f.setSelectionRange(pos, pos); });
  $("#multi", pb) && ($("#multi", pb).onclick = e => { e.preventDefault(); PQ.multi = true; redraw(); });
  $("#bulkx", pb) && ($("#bulkx", pb).onclick = e => { e.preventDefault(); PQ.multi = false; PQ.checked.clear(); redraw(); });
  $$("[data-ck]", pb).forEach(cb => cb.onchange = () => { cb.checked ? PQ.checked.add(cb.dataset.ck) : PQ.checked.delete(cb.dataset.ck); const b = $(".qx-multi b", pb); if (b) b.textContent = `${PQ.checked.size || "None"} selected`; });
  $("#bulkgo", pb) && ($("#bulkgo", pb).onclick = async () => {
    const t = $("#bulkt", pb).value.trim(); if (!PQ.checked.size) return toast("Tick the questions first"); if (!t) return toast("Type an answer");
    for (const qid of PQ.checked) await api("/portal/answer", { method: "POST", body: { clientId: PD.clientId, qid, answer: t } });
    toast(`Answered ${plural(PQ.checked.size, "question")}. Thank you!`); PQ.multi = false; PQ.checked.clear(); portalPage();
  });
  $$("[data-more]", pb).forEach(a => a.onclick = e => {
    e.preventDefault(); const box = a.closest(".qx-status"); const id = a.dataset.more;
    box.outerHTML = `<div class="qx-answer"><textarea rows="1" placeholder="Add to your answer…" data-ans="${id}"></textarea><button class="qx-send" data-send="${id}" disabled>Send</button></div>`;
    wire(); $(`[data-ans="${id}"]`, pb).focus();
  });
  const sendOne = async id => {
    const ta = $(`[data-ans="${id}"]`, pb), btn = $(`[data-send="${id}"]`, pb), text = ta.value.trim();
    if (!text) return;
    btn.disabled = true; btn.textContent = "Sending…";
    try {
      await api("/portal/answer", { method: "POST", body: { clientId: PD.clientId, qid: id, answer: text } });
      const q = PD.questions.find(x => x.id === id);
      q.status = "answered"; q.answer = text; q.thread.push({ by: "You", text, at: new Date().toISOString(), fromClient: true });
      const card = ta.closest(".qx"); card.classList.add("qx-sent");
      setTimeout(() => { redraw(); drawTabsCount(); const nxt = $("[data-ans]", pb); if (nxt && !matchMedia("(max-width:760px)").matches) nxt.focus(); }, 450);
      toast("Answer sent. Thank you!");
    } catch { btn.disabled = false; btn.textContent = "Send"; }
  };
  function wire() {
    $$("[data-ans]", pb).forEach(ta => {
      const btn = $(`[data-send="${ta.dataset.ans}"]`, pb);
      ta.oninput = () => { btn.disabled = !ta.value.trim(); ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 160) + "px"; };
      ta.onkeydown = e => { if (e.key === "Enter" && !e.shiftKey && !matchMedia("(max-width:760px)").matches) { e.preventDefault(); sendOne(ta.dataset.ans); } };
      btn.onclick = () => sendOne(ta.dataset.ans);
    });
    $$("[data-up]", pb).forEach(inp => inp.onchange = async () => { if (await uploadFiles(inp.files, PD.clientId, "Receipts", inp.dataset.up)) { toast("File attached"); portalPage(); } });
  }
  wire();
}
function drawTabsCount() {
  const n = pCounts();
  $$(".ptabs [data-p]").forEach(a => { const k = a.dataset.p, c = k === "txn" ? n.txn : k === "other" ? n.other : k === "ask" ? n.replies : 0; const sp = $(".count", a); if (sp) { if (c) sp.textContent = c; else sp.remove(); } });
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

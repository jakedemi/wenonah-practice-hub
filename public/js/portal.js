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

// ----- Transaction / Non-transaction questions: spreadsheet layout, one Send button for all answers -----
const PQ = { show: "all", text: "", drafts: {} };   // drafts survive redraws, tab switches and file uploads
const longDate = d => { if (!d) return ""; const x = new Date(d.length === 10 ? d + "T12:00" : d); return isNaN(x) ? esc(d) : x.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); };
const acctName = a => String(a || "").replace(/^\s*\d+\s*-\s*/, "");
const signed = q => { const n = toNum(q.amount); if (n === null) return null; return /deposit|credit|refund/i.test(q.type || "") ? Math.abs(n) : -Math.abs(n); };
const pendingDrafts = () => Object.entries(PQ.drafts).filter(([id, v]) => { const q = PD?.questions.find(x => x.id === id); return q && q.status !== "resolved" && v.trim() && v.trim() !== (q.answer || "").trim(); });
window.addEventListener("beforeunload", e => { if (document.body.classList.contains("portal") && pendingDrafts().length) { e.preventDefault(); e.returnValue = ""; } });
function pQuestions(pb) {
  const kind = PTAB, txn = kind === "txn";
  const all = PD.questions.filter(q => q.kind === kind);
  const open = all.filter(q => q.status === "open").length;
  const shown = all.filter(q => PQ.show === "all" || q.status === "open")
    .filter(q => !PQ.text || [q.payee, q.description, q.amount, q.question, q.answer, q.account].join(" ").toLowerCase().includes(PQ.text))
    .sort((a, b) => { const k = x => (txn ? x.date : x.sentAt || x.createdAt) || ""; return k(a).localeCompare(k(b)); });
  const amt = q => { const n = signed(q); return n === null ? "" : `<span class="${n < 0 ? "neg" : "pos"}">${n < 0 ? "−" : ""}${money(Math.abs(n))}</span>`; };
  const val = q => PQ.drafts[q.id] ?? q.answer ?? "";
  const mark = q => { const d = PQ.drafts[q.id]; const changed = d !== undefined && d.trim() && d.trim() !== (q.answer || "").trim();
    return changed ? `<span class="qs-mark unsaved" title="Not sent yet">●</span>` : q.status === "open" ? "" : `<span class="qs-mark ok" title="Sent">${ICON.check}</span>`; };
  const thread = q => { const extra = q.thread.filter(m => !m.fromClient); return extra.length ? `<div class="qs-note">${extra.map(m => `<div><b>${esc(m.by || BRAND.firm)}:</b> ${m.fileId ? `<a href="/api/files/${PD.clientId}/${m.fileId}" target="_blank">${esc(m.text)}</a>` : esc(m.text)}</div>`).join("")}</div>` : ""; };
  const files = q => (q.answerFiles || []).length ? `<span class="qs-files">${ICON.file}${q.answerFiles.length}</span>` : "";
  const row = q => `<tr data-q="${q.id}" class="${q.status === "resolved" ? "qs-res" : ""}">
      <td class="qs-date">${longDate(txn ? q.date : q.sentAt || q.createdAt)}</td>
      ${txn ? `<td class="qs-desc"><div>${esc([q.payee, q.description].filter(Boolean).join(" — "))}</div>${q.account ? `<div class="qs-sub">${esc(acctName(q.account))}${q.question && !/^what is this for\??$/i.test(q.question.trim()) ? ` · ${esc(q.question)}` : ""}</div>` : ""}${thread(q)}</td>
        <td class="qs-amt">${amt(q)}</td>`
      : `<td class="qs-desc"><div>${esc(q.question)}</div>${thread(q)}</td>`}
      <td class="qs-ans">${q.status === "resolved" ? `<div class="qs-ro">${esc(q.answer || "")}</div>`
        : `<textarea rows="1" data-ans="${q.id}" placeholder="${txn ? "What is this for?" : "Your answer"}">${esc(val(q))}</textarea>`}</td>
      <td class="qs-act">${mark(q)}${files(q)}${q.status !== "resolved" ? `<label class="qs-clip" title="Attach a receipt">${ICON.clip}<input type="file" hidden data-up="${q.id}" accept="image/*,application/pdf"></label>` : ""}</td></tr>`;
  const sendBar = where => `<div class="qs-bar ${where}"><span class="qs-info" data-info></span><button class="qs-send" data-sendall>Send answers</button></div>`;
  pb.innerHTML = !all.length ? `<div class="qx-empty">${ICON.check} No ${txn ? "transaction " : ""}questions right now.</div>` : `
    <div class="qs-top">
      <div class="qx-seg"><button data-show="all" class="${PQ.show === "all" ? "on" : ""}">All <span>${all.length}</span></button><button data-show="open" class="${PQ.show === "open" ? "on" : ""}">Needs an answer <span>${open}</span></button></div>
      <span class="grow"></span>
      ${all.length > 8 ? `<div class="qx-search">${ICON.search}<input id="qf" placeholder="Search" value="${esc(PQ.text)}"></div>` : ""}
    </div>
    <div class="qs-wrap"><table class="qs">
      <thead><tr><th>Date</th><th>${txn ? "Bank description" : "Question"}</th>${txn ? `<th class="r">Amount</th>` : ""}<th>Your answer</th><th></th></tr></thead>
      <tbody>${shown.map(row).join("") || `<tr><td colspan="5" class="qx-empty">${ICON.check} Everything is answered. Thank you!</td></tr>`}</tbody>
    </table></div>
    ${sendBar("bottom")}`;
  if (!all.length) return;
  const refreshBar = () => {
    const n = pendingDrafts().filter(([id]) => all.some(q => q.id === id)).length;
    const open = all.filter(q => q.status === "open").length;
    $$("[data-sendall]", pb).forEach(b => { b.disabled = !n; b.textContent = n ? `Send ${plural(n, "answer")}` : "Send answers"; });
    $$("[data-info]", pb).forEach(i => i.textContent = n ? "Your answers are saved here until you click Send." : open ? `${plural(open, "question")} still need an answer.` : "All answered. Thank you!");
  };
  const grow = ta => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 140) + "px"; };
  requestAnimationFrame(() => $$("[data-ans]", pb).forEach(grow));
  $$("[data-ans]", pb).forEach(ta => {
    ta.oninput = () => { PQ.drafts[ta.dataset.ans] = ta.value; grow(ta); const tr = ta.closest("tr"); const q = all.find(x => x.id === ta.dataset.ans); $(".qs-act", tr).querySelector(".qs-mark")?.remove(); const m = document.createElement("span"); m.innerHTML = mark(q); if (m.firstChild) $(".qs-act", tr).prepend(m.firstChild); refreshBar(); };
    ta.onkeydown = e => { // Enter moves to the next answer like a spreadsheet; Shift+Enter adds a new line
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); const list = $$("[data-ans]", pb); const nx = list[list.indexOf(ta) + 1]; if (nx) nx.focus(); else $("[data-sendall]", pb)?.focus(); }
    };
  });
  $$("[data-show]", pb).forEach(b => b.onclick = () => { PQ.show = b.dataset.show; pQuestions(pb); });
  $("#qf", pb) && ($("#qf", pb).oninput = e => { PQ.text = e.target.value.toLowerCase(); const pos = e.target.selectionStart; pQuestions(pb); const f = $("#qf", pb); f.focus(); f.setSelectionRange(pos, pos); });
  $$("[data-up]", pb).forEach(inp => inp.onchange = async () => { if (await uploadFiles(inp.files, PD.clientId, "Receipts", inp.dataset.up)) { toast("File attached"); portalPage(); } });
  $$("[data-sendall]", pb).forEach(b => b.onclick = async () => {
    const todo = pendingDrafts().filter(([id]) => all.some(q => q.id === id));
    if (!todo.length) return;
    b.disabled = true; b.textContent = "Sending…";
    let ok = 0;
    for (const [id, text] of todo) {
      try {
        await api("/portal/answer", { method: "POST", body: { clientId: PD.clientId, qid: id, answer: text.trim() } });
        const q = PD.questions.find(x => x.id === id);
        q.status = "answered"; q.answer = text.trim(); q.thread.push({ by: "You", text: text.trim(), at: new Date().toISOString(), fromClient: true });
        delete PQ.drafts[id]; ok++;
        const tr = $(`tr[data-q="${id}"]`, pb); const act = $(".qs-act", tr); act.querySelector(".qs-mark")?.remove(); const m = document.createElement("span"); m.innerHTML = mark(q); act.prepend(m.firstChild);
        tr.classList.add("qs-flash"); setTimeout(() => tr.classList.remove("qs-flash"), 1200);
      } catch {}
    }
    toast(ok === todo.length ? `${plural(ok, "answer")} sent. Thank you!` : `${ok} of ${todo.length} sent — try Send again for the rest`);
    drawTabsCount(); refreshBar();
  });
  refreshBar();
}
function drawTabsCount() {
  const n = pCounts();
  $$(".ptabs [data-p]").forEach(a => { const k = a.dataset.p, c = k === "txn" ? n.txn : k === "other" ? n.other : k === "ask" ? n.replies : 0; const sp = $(".count", a); if (sp) { if (c) sp.textContent = c; else sp.remove(); } });
  const seg = $(".qx-seg [data-show='open'] span"); if (seg) seg.textContent = PD.questions.filter(q => q.kind === PTAB && q.status === "open").length;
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

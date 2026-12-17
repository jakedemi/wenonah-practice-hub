// Shared helpers + router
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const toNum = v => { if (v === null || v === undefined || v === "") return null; const n = Number(String(v).replace(/[$,]/g, "")); return isNaN(n) ? null : n; };
const money = v => { const n = toNum(v); return n === null ? esc(v ?? "") : (n < 0 ? "-$" : "$") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
const amt = v => { const n = toNum(v); return n === null ? "" : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
const fdate = d => { if (!d) return ""; const x = new Date(d.length === 10 ? d + "T12:00" : d); return isNaN(x) ? esc(d) : x.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); };
const fdt = d => { if (!d) return ""; const x = new Date(d); return x.toLocaleDateString("en-US", { month: "short", day: "numeric" }) + " at " + x.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }); };
const ago = d => { const s = (Date.now() - new Date(d)) / 1000; if (s < 60) return "just now"; if (s < 3600) return Math.floor(s / 60) + "m ago"; if (s < 86400) return Math.floor(s / 3600) + "h ago"; if (s < 604800) return Math.floor(s / 86400) + "d ago"; return fdate(d); };
const fsize = b => b > 1e6 ? (b / 1e6).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1e3)) + " KB";
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const cname = c => [c.first, c.last].filter(Boolean).join(" ") || c.name || c.email;

// Storage that never throws (some browsers and embedded views block it)
const safeStore = k => ({
  getItem: n => { try { return window[k].getItem(n); } catch { return null; } },
  setItem: (n, v) => { try { window[k].setItem(n, v); } catch {} },
  removeItem: n => { try { window[k].removeItem(n); } catch {} },
  clear: () => { try { window[k].clear(); } catch {} },
});
const LS = safeStore("localStorage"), SS = safeStore("sessionStorage");
// In-page dialogs (browser confirm/prompt are blocked in some embedded views)
function ask(msg, okLabel = "OK") {
  return new Promise(res => modal(`<p style="margin:0 0 16px">${esc(msg)}</p><div class="row" style="justify-content:flex-end"><button class="btn" data-n>Cancel</button><button class="btn pri" data-y>${esc(okLabel)}</button></div>`,
    (m, close) => { $("[data-n]", m).onclick = () => { close(); res(false); }; $("[data-y]", m).onclick = () => { close(); res(true); }; }));
}
function askText(msg, def = "") {
  return new Promise(res => modal(`<div class="field"><label>${esc(msg)}</label><input data-v value="${esc(def)}"></div><div class="row" style="justify-content:flex-end"><button class="btn" data-n>Cancel</button><button class="btn pri" data-y>OK</button></div>`,
    (m, close) => { const i = $("[data-v]", m); i.focus(); const ok = () => { close(); res(i.value.trim() || null); }; $("[data-n]", m).onclick = () => { close(); res(null); }; $("[data-y]", m).onclick = ok; i.onkeydown = e => { if (e.key === "Enter") ok(); }; }));
}
function toast(msg) { const t = document.createElement("div"); t.className = "toast"; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); }
async function api(path, opts = {}) {
  const o = { credentials: "same-origin", ...opts };
  if (o.body && typeof o.body !== "string" && !(o.body instanceof Blob)) { o.body = JSON.stringify(o.body); o.headers = { "content-type": "application/json" }; }
  const r = await fetch("/api" + path, o);
  const data = r.headers.get("content-type")?.includes("json") ? await r.json() : null;
  if (r.status === 401 && !path.startsWith("/auth")) { ME = null; go("/"); throw new Error("signed out"); }
  if (!r.ok) { toast(data?.error || "Error"); throw new Error(data?.error); }
  return data;
}
// Demo mode (the in-Claude preview) keeps the path in memory instead of the address bar.
const DEMO = !!window.__HUB_DEMO;
let DEMO_PATH = "/";
const curURL = () => DEMO ? new URL(DEMO_PATH, "https://demo.local") : location;
function setPath(path) { if (DEMO) DEMO_PATH = path; else history.replaceState({}, "", path); }
function go(path) { if (DEMO) DEMO_PATH = path; else history.pushState({}, "", path); window.__onRoute?.(path); route(); }
document.addEventListener("click", e => { const a = e.target.closest("a[data-go]"); if (a) { e.preventDefault(); go(a.getAttribute("href")); } });
window.addEventListener("popstate", () => route());

function modal(html, onMount, cls = "") {
  const bg = document.createElement("div"); bg.className = "modal-bg";
  bg.innerHTML = `<div class="modal ${cls}">${html}</div>`;
  bg.addEventListener("mousedown", e => { if (e.target === bg) bg.remove(); });
  document.body.appendChild(bg); onMount?.(bg.firstElementChild, () => bg.remove());
  return bg;
}
async function uploadFiles(fileList, clientId, folder, qid) {
  let n = 0;
  for (const f of fileList) {
    if (f.size > 5.5e6) { toast(`${f.name} is over 5.5 MB`); continue; }
    const qs = new URLSearchParams({ clientId, folder, name: f.name, ...(qid ? { qid } : {}) });
    const r = await fetch("/api/files?" + qs, { method: "POST", body: f, headers: { "content-type": f.type || "application/octet-stream" } });
    if (r.ok) n++; else toast((await r.json()).error);
  }
  if (n) toast(`Uploaded ${plural(n, "file")}`);
  return n;
}
const ICON = {
  search: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>`,
  clip: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21.4 11.1l-9.2 9.2a6 6 0 01-8.5-8.5l9.2-9.2a4 4 0 015.7 5.7l-9.2 9.2a2 2 0 01-2.8-2.8l8.5-8.5"/></svg>`,
  chat: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z"/></svg>`,
  file: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/></svg>`,
  chev: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18l6-6-6-6"/></svg>`,
  q: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9.5 9a2.5 2.5 0 015 .5c0 1.5-2.5 2-2.5 3.5M12 17h.01"/></svg>`,
  up: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M20 16.5A4.5 4.5 0 0015.5 12H15a7 7 0 10-11 5.7"/></svg>`,
  doc: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>`,
  gear: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1A1.7 1.7 0 009 19.4a1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1A1.7 1.7 0 004.6 9a1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/></svg>`,
  mail: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>`,
  chart: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8 16v-4M12 16V8M16 16v-6"/></svg>`,
  note: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16v12H8l-4 4z"/></svg>`,
  eye: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>`,
  copy: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 01-1-1V4a1 1 0 011-1h10a1 1 0 011 1v1"/></svg>`,
  menu: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M3 12h18M3 18h18"/></svg>`,
  check: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M20 6L9 17l-5-5"/></svg>`,
};
// Wenonah Bookkeeping logo (a logo uploaded in Settings replaces it)
const IMG = window.__HUB_IMG || { logo: "/img/logo.png", icon: "/img/icon-180.png" };
let BRAND = null;
async function brand() {
  if (!BRAND) {
    BRAND = await fetch("/api/branding").then(r => r.json()).catch(() => ({ firm: "Wenonah Bookkeeping" }));
    if (DEMO && BRAND.hasLogo) BRAND.logoUrl = URL.createObjectURL(await fetch("/api/logo").then(r => r.blob()));
  }
  return BRAND;
}
const logoURL = () => BRAND?.logoUrl || "/api/logo";
const logoHTML = () => `<img src="${BRAND?.hasLogo ? logoURL() : IMG.logo}" alt="${esc(BRAND?.firm || "Wenonah Bookkeeping")}">`;

let ME = null;
const app = $("#app");

async function route() {
  const path = curURL().pathname;
  await brand();
  if (path === "/auth") return authPage();
  if (!ME) { try { ME = await fetch("/api/me", { credentials: "same-origin" }).then(r => r.ok ? r.json() : null); } catch { ME = null; } }
  if (!ME) return loginPage();
  document.body.classList.toggle("portal", path.startsWith("/portal"));
  if (path === "/") return go(ME.role === "team" ? "/team" : "/portal");
  if (path.startsWith("/portal")) return portalPage();
  if (ME.role !== "team") return go("/portal");
  if (path === "/team") return boardPage();
  if (path.startsWith("/team/client/")) return clientPage(path.split("/")[3]);
  if (path === "/team/ask") return threadsPage();
  if (path === "/team/settings") return settingsPage();
  go("/team");
}

function loginPage() {
  document.body.classList.add("portal");
  app.innerHTML = `<div class="pbar"><span class="logo">${logoHTML()}</span></div>
  <div class="login"><div class="card">
    <div style="text-align:center;margin-bottom:18px"><img src="${BRAND?.hasLogo ? logoURL() : IMG.logo}" alt="Wenonah Bookkeeping" style="height:84px"></div>
    <h1>Sign in</h1><p class="muted" style="margin:4px 0 18px">Enter your email and we'll send you a secure link — no password needed.</p>
    <form id="lf"><div class="field"><label>Email</label><input type="email" id="em" required autocomplete="email" autofocus></div>
    <button class="btn pri" style="width:100%;padding:9px;justify-content:center">Email me a link</button></form>
    <div id="lmsg" class="mt small muted"></div></div></div>`;
  $("#lf").onsubmit = async e => {
    e.preventDefault();
    const r = await api("/auth/request", { method: "POST", body: { email: $("#em").value } });
    $("#lmsg").innerHTML = `If that email is on file, a sign-in link is on its way. Check your inbox (and spam).` +
      (r.devLink ? `<div class="mt"><b>Staging:</b> <a href="${esc(r.devLink)}">open sign-in link</a></div>` : "");
  };
}
async function authPage() {
  app.innerHTML = `<div class="login"><div class="card"><p class="muted">Signing you in…</p></div></div>`;
  const t = new URLSearchParams(curURL().search).get("t");
  const r = await fetch("/api/auth/verify?t=" + encodeURIComponent(t || ""), { credentials: "same-origin" });
  const d = await r.json();
  if (!r.ok) { app.innerHTML = `<div class="login"><div class="card"><h1>Link expired</h1><p class="muted">${esc(d.error)}</p><a class="btn pri" href="/">Get a new link</a></div></div>`; return; }
  ME = null; setPath(d.role === "team" ? "/team" : "/portal"); route();
}

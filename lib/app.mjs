// Wenonah Bookkeeping portal — API. One router for every /api/* path.
import crypto from "node:crypto";
import { db, files, listJSON } from "./store.mjs";
import { getTemplates, fill, sendMail, mailConfigured, DEFAULT_TEMPLATES } from "./mail.mjs";
import { spendFlags } from "./reports.mjs";

const DAY = 86400000;
const id = () => Date.now().toString(36) + crypto.randomBytes(4).toString("hex");
const token = () => crypto.randomBytes(24).toString("base64url");
const now = () => new Date().toISOString();
const norm = e => String(e || "").trim().toLowerCase();
const usDate = d => { const m = String(d || "").match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[2]}/${m[3]}/${m[1]}` : d || ""; };
const usd = v => { const n = Number(String(v).replace(/[$,]/g, "")); return v === "" || isNaN(n) ? String(v) : (n < 0 ? "-$" : "$") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
const fullName = c => [c.first, c.last].filter(Boolean).join(" ") || c.name || "";

export const DEFAULT_STEPS = [
  "Waiting on statements",
  "Documents saved",
  "Claude in progress",
  "Ready for Jake",
  "Sent to client",
];
const DEFAULT_FOLDERS = ["Bank statements", "Financials", "Tax documents", "Receipts", "Other"];
// Question statuses: draft (not sent — team only) → open (waiting on client) → answered (client responded) → resolved
// Questions from the client (kind "client"): open (waiting on us) → answered (we replied) → resolved

export function team() {
  const raw = process.env.TEAM_USERS || "jake@wenonahbk.com:Jake:admin,jia@wenonahbk.com:Jia:staff";
  return raw.split(",").map(s => {
    const [email, name, role] = s.split(":");
    return { email: norm(email), name: name || email, role: role || "staff", key: (name || email).toLowerCase() };
  });
}

function baseUrl(req) {
  return (process.env.SITE_URL || process.env.URL || new URL(req.url).origin).replace(/\/$/, "");
}

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } });
const err = (msg, status = 400) => json({ error: msg }, status);

function cookie(req, name) {
  const m = (req.headers.get("cookie") || globalThis.__HUB_COOKIE || "").match(new RegExp("(?:^|; )" + name + "=([^;]+)"));
  return m ? decodeURIComponent(m[1]) : null;
}

// ---------- auth ----------
async function clientIdsFor(email) {
  return (await db.getJSON(`contactidx/${norm(email)}`)) || [];
}

async function session(req) {
  const t = cookie(req, "hub_s");
  if (!t) return null;
  const s = await db.getJSON(`sess/${t}`);
  if (!s || s.exp < Date.now()) return null;
  if (s.role === "client") s.clientIds = await clientIdsFor(s.email);
  return s;
}

async function makeLink(req, email, ttlMs, reusable) {
  const t = token();
  await db.setJSON(`magic/${t}`, { email: norm(email), exp: Date.now() + ttlMs, reusable: !!reusable });
  return `${baseUrl(req)}/auth?t=${t}`;
}

async function whoIs(email) {
  const e = norm(email);
  const tm = team().find(u => u.email === e);
  if (tm) return { role: "team", name: tm.name, teamRole: tm.role, key: tm.key };
  const ids = await clientIdsFor(e);
  if (ids.length) {
    let name = "";
    for (const cid of ids) {
      const c = await db.getJSON(`clients/${cid}`);
      const ct = c?.contacts?.find(x => norm(x.email) === e);
      if (ct) { name = fullName(ct); break; }
    }
    return { role: "client", name };
  }
  return null;
}

async function authRequest(req) {
  const { email } = await req.json();
  const who = await whoIs(email);
  const out = { ok: true };
  if (who) {
    const link = await makeLink(req, email, 30 * 60 * 1000, false);
    const tpl = (await getTemplates()).magic_link;
    const vars = { first_name: (who.name || "").split(" ")[0] || "there", link };
    await sendMail({ to: norm(email), subject: fill(tpl.subject, vars), text: fill(tpl.body, vars) });
    if (process.env.DEV_SHOW_LINKS === "true") out.devLink = link;
  }
  return json(out); // same answer either way, so emails can't be probed
}

async function authVerify(req) {
  const t = new URL(req.url).searchParams.get("t");
  const m = t && (await db.getJSON(`magic/${t}`));
  if (!m || m.exp < Date.now()) return err("This link has expired. Request a new one.", 401);
  if (!m.reusable) await db.del(`magic/${t}`);
  const who = await whoIs(m.email);
  if (!who) return err("This email no longer has access.", 403);
  const st = token();
  await db.setJSON(`sess/${st}`, { email: m.email, ...who, exp: Date.now() + 30 * DAY });
  const secure = baseUrl(req).startsWith("https") ? "; Secure" : "";
  if (globalThis.__HUB_DEMO) globalThis.__HUB_COOKIE = `hub_s=${st}`; // in-Claude demo only
  return json({ ok: true, role: who.role }, 200, {
    "set-cookie": `hub_s=${st}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}${secure}`,
  });
}

// ---------- shared helpers ----------
async function getClient(cid) { return db.getJSON(`clients/${cid}`); }
async function questions(cid) {
  const qs = await listJSON(`q/${cid}`);
  return qs.sort((a, b) => String(b.date || b.createdAt).localeCompare(String(a.date || a.createdAt)));
}
async function clientFiles(cid) {
  const fs = await listJSON(`fmeta/${cid}`);
  return fs.sort((a, b) => b.at.localeCompare(a.at));
}
async function reportList(cid) {
  const rs = await listJSON(`reports/${cid}`);
  return rs.map(({ reports, ...r }) => ({ ...r, names: (reports || []).map(x => x.title) }))
    .sort((a, b) => String(b.period).localeCompare(String(a.period)) || b.createdAt.localeCompare(a.createdAt));
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const REM_DEFAULT = { on: true, day: 1, hour: 9 };
async function remCfg() { return { ...REM_DEFAULT, ...((await db.getJSON("settings/reminders")) || {}) }; }
// Eastern-time parts of a date (Wenonah, NJ)
function etParts(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23", weekday: "short" }).formatToParts(d).map(x => [x.type, x.value]));
  return { day: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday), hour: +p.hour, date: `${p.year}-${p.month}-${p.day}` };
}
function nextReminder(cfg = REM_DEFAULT) {
  if (cfg && cfg.on === false) return null;
  const t = new Date(); t.setUTCMinutes(0, 0, 0);
  for (let i = 1; i <= 24 * 8; i++) { t.setUTCHours(t.getUTCHours() + 1); const e = etParts(t); if (e.day === cfg.day && e.hour === cfg.hour) return t.toISOString(); }
  return null;
}

async function saveClient(c) {
  const old = c.id ? await getClient(c.id) : null;
  const rec = {
    folders: DEFAULT_FOLDERS, remindersOn: true, dueDays: 10, status: (await steps())[0], assignee: team()[0].key,
    due: "", note: "", active: true, createdAt: now(), contacts: [],
    ...old, ...c, id: c.id || id(), updatedAt: now(),
  };
  delete rec.counts;
  rec.contacts = (rec.contacts || []).filter(x => x.email).map(x => {
    let { first = "", last = "" } = x;
    if (!first && !last && x.name) { const parts = x.name.trim().split(/\s+/); first = parts.shift(); last = parts.join(" "); }
    return { first: first.trim(), last: String(last).trim(), email: norm(x.email) };
  });
  await db.setJSON(`clients/${rec.id}`, rec);
  const before = new Set((old?.contacts || []).map(x => norm(x.email)));
  const after = new Set(rec.contacts.map(x => x.email));
  for (const e of new Set([...before, ...after])) {
    const ids = new Set(await clientIdsFor(e));
    if (after.has(e) && rec.active !== false) ids.add(rec.id); else ids.delete(rec.id);
    await db.setJSON(`contactidx/${e}`, [...ids]);
  }
  return rec;
}

// "New questions" email, at most once per 15 minutes per client, so sending questions one at a time doesn't flood the client.
async function notifyNewQuestions(req, c) {
  const last = await db.getJSON(`notify/${c.id}`);
  if (last && Date.now() - Date.parse(last.at) < 15 * 60 * 1000) return null;
  await db.setJSON(`notify/${c.id}`, { at: now() });
  return sendTemplate(req, c, "new_questions");
}

// Permanently remove a client and everything stored for it (questions, files, reports, close records, email log).
async function deleteClient(cid) {
  const c = await getClient(cid);
  if (!c) return false;
  for (const ct of c.contacts || []) {
    const e = norm(ct.email), ids = (await clientIdsFor(e)).filter(x => x !== cid);
    if (ids.length) await db.setJSON(`contactidx/${e}`, ids); else await db.del(`contactidx/${e}`);
  }
  for (const k of await db.list(`q/${cid}`)) await db.del(k);
  for (const k of await db.list(`fmeta/${cid}`)) { await files.del(`${cid}/${k.split("/").pop()}`); await db.del(k); }
  for (const k of await db.list(`reports/${cid}`)) await db.del(k);
  for (const m of await closeMonths()) await db.del(`close/${m}/${cid}`).catch(() => {});
  await db.del(`clientmail/${cid}`).catch(() => {});
  await db.del(`clients/${cid}`);
  return true;
}

// ---------- close months ----------
// Each client has one close record per month: status, owner, due date, note.
export function defaultMonth(d = new Date()) {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
  return x.toISOString().slice(0, 7); // the month being closed = last month
}
const okMonth = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ""));
// Due dates: each client has a rule ("N business days after month end"); a date typed on the board overrides it for that month only.
function holidays(y) {
  const d = (m, day) => new Date(Date.UTC(y, m, day));
  const nth = (m, wd, n) => { const x = d(m, 1); while (x.getUTCDay() !== wd) x.setUTCDate(x.getUTCDate() + 1); x.setUTCDate(x.getUTCDate() + 7 * (n - 1)); return x; };
  const last = (m, wd) => { const x = d(m + 1, 0); while (x.getUTCDay() !== wd) x.setUTCDate(x.getUTCDate() - 1); return x; };
  const obs = x => { const w = x.getUTCDay(); if (w === 6) x.setUTCDate(x.getUTCDate() - 1); if (w === 0) x.setUTCDate(x.getUTCDate() + 1); return x; };
  return new Set([obs(d(0, 1)), last(4, 1), obs(d(6, 4)), nth(8, 1, 1), nth(10, 4, 4), obs(d(11, 25))].map(x => x.toISOString().slice(0, 10)));
}
export function businessDue(month, days) {
  const n = parseInt(days, 10);
  if (!okMonth(month) || !(n > 0)) return "";
  const [y, m] = month.split("-").map(Number);
  const t = new Date(Date.UTC(y, m, 0)); // last day of the close month
  let left = n;
  while (left > 0) {
    t.setUTCDate(t.getUTCDate() + 1);
    const iso = t.toISOString().slice(0, 10), w = t.getUTCDay();
    if (w !== 0 && w !== 6 && !holidays(t.getUTCFullYear()).has(iso)) left--;
  }
  return t.toISOString().slice(0, 10);
}
const dueRule = c => (c.dueDays === undefined ? 10 : c.dueDays); // clients from before due rules default to 10
export async function getClose(c, month) {
  const rec = await db.getJSON(`close/${month}/${c.id}`);
  const auto = businessDue(month, dueRule(c));
  if (rec) return { ...rec, due: rec.due || auto, dueAuto: !rec.due };
  const legacy = month === defaultMonth() && (c.status || c.due || c.note); // records from before months existed
  const due = legacy && c.due ? c.due : "";
  return { status: legacy ? c.status : (await steps())[0], assignee: c.assignee || team()[0].key, due: due || auto, dueAuto: !due, note: legacy ? c.note || "" : "", isNew: true };
}
export async function saveClose(c, month, patch) {
  if (!okMonth(month)) throw new Error("Bad month");
  const cur = await getClose(c, month);
  const rec = { status: cur.status, assignee: cur.assignee, due: cur.dueAuto ? "" : cur.due, note: cur.note, reviewUrl: cur.reviewUrl || "", updatedAt: new Date().toISOString() };
  for (const k of ["status", "assignee", "due", "note", "reviewUrl"]) if (patch[k] !== undefined) rec[k] = patch[k];
  rec.reviewUrl = /^https:\/\/\S+$/.test(String(rec.reviewUrl || "").trim()) ? String(rec.reviewUrl).trim() : "";
  if (patch.due !== undefined && patch.due === businessDue(month, dueRule(c))) rec.due = ""; // same as the rule: keep following the rule
  await db.setJSON(`close/${month}/${c.id}`, rec);
  return getClose(c, month);
}
async function closeMonths() {
  const out = new Set();
  const now = new Date();
  for (let i = -1; i <= 24; i++) out.add(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
  return [...out].sort().reverse();
}

// Report choices per client (Reports tab). Claude follows these when it posts financials.
export const REPORT_OPTIONS = [
  { key: "bs_compare", label: "Balance sheet compared with last month", default: true },
  { key: "pl_by_month", label: "Profit and loss by month", default: true },
  { key: "pl_prior_year", label: "Profit and loss compared with last year (year to date)", default: false },
  { key: "ar_aging", label: "A/R aging summary", default: false },
  { key: "ap_aging", label: "A/P aging summary", default: false },
  { key: "budget", label: "Budget vs. actual", default: false },
];
export function reportPrefs(c) {
  const p = c.reportPrefs || {};
  return { include: p.include || REPORT_OPTIONS.filter(o => o.default).map(o => o.key), months: p.months || 5, yearEnd: p.yearEnd !== false, flags: p.flags !== false, note: p.note || "" };
}
export const DEFAULT_STEP_COLORS = { "Waiting on statements": "gray", "Documents saved": "blue", "Claude in progress": "purple", "Ready for Jake": "amber", "Sent to client": "green" };
async function stepColors() { return { ...DEFAULT_STEP_COLORS, ...((await db.getJSON("settings/stepColors")) || {}) }; }
// Statuses that shade the whole row on the board (like Double's green "done" rows)
async function stepRowFill() { return (await db.getJSON("settings/stepRowFill")) || ["Sent to client"]; }

async function steps() { return (await db.getJSON("settings/steps")) || DEFAULT_STEPS; }

function cleanQ(item, cid, by, status) {
  const kind = ["other", "client"].includes(item.kind) ? item.kind : "txn";
  return {
    id: id(), clientId: cid, kind,
    date: item.date || "", payee: item.payee || "", description: item.description || "", type: item.type || "",
    account: item.account || "", split: item.split || "", amount: item.amount ?? "",
    question: item.question || (kind === "txn" ? "What is this for?" : ""),
    answer: "", answerFiles: [], status: item.status || status, comments: [], thread: [],
    createdAt: now(), createdBy: by, sentAt: (item.status || status) === "open" ? now() : "",
  };
}

async function addQuestions(cid, items, by, status = "draft") {
  const added = [];
  for (const it of items || []) {
    const q = cleanQ(it, cid, by, status);
    if (q.kind !== "txn" && !q.question) continue;
    await db.setJSON(`q/${cid}/${q.id}`, q);
    added.push(q);
  }
  return added;
}

async function openQs(cid) { return (await questions(cid)).filter(q => q.status === "open" && q.kind !== "client"); }

async function emailVars(req, client, contact, preview = false) {
  const qs = await openQs(client.id);
  const list = qs.slice(0, 15).map(q =>
    q.kind === "txn" ? `- ${usDate(q.date)}  ${q.description}  ${usd(q.amount)}` : `- ${q.question}`).join("\n")
    + (qs.length > 15 ? `\n…and ${qs.length - 15} more` : "");
  return {
    client_name: client.name,
    first_name: contact.first || (contact.name || "").split(" ")[0] || "there",
    open_count: String(qs.length),
    questions_list: list,
    portal_link: preview ? "[[LINK]]" : await makeLink(req, contact.email, 7 * DAY, true),
  };
}

export async function sendTemplate(req, client, key, override = {}) {
  const tpl = (await getTemplates())[key] || {};
  const results = [];
  const recipients = override.to?.length ? client.contacts.filter(c => override.to.includes(c.email)) : client.contacts;
  for (const ct of recipients) {
    const vars = await emailVars(req, client, ct);
    const subject = fill(override.subject ?? tpl.subject, vars);
    const r = await sendMail({ to: ct.email, subject, text: fill(override.body ?? tpl.body, vars) });
    results.push({ to: ct.email, subject, ...r });
  }
  const log = (await db.getJSON(`clientmail/${client.id}`)) || [];
  log.unshift({ at: now(), template: tpl.name || key, subject: results[0]?.subject || "", to: recipients.map(r => r.email), sent: results.every(r => r.sent) });
  await db.setJSON(`clientmail/${client.id}`, log.slice(0, 100));
  return results;
}

export async function runWeeklyReminders(req, how = "manual", by = "", onlyId = "") {
  const clients = (await listJSON("clients")).filter(c => c.active !== false && c.contacts?.length && (onlyId ? c.id === onlyId : c.remindersOn));
  const done = [];
  for (const c of clients) {
    const open = (await openQs(c.id)).length;
    if (open > 0) { const r = await sendTemplate(req, c, "weekly_reminder"); done.push({ clientId: c.id, client: c.name, open, to: r.map(x => x.to), sent: r.every(x => x.sent) }); }
  }
  const log = (await db.getJSON("remlog")) || [];
  log.unshift({ at: now(), how, by, sent: done });
  await db.setJSON("remlog", log.slice(0, 60));
  return done;
}

// Called every hour by the scheduled function; sends only at the day/hour chosen on the Reminders page (Eastern time), once per day.
export async function scheduledReminders(req) {
  const cfg = await remCfg();
  if (!cfg.on) return { skipped: "off" };
  const e = etParts();
  if (e.day !== cfg.day || e.hour !== cfg.hour) return { skipped: "not time" };
  if (await db.getJSON(`remrun/${e.date}`)) return { skipped: "already ran today" };
  await db.setJSON(`remrun/${e.date}`, { at: now() });
  return { sent: await runWeeklyReminders(req, "schedule") };
}

// ---------- files ----------
async function uploadFile(req, s, url) {
  const cid = url.searchParams.get("clientId");
  if (!canSee(s, cid)) return err("No access", 403);
  const buf = Buffer.from(await req.arrayBuffer());
  if (!buf.length) return err("Empty file");
  if (buf.length > 5.5 * 1024 * 1024) return err("Files must be under 5.5 MB. Split large PDFs or email them.");
  const meta = {
    id: id(), clientId: cid, folder: url.searchParams.get("folder") || "Other",
    name: (url.searchParams.get("name") || "file").slice(0, 180), size: buf.length,
    type: req.headers.get("content-type") || "application/octet-stream",
    uploadedBy: s.name || s.email, byClient: s.role === "client", qid: url.searchParams.get("qid") || "", at: now(),
  };
  await files.setBytes(`${cid}/${meta.id}`, buf, { name: meta.name, type: meta.type });
  await db.setJSON(`fmeta/${cid}/${meta.id}`, meta);
  if (meta.qid) {
    const q = await db.getJSON(`q/${cid}/${meta.qid}`);
    if (q) {
      q.answerFiles = [...(q.answerFiles || []), meta.id];
      q.thread = q.thread || [];
      q.thread.push({ by: meta.uploadedBy, text: meta.name, fileId: meta.id, at: now(), fromClient: s.role === "client", toClient: s.role === "team" });
      if (s.role === "client" && q.status === "open" && q.kind !== "client") { q.status = "answered"; q.answeredAt = now(); q.answeredBy = s.name || s.email; }
      await db.setJSON(`q/${cid}/${q.id}`, q);
    }
  }
  return json(meta);
}

async function downloadFile(s, cid, fid) {
  if (!canSee(s, cid)) return err("No access", 403);
  const f = await files.getBytes(`${cid}/${fid}`);
  if (!f) return err("Not found", 404);
  return new Response(f.data, {
    headers: {
      "content-type": f.metadata.type || "application/octet-stream",
      "content-disposition": `inline; filename="${String(f.metadata.name || "file").replace(/"/g, "")}"`,
    },
  });
}

function canSee(s, cid) {
  if (!s || !cid) return false;
  return s.role === "team" || (s.clientIds || []).includes(cid);
}

// ---------- reports ----------
// A report package = one month's (or one year's) financials for one client.
// Each report is the QuickBooks connector's own report JSON ({columns, rows}) plus optional
// drill-down detail keyed "<row id>|<column key>" → [{date, type, num, name, memo, amount}].
async function saveReport(cid, b, by) {
  const old = b.id ? await db.getJSON(`reports/${cid}/${b.id}`) : null;
  const rec = {
    kind: "monthly", status: "draft", createdAt: now(), createdBy: by, pdfFileId: "", note: "",
    ...old, ...b, id: b.id || id(), clientId: cid, updatedAt: now(),
  };
  if (!rec.title) rec.title = rec.period || "Financials";
  if (rec.status === "published" && !rec.publishedAt) rec.publishedAt = now();
  const auto = b.auto_flags ?? b.autoFlags;
  delete rec.auto_flags; delete rec.autoFlags;
  rec.notices = (rec.notices || []).map(String).filter(Boolean).slice(0, 10);
  rec.reports = (rec.reports || []).map((r, i) => {
    const flags = { ...(r.flags || {}) };
    if (auto && r.report?.columns) Object.assign(flags, spendFlags(r.report), r.flags || {});
    return { key: r.key || `r${i}`, title: r.title || r.report?.meta?.title || "Report", subtitle: r.subtitle || "", report: r.report, details: r.details || {}, flags };
  });
  await db.setJSON(`reports/${cid}/${rec.id}`, rec);
  return rec;
}

// ---------- router ----------
export async function handle(req) {
  const url = new URL(req.url);
  const p = url.pathname.replace(/^\/api/, "").replace(/\/$/, "");
  const parts = p.split("/").filter(Boolean);
  const m = req.method;
  try {
    if (p === "/auth/request" && m === "POST") return authRequest(req);
    if (p === "/auth/verify") return authVerify(req);
    if (p === "/auth/logout") {
      const t = cookie(req, "hub_s"); if (t) await db.del(`sess/${t}`);
      return json({ ok: true }, 200, { "set-cookie": "hub_s=; Path=/; Max-Age=0" });
    }
    if (p === "/logo") {
      const f = await files.getBytes("branding/logo");
      if (!f) return new Response(null, { status: 404 });
      return new Response(f.data, { headers: { "content-type": f.metadata.type || "image/png", "cache-control": "public, max-age=300" } });
    }
    if (p === "/branding") return json({ firm: process.env.FIRM_NAME || "Wenonah Bookkeeping", hasLogo: !!(await db.getJSON("settings/logo")) });
    if (parts[0] === "ext") return handleExt(req, parts, m);

    const s = await session(req);
    if (!s) return err("Signed out", 401);
    if (p === "/me") return json({ email: s.email, name: s.name, role: s.role, teamRole: s.teamRole, key: s.key, mailOn: mailConfigured() });

    if (parts[0] === "files") {
      if (m === "POST") return uploadFile(req, s, url);
      if (m === "GET") return downloadFile(s, parts[1], parts[2]);
      if (m === "DELETE" && s.role === "team") { await files.del(`${parts[1]}/${parts[2]}`); await db.del(`fmeta/${parts[1]}/${parts[2]}`); return json({ ok: true }); }
    }
    if (parts[0] === "portal") return handlePortal(req, s, parts, m, url);
    if (parts[0] === "team") {
      if (s.role !== "team") return err("Team only", 403);
      return handleTeam(req, s, parts, m, url);
    }
    return err("Not found", 404);
  } catch (e) {
    console.error(e);
    return err("Something went wrong: " + e.message, 500);
  }
}

// ---------- client portal ----------
function portalQ(q) {
  return {
    id: q.id, kind: q.kind, date: q.date, description: q.description, payee: q.payee, amount: q.amount, type: q.type, account: q.account, question: q.question, sentAt: q.sentAt,
    answer: q.answer, status: q.status, answerFiles: q.answerFiles, createdAt: q.createdAt,
    thread: (q.thread || []).filter(t => t.toClient || t.fromClient).map(t => ({ by: t.by, text: t.text, at: t.at, fromClient: !!t.fromClient, fileId: t.fileId || "" })),
  };
}

async function handlePortal(req, s, parts, m, url) {
  const ids = s.role === "team" ? [url.searchParams.get("clientId")].filter(Boolean) : s.clientIds;
  if (m === "GET" && parts[1] === "report") {
    const [, , cid, rid] = parts;
    if (!canSee(s, cid)) return err("No access", 403);
    const r = await db.getJSON(`reports/${cid}/${rid}`);
    if (!r || (r.status !== "published" && s.role !== "team")) return err("Not found", 404);
    delete r.gl;
    return json(r);
  }
  if (m === "GET" && parts.length === 1) {
    const clients = [];
    for (const cid of ids) { const c = await getClient(cid); if (c) clients.push({ id: c.id, name: c.name }); }
    const want = url.searchParams.get("clientId");
    const cid = want && ids.includes(want) ? want : clients[0]?.id;
    if (!cid) return json({ clients: [], questions: [], files: [], folders: [], reports: [] });
    if (s.role === "client") await db.setJSON(`seen/${s.email}`, { at: now() });
    const c = await getClient(cid);
    const qs = (await questions(cid)).filter(q => q.status !== "draft").map(portalQ);
    const reports = (await reportList(cid)).filter(r => r.status === "published");
    return json({ clients, clientId: cid, clientName: c.name, questions: qs, files: await clientFiles(cid), folders: c.folders || DEFAULT_FOLDERS, reports, name: s.name });
  }
  const body = await req.json();
  if (!canSee(s, body.clientId)) return err("No access", 403);
  const who = s.name || s.email;
  if (parts[1] === "answer") {
    const q = await db.getJSON(`q/${body.clientId}/${body.qid}`);
    if (!q || q.status === "draft") return err("Question not found", 404);
    if (q.status === "resolved") return err("This question is resolved. Ask us under Questions for Us if something changed.");
    const text = String(body.answer || "").trim().slice(0, 2000);
    if (!text) return err("Type an answer");
    q.answer = text;
    q.status = "answered";
    q.answeredAt = now(); q.answeredBy = who;
    q.thread.push({ by: who, text, at: now(), fromClient: true });
    await db.setJSON(`q/${q.clientId}/${q.id}`, q);
    return json({ ok: true, status: q.status });
  }
  if (parts[1] === "ask") { // Questions for Us
    const text = String(body.text || "").trim().slice(0, 3000);
    if (!text) return err("Type your question");
    const [q] = await addQuestions(body.clientId, [{ kind: "client", question: text }], who, "open");
    q.thread.push({ by: who, text, at: now(), fromClient: true });
    await db.setJSON(`q/${q.clientId}/${q.id}`, q);
    return json({ ok: true });
  }
  if (parts[1] === "reply") { // client replying on a Questions-for-Us thread
    const q = await db.getJSON(`q/${body.clientId}/${body.qid}`);
    if (!q || q.kind !== "client") return err("Not found", 404);
    q.thread.push({ by: who, text: String(body.text || "").slice(0, 3000), at: now(), fromClient: true });
    q.status = "open";
    await db.setJSON(`q/${q.clientId}/${q.id}`, q);
    return json({ ok: true });
  }
  if (parts[1] === "folder") {
    const c = await getClient(body.clientId);
    const name = String(body.name || "").trim().slice(0, 60);
    if (name && !c.folders.includes(name)) { c.folders = [...c.folders, name]; await db.setJSON(`clients/${c.id}`, c); }
    return json({ folders: c.folders });
  }
  return err("Not found", 404);
}

// ---------- team ----------
function counts(qs) {
  const c = { draft: 0, open: 0, answered: 0, resolved: 0, fromClient: 0 };
  for (const q of qs) {
    if (q.kind === "client") { if (q.status === "open") c.fromClient++; continue; }
    c[q.status] = (c[q.status] || 0) + 1;
  }
  return c;
}

async function handleTeam(req, s, parts, m, url) {
  const [, area, a1, a2] = parts;
  if (area === "overview" && m === "GET") {
    const month = okMonth(url.searchParams.get("month")) ? url.searchParams.get("month") : defaultMonth();
    const clients = (await listJSON("clients")).sort((a, b) => a.name.localeCompare(b.name));
    const rows = await Promise.all(clients.map(async c => {
      const cl = await getClose(c, month);
      return { ...c, owner: c.assignee, status: cl.status, assignee: cl.assignee, due: cl.due, dueAuto: cl.dueAuto, reviewUrl: cl.reviewUrl || "", dueDays: dueRule(c) || null, note: cl.note, counts: counts(await questions(c.id)) };
    }));
    const threads = (await listJSON("threads")).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return json({ month, defaultMonth: defaultMonth(), months: await closeMonths(), stepColors: await stepColors(), stepRowFill: await stepRowFill(), clients: rows, threads, steps: await steps(), team: team().map(({ name, key, email }) => ({ name, key, email })) });
  }

  if (area === "close" && m === "POST") {
    const b = await req.json();
    const c = await getClient(b.clientId);
    if (!c) return err("Client not found", 404);
    return json(await saveClose(c, b.month, b));
  }

  if (area === "clients") {
    if (m === "POST") return json(await saveClient(await req.json()));
    if (m === "DELETE" && a1) {
      if (s.role !== "team") return err("Not allowed", 403);
      return (await deleteClient(a1)) ? json({ ok: true }) : err("Not found", 404);
    }
    if (m === "GET" && a1) {
      const c = await getClient(a1);
      if (!c) return err("Not found", 404);
      const seen = {};
      for (const ct of c.contacts) seen[ct.email] = (await db.getJSON(`seen/${ct.email}`))?.at || "";
      const month = okMonth(url.searchParams.get("month")) ? url.searchParams.get("month") : defaultMonth();
      return json({
        month, close: await getClose(c, month), reportOptions: REPORT_OPTIONS, reportPrefs: reportPrefs(c),
        client: c, questions: await questions(a1), files: await clientFiles(a1), reports: await reportList(a1),
        mail: (await db.getJSON(`clientmail/${a1}`)) || [], seen, nextReminder: nextReminder(await remCfg()), reminderDay: DAYS[(await remCfg()).day],
        portalUrl: baseUrl(req) + "/",
      });
    }
  }

  if (area === "questions") {
    if (m === "POST" && a1 === "bulk") {
      const b = await req.json();
      const c = await getClient(b.clientId);
      if (!c) return err("Client not found", 404);
      let n = 0;
      for (const qid of b.ids || []) {
        const key = `q/${c.id}/${qid}`;
        const q = await db.getJSON(key);
        if (!q) continue;
        if (b.action === "delete") { await db.del(key); n++; continue; }
        if (b.action === "send" && q.status === "draft") { q.status = "open"; q.sentAt = now(); }
        else if (b.action === "resolve") q.status = "resolved";
        else if (b.action === "reopen") q.status = q.sentAt || q.kind === "client" ? "open" : "draft";
        else if (b.action === "unsend" && q.status === "open") q.status = "draft";
        else continue;
        await db.setJSON(key, q); n++;
      }
      let mailed = null;
      if (b.action === "send" && b.notify && n && c.contacts.length) mailed = await notifyNewQuestions(req, c);
      return json({ changed: n, mailed });
    }
    if (m === "POST") {
      const b = await req.json();
      const c = await getClient(b.clientId);
      if (!c) return err("Client not found", 404);
      const added = await addQuestions(c.id, b.items, s.name, b.send ? "open" : "draft");
      let mailed = null;
      if (b.send && b.notify && added.length && c.contacts.length) mailed = await notifyNewQuestions(req, c);
      return json({ added: added.length, mailed });
    }
    const key = `q/${a1}/${a2}`;
    if (m === "DELETE") { await db.del(key); return json({ ok: true }); }
    if (m === "PATCH") {
      const q = await db.getJSON(key);
      if (!q) return err("Not found", 404);
      const b = await req.json();
      for (const f of ["status", "question", "description", "amount", "date", "account", "payee", "type", "split"]) if (f in b) q[f] = b[f];
      if (b.comment) (q.comments ||= []).push({ by: s.name, text: b.comment, at: now() });
      if (b.followUp) {
        q.thread.push({ by: s.name, text: b.followUp, at: now(), toClient: true });
        q.status = q.kind === "client" ? "answered" : "open";
        if (!q.sentAt) q.sentAt = now();
      }
      await db.setJSON(key, q);
      return json(q);
    }
  }

  if (area === "reports") {
    if (m === "GET" && a2) { const r = await db.getJSON(`reports/${a1}/${a2}`); if (r) delete r.gl; return json(r); }
    if (m === "POST") {
      const b = await req.json();
      if (!(await getClient(b.clientId))) return err("Client not found", 404);
      const { clientId, ...rest } = b;
      const r = await saveReport(clientId, rest, s.name);
      return json({ id: r.id, status: r.status });
    }
    if (m === "DELETE") { await db.del(`reports/${a1}/${a2}`); return json({ ok: true }); }
  }

  if (area === "threads") {
    if (m === "POST" && !a1) {
      const b = await req.json();
      const t = {
        id: id(), subject: (b.subject || "").slice(0, 140), clientId: b.clientId || "", from: s.key, to: b.to || "",
        status: "open", messages: [{ by: s.name, text: b.text || "", at: now() }], createdAt: now(), updatedAt: now(),
      };
      await db.setJSON(`threads/${t.id}`, t);
      return json(t);
    }
    if (m === "POST" && a1) {
      const t = await db.getJSON(`threads/${a1}`);
      if (!t) return err("Not found", 404);
      const b = await req.json();
      if (b.text) t.messages.push({ by: s.name, text: b.text, at: now() });
      if (b.status) t.status = b.status;
      if (b.text && !b.status) t.status = "open";
      t.updatedAt = now();
      await db.setJSON(`threads/${t.id}`, t);
      return json(t);
    }
    if (m === "DELETE" && a1) { await db.del(`threads/${a1}`); return json({ ok: true }); }
  }

  if (area === "settings") {
    if (m === "GET") return json({ steps: await steps(), stepColors: await stepColors(), stepRowFill: await stepRowFill(), templates: await getTemplates(), defaults: DEFAULT_TEMPLATES, mailOn: mailConfigured() });
    const b = await req.json();
    if (b.steps) await db.setJSON("settings/steps", b.steps.map(x => String(x).trim()).filter(Boolean));
    if (b.stepColors) await db.setJSON("settings/stepColors", b.stepColors);
    if (b.stepRowFill) await db.setJSON("settings/stepRowFill", b.stepRowFill);
    if (b.templates) await db.setJSON("settings/templates", b.templates);
    return json({ ok: true });
  }

  if (area === "logo" && m === "POST") {
    const buf = Buffer.from(await req.arrayBuffer());
    if (buf.length > 1e6) return err("Logo must be under 1 MB");
    await files.setBytes("branding/logo", buf, { type: req.headers.get("content-type") || "image/png" });
    await db.setJSON("settings/logo", { at: now() });
    return json({ ok: true });
  }

  if (area === "email") {
    const b = m === "POST" ? await req.json() : Object.fromEntries(url.searchParams);
    const c = await getClient(b.clientId);
    if (!c) return err("Client not found", 404);
    if (a1 === "preview") {
      const tpl = (await getTemplates())[b.key];
      const ct = c.contacts[0] || { first: "", email: "" };
      const vars = await emailVars(req, c, ct);
      vars.portal_link = "{{portal_link}}";
      return json({ subject: fill(tpl.subject, vars), body: fill(tpl.body, vars), to: c.contacts });
    }
    if (m === "POST") return json({ results: await sendTemplate(req, c, b.key, { subject: b.subject, body: b.body, to: b.to }) });
  }

  if (area === "reminders") {
    if (m === "GET") {
      const cfg = await remCfg();
      const cl = (await listJSON("clients")).filter(c => c.active !== false).sort((a, b) => a.name.localeCompare(b.name));
      const rlog = (await db.getJSON("remlog")) || [];
      const rows = [];
      for (const c of cl) {
        const mail = (await db.getJSON(`clientmail/${c.id}`)) || [];
        const last = mail.find(x => /reminder/i.test(x.template || ""))?.at || rlog.find(r => r.sent.some(x => x.clientId === c.id || x.client === c.name))?.at || null;
        rows.push({ id: c.id, name: c.name, open: (await openQs(c.id)).length, remindersOn: !!c.remindersOn, contacts: (c.contacts || []).map(x => x.email), last });
      }
      const tpl = (await getTemplates()).weekly_reminder;
      return json({ cfg, days: DAYS, next: nextReminder(cfg), mailOn: mailConfigured(), template: tpl, defaultTemplate: DEFAULT_TEMPLATES.weekly_reminder, clients: rows, log: (await db.getJSON("remlog")) || [] });
    }
    const b = await req.json().catch(() => ({}));
    if (a1 === "settings") {
      const cfg = await remCfg();
      if (typeof b.on === "boolean") cfg.on = b.on;
      if (Number.isInteger(b.day) && b.day >= 0 && b.day <= 6) cfg.day = b.day;
      if (Number.isInteger(b.hour) && b.hour >= 0 && b.hour <= 23) cfg.hour = b.hour;
      await db.setJSON("settings/reminders", cfg);
      if (b.template) { const T = await getTemplates(); T.weekly_reminder = { name: "Weekly reminder", subject: String(b.template.subject || ""), body: String(b.template.body || "") }; await db.setJSON("settings/templates", T); }
      return json({ cfg, next: nextReminder(cfg) });
    }
    if (a1 === "preview") {
      const c = await getClient(b.clientId);
      if (!c) return err("Client not found", 404);
      const ct = c.contacts?.[0] || { first: "", email: "" };
      const vars = await emailVars(req, c, ct, true);
      return json({ to: (c.contacts || []).map(x => x.email), subject: fill(b.subject, vars), body: fill(b.body, vars) });
    }
    if (a1 === "client") return json({ sent: await runWeeklyReminders(req, "manual", s.name || s.email, String(b.clientId || "")) });
    if (m === "POST" && !a1) return json({ sent: await runWeeklyReminders(req, "manual", s.name || s.email) });
  }

  return err("Not found", 404);
}

// ---------- API for Claude (x-api-key) ----------
async function handleExt(req, parts, m) {
  const key = process.env.HUB_API_KEY;
  if (!key || req.headers.get("x-api-key") !== key) return err("Bad API key", 401);
  const clients = await listJSON("clients");
  const find = name => clients.find(c => c.id === name || c.name.toLowerCase() === String(name || "").toLowerCase());
  if (parts[1] === "clients" && m === "GET") return json(clients.map(c => ({ id: c.id, name: c.name, status: c.status, assignee: c.assignee })));
  const b = await req.json();
  const c = find(b.client);
  if (!c) return err("Client not found: " + b.client, 404);
  if (parts[1] === "questions" && m === "POST")
    return json({ added: (await addQuestions(c.id, b.items, "Claude", b.send ? "open" : "draft")).length, status: b.send ? "sent" : "not sent — waiting for team review" });
  if (parts[1] === "reports" && m === "POST") {
    const { client, ...rest } = b;
    const r = await saveReport(c.id, rest, "Claude");
    return json({ id: r.id, status: r.status });
  }
  if (parts[1] === "status" && m === "POST") {
    const month = okMonth(b.month) ? b.month : defaultMonth();
    return json({ month, ...(await saveClose(c, month, { status: b.status, assignee: b.assignee, due: b.due, note: b.note })) });
  }
  if (parts[1] === "thread" && m === "POST") {
    const t = {
      id: id(), subject: b.subject || `${c.name}: question from Claude`, clientId: c.id, from: "claude", to: b.to || "jake",
      status: "open", messages: [{ by: "Claude", text: b.text || "", at: now() }], createdAt: now(), updatedAt: now(),
    };
    await db.setJSON(`threads/${t.id}`, t);
    return json({ ok: true, id: t.id });
  }
  return err("Not found", 404);
}

// Shared with the MCP connector (lib/mcp.mjs)
export { deleteClient, getClient, okMonth, stepColors, questions, reportList, saveClient, steps, addQuestions, saveReport, counts, clientFiles };

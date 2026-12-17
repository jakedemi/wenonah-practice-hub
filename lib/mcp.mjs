// MCP connector: lets Claude read and update the portal while you talk to it.
// Streamable HTTP transport (JSON responses), stateless. URL: https://<site>/mcp/<HUB_MCP_KEY>
import crypto from "node:crypto";
import { db, listJSON } from "./store.mjs";
import { reportPrefs, REPORT_OPTIONS, getClient, questions, reportList, saveClient, steps, addQuestions, saveReport, counts, clientFiles, team, getClose, saveClose, defaultMonth, okMonth } from "./app.mjs";
import { glLines, buildDetails, mergeLines, coverage } from "./reports.mjs";

const now = () => new Date().toISOString();
const id = () => Date.now().toString(36) + crypto.randomBytes(4).toString("hex");
const PROTOCOL = "2025-06-18";

// ---------- helpers ----------
class UserError extends Error {}
async function findClient(ref) {
  if (!ref) throw new UserError("Say which client (name or id).");
  const all = await listJSON("clients");
  const r = String(ref).trim().toLowerCase();
  const exact = all.find(c => c.id === ref || c.name.toLowerCase() === r);
  if (exact) return exact;
  const part = all.filter(c => c.name.toLowerCase().includes(r));
  if (part.length === 1) return part[0];
  if (part.length > 1) throw new UserError(`"${ref}" matches several clients: ${part.map(c => c.name).join(", ")}. Use the exact name.`);
  throw new UserError(`No client named "${ref}". Use list_clients to see the names.`);
}
const STATUS_WORDS = { draft: "not sent (team only)", open: "waiting on client", answered: "client responded", resolved: "resolved" };
function qOut(q) {
  const o = { id: q.id, kind: q.kind === "txn" ? "transaction" : q.kind === "other" ? "non-transaction" : "from client", status: STATUS_WORDS[q.status] || q.status, question: q.question };
  if (q.kind === "txn") Object.assign(o, { date: q.date, payee: q.payee, description: q.description, amount: q.amount, type: q.type, account: q.account, split: q.split });
  const convo = (q.thread || []).map(t => `${t.fromClient ? "Client" : "Us"} (${t.by}, ${String(t.at).slice(0, 10)}): ${t.fileId ? "[file] " : ""}${t.text}`);
  if (convo.length) o.conversation = convo;
  if (q.comments?.length) o.team_comments = q.comments.map(t => `${t.by}: ${t.text}`);
  if (q.answerFiles?.length) o.files = q.answerFiles.length;
  return o;
}
const qStatusFilter = s => ({ "not sent": "draft", draft: "draft", waiting: "open", open: "open", responded: "answered", answered: "answered", resolved: "resolved" }[String(s || "").toLowerCase()]);

// ---------- tools ----------
const TXN_ITEM = {
  type: "object",
  properties: {
    kind: { type: "string", enum: ["transaction", "non-transaction"], description: "Default transaction." },
    date: { type: "string", description: "YYYY-MM-DD" },
    payee: { type: "string" },
    description: { type: "string", description: "Original bank description, unchanged." },
    amount: { type: "string", description: "Positive number; use type to say money in or out." },
    type: { type: "string", description: "Expense, Deposit, Transfer, Check, Credit card credit" },
    account: { type: "string", description: "Bank/card account as in QuickBooks, e.g. 1000 - TD Checking (8678)" },
    split: { type: "string", description: "Current category, e.g. 9999 - Uncategorized Expense" },
    question: { type: "string", description: "Defaults to “What is this for?” for transactions. Required for non-transaction questions." },
  },
};

const TOOLS = [
  {
    name: "list_clients",
    description: "List clients in the Wenonah Bookkeeping portal with their close status, owner, due date and note for one close month (default: last month), plus question counts (not sent / waiting on client / client responded / questions from client).",
    inputSchema: { type: "object", properties: { month: { type: "string", description: "Close month YYYY-MM. Default: last month." }, include_inactive: { type: "boolean" } } },
    annotations: { readOnlyHint: true },
    async run(a) {
      const month = okMonth(a.month) ? a.month : defaultMonth();
      const all = (await listJSON("clients")).filter(c => a.include_inactive || c.active !== false).sort((x, y) => x.name.localeCompare(y.name));
      return Promise.all(all.map(async c => {
        const n = counts(await questions(c.id));
        const cl = await getClose(c, month);
        return { id: c.id, name: c.name, month, status: cl.status, owner: cl.assignee, due: cl.due, note: cl.note, not_sent: n.draft, waiting_on_client: n.open, client_responded: n.answered, from_client: n.fromClient, contacts: c.contacts.map(x => x.email) };
      }));
    },
  },
  {
    name: "get_client",
    description: "Everything about one client in the portal: status, contacts, questions with the full conversation (filterable by status), reports and recent files. Use it to pull client answers back into the close.",
    inputSchema: { type: "object", required: ["client"], properties: {
      client: { type: "string", description: "Client name or id" },
      question_status: { type: "string", enum: ["not sent", "waiting", "responded", "resolved", "all"], description: "Default: everything except resolved." },
    } },
    annotations: { readOnlyHint: true },
    async run(a) {
      const c = await findClient(a.client);
      let qs = await questions(c.id);
      const f = qStatusFilter(a.question_status);
      qs = a.question_status === "all" ? qs : f ? qs.filter(q => q.status === f) : qs.filter(q => q.status !== "resolved");
      const files = (await clientFiles(c.id)).slice(0, 20).map(x => ({ name: x.name, folder: x.folder, from_client: x.byClient, at: x.at.slice(0, 10) }));
      const month = defaultMonth(), cl = await getClose(c, month);
      return {
        id: c.id, name: c.name, close_month: month, status: cl.status, owner: cl.assignee, due: cl.due, review_url: cl.reviewUrl || null, due_rule: (c.dueDays === undefined ? 10 : c.dueDays) ? `${c.dueDays ?? 10} business days after month end` : null, note: cl.note, reminders: c.remindersOn,
        contacts: c.contacts.map(x => ({ name: [x.first, x.last].filter(Boolean).join(" "), email: x.email })),
        questions: qs.map(qOut),
        report_choices: (() => { const p = reportPrefs(c); return { include: p.include.map(k => REPORT_OPTIONS.find(o => o.key === k)?.label || k), months_in_pl_by_month: p.months, year_end_package: p.yearEnd, red_flags: p.flags, note: p.note }; })(),
        reports: (await reportList(c.id)).map(r => ({ id: r.id, title: r.title, period: r.period, status: r.status, reports: r.names })),
        recent_files: files,
      };
    },
  },
  {
    name: "add_questions",
    description: "Add transaction or non-transaction questions to a client's portal. They arrive as “not sent” so the team can review them first, unless send_now is true (then the client sees them immediately). Never emails the client; the team sends emails from the portal.",
    inputSchema: { type: "object", required: ["client", "items"], properties: {
      client: { type: "string" }, items: { type: "array", items: TXN_ITEM }, send_now: { type: "boolean", description: "Default false." },
    } },
    async run(a) {
      const c = await findClient(a.client);
      const items = (a.items || []).map(i => ({ ...i, kind: i.kind === "non-transaction" ? "other" : "txn" }));
      const added = await addQuestions(c.id, items, "Claude", a.send_now ? "open" : "draft");
      return { client: c.name, added: added.length, status: a.send_now ? "sent to client" : "not sent — waiting for team review", ids: added.map(q => q.id) };
    },
  },
  {
    name: "update_questions",
    description: "Change the status of questions: send (not sent → client sees it), resolve, reopen, unsend (pull back to not sent), or delete. Never emails the client.",
    inputSchema: { type: "object", required: ["client", "question_ids", "action"], properties: {
      client: { type: "string" }, question_ids: { type: "array", items: { type: "string" } },
      action: { type: "string", enum: ["send", "resolve", "reopen", "unsend", "delete"] },
    } },
    annotations: { destructiveHint: true },
    async run(a) {
      const c = await findClient(a.client);
      let changed = 0; const skipped = [];
      for (const qid of a.question_ids || []) {
        const key = `q/${c.id}/${qid}`, q = await db.getJSON(key);
        if (!q) { skipped.push(qid); continue; }
        if (a.action === "delete") { await db.del(key); changed++; continue; }
        if (a.action === "send" && q.status === "draft") Object.assign(q, { status: "open", sentAt: now() });
        else if (a.action === "resolve") q.status = "resolved";
        else if (a.action === "reopen") q.status = q.sentAt || q.kind === "client" ? "open" : "draft";
        else if (a.action === "unsend" && q.status === "open") q.status = "draft";
        else { skipped.push(qid); continue; }
        await db.setJSON(key, q); changed++;
      }
      return { client: c.name, action: a.action, changed, skipped };
    },
  },
  {
    name: "reply_to_question",
    description: "Write on one question. to_client=true posts a follow-up the client sees in the portal (and reopens it as waiting on client); otherwise it adds a team-only comment.",
    inputSchema: { type: "object", required: ["client", "question_id", "message"], properties: {
      client: { type: "string" }, question_id: { type: "string" }, message: { type: "string" }, to_client: { type: "boolean", description: "Default false (team-only comment)." },
    } },
    async run(a) {
      const c = await findClient(a.client);
      const key = `q/${c.id}/${a.question_id}`, q = await db.getJSON(key);
      if (!q) throw new UserError("Question not found. Use get_client to see question ids.");
      if (a.to_client) {
        q.thread.push({ by: "Wenonah Bookkeeping", text: a.message, at: now(), toClient: true });
        q.status = q.kind === "client" ? "answered" : "open";
        if (!q.sentAt) q.sentAt = now();
      } else (q.comments ||= []).push({ by: "Claude", text: a.message, at: now() });
      await db.setJSON(key, q);
      return { ok: true, visible_to_client: !!a.to_client, status: STATUS_WORDS[q.status] };
    },
  },
  {
    name: "set_client_status",
    description: "Update a client on the board for one close month (default: last month): close step, owner (jake/jia), due date (YYYY-MM-DD), note, or the link to Jake's close review page. When a close review is finished, pass review_url (the review page link): it shows in the board's Review column and, unless you also pass status, moves the client to the 'Ready for Jake' step.",
    inputSchema: { type: "object", required: ["client"], properties: {
      client: { type: "string" }, month: { type: "string", description: "Close month YYYY-MM. Default: last month." }, status: { type: "string", description: "One of the close steps (see list_close_steps)." },
      owner: { type: "string" }, due: { type: "string" }, note: { type: "string" },
      review_url: { type: "string", description: "https link to the close review page for this client and month. Empty string removes it." },
    } },
    async run(a) {
      const c = await findClient(a.client);
      const st = await steps();
      if (a.status && !st.includes(a.status)) {
        const m = st.find(s => s.toLowerCase().includes(a.status.toLowerCase()));
        if (!m) throw new UserError(`Unknown status. Close steps: ${st.join(" | ")}`);
        a.status = m;
      }
      const owners = team().map(t => t.key);
      if (a.owner && !owners.includes(a.owner.toLowerCase())) throw new UserError(`Owner must be one of: ${owners.join(", ")}`);
      const month = okMonth(a.month) ? a.month : defaultMonth();
      if (a.review_url !== undefined && a.review_url && !/^https:\/\/\S+$/.test(a.review_url.trim())) throw new UserError("review_url must be an https:// link");
      if (a.review_url && !a.status) a.status = st.find(x => /ready for jake/i.test(x)) || st.find(x => /review|ready/i.test(x)) || undefined;
      const r = await saveClose(c, month, { status: a.status, assignee: a.owner?.toLowerCase(), due: a.due, note: a.note, reviewUrl: a.review_url });
      return { client: c.name, month, status: r.status, owner: r.assignee, due: r.due, note: r.note, review_url: r.reviewUrl || null };
    },
  },
  {
    name: "list_close_steps",
    description: "The close steps (board statuses) in order.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
    async run() { return await steps(); },
  },
  {
    name: "add_client",
    description: "Add a new client to the portal with its contacts (they sign in with these emails).",
    inputSchema: { type: "object", required: ["name"], properties: {
      name: { type: "string" }, owner: { type: "string" },
      due_days: { type: "integer", description: "Close is due this many business days after month end (e.g. 5 or 10). Default 10." },
      contacts: { type: "array", items: { type: "object", required: ["email"], properties: { first: { type: "string" }, last: { type: "string" }, email: { type: "string" } } } },
    } },
    async run(a) {
      const all = await listJSON("clients");
      if (all.some(c => c.name.toLowerCase() === a.name.toLowerCase())) throw new UserError("A client with that name already exists.");
      const c = await saveClient({ name: a.name, contacts: a.contacts || [], ...(a.owner ? { assignee: a.owner.toLowerCase() } : {}), ...(a.due_days ? { dueDays: a.due_days } : {}) });
      return { id: c.id, name: c.name, contacts: c.contacts.map(x => x.email) };
    },
  },
  {
    name: "post_report_package",
    description: "Post financial reports to a client's portal (Financials tab). Include exactly the reports in the client's report_choices from get_client. Pass the QuickBooks connector's report results as they came back (reports_balance_sheet, reports_profit_and_loss, reports_run AgedReceivables/AgedPayables). ALWAYS also pass a GeneralLedger result (reports_run GeneralLedger with NO columns argument, so amounts come back; or the compact { lines: { account_id: [[date, type, num, name, memo, amount]] } } form) covering every period shown, so clients can click any number to see the transactions behind it; Jake expects every number to be clickable. If the GL is too big for one call, post the package first and then send the GL in pieces (for example one month or a few accounts at a time) with add_report_detail. The result's clickable field says how many numbers can be clicked out of how many there are. Lands as a draft for the team to publish unless publish is true.",
    inputSchema: { type: "object", required: ["client", "title", "period", "reports"], properties: {
      client: { type: "string" },
      title: { type: "string", description: "Shown to the client, e.g. November 2026 or 2026 Year-End" },
      period: { type: "string", description: "YYYY-MM for a month, YYYY for a year" },
      kind: { type: "string", enum: ["monthly", "annual"] },
      note: { type: "string", description: "Optional short note shown above the reports." },
      reports: { type: "array", items: { type: "object", required: ["title", "report"], properties: {
        title: { type: "string" }, subtitle: { type: "string" },
        report: { type: "object", description: "The connector's report result: an object with columns and rows." },
      } } },
      general_ledger: { type: "object", description: "Optional GeneralLedger result (columns + rows) for click-through detail." },
      auto_flags: { type: "boolean", description: "Default true when the client's red_flags choice is on: shade in red any expense line in a by-month P&L whose latest month is well above its usual level." },
      flags: { type: "object", description: "Extra red flags the client sees: {\"<report title>\": {\"<row id>|<column key>\": \"short plain-English note\"}}. ONLY unusual spending or something the client should know about their business. NEVER bookkeeping issues: no reconciliation status, uncategorized items, errors or fixes." },
      notices: { type: "array", items: { type: "string" }, description: "Short red notices above the reports, e.g. “We're missing your November Chase statement (8678).” Only for things the client needs to send or know; never internal bookkeeping problems." },
      publish: { type: "boolean", description: "Default false: saved as a draft for review." },
    } },
    async run(a) {
      const c = await findClient(a.client);
      const lines = a.general_ledger ? glLines(a.general_ledger.structuredContent || a.general_ledger) : {};
      const reports = (a.reports || []).map(r => {
        const rep = r.report?.structuredContent || r.report;
        if (!rep?.columns || !rep?.rows) throw new UserError(`Report "${r.title}" needs the connector's columns and rows.`);
        return { title: r.title, subtitle: r.subtitle || "", report: { columns: rep.columns, rows: rep.rows, meta: rep.meta || {} }, details: buildDetails(rep, lines), flags: (a.flags || {})[r.title] || {} };
      });
      const auto = a.auto_flags ?? reportPrefs(c).flags;
      const pkg = await saveReport(c.id, { title: a.title, period: a.period, kind: a.kind || (String(a.period).length === 4 ? "annual" : "monthly"), note: a.note || "", notices: a.notices || [], auto_flags: auto, status: a.publish ? "published" : "draft", reports, gl: lines }, "Claude");
      const cov = reports.map(r => coverage(r.report, r.details)), have = cov.reduce((t, x) => t + x.have, 0), total = cov.reduce((t, x) => t + x.total, 0);
      return { client: c.name, id: pkg.id, status: pkg.status, reports: reports.map(r => r.title), clickable: `${have} of ${total} numbers`,
        ...(have < total ? { next_step: `Numbers without detail can't be clicked yet. Call add_report_detail with report_id "${pkg.id}" and a GeneralLedger result covering the missing accounts/periods (it can be sent in pieces).` } : {}),
        red_flags: pkg.reports.reduce((s, r) => s + Object.keys(r.flags || {}).length, 0) };
    },
  },
  {
    name: "add_report_detail",
    description: "Add click-through transaction detail to a report package already in the portal, from a QuickBooks GeneralLedger result (reports_run GeneralLedger). Can be called several times with pieces of the GL (a month, a quarter, or some accounts at a time); pieces are merged and duplicates dropped. Returns how many numbers are now clickable.",
    inputSchema: { type: "object", required: ["client", "report_id", "general_ledger"], properties: {
      client: { type: "string" }, report_id: { type: "string" },
      general_ledger: { type: "object", description: "GeneralLedger result (columns + rows) as the QuickBooks connector returned it, or compact: { lines: { \"<account id>\": [[date, type, num, name, memo, amount], ...] } }. Dates YYYY-MM-DD or MM/DD/YYYY. Memo text after ' | ' (team notes) is never shown to clients." },
    } },
    async run(a) {
      const c = await findClient(a.client);
      const key = `reports/${c.id}/${a.report_id}`;
      const pkg = await db.getJSON(key);
      if (!pkg) throw new UserError("Report not found. Use get_client to see report ids.");
      const gl = mergeLines(pkg.gl || {}, glLines(a.general_ledger.structuredContent || a.general_ledger));
      const reports = pkg.reports.map(r => ({ ...r, details: buildDetails(r.report, gl) }));
      await saveReport(c.id, { id: pkg.id, reports, gl }, "Claude");
      const cov = reports.map(r => coverage(r.report, r.details));
      const off = cov.reduce((t, x) => t + x.off, 0);
      return { report: pkg.title, clickable: `${cov.reduce((t, x) => t + x.have, 0)} of ${cov.reduce((t, x) => t + x.total, 0)} numbers`,
        not_adding_up: off, ...(off ? { warning: `${off} clickable numbers don't match their detail; the books may have changed since the package was posted. Repost the package with fresh reports.` } : {}) };
    },
  },
  {
    name: "set_report_status",
    description: "Publish, unpublish or delete a report package already in the portal.",
    inputSchema: { type: "object", required: ["client", "report_id", "action"], properties: {
      client: { type: "string" }, report_id: { type: "string" }, action: { type: "string", enum: ["publish", "unpublish", "delete"] },
    } },
    annotations: { destructiveHint: true },
    async run(a) {
      const c = await findClient(a.client);
      const key = `reports/${c.id}/${a.report_id}`;
      if (!(await db.getJSON(key))) throw new UserError("Report not found. Use get_client to see report ids.");
      if (a.action === "delete") { await db.del(key); return { deleted: true }; }
      const r = await saveReport(c.id, { id: a.report_id, status: a.action === "publish" ? "published" : "draft" }, "Claude");
      return { title: r.title, status: r.status };
    },
  },
  {
    name: "list_team_notes",
    description: "Internal questions between Jake and Jia (the Ask tab). Clients never see these.",
    inputSchema: { type: "object", properties: { open_only: { type: "boolean", description: "Default true." }, to: { type: "string" }, client: { type: "string" } } },
    annotations: { readOnlyHint: true },
    async run(a) {
      let ts = await listJSON("threads");
      if (a.open_only !== false) ts = ts.filter(t => t.status === "open");
      if (a.to) ts = ts.filter(t => t.to === a.to.toLowerCase());
      if (a.client) { const c = await findClient(a.client); ts = ts.filter(t => t.clientId === c.id); }
      const names = Object.fromEntries((await listJSON("clients")).map(c => [c.id, c.name]));
      return ts.sort((x, y) => y.updatedAt.localeCompare(x.updatedAt)).map(t => ({ id: t.id, subject: t.subject, client: names[t.clientId] || "", to: t.to, status: t.status, messages: t.messages.map(m => `${m.by}: ${m.text}`) }));
    },
  },
  {
    name: "post_team_note",
    description: "Start an internal question/note for Jake or Jia (Ask tab), optionally tied to a client, or reply to an existing one with note_id. mark_done closes it.",
    inputSchema: { type: "object", properties: {
      note_id: { type: "string", description: "Reply to this note instead of starting a new one." },
      to: { type: "string", description: "jake or jia (new notes)" }, client: { type: "string" },
      subject: { type: "string" }, text: { type: "string" }, mark_done: { type: "boolean" },
    } },
    async run(a) {
      if (a.note_id) {
        const t = await db.getJSON(`threads/${a.note_id}`);
        if (!t) throw new UserError("Note not found.");
        if (a.text) t.messages.push({ by: "Claude", text: a.text, at: now() });
        t.status = a.mark_done ? "done" : "open"; t.updatedAt = now();
        await db.setJSON(`threads/${t.id}`, t);
        return { id: t.id, status: t.status };
      }
      if (!a.text) throw new UserError("Add text.");
      const c = a.client ? await findClient(a.client) : null;
      const t = { id: id(), subject: (a.subject || a.text.slice(0, 60)).slice(0, 140), clientId: c?.id || "", from: "claude", to: (a.to || "jake").toLowerCase(), status: "open", messages: [{ by: "Claude", text: a.text, at: now() }], createdAt: now(), updatedAt: now() };
      await db.setJSON(`threads/${t.id}`, t);
      return { id: t.id, to: t.to, client: c?.name || "" };
    },
  },
];

const INSTRUCTIONS = `Wenonah Bookkeeping's client portal and team board. Use it to post client questions after a close (as "not sent" for team review unless asked to send), read client answers back into the books, post monthly or annual financials from the QuickBooks connector's report results, update a client's close status, and leave internal notes for Jake or Jia. Transaction questions use the template "What is this for?" and keep the original bank description. This connector never emails clients.`;

// ---------- JSON-RPC over HTTP ----------
const rpc = (idv, result) => ({ jsonrpc: "2.0", id: idv, result });
const rpcErr = (idv, code, message) => ({ jsonrpc: "2.0", id: idv, error: { code, message } });

async function dispatch(msg) {
  const { id: idv, method, params = {} } = msg;
  if (idv === undefined || idv === null) return null; // notification
  if (method === "initialize")
    return rpc(idv, { protocolVersion: params.protocolVersion || PROTOCOL, capabilities: { tools: { listChanged: false } }, serverInfo: { name: "wenonah-bookkeeping-portal", version: "1.0.0" }, instructions: INSTRUCTIONS });
  if (method === "ping") return rpc(idv, {});
  if (method === "tools/list") return rpc(idv, { tools: TOOLS.map(({ run, ...t }) => t) });
  if (method === "tools/call") {
    const tool = TOOLS.find(t => t.name === params.name);
    if (!tool) return rpcErr(idv, -32602, "Unknown tool: " + params.name);
    try {
      const out = await tool.run(params.arguments || {});
      return rpc(idv, { content: [{ type: "text", text: JSON.stringify(out, null, 1) }], structuredContent: Array.isArray(out) ? { items: out } : out });
    } catch (e) {
      return rpc(idv, { content: [{ type: "text", text: e instanceof UserError ? e.message : "Error: " + e.message }], isError: true });
    }
  }
  if (method === "resources/list") return rpc(idv, { resources: [] });
  if (method === "prompts/list") return rpc(idv, { prompts: [] });
  return rpcErr(idv, -32601, "Method not found: " + method);
}

export async function handleMcp(req) {
  const key = process.env.HUB_MCP_KEY;
  const url = new URL(req.url);
  const given = url.pathname.split("/")[2] || (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!key || key.length < 24 || given !== key) return new Response(JSON.stringify({ error: "Not found" }), { status: 404, headers: { "content-type": "application/json" } });
  if (req.method === "GET") return new Response("Method not allowed", { status: 405, headers: { allow: "POST" } });
  if (req.method === "DELETE") return new Response(null, { status: 204 });
  if (req.method !== "POST") return new Response(null, { status: 405 });
  let body;
  try { body = await req.json(); } catch { return Response.json(rpcErr(null, -32700, "Parse error"), { status: 400 }); }
  const msgs = Array.isArray(body) ? body : [body];
  const out = (await Promise.all(msgs.map(dispatch))).filter(Boolean);
  if (!out.length) return new Response(null, { status: 202 });
  return new Response(JSON.stringify(Array.isArray(body) ? out : out[0]), { headers: { "content-type": "application/json" } });
}

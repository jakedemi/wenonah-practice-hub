// Email: sends through Google Workspace SMTP as jake@wenonahbk.com (shows in his Sent folder).
import nodemailer from "nodemailer";
import { db } from "./store.mjs";

export const DEFAULT_TEMPLATES = {
  magic_link: {
    name: "Sign-in link",
    subject: "Your Wenonah Bookkeeping portal link",
    body: "Hi {{first_name}},\n\nHere is your secure link to the Wenonah Bookkeeping portal:\n\n{{link}}\n\nThe link works for 30 minutes. No password needed.\n\nJake Demi\nWenonah Bookkeeping",
  },
  new_questions: {
    name: "New questions",
    subject: "{{client_name}}: {{open_count}} questions for you",
    body: "Hi {{first_name}},\n\nWe're working on your books and have {{open_count}} questions for you. Most take a few seconds — just a quick note on what each one was for.\n\n{{questions_list}}\n\nAnswer here: {{portal_link}}\n\nThank you,\nJake Demi\nWenonah Bookkeeping",
  },
  weekly_reminder: {
    name: "Weekly reminder",
    subject: "Reminder: {{open_count}} open questions for {{client_name}}",
    body: "Hi {{first_name}},\n\nFriendly reminder: there are still {{open_count}} open questions in your portal. We can't finish your month until these are answered.\n\n{{questions_list}}\n\nAnswer them here (no password needed):\n{{portal_link}}\n\nThank you,\nJake Demi\nWenonah Bookkeeping",
  },
  financials_ready: {
    name: "Financials ready",
    subject: "{{client_name}}: your financials are ready",
    body: "Hi {{first_name}},\n\nYour financials for the month are ready in your portal under Financials.\n\n{{portal_link}}\n\nLet me know if you have any questions.\n\nJake Demi\nWenonah Bookkeeping",
  },
  document_request: {
    name: "Document request",
    subject: "{{client_name}}: documents needed",
    body: "Hi {{first_name}},\n\nCould you upload the following to your portal under Files?\n\n- \n\n{{portal_link}}\n\nThank you,\nJake Demi\nWenonah Bookkeeping",
  },
};

export async function getTemplates() {
  const saved = (await db.getJSON("settings/templates")) || {};
  return { ...DEFAULT_TEMPLATES, ...saved };
}

export function fill(text, vars) {
  return String(text).replace(/\{\{(\w+)\}\}/g, (_, k) => (vars[k] ?? ""));
}

let transport = null;
export function mailConfigured() {
  return !!(process.env.SMTP_USER && process.env.SMTP_PASS);
}

// Plain-text body -> simple HTML. A portal sign-in link on its own line becomes a button instead of a long raw URL.
function toHtml(text) {
  const esc = t => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const lines = String(text || "").split("\n").map(line => {
    const t = line.trim();
    if (/^https?:\/\/\S+\/auth\?t=\S+$/.test(t))
      return `<a href="${esc(t)}" style="display:inline-block;background:#1E4D33;color:#ffffff;text-decoration:none;font-weight:600;padding:11px 22px;border-radius:8px;margin:4px 0">Open your portal</a>`;
    return esc(line).replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" style="color:#1E4D33">${u}</a>`);
  });
  return `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1f2937">${lines.join("<br>")}</div>`;
}

export { toHtml };
export async function sendMail({ to, subject, text, replyTo }) {
  const entry = { to, subject, text, at: new Date().toISOString() };
  if (!mailConfigured()) {
    // Staging without SMTP: log only.
    entry.status = "not_sent_no_smtp";
    await logMail(entry);
    return { sent: false, reason: "SMTP not configured" };
  }
  if (!transport) {
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST || "smtp.gmail.com",
      port: Number(process.env.SMTP_PORT || 465),
      secure: (process.env.SMTP_PORT || "465") === "465",
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
  const from = process.env.MAIL_FROM || `Jake Demi <${process.env.SMTP_USER}>`;
  await transport.sendMail({ from, to, subject, text, html: toHtml(text), replyTo: replyTo || process.env.SMTP_USER });
  entry.status = "sent";
  await logMail(entry);
  return { sent: true };
}

async function logMail(entry) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  await db.setJSON(`maillog/${id}`, { id, ...entry });
}

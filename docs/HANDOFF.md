# Wenonah Bookkeeping portal — handoff for Jim

This is a complete, working rebuild of the firm portal (formerly "Practice Hub"; it is now simply branded Wenonah Bookkeeping): a team board plus a Double-style client portal. One link works on desktop and phone. It runs entirely on Netlify (Functions + Blobs). There's no database to set up and nothing to pay per client.

**This replaces the current staging code.** Save a copy of the existing source before you deploy over it.

## What's in it

**Team side (`/team`)**: Jake and Jia sign in here.
- **Board**: a spreadsheet-style grid with row numbers, column letters and gridlines. It shows every client with its close step, owner, due date and note, plus question counts (not sent / waiting / responded / from client). A **Close month** dropdown at the top switches months. Each client keeps its own status, owner, due date and note **per month**, and the default is last month (the close in progress). Changes save as soon as you make them.
- **Ask**: questions between Jake and Jia, optionally tied to a client. Open items addressed to you show as a red count and a banner on the board.
- **Client page**: laid out like Double's client panel.
  - **Client communication**:
    - *Transaction questions* and *Non-transaction questions* tables with Double's columns (Date, Vendor/Payee, Description, Type, Account, Split, Amount, Comments, Question, Files).
    - Status filters: Not sent / Waiting on client / Client responded / Resolved.
    - Select rows, then **Send to client** (optionally emailing "New questions"), Mark resolved, Pull back, or Delete.
    - Expand a row (›) to edit the question, see the conversation, send a follow-up, or add team-only comments.
    - *Questions from client* are the questions clients ask through "Questions for Us".
  - **Client uploads**: folders and files.
  - **Reports**: report packages Claude posted. Preview, Publish/Unpublish, or upload a PDF report.
  - **Portal settings**: portal link, email reminders on/off, next reminder date, and contacts (first/last/email/last seen/preview).
  - **Message client**: send a template email.
  - **Email history**: what was sent and when.
  - **Team notes**: Ask threads for this client.
  - **Preview portal**: opens the client's portal exactly as they see it.
- **Board**: click a column header to sort (click again to reverse); drag the edge of a header to resize, double-click the edge to reset. Sort and widths are remembered per browser.
- **Due dates**: each client has a due rule ("N business days after month end", set next to the date on the client page; default 10). Every month's due date fills in from it automatically, skipping weekends and major US holidays. Typing a different date changes that one month only (shown in bold).
- **Reminders** (a tab on each client): on/off for that client, when the next one goes out, send now, the email with a live preview for that client, and that client's reminder history. The day and time (Eastern) for everyone is in Settings → Weekly reminders.
- **Settings**: logo, close steps (name, color, and whether the status fills the whole row; "Sent to client" fills green by default), and email templates.
- **Default close steps**: Waiting on statements → Documents saved → Claude in progress → Ready for Jake → Sent to client.
- **Report choices per client** (Reports tab): which reports they get, how many months in the P&L by month, red flags on/off, and the year-end package. Claude reads these through the connector (`get_client` → `report_choices`).
- **Red flags clients see**: only unusual spending (an expense line well above its usual monthly level is shaded red, and tapping it shows why plus the transactions) and red notices like a missing statement. Bookkeeping issues such as reconciliations, uncategorized items or fixes are never shown to clients.

**Client portal (`/portal`)**: built to look like Double's portal, so clients aren't thrown off by the switch.
- Grey header bar with the logo on the left. On the right, the client name and open-question count; it opens a menu to switch company or sign out.
- Tabs: **Dashboard** (drop zone, yellow "Action required" box, Financial Reports list, "Need something from us? Ask us a question"), **Financials**, **Transaction Questions**, **Non-transaction Questions**, **Questions for Us**, **Files**.
- Questions only appear after the team sends them. Anything "Not sent" stays invisible to the client.
- **Financials**: each report package opens as tabs (e.g. Balance Sheet · P&L by Month · A/R Aging). Underlined numbers open the transactions behind them. **Download PDF** prints the whole package (cover page plus one report per page, landscape). On a phone, use Share → Save as PDF from the print screen.
- Phone layout is built in. Inputs use 16px text so iPhones don't zoom.

**Question flow (same as Double):** Not sent → Waiting on client → Client responded → Resolved. Claude's questions arrive as **Not sent** so the team can review them first.

**Email**
- Sent through Google Workspace SMTP as jake@wenonahbk.com.
- Every email link is a personal one-click sign-in link that's valid for 7 days.
- Weekly reminders go out on the day and hour set on the Reminders page (default Monday 9am Eastern) to active clients with questions *waiting on them*. The scheduled function `weekly-reminders.mjs` runs every hour and only sends at that hour, once per day.

## Reports from QuickBooks (via Claude)

The hub doesn't connect to QuickBooks itself. Claude pulls the reports through the QuickBooks connector and posts them here, so there are no Intuit keys to manage in Netlify. The report format **is the connector's own report JSON**, so nothing gets retyped.

Typical monthly package:
- Balance Sheet compared with last month: `reports_balance_sheet` with `compare.prior_period`
- P&L by month for the last 4–5 months: `reports_profit_and_loss` with `summarize_by: Month`
- A/R and/or A/P Aging Summary if the client uses them: `reports_run` `AgedReceivables` / `AgedPayables`

Typical annual package:
- P&L vs prior year (`compare.prior_year`)
- P&L by month for the whole year
- Year-end balance sheet

Click-through detail comes from a `GeneralLedger` run over the same period (columns `tx_date, txn_type, doc_num, name, memo, subt_nat_amount`). Claude saves each result to a .json file and runs:

```bash
python tools/build_package.py --client "Coats Painting" --title "November 2026" --period 2026-11 \
  --report "Balance Sheet|As of November 30, 2026 compared with October 31, 2026|bs.json" \
  --report "Profit and Loss by Month|July – November 2026|pl.json" \
  --report "A/R Aging Summary|As of November 30, 2026|ar.json" \
  --gl gl.json --out pkg.json --post https://portal.wenonahbk.com --key $HUB_API_KEY
```

The package lands under **Reports** as a **Draft**. Jake previews it and clicks **Publish**, and the client then sees it under Financials and on their Dashboard. Add `--publish` to skip the draft step. Packages must stay under 5.5 MB; for a full year of GL detail on a busy client, drill into fewer accounts.

## Deploy

```bash
npm install
netlify link            # choose the existing "Wenonah Practice Hub" staging site
netlify deploy --build  # draft URL first; test it
netlify deploy --build --prod
```

Netlify Blobs needs no setup. The functions are in `netlify/functions/` (`api.mjs` and the scheduled `weekly-reminders.mjs`), and all the logic is in `lib/`.

## Environment variables (Netlify → Site configuration → Environment variables)

| Variable | Value |
|---|---|
| `TEAM_USERS` | `jake@wenonahbk.com:Jake:admin,jia@wenonahbk.com:Jia:staff` (format: email:name:role; add people with a comma) |
| `SMTP_USER` | `jake@wenonahbk.com` |
| `SMTP_PASS` | A Google **app password** for jake@wenonahbk.com (see below) |
| `MAIL_FROM` | `Jake Demi <jake@wenonahbk.com>` (optional) |
| `SITE_URL` | The live URL, e.g. `https://portal.wenonahbk.com` (optional; Netlify's URL is used otherwise) |
| `HUB_API_KEY` | A long random string; Claude uses it to post questions (see below) |
| `HUB_MCP_KEY` | Long random string (24+ characters) for the Claude connector URL; see below |
| `DEV_SHOW_LINKS` | `true` **on staging only**: the login page shows the sign-in link on screen so you can test without email. Remove it for production. |

**Google app password:** Google Account for jake@wenonahbk.com → Security → 2-Step Verification (must be on) → App passwords → create one named "Practice Hub" → paste the 16 characters into `SMTP_PASS`. If the Workspace admin console blocks app passwords, turn them on under Security → Authentication.

Until `SMTP_USER`/`SMTP_PASS` are set, nothing is sent. Emails are only logged, and the app says "Not connected".

## Custom domain

**Jake chose `portal.wenonahbk.com`.** Use option A.

**A. `portal.wenonahbk.com` (recommended, free).** Uses the domain Jake already owns and emails from, so clients see the same name in the email and the link.
1. Netlify → the site → Domain management → **Add a domain** → enter `portal.wenonahbk.com` → Verify → Add.
2. Wherever wenonahbk.com's DNS lives (the registrar or Google/Squarespace domains), add a **CNAME** record: host `portal`, value `<the-site-name>.netlify.app`.
3. Wait for Netlify to show the domain as active and issue the HTTPS certificate (minutes to a few hours).
4. Set `SITE_URL=https://portal.wenonahbk.com` and redeploy so email links use it.

**B. A new domain such as `wenonahbkportal.com`.** Easiest is Netlify → Domains → **Buy a new domain**; Netlify then sets up DNS and HTTPS by itself. Then set `SITE_URL` and redeploy. (If it's bought elsewhere, follow Netlify's "external DNS" steps for an apex domain.)

Don't touch the existing records for wenonahbk.com's website or email (MX, SPF, DKIM); only add the one CNAME.

## Go-live checklist

1. Deploy to production with the env vars above (no `DEV_SHOW_LINKS`).
2. Add the custom domain and set `SITE_URL`.
3. Email: create the Google app password and set `SMTP_USER`/`SMTP_PASS`. Settings → Email should say Connected.
4. In Settings → Weekly reminders, **turn automatic reminders off** until the pilot clients are live.
5. Test: Jake and Jia sign in by magic link; create a test client with Jake's personal email; send a question, answer it from a phone, upload a file, post and publish a report, use a client's Reminders tab → Send reminder now.
6. Connect Claude: Claude → Settings → Connectors → Add custom connector → `https://<domain>/mcp/<HUB_MCP_KEY>`.
7. Pilot: 3–5 real clients for one close alongside Double. Then turn reminders back on, move the rest, and keep Double one more month.

## Claude connector (MCP)

The portal has its own connector, so Claude can work in it during a conversation. For example: "post Maple Street's open questions," "what did Rachel answer?", "publish November's financials," "move Summit to Waiting on client," "leave Jia a note."

**Setup (once):**
1. In Netlify, add `HUB_MCP_KEY`: a long random string (at least 24 characters, e.g. the output of `openssl rand -hex 24`).
2. In Claude, add a custom connector with the URL `https://<your portal domain>/mcp/<HUB_MCP_KEY>`.
3. Treat that URL like a password. Anyone who has it can read and change the portal, so only Jake adds it. If it ever leaks, change `HUB_MCP_KEY` in Netlify and update the connector.

**Tools:**
- `list_clients`
- `get_client`: questions with the full conversation, reports and recent files.
- `add_questions`: arrive as Not sent unless `send_now`.
- `update_questions`: send / resolve / reopen / unsend / delete.
- `reply_to_question`: a follow-up the client sees, or a team-only comment.
- `set_client_status`: for a close month (`month: "YYYY-MM"`, default last month); `list_clients` takes `month` too.
- `list_close_steps`
- `add_client`
- `post_report_package`: takes the QuickBooks connector's report results as they came back. An optional GeneralLedger result makes every number clickable. Lands as a draft unless `publish`.
- `set_report_status`
- `list_team_notes`
- `post_team_note`

The connector **never emails clients**. Emails still go out only from the portal (Message client, the "email them" box when sending questions, and the weekly reminders).

The code is in `lib/mcp.mjs` (Streamable HTTP, stateless JSON responses) and `netlify/functions/mcp.mjs`. Tested with the official MCP SDK client.

## API for Claude

All requests send the header `x-api-key: <HUB_API_KEY>`. `client` can be the exact client name or its id.

```
GET  /api/ext/clients
POST /api/ext/questions  {"client":"Coats Painting","items":[{"date":"2026-11-09","payee":"J Smith","description":"ZELLE TO J SMITH","type":"Expense","account":"1000 - Checking (4471)","split":"9999 - Uncategorized Expense","amount":"500"},{"kind":"other","question":"Did you buy any equipment?"}]}
                         (add "send": true to skip "Not sent" and post straight to the client)
POST /api/ext/reports    report package — see tools/build_package.py
POST /api/ext/status     {"client":"Coats Painting","status":"Claude done – team review","assignee":"jia","note":"3 Qs posted"}
POST /api/ext/thread     {"client":"Coats Painting","to":"jake","subject":"...","text":"..."}
```

Transaction questions default to "What is this for?". API questions arrive as **Not sent** unless `send: true` is given. They never email the client on their own.

## Test locally

```bash
npm install && npm run local   # http://localhost:8888, data saved in ./.localdata
```

Sign-in links appear on the login screen. Local API key: `local-test-key`.

## Limits and notes

- Uploads are capped at 5.5 MB per file (Netlify function body limit). Bigger statements should be split or emailed.
- The board is built for about 60 clients. Each board load reads every client's questions, which is fine at this size.
- Two people editing the same question at the same second: the last save wins.
- Not built yet: the hub pulling Uncategorized transactions from QuickBooks by itself. Claude posts them through the API after each close.
- Optional: set `FIRM_NAME` to change the firm name used on PDF cover pages.

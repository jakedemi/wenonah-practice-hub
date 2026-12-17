# CLAUDE.md: guide for Claude Code

## The rule that matters most

**By default, work on a branch and open a pull request. Push directly to `main` only when Jake explicitly gives permission for that change in the current conversation.**

- Create a branch for each change (for example `claude/short-description`), commit there, push the branch, and open a pull request against `main`.
- Pushing a branch deploys it to the preview site only. Merging into `main` deploys to the live portal at portal.wenonahbk.com.
- Only Jake approves changes going live. Do not merge your own pull requests unless Jake tells you to.
- Direct to `main`: when Jake says something like "go ahead and push it live" or "commit straight to main" for a specific change, you may commit that change directly to `main`. It deploys to the live portal within a few minutes. Keep it to the change he approved, say what you changed, and confirm the GitHub Actions production deploy succeeded. Permission covers that one change, not later ones.
- Do not change the GitHub Actions workflows or `netlify.toml` unless Jake asks.

## What this is

The Wenonah Bookkeeping client hub (portal.wenonahbk.com): a team board for Jake and Jia (`/team`) and a client portal (`/portal`). Sign-in is by emailed magic link.

## Stack

- Plain HTML, CSS, and JavaScript in `public/`. No framework, no build step.
- Netlify Functions in `netlify/functions/`:
  - `api.mjs` serves `/api/*`
  - `mcp.mjs` serves the `/mcp` connector Claude uses
  - `weekly-reminders.mjs` is a scheduled function
- Shared server code is in `lib/` (`app.mjs`, `mail.mjs`, `mcp.mjs`, `reports.mjs`, `store.mjs`).
- Data lives in **Netlify Blobs** (see `lib/store.mjs`). There is no database. Production and the preview site each have their own Blobs data.
- Email uses nodemailer over Gmail SMTP (`lib/mail.mjs`). If SMTP isn't configured, emails are only logged, not sent.
- `netlify.toml` sets publish = `public`, functions = `netlify/functions`, and an SPA redirect to `index.html`.
- `tools/build_package.py` builds report packages from the sample files in `tools/sample/`.

## Local development

```
npm install
npm run local        # runs dev-server.mjs on http://localhost:8888
```

The local server stores data in `.localdata/` and prints sign-in links instead of emailing them. Both folders are git-ignored.

## Secrets

- **Never put secrets in code or commit them.** That includes `SMTP_PASS`, `HUB_API_KEY`, `HUB_MCP_KEY`, tokens, and passwords.
- Secrets are read from environment variables (`process.env...`) and are set in Netlify for each site.
- Don't commit `.env` files, `.netlify/`, or `.localdata/`.

## Sites

- Production: https://portal.wenonahbk.com (live data, real email).
- Preview: https://wenonah-practice-hub-preview.netlify.app (test data, no email; the sign-in link is shown on the sign-in page so it can be tested without email).

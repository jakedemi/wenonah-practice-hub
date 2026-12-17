# Wenonah Bookkeeping client hub

This is the code for the Wenonah Bookkeeping client hub at **https://portal.wenonahbk.com**: the team board Jake and Jia use, plus the client portal. It runs entirely on Netlify (Netlify Functions, Netlify Blobs for data, and nodemailer for sign-in emails).

The original handoff notes from the rebuild are in [docs/HANDOFF.md](docs/HANDOFF.md). Instructions for Claude Code are in [CLAUDE.md](CLAUDE.md).

## Where things run

| Site | URL | What it's for |
| --- | --- | --- |
| Production | https://portal.wenonahbk.com | The live hub. Real clients and real data. |
| Preview (test copy) | https://wenonah-practice-hub-preview.netlify.app | A safe copy for trying changes. Its own separate data, no email sending. |

## How changes flow

1. **Branch.** By default, every change starts on a new branch. (When Jake explicitly approves a specific change, Claude may commit it directly to `main`, which deploys it live right away.)
2. **Preview.** Pushing the branch (and opening a pull request) makes GitHub Actions deploy it to the **preview** site. The preview URL is posted as a comment on the pull request.
3. **Review.** Jake tries the change on the preview site and looks at the pull request.
4. **Merge.** When Jake approves, the pull request is merged into `main`.
5. **Live.** Merging to `main` makes GitHub Actions deploy `main` to **production** (portal.wenonahbk.com).

Nothing reaches the live portal until it is on `main`, either through a merged pull request or a direct commit Jake approved.

Deploys are done by the workflows in `.github/workflows/`. The preview site's settings are listed in [preview-site-settings.env](preview-site-settings.env) (no secret values in that file).

## Secrets

No passwords, API keys, or tokens belong in this repo. They live only in the Netlify environment variables of each site.

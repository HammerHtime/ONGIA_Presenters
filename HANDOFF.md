# Handoff: where the Briefing Room stands

Read this first in a new chat, with `CLAUDE.md` (how Andrew works) and `README.md` (how the desk works).
Keep it current at the end of every piece of work: what is live, what is waiting, and what is next.

_Last updated: 21 Dec 2026_

## Live

- Site: https://events.ongia.org (also https://ongia-presenter-agreements.netlify.app), built from `main`.
- Health: `curl https://events.ongia.org/api/health` from a cloud session (the proxy adds the admin key). On 20 Dec:
  email, Microsoft, SharePoint and Claude all OK; the nightly run, backup and Wix sync were clean.
- Reading the mailbox is paused on purpose (Andrew, 20 Oct 2026): `INBOX_READ_ON` in `netlify/functions/lib/inbox.mjs`.

## Waiting on Andrew's "publish" (on branches, not live)

Nothing. Published 21 Dec 2026: the SOW lines on a phone as one row each, tapped to open (`sow-phone-list`), and an
agreement still waiting for review leaving the home queue two weeks after its event ends (`queue-stale-reviews`).

When Andrew says "publish", merge everything waiting in one go.

## Known

- `tests/ui/auditfixes-ui.mjs` fails on `main` as well (two "three rows, in date order" checks and one French resend
  check). It looks date-dependent and predates the SOW work. Not yet looked into.

## Half-finished

Nothing.

## Testing

- `npm ci`, then `npm test`: server tests only, unless Playwright is found.
- Screen tests in a cloud session use the global Playwright:
  `PLAYWRIGHT_MODULE=/opt/node22/lib/node_modules/playwright/index.mjs npm test` (add a word to run only matching files, e.g. `-- sow`).
- To look at a page you've just edited against live data without saving anything, have Playwright serve `public/` and
  forward only GET `/api/*` calls to https://events.ongia.org, answering every other method with a 403.

## Recent decisions

- 20 Dec 2026: the SOW lines on a phone are a tidy list, tapped to open (Option A of three).

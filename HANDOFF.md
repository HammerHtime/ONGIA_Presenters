# Handoff: where the Briefing Room stands

Read this first in a new chat, with `CLAUDE.md` (how Andrew works) and `README.md` (how the desk works).
Keep it current at the end of every piece of work: what is live, what is waiting, and what is next.

_Last updated: 22 Dec 2026_

## Live

- Site: https://events.ongia.org (also https://ongia-presenter-agreements.netlify.app), built from `main`.
- Health: `curl https://events.ongia.org/api/health` from a cloud session (the proxy adds the admin key). On 20 Dec:
  email, Microsoft, SharePoint and Claude all OK; the nightly run, backup and Wix sync were clean.
- Reading the mailbox is paused on purpose (Andrew, 20 Oct 2026): `INBOX_READ_ON` in `netlify/functions/lib/inbox.mjs`.

## Waiting on Andrew's "publish" (on branches, not live)

| Branch | What it does | Checked |
|---|---|---|
| `newsroom-calendar` | Option A, chosen 22 Dec: a small month calendar at the top of Newsroom › Stories. A gold dot marks each night with stories, tapping a day lists that night's stories (the other filters still apply), and All dates clears it. On a computer the reading pane opens that day's first story. | Newsroom screen tests (new calendar checks at both widths); the real Newsroom at 390 and 1280 wide, read-only |

When Andrew says "publish", merge everything waiting in one go.

## Known

- Nothing open. (The French "press Send again" check in `auditfixes` failed once on 20 Dec, during a run where files were
  set aside mid-test; it didn't come back in four runs since.)

## Half-finished

Nothing.

## Testing

- `npm ci`, then `npm test`: server tests only, unless Playwright is found.
- Screen tests in a cloud session use the global Playwright:
  `PLAYWRIGHT_MODULE=/opt/node22/lib/node_modules/playwright/index.mjs npm test` (add a word to run only matching files, e.g. `-- sow`).
- To look at a page you've just edited against live data without saving anything, have Playwright serve `public/` and
  forward only GET `/api/*` calls to https://events.ongia.org, answering every other method with a 403.

## Recent decisions

- 22 Dec 2026: Newsroom stories filtered by a small month calendar (Option A of three). Stories are filed by the night
  they were gathered; the article's own publish date isn't stored.
- 20 Dec 2026: the SOW lines on a phone are a tidy list, tapped to open (Option A of three).

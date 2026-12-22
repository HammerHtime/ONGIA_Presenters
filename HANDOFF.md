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

| Branch | What it does | Checked |
|---|---|---|
| `newsroom-calendar` | A small month calendar at the top of Newsroom › Stories; tap a day for that night's stories. | Newsroom screen tests; the real Newsroom at 390 and 1280 wide |
| `morning-brief-desk` | `POST /api/brief`: the desk sends the Morning Brief (Resend, "ONGIA Morning Brief"), only to the roster's president or VP, once a day each, PDF attached. So the morning run never waits on an approval. | `tests/server/brief-test.mjs` (10 checks); all server tests |

When Andrew says "publish", merge everything waiting in one go.

## Known

- Nothing open. (The French "press Send again" check in `auditfixes` failed once on 20 Dec, during a run where files were
  set aside mid-test; it didn't come back in four runs since.)

## The Morning Brief (owned here from 22 Dec 2026)

Andrew: "I'd like to work out of this chat for all ONGIA events related stuff." The daily paper to Andrew and to
Jacqulyn Taylor (VP Operations) is this chat's job now. Its files live in the private repo `HammerHtime/general`,
branch `claude/chief-of-staff-advisor-fyhzd1`, folder `chief-of-staff/morning-paper/` (never in this public repo: it
summarises Andrew's inbox). `ROUTINE.md` there is the daily run; `email.cjs` builds the email; `template-ledger.html`
the PDF. Each Newsroom story links to its article (22 Dec).
- Switch-over, not done yet: once `/api/brief` is live, a scheduled task that starts a fresh session each morning at
  5:46 a.m. Toronto replaces the chief-of-staff chat's "The Morning Brief" (trig_01V6FLBTcun57eUMUj96y7S5), which is
  then switched off in the same step. Never both on, never both off.
- Andrew wants it fully automatic: no approvals. The desk sends it.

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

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
| `wix-link-fix` | A Wix event's page address was saved as Wix's { base, path } (all 11 linked events), so the Website box's registration link read "[object Object]" and a website send would have carried it. It's now one web address when saved, read and sent to the CFAOC site; the nightly Wix sweep repairs the stored ones. | website and wixtwo server tests; Website and Wix screen tests; the real Moncton link comes out right |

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
- Switched over 22 Dec 2026: the scheduled task "The Morning Brief (ONGIA Events)" (trig_01QLqqQfoQ89eHLNVK2HNWyj)
  starts a fresh session at 5:46 a.m. Toronto; the chief-of-staff chat's "The Morning Brief" (trig_01V6FLBTcun57eUMUj96y7S5)
  is switched off. Never both on. The new task needs the Microsoft 365 and Buffer connectors added in its settings
  (claude.ai/code/routines) for the inbox, calendar and OneDrive parts; without them the brief still goes, without those.
- Andrew wants it fully automatic: no approvals. The desk sends it.

## Board addresses (22 Dec 2026)

- Kully is **k.guram@ongia.ca** (G-U-R-A-M). business@ongia.ca is now Tessa Lavoie's sponsorship mailbox: she is not
  on the board and must never get board, review or governance mail. It is gone from the desk (roster, events, review).
- A roster address change now follows the person into every board review; `POST /api/roster?move=1 {from,to}` for
  one changed before.
- Waiting on Andrew in Microsoft 365 admin (the connector can't edit groups): "Board" (ongiaboard@) and "Executive"
  (ongiaexecutive@, to be renamed Exec) members, and Tessa's access (board site, groups, old OneDrive).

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

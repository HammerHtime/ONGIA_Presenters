# Handoff: where the Briefing Room stands

Read this first in a new chat, with `CLAUDE.md` (how Andrew works) and `README.md` (how the desk works).
Keep it current at the end of every piece of work: what is live, what is waiting, and what is next.

_Last updated: 23 Dec 2026_

## Live

- Site: https://events.ongia.org (also https://ongia-presenter-agreements.netlify.app), built from `main`.
- Health: `curl https://events.ongia.org/api/health` from a cloud session (the proxy adds the admin key). On 20 Dec:
  email, Microsoft, SharePoint and Claude all OK; the nightly run, backup and Wix sync were clean.
- Reading the mailbox is paused on purpose (Andrew, 20 Oct 2026): `INBOX_READ_ON` in `netlify/functions/lib/inbox.mjs`.

## Waiting on Andrew's "publish" (on branches, not live)

Nothing. Published 23 Dec 2026 (#422, #423): the app is ONGIA HQ with the menu in four groups; the directors'
sign-off on /board (testers only, emails off); new-director onboarding (details form, first-year tick, New directors
card and home line, Microsoft pickup waiting on User.Read.All). The Morning Brief fires into this chat at 5:46 a.m.
Checked live: the menu at 1440 and 390 on real data, /api/onboarding answering, /api/signoff refusing without sign-in.
Published 24 Dec 2026: the Newsroom's green band for Buffer posts, an All / In Buffer filter, and "Make it a post" on a
brief (Sonnet via the desk key, about 3 cents, the nightly guards, then Buffer drafts; not yet run for real). New app
icons from ElevenLabs, chosen by Andrew: ONGIA HQ (glass tile, gold ONGIA over gold HQ, leaf in the Q) and his own
ONGIA Expenses design. They are served as hq-icon-* and expenses2-icon-* (new names, so phones drop the cached old
ones); the old app-icon-* and expenses-icon-* files stay for the tests. Andrew re-added both on his iPhone: working.

When Andrew says "publish", merge everything waiting in one go.

## Known

- `auditfixes` "three rows, in date order" fails on main as well as the branches on 23 Dec: the welcome letter's date
  moves with the holiday shutdown (24 Dec to 1 Jan). Date-dependent, not from the sign-off work; recheck after Jan 1.
- `receiptmove` and `transfers` each failed once in the full run on 23 Dec and passed on their own, on main and on
  the branch: flaky in a long run.
- (The French "press Send again" check in `auditfixes` failed once on 20 Dec, during a run where files were
  set aside mid-test; it didn't come back in four runs since.)

## The Morning Brief (owned here from 22 Dec 2026)

Andrew: "I'd like to work out of this chat for all ONGIA events related stuff." The daily paper to Andrew and to
Jacqulyn Taylor (VP Operations) is this chat's job now. Its files live in the private repo `HammerHtime/general`,
branch `claude/chief-of-staff-advisor-fyhzd1`, folder `chief-of-staff/morning-paper/` (never in this public repo: it
summarises Andrew's inbox). `ROUTINE.md` there is the daily run; `email.cjs` builds the email; `template-ledger.html`
the PDF. Each Newsroom story links to its article (22 Dec).
- Since 23 Dec 2026 the scheduled task "The Morning Brief (ONGIA EVENTS · MAIN 5)" (trig_0149r3P3bkuchNCKLSwFNHUi)
  fires into THIS chat at 5:46 a.m. Toronto, so it has the repo, Microsoft 365 and Resend already. The fresh-session
  task (trig_01QLqqQfoQ89eHLNVK2HNWyj) stopped after 26 s on 23 Dec without sending and is off; the chief-of-staff
  one (trig_01V6FLBTcun57eUMUj96y7S5) is off. Never two on. 23 Dec's No. 7 was sent by hand at 6:57 a.m.
  Time confirmed by Andrew 23 Dec: 5:46 a.m. Toronto.
- Andrew wants it fully automatic: no approvals. The desk sends it.

## Board addresses (22 Dec 2026)

- Kully is **k.guram@ongia.ca** (G-U-R-A-M). business@ongia.ca is now Tessa Lavoie's sponsorship mailbox: she is not
  on the board and must never get board, review or governance mail. It is gone from the desk (roster, events, review).
- A roster address change now follows the person into every board review; `POST /api/roster?move=1 {from,to}` for
  one changed before.
- Waiting on Andrew in Microsoft 365 admin (the connector can't edit groups): "Board" (ongiaboard@) and "Executive"
  (ongiaexecutive@, to be renamed Exec) members, and Tessa's access (board site, groups, old OneDrive).

## Half-finished

- Onboarding emails: waiting on Andrew's yes to the wording (welcome, reminder, renewal; previews sent 23 Dec).
- Offboarding (one tap: off the list, a note about returning material, a reminder to close the Microsoft account):
  agreed, not built.

## Testing

- `npm ci`, then `npm test`: server tests only, unless Playwright is found.
- Screen tests in a cloud session use the global Playwright:
  `PLAYWRIGHT_MODULE=/opt/node22/lib/node_modules/playwright/index.mjs npm test` (add a word to run only matching files, e.g. `-- sow`).
- To look at a page you've just edited against live data without saving anything, have Playwright serve `public/` and
  forward only GET `/api/*` calls to https://events.ongia.org, answering every other method with a 403.

## Recent decisions

- 20 Dec 2026: the SOW lines on a phone are a tidy list, tapped to open (Option A of three).

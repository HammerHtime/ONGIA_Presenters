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

- `claude/handoff-brief-move`: this note (the Morning Brief now fires into this chat at 5:46 a.m.).
- `claude/app-name-hq`: the app is ONGIA HQ (icon, tab, header); the menu in four groups with headings (Events,
  Reports & letters, Staffing & money, Board), Sign-off in Board. Phone bar: Events, The year, Letters, Admin, More.
- `claude/director-signoff`: the directors' four onboarding documents on /board (Sign-off tab), typed signatures,
  read-only records with the wording version, COI yearly, Everyone's status for the president and the "sees everyone"
  list (Peglar to start), conflicts to the president and the "conflicts" list (pick the Legal Advisor), PDF per
  director, CSV export, SharePoint copy without conflict details (Board/Director sign-offs/<name>). Testers only.
- `claude/director-onboarding` (built on director-signoff, so merge it instead of that one): the details form (phone,
  Bonvoy, agency, rank, bio; no headshots), new board-list rows ticked first year with a checklist of three, the New
  directors card in Admin and a line on the home screen, new Microsoft accounts asking "Board member?", and the welcome
  / weekly reminder / January renewal emails, built but switched OFF (sign-off settings) until Andrew approves wording.
  The Microsoft pickup needs User.Read.All (application) granted in Entra; the HQ's app has only Sites.Selected,
  Mail.Read and Mail.Send today.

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

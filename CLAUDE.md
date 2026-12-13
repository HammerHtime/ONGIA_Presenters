# ONGIA Briefing Room — working agreement

Live site: https://ongia-presenter-agreements.netlify.app
Owner: Andrew Hammond (president@ongia.ca)

## Definition of done (Andrew's standing expectation)

A change is not finished when the code is written, and not when it deploys.
It is finished when the **end result** has been checked from the user's side and
shown to do what was asked. Every change:

1. **Write it**, matching the surrounding code.
2. **Verify the code path** — unit/harness test, or read the diff adversarially.
3. **Test the end result as the user experiences it.** For a presenter-facing or
   admin-facing change that means driving the real page and looking at what
   renders; for a PDF change it means opening the produced PDF; for a mail change
   it means reading the produced message.
4. **Check it on production against real records**, not just locally. A deploy
   marker turning green is not evidence the feature works. This step waits
   until Andrew has asked for the change to be published (next section); until
   then, check with `scripts/dev-mirror.mjs` against real records and say
   plainly that the change is ready but not live.
5. Report what was actually observed. If a step could not be run, say so.

Never report something as fixed on the strength of a local test plus a
successful deploy.

## Publish only when Andrew says so (Andrew, 13 Dec 2026)

Every production deploy costs 15 Netlify credits, and the plan has 3,000 a
month. Merging each change to `main` as it was finished (203 in 30 days) used
the whole month up. So:

- Commit to the working branch and leave it there. Do **not** merge a pull
  request, push to `main`, or run a production deploy until Andrew says to
  publish ("publish", "ship it", "go live").
- When he does, merge everything that is waiting in **one** go, so it is one
  deploy, then do the production check (step 4 above) and report it.
- Branch deploys and deploy previews cost nothing; use them freely.
- Commits that change only notes and docs (top-level `*.md`, `docs/`,
  `newsroom/NIGHTLY.md`, `reports/README.md`) skip the Netlify build:
  `scripts/netlify-ignore.sh`, wired in `netlify.toml`. They go out with the
  next real build.

## Own the output, not just the code

Andrew should never be the one who discovers that an email is ugly on a phone,
that the wording is off, or that it never arrived. For every change:

- **Audit the diff.** Read it back adversarially before calling it done.
- **Produce the actual artefact.** Not a unit test standing in for it — the real
  PDF, the real page, the real email, from real data.
- **For anything that emails:** render the message at phone width and look at
  it. Check the layout, the font sizes, the tap targets, and that it reads well
  in both languages. Run the wording through the `humanizer` skill and correct
  what it flags.
- **If a send fails**, it does not get buried in a log. Add it to
  `AUDIT-NEEDS-ANDREW.md` in the board SharePoint (ONGIA Executive › President ›
  Briefing Room - audit and notes, see `reports/README.md`) with what failed,
  why, and the fix — so the gap is visible without him testing for it. Never in
  this repository: it is public.

He owns the decisions. I own the code, the output, the wording and the layout.

## How to test against production

Netlify Functions read live Blobs, so the only honest check uses real records.

- Read the live data:
  `curl -H "x-admin-key: $KEY" "$SITE/api/events?id=<eventId>"`
- Pull a stored headshot: `$SITE/api/headshot?event=…&presenter=…` (admin only).
- Pull an issued PDF: `$SITE/api/download?event=…&presenter=…` (409 until approved).
- Inspect a PDF: `pdfimages -list f.pdf`, `pdftoppm -png -r 110 f.pdf out`, then look.
- Drive a page headlessly: `scripts/dev-mirror.mjs` serves the local `public/`
  files and proxies `/api/*` to production, so a headless browser can exercise a
  page you just edited against real data over plain `http://127.0.0.1`.

## Rules of the road

- Approving an agreement is outward-facing: it emails the presenter, files to
  SharePoint and notifies the board. Ask before approving anything on Andrew's
  behalf.
- A presenter's headshot is embedded top-right on page 1 of the agreement and
  filed beside the PDF. Agreements submitted before that shipped have no photo —
  that is not a bug, and `Rebuild the PDF` on the review screen re-issues one.
- Board contact details (name, email, phone) come from the board roster, never
  from a per-event field.

## One event's problem is every event's fix (Andrew, 14 Nov 2026)

- When Andrew reports a problem on one event, fix it for **every event, past and future**, unless he says it's for
  that event only.
- Each time, tell him in one line whether the fix covers all events or only one.
- **Never decide by an event's title** (no `/national gang summit/i.test(event.title)`). If something must differ for
  one event, make it a setting on the event, editable on its page.

## Layout standard: nice and tight (Andrew, 5 Nov 2026)

"All builds and screens need to be like this. Nice and tight." The model is the
welcome letter's *Who's had it* list. Every new screen, and any screen touched:

- **One line per row.** Name and detail on the left (cut off with … rather than
  wrapping), then the status as short coloured text (not a big pill), then one
  small button. About 38px a row on a phone.
- **Short labels.** "Not yet / Bounced / All", "Send / Resend", "Sent 3 Nov".
  No sentences inside buttons or filters.
- **Filters on one row**, small chips. A search box under them.
- **Settings and help folded away** behind one summary line that opens on click
  ("Goes Tue, Nov 3 · signed ONGIA Board · Change").
- **One thing at a time:** buttons that switch what shows, not long stacked cards.
- **On a phone:** nothing scrolls sideways; drop secondary detail (like a
  "4 days" count) before squeezing the main text into four lines.
- Check it at 390px wide on real data before calling it done.

## Andrew's signature (Andrew, 14 Nov 2026)

"Store that … as my signature to use when I request." His handwritten signature is kept in the desk's own store
(Blobs `meta:letter-signature`), never in this repository, which is public. Get it with
`curl -H "x-admin-key: $KEY" "$SITE/api/attmail?kind=signature&png=1"` (or `&svg=1` for the original drawing).
Use it only when Andrew asks for it on something, and on the presenter letters of appreciation, which he approved.
Never commit it, attach it to a page, or send it anywhere else.

## AI work runs on Andrew's Claude plan by default (Andrew, 28 Nov 2026)

"That's exactly what I want and they should always be your default." Heavy reading and writing by Claude (the
Newsroom's nightly write-ups, anything run every night or in bulk) runs as a scheduled Claude task on Andrew's
subscription, not through the desk's pay-per-use API key. The desk does the free parts: gathering, the code guards,
images, storage, email. Use the API key only for small, quick calls a person is waiting on in the desk, and say what
it will cost before adding anything that calls it on a schedule. The Newsroom's nightly instructions are
`newsroom/NIGHTLY.md`.

// The Newsroom tab (Andrew 28 Nov 2026): a night as the writing task makes it (a post and a brief), then the
// library like an inbox (story beside the list on a computer, full screen with Back on a phone), search as you type,
// Copy, keywords, the Control room's nights, and the president alone sees it. 1440 and 390 wide. Names are made up.
const REPO = new URL("../../", import.meta.url).pathname;
process.env.ADMIN_KEY = "testkey";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const { issueSession } = await import(REPO + "netlify/functions/lib/auth.mjs");
const D = process.env.SHOTS ? process.env.SHOTS + "/" : null;
const S = "http://127.0.0.1:8788";
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };
const PRES = issueSession({ email: "president@ongia.ca", name: "Andrew Hammond" });
const api = async (p, i = {}, k = PRES) => fetch(S + p, { ...i, headers: { "x-admin-key": k, "content-type": "application/json", ...(i.headers ?? {}) } });

// A night as the writing task makes it: the desk gathers (nothing to gather here), then a post and a brief come in.
const post = {
  kind: "post", type: "guns", city: "Brampton", province: "ON", why: "ghost guns in the GTA",
  headline: "Three handguns, one 3D-printed, found in Brampton home search", summary: "Peel police found three handguns in a Brampton home. Two adults are charged.",
  commentary: "Printed guns carry no serial number and turn up well beyond one city.",
  captions: { linkedin: "Peel police found three handguns, one of them 3D-printed, in a Brampton home. Two adults are charged.\n\nPrinted guns carry no serial number to trace. #ONGIA #GhostGuns #Peel", instagram: "Three handguns, one 3D-printed, found in Brampton. Link in bio. #ONGIA #GhostGuns", x: "Three handguns, one 3D-printed, found in Brampton https://www.peelpolice.ca/news/123 #ONGIA" },
  image: { kicker: "SEIZURE · BRAMPTON, ON", headline: "Three handguns, one 3D-printed", figures: [{ value: "3", label: "handguns" }, { value: "2", label: "charged" }], view: "Printed guns carry no serial number and turn up well beyond one city.", source: "Peel Regional Police news release" },
  keywords: { where: ["Brampton", "Ontario", "Canada"], agency: ["Peel Regional Police"], crime: ["guns"], specifics: ["ghost gun"], outcome: ["seizure", "charges"], people: ["adult"] },
  source: { name: "Peel Regional Police", url: "https://www.peelpolice.ca/news/123", official: true },
  facts: [{ id: "f1", statement: "Police seized three handguns, 3 in all, one 3D-printed", kind: "number", sourceName: "Peel Regional Police", sourceUrl: "https://www.peelpolice.ca/news/123", verdict: "confirmed" }, { id: "f2", statement: "2 adults were charged", kind: "charge", sourceName: "Peel Regional Police", sourceUrl: "https://www.peelpolice.ca/news/123", verdict: "confirmed" }],
  namesInSources: ["Casey Lindqvist"], andrewComment: "Why are the guns getting harder to trace?\n\nI see it in every province. #ONGIA",
};
const brief = { kind: "brief", type: "drugs", city: "Winnipeg", province: "MB", why: "fentanyl in the Prairies", headline: "Fentanyl seized in Winnipeg traffic stop", summary: "Police seized fentanyl and 2 adults were charged.", commentary: "Fentanyl keeps moving through the Prairies.",
  source: { name: "Winnipeg Police Service", url: "https://www.winnipeg.ca/police/news/1", official: true },
  facts: [{ id: "f1", statement: "2 adults were charged", kind: "charge", sourceName: "WPS", sourceUrl: "https://www.winnipeg.ca/police/news/1", verdict: "confirmed" }, { id: "f2", statement: "Fentanyl was seized in Winnipeg", kind: "place", sourceName: "WPS", sourceUrl: "https://www.winnipeg.ca/police/news/1", verdict: "confirmed" }],
  keywords: { where: ["Winnipeg"], agency: ["Winnipeg Police Service"], crime: ["drugs"], specifics: ["fentanyl"], outcome: ["charges"], people: ["adult"] }, namesInSources: [] };
await api("/api/newsroom", { method: "PUT", body: JSON.stringify({ sources: { feeds: [], officialSites: [{ name: "Peel Regional Police", domain: "peelpolice.ca", province: "ON" }], newsQueries: [] } }) });
const vpTry = await api("/api/newsroom", {}, issueSession({ email: "vp_operations@ongia.ca", name: "VP" }));
ok("the VP is turned away by the server", vpTry.status === 403);
ok("a gather starts in the background (free)", (await api("/api/newsroom?gather=1", { method: "POST", body: JSON.stringify({ mode: "sample" }) })).status === 202);
let queue = null;
for (let i = 0; i < 40 && !queue; i++) { const r = await api("/api/newsroom?queue=latest"); if (r.status === 200) queue = (await r.json()).queue; else await new Promise((res) => setTimeout(res, 300)); }
ok("the night's queue is there for the writing task", !!queue?.id);
const sub = async (b) => (await api(`/api/newsroom?submit=${queue.id}`, { method: "POST", body: JSON.stringify(b) })).status;
ok("the writing task's post and brief are kept", (await sub(post)) === 200 && (await sub(brief)) === 200);
await api(`/api/newsroom?finish=${queue.id}`, { method: "POST", body: JSON.stringify({ skipped: [{ title: "Budget", url: "https://x.ca/b", why: "off subject" }] }) });
const idx = (await (await api("/api/newsroom?index=1")).json()).stories;
ok("the library has the night's two stories", idx.length === 2 && idx.every((x) => x.mode === "sample"), JSON.stringify(idx).slice(0, 200));

const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
for (const [w, h, tag] of [[1440, 1000, "wide"], [390, 844, "phone"]]) {
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: D ? 2 : 1 });
  await p.addInitScript(([t]) => { try { sessionStorage.setItem("ongia-admin-key", t); sessionStorage.setItem("ongia-desk-who", JSON.stringify({ email: "president@ongia.ca", name: "Andrew Hammond", owner: true, canCost: true })); } catch {} }, [PRES]);
  const errs = []; p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto(`${S}/admin.html#v=${encodeURIComponent(JSON.stringify({ name: "newsroom" }))}`, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
  ok(`${tag}: the Newsroom opens with its three tabs`, (await p.locator(".nrseg button").allInnerTexts()).join("|") === "Stories|Trends|Control room");
  ok(`${tag}: the summary line says it is off, written on your Claude plan, 2 stories and 1 post`, /Off · samples only · written on your Claude plan · last sample .*: 2 stories, 1 post/.test(await p.locator("#nr-sum summary").innerText()), await p.locator("#nr-sum summary").innerText());
  ok(`${tag}: no Run button (the writing runs on the Claude plan)`, (await p.locator("#nr-run").count()) === 0);
  const row = p.locator(".nrrow", { hasText: "3D-printed" });
  ok(`${tag}: the post's tile: date, type, city, Post · sample, headline`, /Guns & gangs/.test(await row.innerText()) && /Brampton, ON/.test(await row.innerText()) && /Post · sample/.test(await row.innerText()));
  ok(`${tag}: a brief's tile has no label on the right (only Buffer posts stand out)`, !/Brief/.test(await p.locator(".nrrow", { hasText: "Winnipeg" }).innerText()) && (await p.locator(".nrrow", { hasText: "Winnipeg" }).locator(".nrmeta .p").innerText()).trim() === "");
  ok(`${tag}: an All / In Buffer filter sits above the list, samples never counted as in Buffer`, /^All \d+$/.test((await p.locator("[data-nrbuf='']").innerText()).trim()) && (await p.locator("[data-nrbuf='1']").innerText()).trim() === "In Buffer 0");
  ok(`${tag}: a tile is tight (${tag === "phone" ? "two lines, under 64px" : "inbox tile, under 100px"})`, (await row.boundingBox()).height < (tag === "phone" ? 64 : 100), String((await row.boundingBox()).height));
  ok(`${tag}: the filters sit on one row`, await p.evaluate(() => new Set([...document.querySelectorAll(".nrfilt > *")].map((e) => Math.round(e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2))).size === 1));
  ok(`${tag}: the tab names fit on one line`, await p.evaluate(() => [...document.querySelectorAll(".nrseg button")].every((b) => b.getBoundingClientRect().height < 40)));
  // A small month at the top (Andrew 22 Dec 2026: "an actual calendar that shows me all the days in a month ... I select
  // December 2nd, and underneath it lists all the articles"): a dot on the night with stories, tap it for that night.
  {
    const cal = p.locator("#nr-cal"), on = cal.locator(".nrday:not([disabled])");
    ok(`${tag}: the calendar shows the month, every day of it, and is small (under 280px)`, /\w+ \d{4}/.test(await cal.locator(".nrcalh b").innerText()) && (await cal.locator(".nrday").count()) >= 28 && (await cal.boundingBox()).height < 280, String((await cal.boundingBox()).height));
    ok(`${tag}: only the night with stories can be tapped, and it has a dot`, (await on.count()) === 1 && (await on.locator("i").count()) === 1);
    await on.click(); await p.waitForTimeout(300);
    ok(`${tag}: tapped, the list is that night's stories and the calendar says so`, /2 stories/.test(await p.locator("#nr-n").innerText()) && /· 2 stories/.test(await cal.locator(".nrcalf").innerText()) && (await on.getAttribute("aria-pressed")) === "true");
    await p.selectOption("#nr-dates", "7"); await p.waitForTimeout(200);
    ok(`${tag}: picking Last 7 days lets go of the day (one date filter at a time)`, (await cal.locator('[aria-pressed="true"]').count()) === 0);
    await p.selectOption("#nr-dates", ""); await on.click(); await cal.locator("#nr-alld").click(); await p.waitForTimeout(200);
    ok(`${tag}: All dates brings every story back`, (await cal.locator('[aria-pressed="true"]').count()) === 0 && /Tap a day/.test(await cal.locator(".nrcalf").innerText()));
    if (D) await cal.screenshot({ path: D + `newsroom-calendar-${tag}.png` });
  }
  if (tag === "wide") {
    await row.click(); await p.waitForTimeout(700);
    ok("wide: the story opens beside the list", await p.locator("#nr-pane h2").isVisible() && /Three handguns/.test(await p.locator("#nr-pane h2").innerText()));
    if (D) await p.screenshot({ path: D + "newsroom-wide.png" });
  } else {
    ok("phone: the story pane is hidden until a tile is tapped", !(await p.locator("#nr-pane h2").isVisible().catch(() => false)));
    if (D) await p.screenshot({ path: D + "newsroom-phone-list.png" });
    await row.click(); await p.waitForTimeout(700);
    ok("phone: tapping opens it full screen, with Back", await p.locator("#nr-pane h2").isVisible() && await p.locator("#nr-back").isVisible() && !(await p.locator(".nrlist").isVisible()));
    if (D) await p.screenshot({ path: D + "newsroom-phone-story.png", fullPage: true });
  }
  const pane = p.locator("#nr-pane");
  ok(`${tag}: the LinkedIn caption shows, with no header or label`, /Peel police found three handguns/.test(await pane.locator("#nr-cap").innerText()) && !/Summary:|ONGIA Lens/.test(await pane.innerText()));
  await pane.locator('[data-nrcap="x"]').click();
  ok(`${tag}: the X tab switches the caption`, /peelpolice\.ca/.test(await pane.locator("#nr-cap").innerText()));
  ok(`${tag}: the comment for Andrew is there with its own Copy`, /harder to trace/.test(await pane.innerText()) && await pane.locator("#nr-copyc").count() === 1);
  ok(`${tag}: each statement carries its check result`, (await pane.locator(".nrfc b.nrv-confirmed").count()) === 2);
  ok(`${tag}: the post image loads`, await pane.locator(".nrsplit img").evaluate((i) => i.complete && i.naturalWidth === 1080));
  ok(`${tag}: the made-up name from the source is nowhere on the page`, !/Lindqvist/.test(await p.content()));
  ok(`${tag}: nothing scrolls sideways`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  if (tag === "wide") {
    await pane.locator("#nr-kadd").fill("Project Example"); await pane.locator("#nr-kadd").press("Enter"); await p.waitForTimeout(600);
    ok("wide: a keyword added by hand is saved", /Project Example/.test(await pane.locator("#nr-kw").innerText()) && (await (await api(`/api/newsroom?story=${idx.find((x) => x.kind === "post").id}`)).json()).story.keywords.specifics.includes("Project Example"));
    await p.locator(".nrrow", { hasText: "Winnipeg" }).click(); await p.waitForTimeout(700);
    ok("wide: a library story shows its summary and Read the article, and no ONGIA view", /Police seized fentanyl/.test(await pane.innerText()) && await pane.locator("a", { hasText: "Read the article" }).count() === 1 && !/keeps moving through the Prairies/.test(await pane.innerText()) && await pane.locator("#nr-cap").count() === 0);
    if (D) await p.screenshot({ path: D + "newsroom-brief.png" });
    await p.fill("#nr-q", "peel ghost"); await p.waitForTimeout(200);
    ok("wide: search narrows as you type, with a count ('peel ghost')", /1 story/.test(await p.locator("#nr-n").innerText()));
    await p.fill("#nr-q", "halifax"); await p.waitForTimeout(200);
    ok("wide: and says so when nothing matches", /0 stories/.test(await p.locator("#nr-n").innerText()) && /No story matches/.test(await p.locator("#nr-rows").innerText()));
    await p.fill("#nr-q", "");
    await p.locator('[data-nrtab="control"]').click(); await p.waitForTimeout(900);
    ok("wide: the Control room: off, up to 10 stories and top 2 as posts, written on the Claude plan, Buffer drafts on Instagram, LinkedIn and X", /off: nothing runs on its own/.test(await p.locator(".nrcard").first().innerText()) && await p.locator("#nr-articles").inputValue() === "10" && await p.locator("#nr-posts").inputValue() === "2" && /On your Claude plan/.test(await p.locator(".nrcard").first().innerText()) && /go in as drafts on Instagram, LinkedIn and X/.test(await p.locator(".nrcard").first().innerText()));
    const night = p.locator("[data-nrnight]").first();
    ok("wide: the night's line: Sample, 2 stories, 1 post, no cost line", /Sample · 2 stories, 1 post$/.test((await night.locator("summary").innerText()).trim()), await night.locator("summary").innerText());
    await night.locator("summary").click(); await p.waitForTimeout(800);
    ok("wide: opened, the night shows the post and the library story, each with why, and what was skipped", /Posts · 1/i.test(await night.innerText()) && /Stories \(library\) · 1/i.test(await night.innerText()) && /ghost guns in the GTA/.test(await night.innerText()) && /off subject/.test(await night.innerText()));
    if (D) await p.screenshot({ path: D + "newsroom-control.png", fullPage: true });
    await p.locator('[data-nrtab="trends"]').click(); await p.waitForTimeout(700);
    ok("wide: Trends says its counts are ONGIA's stories, samples left out", /not official statistics/.test(await p.locator("#nr-body").innerText()) && /Samples are left out/.test(await p.locator("#nr-body").innerText()));
  }
  ok(`${tag}: no script errors`, !errs.length, errs.join(" | "));
  await p.close();
}
// The VP's desk has no Newsroom in the menu.
const q = await b.newPage({ viewport: { width: 1440, height: 900 } });
const VP = issueSession({ email: "vp_operations@ongia.ca", name: "VP Ops" });
await q.addInitScript(([t]) => { try { sessionStorage.setItem("ongia-admin-key", t); sessionStorage.setItem("ongia-desk-who", JSON.stringify({ email: "vp_operations@ongia.ca", name: "VP Ops", owner: true, canCost: true })); } catch {} }, [VP]);
await q.goto(`${S}/admin.html`, { waitUntil: "networkidle" }); await q.waitForTimeout(800);
ok("the VP's menu has no Newsroom", (await q.locator("#newsnav").count()) === 0);
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

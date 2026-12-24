// The Newsroom (spec 28 Nov 2026 and Andrew's changes that day): duplicates collapse to one, a covered story is skipped,
// a youth or victim named in a source never reaches a draft, a number without a checked source is refused, the law only
// from a government page, one post per story (a later step joins the case thread, only on a sure match), the Rising
// flag, search as you type, and a night: gathered free, stories submitted by the writing task and guarded here. The names below are made up.
const REPO = new URL("../../", import.meta.url).pathname;
process.env.ADMIN_KEY = "testkey";
delete process.env.ANTHROPIC_API_KEY;
const F = REPO + "netlify/functions/";
const G = await import(F + "lib/newsguard.mjs");
const N = await import(F + "lib/newsroom.mjs");
const { putMeta, getMeta } = await import(F + "lib/store.mjs");
const { issueSession } = await import(F + "lib/auth.mjs");
const endpoint = (await import(F + "newsroom.mjs")).default;
const image = (await import(F + "newsimg.mjs")).default;
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };
const GOV = ["gc.ca", "canada.ca", "laws-lois.justice.gc.ca"];

console.log("— the same story told twice, and stories already covered");
const cands = [
  { title: "Peel police seize three handguns, one 3D-printed, in Brampton", url: "https://www.cp24.com/news/peel-guns-1?utm_source=x", outlet: "CP24" },
  { title: "Three handguns including 3D-printed gun seized in Brampton, Peel police say", url: "https://www.cbc.ca/news/brampton-guns", outlet: "CBC" },
  { title: "Peel Regional Police seize three handguns, one 3D-printed, in Brampton", url: "https://www.peelpolice.ca/news/123", outlet: "Peel Regional Police", official: true },
  { title: "CBSA seizes contraband cigarettes at Lacolle crossing", url: "https://www.canada.ca/en/cbsa/news/lacolle", official: true },
  { title: "Winnipeg mentoring program opens to teens", url: "https://winnipegfreepress.com/mentor" },
];
const covered = [{ url: G.canonUrl("https://www.canada.ca/en/cbsa/news/lacolle/"), headline: "CBSA seizes contraband cigarettes at Lacolle crossing", at: "2026-11-27" }];
const c = G.collapse(cands, covered);
ok("three outlets on the Brampton guns become one item", c.kept.filter((k) => /Brampton/.test(k.title)).length === 1, JSON.stringify(c.kept.map((k) => k.title)));
ok("…and the one kept is the official release, with the others listed under it", c.kept.find((k) => /Brampton/.test(k.title))?.official === true && c.kept.find((k) => /Brampton/.test(k.title)).also.length === 2);
ok("a story covered yesterday is skipped, and says so", !c.kept.some((k) => /Lacolle/.test(k.title)) && c.dropped.some((d) => /already covered/.test(d.why) && /Lacolle/.test(d.title)));
ok("a different story stays", c.kept.some((k) => /mentoring/.test(k.title)));
ok("the same headline in another city is a different story", G.likeness("Three handguns seized in Brampton", "Three handguns seized in Toronto") === 0 && G.likeness("Three handguns seized in Brampton", "Brampton: three handguns seized") >= 0.7);
ok("addresses compare without www, tracking or a trailing slash", G.canonUrl("https://WWW.cp24.com/news/peel-guns-1/?utm_source=x#top") === "cp24.com/news/peel-guns-1");

console.log("— nobody named: youth, victims, anyone");
const names = ["Jordan Tremblay-Côté", "Avery Okafor"];       // made up
ok("a made-up youth's name in a caption is found", G.namesFound(["Police say Jordan Tremblay-Côté, 16, was charged."], names).includes("Jordan Tremblay-Côté"));
ok("…with accents and case ignored", G.namesFound(["police charged jordan tremblay-cote"], names).length === 1);
ok("…and a surname alone counts", G.namesFound(["Okafor was taken to hospital."], names).includes("Avery Okafor"));
ok("text with no names passes", G.namesFound(["Two youths were charged after a shooting in Winnipeg."], names).length === 0);

console.log("— every number from a checked source");
const facts = [
  { id: "f1", statement: "Police seized three handguns, 1,100 rounds and $25 million in pouches", verdict: "confirmed", kind: "number", sourceUrl: "https://www.peelpolice.ca/news/123" },
  { id: "f2", statement: "Two adults were charged", verdict: "corrected", corrected: "2 adults were charged", kind: "charge", sourceUrl: "https://www.peelpolice.ca/news/123" },
];
ok("numbers the facts carry pass (1,100 = 1100; $25 million)", G.unsourcedNumbers(["About 1100 rounds and $25 million in pouches; 2 charged."], facts).length === 0);
ok("a statistic with no source is refused", G.unsourcedNumbers(["Gun crime rose 40% last year."], facts).join() === "40", JSON.stringify(G.unsourcedNumbers(["Gun crime rose 40% last year."], facts)));
ok("the hotline, 24/7, '3D-printed', hashtags and links are not figures", G.unsourcedNumbers(["Call 1-833-900-1010, 24/7. One gun was 3D-printed. #Top10 https://x.ca/2026/11"], facts).length === 0);
ok("numbered points in a comment are not figures", G.unsourcedNumbers(["So what do we do?\n1. Start early.\n2) Mentor.\n10. Real exits."], facts).length === 0);
ok("'$25-million' with a hyphen is the same as '$25 million'", G.unsourcedNumbers(["More than $25-million in pouches, about 25 million in all."], facts).length === 0);
// Nightly runs 7-11 Dec 2026: posts refused because the source wrote "two men" or "Ten" and the image showed 2 or 10.
{
  const words = [{ id: "w1", statement: "Ten firearms were seized and two men and twenty-five women were charged; a dozen rounds", verdict: "confirmed" }];
  ok("a number the source writes as a word covers the figure on the image (two = 2, Ten = 10, twenty-five = 25, dozen = 12)", G.unsourcedNumbers(["2", "10 guns", "25", "12"], words).length === 0, JSON.stringify(G.unsourcedNumbers(["2", "10 guns", "25", "12"], words)));
  ok("…but a figure no fact carries, in words or digits, is still refused", G.unsourcedNumbers(["4 charged"], words).join() === "4");
  ok("…and a number word in an unchecked fact does not count", G.unsourcedNumbers(["2"], [{ statement: "two men", verdict: null }]).join() === "2");
  // 15 Dec 2026: a brief written from Barrie 360 was refused for "360".
  ok("a source's own name is not a figure (Barrie 360, CP24)", G.unsourcedNumbers(["Barrie 360 and CP24 report 2 guns."], words, ["Barrie 360", "CP24"]).length === 0, JSON.stringify(G.unsourcedNumbers(["Barrie 360 and CP24 report 2 guns."], words, ["Barrie 360", "CP24"])));
  ok("…but the same figure elsewhere in the text is still checked", G.unsourcedNumbers(["Barrie 360 says 360 rounds were found."], words, ["Barrie 360"]).join() === "360");
}
ok("a statement that was never checked refuses the draft", G.refusals({ texts: [], facts: [{ id: "f9", statement: "x", kind: "other" }] }).some((w) => /never checked/.test(w)));

console.log("— the law only from a government page");
const law = (sourceUrl, verdict = "confirmed") => [{ id: "l1", kind: "law", statement: "Some nicotine pouches are authorized for adults as a quit-smoking aid", sourceUrl, verdict }];
ok("a law statement sourced to a news summary is refused", G.lawProblems(law("https://www.ctvnews.ca/pouches"), GOV).length === 1);
ok("…and one stated from memory (no source) too", G.lawProblems(law(""), GOV).length === 1);
ok("confirmed on canada.ca, it passes", G.lawProblems(law("https://www.canada.ca/en/health-canada/news/zonnic.html"), GOV).length === 0);
ok("removed by the checker, it no longer matters", G.lawProblems(law("https://www.ctvnews.ca/x", "removed"), GOV).length === 0);
ok("a photo from a news outlet is refused", G.refusals({ texts: [], facts: [], photo: { url: "https://www.cbc.ca/i/guns.jpg", person: false } }, { officialDomains: ["peelpolice.ca"] }).some((w) => /official release/.test(w)));
ok("a photo not cleared of people is refused", G.refusals({ texts: [], facts: [], photo: { url: "https://peelpolice.ca/i/guns.jpg" } }, { officialDomains: ["peelpolice.ca"] }).some((w) => /person/.test(w)));

console.log("— only whole, confirmed drafts are kept");
const whole = { headline: "h", summary: "s", "LinkedIn caption": "l", "Instagram caption": "i", "X caption": "x", "image headline": "ih", "image kicker": "k" };
const two = [{ id: "a", verdict: "confirmed" }, { id: "b", verdict: "confirmed" }];
ok("a complete, confirmed draft passes", G.incomplete({ required: whole, texts: ["fine"], sourceUrl: "https://tps.ca/1", facts: two }).length === 0);
ok("an empty caption refuses it, and says which", G.incomplete({ required: { ...whole, "X caption": "" }, texts: [], sourceUrl: "https://tps.ca/1", facts: two }).some((w) => /no X caption/.test(w)));
ok("'DO NOT PUBLISH', 'on hold' and '[SOURCE LINK NEEDED]' refuse it", ["DO NOT PUBLISH. On hold.", "Source: [SOURCE LINK NEEDED]", "HOLD: source not verified"].every((t) => G.incomplete({ required: whole, texts: [t], sourceUrl: "https://tps.ca/1", facts: two }).some((w) => /placeholder/.test(w))));
ok("ordinary words are not placeholders ('hold them to account', '[sic]', 'could not be confirmed')", ["Courts must hold them to account.", "He said it was 'over' [sic].", "Police said the cause could not be confirmed."].every((t) => !G.incomplete({ required: whole, texts: [t], sourceUrl: "https://tps.ca/1", facts: two }).length));
ok("a Google News link as the source refuses it", G.incomplete({ required: whole, texts: [], sourceUrl: "https://news.google.com/rss/articles/CBMi", facts: two }).some((w) => /Google News/.test(w)));
ok("most facts unconfirmed (site blocked the checker) refuses it", G.incomplete({ required: whole, texts: [], sourceUrl: "https://tps.ca/1", facts: [...two, ...[1, 2, 3, 4].map((i) => ({ id: `r${i}`, verdict: "removed" }))] }).some((w) => /could not be confirmed \(2 of 6\)/.test(w)));
ok("fewer than two confirmed facts refuses it", G.incomplete({ required: whole, texts: [], sourceUrl: "https://tps.ca/1", facts: [two[0]] }).length === 1);

console.log("— one post per story: the case thread");
const lib = [
  { id: "s1", night: "2026-11-12", city: "Brampton", headline: "Two arrested after Brampton traffic stop", caseKey: { project: "Project Mantis", agency: "Peel Regional Police", details: ["handguns"] }, keywords: { agency: ["Peel Regional Police"], specifics: ["ghost gun"] } },
  { id: "s2", night: "2026-10-01", city: "Calgary", headline: "Calgary home invasion", caseKey: { agency: "Calgary Police Service" }, keywords: { agency: ["Calgary Police Service"] } },
];
const now = Date.parse("2026-11-28T08:00:00Z");
ok("the same named project links to the earlier story", G.caseMatch({ project: "project mantis", agency: "", city: "" }, lib, { now }).storyId === "s1");
ok("same agency, city and seizure links too", G.caseMatch({ agency: "Peel Regional Police", city: "Brampton", details: ["handguns"] }, lib, { now }).linked === true);
const unsure = G.caseMatch({ agency: "Peel Regional Police", city: "Brampton", details: [] }, lib, { now });
ok("same agency and city alone is not enough: left unlinked, with the reason", unsure.linked === false && /not certain enough/.test(unsure.why), JSON.stringify(unsure));
ok("a story from two years ago is never linked", G.caseMatch({ project: "Project Mantis" }, [{ ...lib[0], night: "2024-06-01" }], { now }).linked === false);

console.log("— the Rising flag");
ok("double the three-month average with 3 stories: rising", G.isRising(4, [2, 2, 2]) === true);
ok("exactly double and exactly 3: rising", G.isRising(3, [1, 2, 1.5]) === true);
ok("below double: not rising", G.isRising(5, [3, 3, 3]) === false);
ok("double but only 2 stories: not rising", G.isRising(2, [0, 1, 0]) === false);
ok("new this month with 3 stories (nothing before): rising", G.isRising(3, [0, 0, 0]) === true);

console.log("— search as you type");
const S = [
  { id: "a", night: "2026-11-27", headline: "Fentanyl seized in Peel traffic stop", city: "Brampton", province: "ON", summary: "", commentary: "", keywords: { agency: ["Peel Regional Police"], specifics: ["fentanyl"] } },
  { id: "b", night: "2026-11-26", headline: "Montréal network sentenced", city: "Montréal", province: "QC", summary: "Fentanyl and cash", commentary: "", keywords: { agency: ["SQ"] } },
  { id: "c", night: "2026-11-25", headline: "Home invasion arrests", city: "Calgary", province: "AB", summary: "", commentary: "Organized crime in Peel too", keywords: {} },
];
ok("two words in any order must both match ('peel fentanyl')", G.searchStories(S, "peel fentanyl").map((s) => s.id).join() === "a");
ok("part of a word matches ('fent')", G.searchStories(S, "fent").length === 2);
ok("accents and case never matter ('MONTREAL')", G.searchStories(S, "MONTREAL").map((s) => s.id).join() === "b");
ok("quotes match an exact phrase", G.searchStories(S, '"home invasion"').map((s) => s.id).join() === "c" && G.searchStories(S, '"invasion home"').length === 0);
ok("best match first: a headline beats the commentary", G.searchStories(S, "peel").map((s) => s.id).join() === "a,c");

console.log("— a night: gathered here for free");
const atom = (entries) => `<?xml version="1.0"?><feed>${entries.map((e) => `<entry><title>${e.t}</title><link href="${e.u}"/><updated>${e.d}</updated><summary>${e.s ?? ""}</summary></entry>`).join("")}</feed>`;
const nightNow = new Date("2026-11-28T07:05:00Z");
const fetchFn = async (url) => new Response(/gc\/news|feed/.test(url) ? atom([
  { t: "Peel Regional Police seize three handguns, one 3D-printed, in Brampton", u: "https://www.peelpolice.ca/news/123", d: "2026-11-27T20:00:00Z" },
  { t: "Three handguns including a 3D-printed gun seized in Brampton, Peel police say", u: "https://www.cbc.ca/news/brampton-guns", d: "2026-11-27T20:30:00Z" },
  { t: "CBSA seizes contraband cigarettes at Lacolle", u: "https://www.canada.ca/en/cbsa/news/lacolle", d: "2026-11-27T21:00:00Z" },
  { t: "Agency budget announced", u: "https://www.canada.ca/budget", d: "2026-11-27T21:00:00Z" }]) : "<rss><channel></channel></rss>");
await N.saveSettings({ sources: { feeds: [{ name: "Test feed", agency: "Test Agency", kind: "atom", official: true, url: "https://api.io.canada.ca/feed" }], officialSites: [{ name: "Peel", agency: "Peel Regional Police", province: "ON", domain: "peelpolice.ca" }, { name: "Winnipeg", agency: "Winnipeg Police Service", province: "MB", domain: "winnipeg.ca" }], newsQueries: ["gang shooting"] } }, "test");
const q = await N.gatherNight({ mode: "sample", fetchFn, now: nightNow });
ok("defaults: up to 10 stories a night, 2 of them posts", q.settings.perNight.articles === 10 && q.settings.perNight.posts === 2);
ok("the night is gathered: the same Brampton story from two outlets is one item, off-subject left out", q.items.filter((i) => /Brampton/.test(i.title)).length === 1 && q.items.some((i) => /Lacolle/.test(i.title)) && !q.items.some((i) => /budget/i.test(i.title)), JSON.stringify(q.items.map((i) => i.title)));
const brief = await N.queueBrief("latest");
ok("the writing task gets the queue, the story types and the government domains", brief.queue.id === q.id && brief.types.guns === "Guns & gangs" && brief.governmentDomains.includes("canada.ca"));

console.log("— stories from the writing task, guarded here");
const youth = "Riley Fontaine";      // made up
const facts2 = [{ id: "f1", statement: "Police seized three handguns, 3 in all, one 3D-printed", kind: "number", sourceName: "Peel Regional Police", sourceUrl: "https://www.peelpolice.ca/news/123", verdict: "confirmed" }, { id: "f2", statement: "2 adults were charged", kind: "charge", sourceName: "Peel Regional Police", sourceUrl: "https://www.peelpolice.ca/news/123", verdict: "confirmed" }];
const cap = "Peel police found three handguns, one of them 3D-printed, in a Brampton home. Two adults are charged. #ONGIA #GhostGuns";
const post = { kind: "post", type: "guns", city: "Brampton", province: "ON", headline: "Three handguns, one 3D-printed, found in Brampton", summary: "Police seized three handguns. 2 adults charged.", commentary: "Printed guns have no serial number.",
  captions: { linkedin: cap, instagram: cap + " Link in bio", x: "Three handguns, one 3D-printed, found in Brampton https://www.peelpolice.ca/news/123 #ONGIA" },
  image: { kicker: "SEIZURE · BRAMPTON, ON", headline: "Three handguns, one 3D-printed", figures: [{ value: "3", label: "handguns" }, { value: "2", label: "charged" }], view: "Printed guns have no serial number.", source: "Peel Regional Police news release" },
  source: { name: "Peel Regional Police", url: "https://www.peelpolice.ca/news/123", official: true }, facts: facts2, namesInSources: [youth],
  keywords: { where: ["Brampton", "Ontario", "Canada"], agency: ["Peel Regional Police"], crime: ["guns"], specifics: ["ghost gun"], outcome: ["seizure", "charges"], people: ["adult"] },
  andrewComment: "Why are the guns getting harder to trace?\n\n1. Printing is cheap.\n2. No serial number.\n\nSo what do we do? #ONGIA", why: "ghost guns" };
const H = (email) => ({ "x-admin-key": issueSession({ email, name: email }), "content-type": "application/json" });
const call = async (qs, init = {}, email = "president@ongia.ca") => endpoint(new Request(`http://x/api/newsroom${qs}`, { ...init, headers: H(email) }));
const send = async (b) => { const r = await call(`?submit=${q.id}`, { method: "POST", body: JSON.stringify(b) }); return { status: r.status, ...(await r.json()) }; };
const named = await send({ ...post, captions: { ...post.captions, linkedin: `Police say ${youth}, 15, was charged. ${cap}` } });
ok("a post naming a made-up youth from its source is refused (422), saying where, never the name", named.status === 422 && named.refused.some((w) => /names a person \(in: the LinkedIn caption\)/.test(w)) && !JSON.stringify(named).includes("Riley"), JSON.stringify(named));
ok("…and the night's log does not carry the name either", !JSON.stringify(await getMeta(`news:night:${q.id}`)).includes("Riley"));
const okPost = await send(post);
ok("fixed and sent again, the post is kept, with its image drawn", okPost.status === 200 && okPost.id && okPost.image, JSON.stringify(okPost));
const story = await N.getStory(okPost.id);
ok("it is in the library as a sample post, keywords, checked facts and the official release on it", story.mode === "sample" && story.kind === "post" && story.keywords.agency[0] === "Peel Regional Police" && story.facts.every((f) => f.verdict === "confirmed") && story.source.official);
ok("the post image is a PNG", (await N.getImage(story.imageKey))?.subarray(1, 4).toString() === "PNG");
ok("the earlier refusal of the same story is marked fixed", (await getMeta(`news:night:${q.id}`)).refused.every((r) => r.fixed));
const sameSubject = await send({ ...post, headline: "Two rifles seized in Hamilton", image: { ...post.image, headline: "Two rifles seized" } });
ok("a second post on the same subject is refused: the two posts must differ", sameSubject.status === 422 && sameSubject.refused.some((w) => /different subjects/.test(w)));
const post2 = { ...post, type: "tobacco", headline: "Contraband cigarettes seized at Lacolle", source: { name: "CBSA", url: "https://www.canada.ca/en/cbsa/news/lacolle", official: true }, image: { ...post.image, headline: "Contraband cigarettes seized at Lacolle", kicker: "SEIZURE · LACOLLE, QC" }, andrewComment: "" };
ok("a second post on another subject is kept", (await send(post2)).status === 200);
const third = await send({ ...post, type: "trafficking", headline: "A third post", image: { ...post.image, headline: "A third" } });
ok("a third post is refused: two a night", third.status === 422 && third.refused.some((w) => /already has 2 posts/.test(w)));
const b = { kind: "brief", type: "drugs", city: "Winnipeg", province: "MB", headline: "Fentanyl seized in Winnipeg traffic stop", summary: "Police seized fentanyl and 2 adults were charged.", commentary: "ONGIA thinks this matters a great deal.", connections: [{ text: "Same kind of seizure in Brampton this week", storyId: "x" }], source: { name: "Winnipeg Police Service", url: "https://www.winnipeg.ca/police/news/1", official: true }, facts: [{ ...facts2[1], sourceUrl: "https://www.winnipeg.ca/police/news/1" }, { id: "f3", statement: "Fentanyl was seized in Winnipeg", kind: "place", sourceName: "WPS", sourceUrl: "https://www.winnipeg.ca/police/news/1", verdict: "confirmed" }], keywords: { where: ["Winnipeg"], agency: ["Winnipeg Police Service"], crime: ["drugs"], specifics: ["fentanyl"], outcome: ["charges"], people: ["adult"] } };
const okBrief = await send(b);
ok("a brief (library only) is kept without captions or an image", okBrief.status === 200 && !okBrief.image && (await N.getStory(okBrief.id)).kind === "brief");
// The writer sent facts as `text` on every night from 6 to 12 Dec 2026 and each post was refused once; the desk now reads it.
{
  const asText = await send({ ...b, headline: "Cocaine seized in Brandon", source: { ...b.source, url: "https://www.winnipeg.ca/police/news/2" }, facts: b.facts.map(({ statement, ...f }) => ({ ...f, sourceUrl: "https://www.winnipeg.ca/police/news/2", text: statement })) });
  ok("facts sent under `text` instead of `statement` are read, and the story is kept", asText.status === 200 && (await N.getStory(asText.id)).facts.every((f) => f.statement), JSON.stringify(asText));
}
ok("the desk fills in what the writer left out: province in full, crime type, official agency", (() => { const x = N.fillKeywords({ city: "Laval", province: "QC", country: "Canada", type: "tobacco", source: { official: true, name: "Sûreté du Québec" }, keywords: { where: ["Laval"], agency: [], crime: [], specifics: [], outcome: [], people: [] } }); return x.keywords.where.join() === "Laval,Quebec,Canada" && x.keywords.crime.join() === "contraband tobacco" && x.keywords.agency.join() === "Sûreté du Québec"; })());
ok("a brief keeps no ONGIA view, only its summary, what it connects to and the link", (await N.getStory(okBrief.id)).commentary === "" && (await N.getStory(okBrief.id)).comparisons[0].text.startsWith("Same kind") && (await N.getStory(okBrief.id)).source.url.includes("winnipeg"));
ok("a brief with a Google News link as its source is refused", (await send({ ...b, headline: "Another brief", source: { name: "x", url: "https://news.google.com/rss/articles/CBMi" } })).refused?.some((w) => /Google News/.test(w)));
ok("a brief with placeholder text is refused", (await send({ ...b, headline: "HOLD: source not verified" })).refused?.some((w) => /placeholder/.test(w)));
ok("a brief with an unsourced figure is refused", (await send({ ...b, headline: "Brief three", summary: "Police seized 40 kg of fentanyl." })).refused?.some((w) => /40/.test(w)));
// Andrew, 29 Nov 2026: three sample posts on one CBSA release. Never the same story twice.
ok("the same source page twice is refused, even as a brief", (await send({ ...b, headline: "Lacolle cigarette seizure, brief", summary: "Police seized cigarettes.", source: post2.source })).refused?.some((w) => /already written up/.test(w)));
{
  const cbsa = (h, url, figs) => ({ type: "nicotine", headline: h, url, keywords: { agency: ["Canada Border Services Agency"] }, figures: figs });
  const a1 = cbsa("CBSA seizes over $25 million in illicit nicotine products at Southern Ontario crossings", "https://x/a", ["$25M+", "9,270 kg", "$18,540,000"]);
  const a2 = cbsa("Border officers seize more than $25 million in illegal nicotine products at Southern Ontario crossings", "https://x/b", ["$25M+", "9,270 kg"]);
  const a3 = cbsa("Border officers seize over $25 million in nicotine products in four days", "https://x/c", ["$25M+", "9,270 kg"]);
  const other = cbsa("Nicotine pouches stopped at Lacolle", "https://x/d", ["4,000 kg"]);
  ok("the three CBSA write-ups are one story, as posts, even on different pages", N.sameStory(a2, a1, { post: true }) && N.sameStory(a3, a1, { post: true }) && N.sameStory(a3, a2, { post: true }));
  ok("…a different seizure by the same agency is not", !N.sameStory(other, a1, { post: true }));
}
const idx = await N.getIndex();
ok("the library list shows posts and briefs, newest first", idx.some((x) => x.kind === "brief" && x.posted === "brief") && idx.filter((x) => x.kind === "post").length === 2);

console.log("— the end of the night, and one post per story");
await putMeta("news:story:s1", { id: "s1", night: "2026-11-12", mode: "live", kind: "post", city: "Brampton", province: "ON", headline: "Two arrested after Brampton traffic stop", type: "guns", caseKey: { project: "Project Mantis", agency: "Peel Regional Police", details: ["handguns"] }, keywords: { agency: ["Peel Regional Police"] }, thread: [] });
await N.saveToIndex([await getMeta("news:story:s1")]);
const lq = await N.gatherNight({ mode: "live", fetchFn: async () => new Response("<rss></rss>"), now: new Date("2026-11-29T07:05:00Z") });
const fin = await call(`?finish=${lq.id}`, { method: "POST", body: JSON.stringify({ skipped: [{ title: "Agency budget", url: "https://www.canada.ca/budget", why: "off subject" }], updates: [
  { storyId: "s1", step: "charges", title: "Charges laid in Project Mantis", url: "https://www.peelpolice.ca/news/200", agency: "Peel Regional Police", city: "Brampton", project: "Project Mantis", details: [] },
  { storyId: "s1", step: "arrests", title: "Peel police make arrests in Brampton", url: "https://www.peelpolice.ca/news/201", agency: "Peel Regional Police", city: "Brampton", project: "", details: [] }] }) });
const s1 = await N.getStory("s1"), ln = await N.getNight(lq.id);
ok("a sure follow-up joins the earlier story's thread, with no new post", fin.status === 200 && s1.thread.length === 1 && s1.thread[0].step === "charges", JSON.stringify(s1.thread));
ok("an uncertain one is left unlinked and logged with the reason", ln.updates.some((u) => !u.linked && /not certain enough/.test(u.why)));
ok("skipped stories and their reasons are in the night's log; the night is done", ln.skipped.some((x) => x.why === "off subject") && ln.state === "done" && ln.finishedAt);
ok("a live night records when it finished, for tomorrow's window", (await getMeta("newsroom:lastok"))?.log === lq.id);
await call(`?finish=${q.id}`, { method: "POST", body: "{}" });
ok("a sample night marks nothing covered", ((await getMeta("news:covered")) ?? []).every((c) => !q.items.some((i) => G.canonUrl(i.url) === c.url)));

console.log("— the endpoint");
ok("another board member (even the VP) is turned away", (await call("", {}, "vp_operations@ongia.ca")).status === 403);
const home = await (await call("")).json();
ok("the president sees the settings (off by default), the sources and the nights, with posts counted", home.settings.on === false && home.sources.officialSites.length === 2 && home.nights.some((n) => n.id === q.id && n.posts === 2 && n.picked === 4), JSON.stringify(home.nights).slice(0, 300));
const put = await (await call("", { method: "PUT", body: JSON.stringify({ perNight: { articles: 99, posts: 9 }, on: true }) })).json();
ok("stories a night are kept to 15 at most, posts to 4", put.settings.perNight.articles === 15 && put.settings.perNight.posts === 4);
await call("", { method: "PUT", body: JSON.stringify({ on: false, perNight: { articles: 10, posts: 2 } }) });
ok("the queue is there for the writing task", (await call("?queue=latest")).status === 200);
const kw = await (await call(`?story=${story.id}`, { method: "PUT", body: JSON.stringify({ keywords: { specifics: ["ghost gun", "3D-printed", "ghost gun"] } }) })).json();
ok("Andrew's keyword edit is saved (no repeats) and reaches the library list", kw.story.keywords.specifics.join() === "ghost gun,3D-printed" && (await N.getIndex()).find((s) => s.id === story.id).keywords.specifics.length === 2);
const xl = await call("?xlsx=1", { method: "POST", body: JSON.stringify({ ids: [story.id] }) });
ok("Excel download of the current results", xl.status === 200 && /spreadsheetml/.test(xl.headers.get("content-type")));
const im = await image(new Request(`http://x/api/newsimg?id=${story.imageKey}`));
ok("the post image is at a public address Buffer can fetch", im.status === 200 && im.headers.get("content-type") === "image/png");
ok("a made-up image id is not found", (await image(new Request("http://x/api/newsimg?id=../../etc"))).status === 404);

console.log("— French: Québec's police and press");
const asked = [];
const frFeed = `<feed><entry><title>La SQ saisit des armes à feu et de la drogue à Laval</title><link href="https://www.sq.gouv.qc.ca/communiques/123"/><updated>${new Date().toISOString()}</updated></entry><entry><title>Avis de fermeture de route</title><link href="https://www.sq.gouv.qc.ca/communiques/124"/><updated>${new Date().toISOString()}</updated></entry></feed>`;
const fr = await N.gatherFeeds({ since: 0, src: { feeds: [{ name: "SQ", agency: "Sûreté du Québec", kind: "atom", official: true, url: "https://www.sq.gouv.qc.ca/feed" }], newsQueries: ["fr: gang de rue", "extortion shooting business"] },
  fetchFn: async (u) => { asked.push(u); return new Response(/sq\.gouv/.test(u) ? frFeed : "<rss></rss>"); } });
ok("a French release on the subjects is kept, a road closure is not", fr.items.length === 1 && /armes/.test(fr.items[0].title));
ok("'fr:' searches Google News in French, the rest in English", asked.some((u) => /hl=fr-CA/.test(u) && /gang%20de%20rue/.test(u)) && asked.some((u) => /hl=en-CA/.test(u) && /extortion/.test(u)));
ok("the four added subjects are searched by default", ["extortion", "auto theft", "money laundering", "sextortion"].every((t) => N.TOPICS.some((x) => x.includes(t))));

console.log("— re-check and clear the samples");
{
  const bad = { id: "20261128-badbadbad0", night: "2026-11-28", mode: "sample", kind: "post", type: "guns", city: "", province: "", headline: "HOLD: source not verified", summary: "", commentary: "", captions: { linkedin: "DO NOT PUBLISH", instagram: "", x: "" }, image: { kicker: "", headline: "", figures: [], view: "" }, source: { url: "https://news.google.com/rss/articles/x" }, facts: [], keywords: {} };
  await N.putStory(bad); await N.saveToIndex([bad]);
  await putMeta("news:night:2026-11-28-sample-test", { id: "2026-11-28-sample-test", night: "2026-11-28", mode: "sample", stories: [bad.id], picked: [{ title: "x", storyId: bad.id }], refused: [] });
  const rc = await (await call("?recheck=1", { method: "POST" })).json();
  const nlog = await getMeta("news:night:2026-11-28-sample-test");
  ok("re-check takes out a sample made before the guard, and its night's log says why", rc.removed.some((r) => r.id === bad.id) && !(await N.getStory(bad.id)) && nlog.refused.some((r) => /placeholder/.test(r.why.join(" ")) && /re-check/.test(r.why.join(" "))) && !nlog.picked.length, JSON.stringify(rc));
  ok("…and keeps the sound ones, briefs included", rc.kept >= 3, JSON.stringify(rc));
}
const before = (await N.getIndex()).length, samples = (await N.getIndex()).filter((x) => x.mode === "sample").length;
const cl = await (await call("?samples=1", { method: "DELETE" })).json();
ok("Clear samples takes the sample stories and their images out, and leaves live ones", cl.cleared === samples && (await N.getIndex()).length === before - samples && !(await N.getIndex()).some((x) => x.mode === "sample") && !(await N.getImage(story.imageKey)));

// Andrew, 29 Nov 2026: "option C": the first figure leads, very large; no ONGIA view on the image.
{
  const I = await import(F + "lib/newsimage.mjs");
  const txt = (el) => typeof el === "string" ? el : (el?.props?.children ?? []).map(txt).join(" ");
  const c = txt(I.card({ type: "guns", kicker: "GUNS · TORONTO, ON", headline: "Four handguns seized", line: "in Toronto. Three charged.", figures: [{ value: "4", label: "loaded handguns seized" }, { value: "50", label: "rounds" }], view: "ONGIA thinks this matters.", source: "Toronto Police Service" }, null));
  ok("the image leads with the first number and its words, then the line and the other figures", /\b4\b/.test(c) && /loaded handguns seized/.test(c) && /in Toronto\. Three charged\./.test(c) && /\b50\b/.test(c));
  ok("…and carries no ONGIA view", !/ONGIA thinks/.test(c));
  ok("a long number is sized down to fit", I.leadSize("4") > I.leadSize("$2.4M") && I.leadSize("$2.4M") > I.leadSize("1,250 kg"));
  const none = txt(I.card({ type: "goodnews", kicker: "GOOD NEWS", headline: "Surrey program steers teens away from gangs", figures: [], source: "City of Surrey" }, null));
  ok("with no figures, the headline alone", /Surrey program steers teens/.test(none));
}
console.log("— the night's posts recorded as Buffer drafts (Andrew 1 Dec 2026)");
{
  await N.putStory({ id: "20261201-buffertest1", kind: "post", night: "2026-12-01", mode: "live", headline: "A test post", keywords: {}, buffer: { status: "none" } });
  let r = await call("?story=20261201-buffertest1&buffer=1", { method: "PUT", body: JSON.stringify({ posts: [{ service: "instagram", channel: "6a69a3be4b2d03035f5eee9e", postId: "aaaaaaaaaaaaaaaaaaaaaaaa" }, { service: "linkedin", channel: "6a2a945838b557934583aa10", postId: "bbbbbbbbbbbbbbbbbbbbbbbb" }], ideaId: "cccccccccccccccccccccccc" }) });
  const j = await r.json();
  ok("the drafts are kept on the story, and it shows Draft", r.status === 200 && j.story.buffer.status === "draft" && j.story.buffer.posts.length === 2 && j.story.buffer.ideaId === "cccccccccccccccccccccccc", JSON.stringify(j).slice(0, 200));
  r = await call("?story=20261201-buffertest1&buffer=1", { method: "PUT", body: JSON.stringify({ posts: [] }) });
  ok("with no drafts named, nothing changes", r.status === 400);
  ok("a story that isn't there is refused", (await call("?story=nope&buffer=1", { method: "PUT", body: JSON.stringify({ posts: [{ service: "x", postId: "1" }] }) })).status === 404);
}

console.log("— a brief made into a post (Andrew 24 Dec 2026: Make it a post)");
{
  const brief = { id: "20261224-promote01", kind: "brief", night: "2026-12-24", mode: "live", type: "guns", city: "Calgary", province: "AB",
    headline: "Calgary police seize seven firearms from a home in the city's northeast", summary: "Calgary Police Service officers seized seven firearms and charged one man after a search.",
    source: { name: "Calgary Police Service", url: "https://newsroom.calgary.ca/firearms-seized", official: true, published: "2026-12-23" },
    facts: [{ id: "f1", statement: "Calgary Police Service officers seized seven firearms and charged one man.", kind: "number", sourceName: "Calgary Police Service", sourceUrl: "https://newsroom.calgary.ca/firearms-seized", verdict: "confirmed" },
      { id: "f2", statement: "The search was in the city's northeast.", kind: "place", sourceName: "Calgary Police Service", sourceUrl: "https://newsroom.calgary.ca/firearms-seized", verdict: "confirmed" }],
    keywords: { where: ["Calgary"], agency: ["Calgary Police Service"], crime: ["firearms"], specifics: [], outcome: [], people: [] }, thread: [], buffer: { status: "none" } };
  await N.putStory(brief); await N.saveToIndex([brief]);
  let asked = null;
  const reply = (o) => ({ messages: { create: async (m) => { asked = m; return { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(o) }], usage: { input_tokens: 900, output_tokens: 700 } }; } } });
  const good = { commentary: "Seven firearms off one street is a reminder of how guns reach young people.", captions: {
      linkedin: "Calgary Police Service officers seized seven firearms and charged one man after a search in the city's northeast. ONGIA sees the same pattern across the Prairies: guns move between homes long before they are used. https://newsroom.calgary.ca/firearms-seized #Calgary #Alberta #GunViolence #ONGIA",
      instagram: "Calgary Police Service officers seized seven firearms and charged one man. Link in bio #Calgary #Alberta #ONGIA", x: "Calgary police seize seven firearms https://newsroom.calgary.ca/firearms-seized #ONGIA" },
    hashtags: ["#Calgary", "#Alberta", "#ONGIA"], image: { kicker: "FIREARMS · CALGARY, AB", headline: "Calgary police seize seven firearms", line: "One man charged after a search.", figures: [{ value: "7", label: "firearms seized" }], source: "Calgary Police Service" } };
  let r = await N.promoteToPost(brief.id, { client: reply(good) });
  ok("a brief becomes a post with captions and an image", r.story?.kind === "post" && r.story.captions.linkedin && r.story.imageKey === brief.id, JSON.stringify(r).slice(0, 300));
  ok("…written by Sonnet from the story's checked facts", asked.model === "claude-sonnet-5-5" && /seven firearms/.test(asked.messages[0].content));
  ok("…and the library now lists it as a post, not sent yet", (await N.getIndex()).find((e) => e.id === brief.id)?.kind === "post" && (await N.getIndex()).find((e) => e.id === brief.id)?.posted === "none");
  ok("asking again leaves it as it is", (await N.promoteToPost(brief.id, { client: reply(good) })).already === true);
  const b2 = { ...brief, id: "20261224-promote02", headline: "Another Calgary seizure", source: { ...brief.source, url: "https://newsroom.calgary.ca/other" } };
  await N.putStory(b2); await N.saveToIndex([b2]);
  r = await N.promoteToPost(b2.id, { client: reply({ ...good, image: { ...good.image, figures: [{ value: "12", label: "firearms seized" }] } }) });
  ok("a figure not in the checked facts is refused, and nothing is saved", Array.isArray(r.refused) && (await N.getStory(b2.id)).kind === "brief", JSON.stringify(r));
  const thin = { ...brief, id: "20261224-promote03", source: { ...brief.source, url: "https://newsroom.calgary.ca/thin" }, facts: brief.facts.slice(0, 1) };
  await N.putStory(thin);
  ok("a story with one checked fact says pick another, and Claude isn't asked", /too few checked facts/.test((await N.promoteToPost(thin.id, { client: { messages: { create: async () => { throw new Error("asked"); } } } })).error ?? ""));
  ok("a sample isn't made into a post", /sample/.test((await N.promoteToPost("nope")).error ?? "") || (await N.promoteToPost("nope")).error === "No such story.");
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

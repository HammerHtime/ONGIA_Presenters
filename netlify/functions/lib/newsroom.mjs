/**
 * The Newsroom (spec 28 Nov 2026, with Andrew's changes that day). Each night: up to 10 Canadian stories on ONGIA's
 * subjects go into the library, written up with ONGIA's view; the top 2, on two different subjects, become social
 * posts with the branded image (Andrew: "I don't need 5-8 posts … only the top two"). Nothing is ever posted without
 * him: posts go to Buffer as drafts.
 *
 * The work is split so that nothing is billed by the word (Andrew: the reading and writing run on his Claude plan,
 * and that is the default for every build):
 *  1. gather   (this desk, free) at 2 a.m. Toronto: the feeds and Google News in English and French, back to the last
 *              night that finished; the same story from several outlets made one; anything covered dropped. Saved as
 *              the night's queue.
 *  2. write    (a scheduled Claude task on Andrew's plan, newsroom/NIGHTLY.md) picks up the queue, chooses up to 10,
 *              reads each source, writes them up, makes the top 2 into posts, has a separate pass check every fact,
 *              applies the humanizer's rules, and submits each story here.
 *  3. guard    (this desk, free) refuses a story that names anyone, carries a number no checked source has, states the
 *              law unconfirmed, is incomplete or has placeholder text; draws the post images; files the library.
 *
 * A "sample" night does all of it but sends nothing and marks nothing covered.
 */
import { fitX } from "./newsbuffer.mjs";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { getMeta, putMeta, listMetaKeys, writeRaw, readRaw, deleteMeta } from "./store.mjs";
import { collapse, refusals, caseMatch, canonUrl, onDomain, domainOf, fold, incomplete, unsourcedNumbers, lawProblems, likeness } from "./newsguard.mjs";
import { renderPost, TYPES, typeOf } from "./newsimage.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SOURCES_FILE = [path.join(HERE, "newsroom-sources.json"), path.resolve(process.cwd(), "netlify/functions/lib/newsroom-sources.json"), "/var/task/netlify/functions/lib/newsroom-sources.json"].find((f) => existsSync(f));
const FILE_SOURCES = SOURCES_FILE ? JSON.parse(readFileSync(SOURCES_FILE, "utf8")) : { feeds: [], officialSites: [], newsQueries: [], governmentDomains: [] };


export const TOPICS = [
  "organized crime", "street gangs and gang activity", "guns, gun seizures and shootings", "drug seizures", "home invasions",
  "arrests and charges in these areas", "youth violence, youth arrested with guns, youth in shootings", "human trafficking",
  "illicit and contraband tobacco (seizures, importing, exporting)", "contraband nicotine pouches (Zyn and others)",
  "extortion (including the business extortion and shootings in BC, Alberta and Ontario)",
  "auto theft and carjacking by organized rings (stolen cars shipped out through the ports)", "money laundering by organized crime",
  "sextortion and online exploitation of young people",
  // Andrew, 30 Nov 2026: "this will be big" in 2027. Youth hired through apps and group chats for shootings, arsons,
  // home invasions and kidnappings; ONGIA calls it criminals for hire (Andrew's choice, 30 Nov 2026).
  "criminals for hire: youth recruited through apps and group chats to commit shootings, arsons, home invasions and kidnappings",
  "good news: police and community programs that steer young people away from gangs and violence",
];
// Up to 10 stories a night into the library; the top 2 (two different subjects) become posts (Andrew, 28 Nov 2026).
const DEFAULTS = { on: false, perNight: { articles: 10, posts: 2 }, topics: TOPICS, sources: null, comments: 2, bigPicture: 1 };

export async function settings() {
  const s = (await getMeta("newsroom:settings")) ?? {};
  const pn = s.perNight ?? {};
  return { ...DEFAULTS, ...s, perNight: { articles: pn.articles ?? DEFAULTS.perNight.articles, posts: pn.posts ?? DEFAULTS.perNight.posts } };
}
export async function saveSettings(patch, who) {
  const cur = await settings();
  const next = { ...cur, ...patch, perNight: { ...cur.perNight, ...(patch.perNight ?? {}) }, changedBy: who ?? "", changedAt: new Date().toISOString() };
  const n = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : d);
  next.perNight = { articles: n(next.perNight.articles, 1, 15, 10), posts: n(next.perNight.posts, 0, 4, 2) };
  next.topics = (Array.isArray(next.topics) ? next.topics : TOPICS).map((t) => String(t).trim().slice(0, 200)).filter(Boolean).slice(0, 40);
  next.on = !!next.on;
  await putMeta("newsroom:settings", next);
  return next;
}
/** The sources: the file in the repository, or the Control room's own list when Andrew has changed it there. */
export function sourcesFrom(s) {
  const o = s?.sources ?? {};
  return {
    feeds: o.feeds ?? FILE_SOURCES.feeds, officialSites: o.officialSites ?? FILE_SOURCES.officialSites,
    newsQueries: o.newsQueries ?? FILE_SOURCES.newsQueries, governmentDomains: FILE_SOURCES.governmentDomains,
  };
}

// ── storage ──────────────────────────────────────────────────────────────────────────────────────────────────────
// news:story:<id> one story (kept for good); news:index the compact list the library screen searches; news:night:<id>
// one night's log; news:covered what has been written up (addresses and headlines), so nothing is repeated;
// news:img:<id> the post image. Kept under meta: so the nightly backup and the restore carry them like everything else.
export const getStory = (id) => getMeta(`news:story:${id}`);
export const putStory = (s) => putMeta(`news:story:${s.id}`, s);
export const getIndex = async () => (await getMeta("news:index")) ?? [];
export const getNight = (id) => getMeta(`news:night:${id}`);
export async function listNights(limit = 30) {
  return (await listMetaKeys("news:night:")).map((k) => k.slice("news:night:".length)).sort().reverse().slice(0, limit);
}
export const getCovered = async () => (await getMeta("news:covered")) ?? [];
export const putImage = (id, bytes) => writeRaw(`meta:news:img:${id}`, bytes, { contentType: "image/png" });
export const getImage = async (id) => (await readRaw(`meta:news:img:${id}`))?.bytes ?? null;

/** Take every sample story (and its image) out of the library; the nights' logs stay. Returns how many went. */
export async function clearSamples() {
  const idx = await getIndex();
  const gone = idx.filter((s) => s.mode === "sample");
  for (const s of gone) { await deleteMeta(`news:story:${s.id}`); await deleteMeta(`news:img:${s.id}`); }
  await putMeta("news:index", idx.filter((s) => s.mode !== "sample"));
  return gone.length;
}

/**
 * Today's guards applied again to the sample stories already in the library (no Claude, no cost): a story that would be
 * refused now is taken out, with the reason added to its night's log. For samples made before a guard existed.
 */
export async function recheckSamples() {
  const idx = await getIndex();
  const gov = FILE_SOURCES.governmentDomains;
  const out = { kept: 0, removed: [] };
  const why = new Map();
  const seen = new Map();
  for (const e of idx.filter((x) => x.mode === "sample").sort((a, b) => String(a.id).localeCompare(String(b.id)))) {
    const s = await getStory(e.id);
    if (!s) continue;
    const texts = [s.headline, s.summary, s.commentary, ...Object.values(s.captions ?? {}), s.image?.kicker, s.image?.headline, s.image?.view, ...(s.image?.figures ?? []).flatMap((f) => [f.value, f.label]), s.andrewComment];
    const required = requiredOf(s);
    const w = [...incomplete({ texts, required, sourceUrl: s.source?.url, facts: s.facts }), ...lawProblems(s.facts, gov)];
    const nums = unsourcedNumbers(texts, s.facts, sourceNamesOf(s)); if (nums.length) w.push(`has numbers no checked source carries: ${nums.join(", ")}`);
    // One story, once: a sample that repeats one already kept (the same source, or the same headline) goes too.
    const twin = !w.length && [...seen.values()].find((k) => (s.source?.url && canonUrl(k.url) === canonUrl(s.source.url)) || likeness(k.headline, s.headline) >= 0.7);
    if (twin) w.push(`same story as an earlier sample ("${twin.headline}")`);
    if (!w.length) { out.kept++; seen.set(s.id, { url: s.source?.url ?? "", headline: s.headline }); continue; }
    await deleteMeta(`news:story:${s.id}`); await deleteMeta(`news:img:${s.id}`);
    out.removed.push({ id: s.id, night: s.night, title: s.headline || "(no headline)", why: w });
    why.set(s.id, { title: s.headline || "(no headline)", why: w });
  }
  if (out.removed.length) {
    await putMeta("news:index", idx.filter((x) => !why.has(x.id)));
    for (const id of await listNights(60)) {
      const n = await getNight(id);
      const hit = (n?.stories ?? []).filter((sid) => why.has(sid));
      if (!hit.length) continue;
      n.stories = n.stories.filter((sid) => !why.has(sid));
      n.picked = (n.picked ?? []).filter((p) => !why.has(p.storyId));
      n.refused = [...(n.refused ?? []), ...hit.map((sid) => ({ title: why.get(sid).title, url: "", why: [...why.get(sid).why, "refused on a later re-check"] }))];
      await putMeta(`news:night:${id}`, n);
    }
  }
  return out;
}

/** The library list entry for a story: what the tiles and the search need, no more. */
export const indexEntry = (s) => ({
  id: s.id, night: s.night, mode: s.mode, type: s.type, typeLabel: typeOf(s.type).label, city: s.city, province: s.province,
  kind: s.kind ?? "post", headline: s.headline, summary: s.summary, commentary: s.commentary, keywords: s.keywords, posted: s.kind === "brief" ? "brief" : s.buffer?.status ?? "none",
  thread: (s.thread ?? []).length, threadLatest: (s.thread ?? []).at(-1)?.step ?? "", image: !!s.imageKey,
  url: s.source?.url ? canonUrl(s.source.url) : "", figures: (s.image?.figures ?? []).map((f) => f.value),
});

/**
 * Is this the same story as one already written up? (Andrew, 29 Nov 2026: three posts on one CBSA release "would look
 * bad on our part".) The same source page always is. For a post, so is a near-identical headline, or the same kind of
 * story from the same agency with a key figure in common.
 */
export function sameStory(a, b, { post = false } = {}) {
  const ua = a.url || (a.source?.url ? canonUrl(a.source.url) : ""), ub = b.url || (b.source?.url ? canonUrl(b.source.url) : "");
  if (ua && ua === ub) return true;
  if (likeness(a.headline, b.headline) >= (post ? 0.6 : 0.7)) return true;
  if (!post || a.type !== b.type) return false;
  const ag = (x) => new Set([...(x.keywords?.agency ?? []), x.caseKey?.agency].filter(Boolean).map((v) => fold(v).trim()));
  const A = ag(a), B = ag(b);
  if (![...A].some((v) => B.has(v))) return false;
  const figs = (x) => new Set((x.figures ?? x.image?.figures?.map((f) => f.value) ?? []).map((v) => String(v).replace(/[^0-9.]/g, "")).filter((v) => v.length >= 2));
  const FA = figs(a), FB = figs(b);
  return [...FA].some((v) => FB.has(v));
}
export async function saveToIndex(stories) {
  const idx = await getIndex();
  const byId = new Map(idx.map((e) => [e.id, e]));
  for (const s of stories) byId.set(s.id, indexEntry(s));
  const next = [...byId.values()].sort((a, b) => String(b.night).localeCompare(String(a.night)) || String(b.id).localeCompare(String(a.id)));
  await putMeta("news:index", next);
  return next;
}

// ── the Toronto night ────────────────────────────────────────────────────────────────────────────────────────────
export function torontoDate(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
export function torontoHour(d = new Date()) {
  return Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", hour: "numeric", hourCycle: "h23" }).format(d));
}
const longDate = (iso) => { try { return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }); } catch { return iso; } };

// ── 1. gather (free) ────────────────────────────────────────────────────────────────────────────────────────────────────
const unent = (s) => String(s ?? "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const tag = (xml, t) => { const m = xml.match(new RegExp(`<${t}\\b[^>]*>([\\s\\S]*?)</${t}>`, "i")); return m ? unent(m[1]) : ""; };
/** The items of an RSS or Atom feed: title, link, when, summary, outlet. */
export function parseFeed(xml) {
  const items = [];
  for (const m of String(xml).matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)) {
    const x = m[0];
    const link = tag(x, "link") || (x.match(/<link\b[^>]*href="([^"]+)"/i)?.[1] ?? "");
    items.push({ title: tag(x, "title"), url: unent(link), published: tag(x, "pubDate") || tag(x, "updated") || tag(x, "published"), snippet: tag(x, "description") || tag(x, "summary"), outlet: tag(x, "source") || tag(x, "name") });
  }
  return items.filter((i) => i.title && i.url);
}
// English and French (Québec's police and press publish in French; the posts are still written in English).
const TOPIC_WORDS = /for hire|for-hire|à forfait|sur commande|kidnap|enlèvement|arson|incendie|gang|organi[sz]ed crime|firearm|gun|shoot|weapon|drug|fentanyl|cocaine|meth|opioid|seiz|traffick|tobacco|cigarette|nicotine|zyn|pouch|home invasion|youth|teen|charged|arrest|extortion|launder|contraband|smuggl|border|prevention|mentor|carjack|auto theft|stolen vehicle|car theft|sextortion|exploitation|crime organisé|gang de rue|arme|fusillade|coups de feu|drogue|stupéfiant|saisie|traite de personnes|proxénétisme|tabac|cigarettes|sachets de nicotine|invasion de domicile|jeunes|adolescent|arrestation|accusé|extorsion|blanchiment|vol de véhicule|vol d'auto|sextorsion|prévention/i;

async function fetchText(url, fetchFn, ms = 12000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetchFn(url, { signal: ctl.signal, headers: { "user-agent": "Mozilla/5.0 (compatible; ONGIA-Newsroom/1.0; +https://ongia.ca)", accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*" } });
    if (!r.ok) throw new Error(`answered ${r.status}`);
    return await r.text();
  } finally { clearTimeout(t); }
}

/** The feeds and Google News, read directly (no cost). Each source's outcome goes in the log. */
export async function gatherFeeds({ src, since, until = Infinity, fetchFn = fetch }) {
  const out = [], notes = [];
  const fresh = (p) => { const t = Date.parse(p); return Number.isFinite(t) ? t >= since && t <= until : until === Infinity; };
  await Promise.all(src.feeds.map(async (f) => {
    try {
      const items = parseFeed(await fetchText(f.url, fetchFn)).filter((i) => fresh(i.published) && (f.official ? TOPIC_WORDS.test(`${i.title} ${i.snippet}`) : TOPIC_WORDS.test(i.title)));
      for (const i of items) out.push({ ...i, outlet: f.agency || i.outlet || f.name, agency: f.agency || "", official: !!f.official, via: f.name });
      notes.push({ source: f.name, found: items.length });
    } catch (e) { notes.push({ source: f.name, error: e.name === "AbortError" ? "no answer in 12 seconds" : e.message }); }
  }));
  await Promise.all(src.newsQueries.map(async (q) => {
    // "fr: …" searches Google News in French (Québec); everything else in English.
    const fr = /^fr:\s*/i.test(q), term = q.replace(/^fr:\s*/i, "");
    // An earlier day (a sample of a past night) asks Google for that day; otherwise the last day.
    const ymd = (t) => new Date(t).toISOString().slice(0, 10);
    const when = until === Infinity ? "when:1d" : `after:${ymd(since - 86400000)} before:${ymd(until + 86400000)}`;
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(`${term} ${when}`)}&hl=${fr ? "fr-CA" : "en-CA"}&gl=CA&ceid=CA:${fr ? "fr" : "en"}`;
    try {
      const items = parseFeed(await fetchText(url, fetchFn)).filter((i) => fresh(i.published)).slice(0, 12);
      for (const i of items) {
        const outlet = i.outlet || i.title.split(" - ").at(-1);
        out.push({ ...i, title: i.title.replace(/\s+-\s+[^-]+$/, ""), outlet, official: false, via: `Google News: ${q}` });
      }
      notes.push({ source: `Google News: ${q}`, found: items.length });
    } catch (e) { notes.push({ source: `Google News: ${q}`, error: e.message }); }
  }));
  return { items: out, notes };
}

// ── the night's queue ────────────────────────────────────────────────────────────────────────────────────────────
// news:queue:<night id> what the desk gathered for one night, for the writing task to pick up.
export const getQueue = (id) => getMeta(`news:queue:${id}`);
export async function latestQueue({ mode = null } = {}) {
  const ids = (await listMetaKeys("news:queue:")).map((k) => k.slice("news:queue:".length)).sort().reverse();
  for (const id of ids) { const q = await getQueue(id); if (q && (!mode || q.mode === mode)) return q; }
  return null;
}

/**
 * Gather one night (free: no Claude). `daysAgo` lets a sample cover an earlier night; a live night reads back to the
 * last night that finished, so a missed night is caught up. Returns the queue.
 */
export async function gatherNight({ mode = "sample", daysAgo = 0, now = new Date(), fetchFn = fetch, by = "the nightly run" } = {}) {
  const set = await settings();
  const src = sourcesFrom(set);
  if (mode === "live") daysAgo = 0;
  daysAgo = Math.max(0, Math.min(6, Math.round(Number(daysAgo) || 0)));
  const end = now.getTime() - daysAgo * 86400000;
  const until = daysAgo ? end : Infinity;
  const night = torontoDate(new Date(end));
  const lastOk = await getMeta("newsroom:lastok");
  const since = daysAgo ? end - 86400000 : Math.min(now.getTime() - 24 * 3600 * 1000, lastOk?.at ? Date.parse(lastOk.at) : Infinity);
  const id = `${night}-${mode}-${randomBytes(2).toString("hex")}`;
  const feeds = await gatherFeeds({ src, since, until, fetchFn });
  const covered = await getCovered();
  const { kept, dropped } = collapse(feeds.items, covered);
  const items = kept.slice(0, 80).map((c, i) => ({ n: i + 1, title: c.title, url: c.url, outlet: c.outlet ?? "", official: !!c.official, published: c.published ?? "", snippet: String(c.snippet ?? "").slice(0, 400), also: c.also ?? [] }));
  const queue = { id, night, mode, by, since: new Date(since).toISOString(), until: daysAgo ? new Date(end).toISOString() : null, createdAt: new Date().toISOString(), items, settings: { perNight: set.perNight, topics: set.topics, comments: set.comments, bigPicture: set.bigPicture } };
  await putMeta(`news:queue:${id}`, queue);
  await putMeta(`news:night:${id}`, { id, night, mode, by, startedAt: queue.createdAt, finishedAt: null, state: "gathered", since: queue.since, until: queue.until,
    sources: feeds.notes, found: feeds.items.map((c) => ({ title: c.title, url: c.url, outlet: c.outlet, official: !!c.official })), skipped: dropped, picked: [], updates: [], refused: [], errors: [], stories: [], usage: { usd: 0, note: "written on Andrew's Claude plan" } });
  return queue;
}

/** What the writing task needs: the queue, ONGIA's recent stories (for case threads and comparisons), the rules. */
export async function queueBrief(id) {
  const q = id === "latest" ? await latestQueue() : await getQueue(id);
  if (!q) return null;
  const library = (await getIndex()).filter((s) => s.mode === "live").slice(0, 150).map((s) => ({ id: s.id, night: s.night, type: s.type, city: s.city, province: s.province, headline: s.headline, agency: s.keywords?.agency?.[0] ?? "" }));
  return { queue: q, library, types: Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [k, v.label])), governmentDomains: FILE_SOURCES.governmentDomains };
}

// Every story searchable by its place, agency and kind of crime (Andrew, 28 Nov 2026: "the province, the type of
// crime … the police service, agency, province, city"): what the writer left out is filled from the story itself.
const PROVINCES = { AB: "Alberta", BC: "British Columbia", MB: "Manitoba", NB: "New Brunswick", NL: "Newfoundland and Labrador", NS: "Nova Scotia", NT: "Northwest Territories", NU: "Nunavut", ON: "Ontario", PE: "Prince Edward Island", QC: "Quebec", SK: "Saskatchewan", YT: "Yukon" };
const CRIME = { tobacco: "contraband tobacco", nicotine: "nicotine pouches", guns: "guns", gangs: "gangs", organized: "organized crime", drugs: "drugs", homeinvasion: "home invasions", extortion: "extortion", autotheft: "auto theft", laundering: "money laundering", trafficking: "human trafficking", youth: "youth violence", sextortion: "sextortion", crimeforhire: "criminals for hire", goodnews: "good news" };
export function fillKeywords(s) {
  const k = s.keywords;
  const add = (group, v) => { const t = String(v ?? "").trim(); if (t && !k[group].some((x) => x.toLowerCase() === t.toLowerCase())) k[group].push(t); };
  add("where", s.city); add("where", PROVINCES[s.province]); add("where", s.country || "Canada");
  add("crime", CRIME[s.type]);
  if (s.type === "goodnews") add("outcome", "good news");
  if (s.source?.official && s.source.name) add("agency", s.source.name.replace(/\s*\((?:news release|official release)\)\s*$/i, "").replace(/\s+news release$/i, ""));
  return s;
}

// What must be there before a story is kept: a brief needs its headline and summary; a post its captions and image too.
export function requiredOf(s) {
  const base = { headline: s.headline, summary: s.summary };
  if (s.kind === "brief") return base;
  return { ...base, "LinkedIn caption": s.captions?.linkedin, "Instagram caption": s.captions?.instagram, "X caption": s.captions?.x, "image headline": s.image?.headline, "image kicker": s.image?.kicker };
}
/** The names of the outlets and agencies a story was written from: never read as figures ("Barrie 360"). */
const sourceNamesOf = (s) => [s.source?.name, ...(s.otherSources ?? []).map((o) => o.name), ...(s.facts ?? []).map((f) => f.sourceName)].filter(Boolean);
const textsOf = (s) => {
  const texts = [s.headline, s.summary, s.commentary], labels = ["the headline", "the summary", "the commentary"];
  if (s.kind !== "brief") {
    for (const [k, l] of [["linkedin", "the LinkedIn caption"], ["instagram", "the Instagram caption"], ["x", "the X caption"]]) { texts.push(s.captions?.[k]); labels.push(l); }
    for (const t of [s.image?.kicker, s.image?.headline, s.image?.view, ...(s.image?.figures ?? []).flatMap((f) => [f.value, f.label])]) { texts.push(t); labels.push("the image"); }
    texts.push(s.andrewComment); labels.push("Andrew's comment");
  }
  return { texts, labels };
};
const clean = (v, max = 4000) => String(v ?? "").trim().slice(0, max);
const list = (a, max = 30, len = 200) => (Array.isArray(a) ? a : []).map((x) => clean(x, len)).filter(Boolean).slice(0, max);

/**
 * One story from the writing task. The desk applies its guards; a refused story is not kept and the reasons come back
 * (so the task can fix it once and send it again). A post gets its image drawn. Returns { id } or { refused }.
 */
export async function submitStory(queueId, body) {
  const q = await getQueue(queueId);
  if (!q) return { error: "No such night." };
  const night = await getNight(queueId);
  const kind = body.kind === "post" ? "post" : "brief";
  const type = TYPES[body.type] ? body.type : "organized";
  const s = {
    kind, night: q.night, mode: q.mode, createdAt: new Date().toISOString(), by: clean(body.by, 80) || "the writing task",
    type, city: clean(body.city, 80), province: clean(body.province, 2).toUpperCase(), country: "Canada",
    // A library story is a summary, what it connects to and the link; no ONGIA view (Andrew, 28 Nov 2026). Only the
    // two posts carry ONGIA's view, in their captions.
    headline: clean(body.headline, 200), summary: clean(body.summary, 1500), commentary: kind === "post" ? clean(body.commentary, 3000) : "",
    captions: kind === "post" ? { linkedin: clean(body.captions?.linkedin), instagram: clean(body.captions?.instagram, 2500), x: fitX(clean(body.captions?.x, 1200)) } : null,
    image: kind === "post" ? { kicker: clean(body.image?.kicker, 80), headline: clean(body.image?.headline, 140), line: clean(body.image?.line, 140), view: clean(body.image?.view, 500), source: clean(body.image?.source, 120), figures: (Array.isArray(body.image?.figures) ? body.image.figures : []).slice(0, 3).map((f) => ({ value: clean(f?.value, 24), label: clean(f?.label, 50) })).filter((f) => f.value), date: longDate(/^\d{4}-\d{2}-\d{2}/.test(String(body.source?.published ?? "")) ? String(body.source.published).slice(0, 10) : q.night) } : null,
    andrewComment: kind === "post" ? clean(body.andrewComment, 4000) : "",
    source: { name: clean(body.source?.name, 160), url: clean(body.source?.url, 600), official: !!body.source?.official, published: clean(body.source?.published, 60) },
    otherSources: (Array.isArray(body.otherSources) ? body.otherSources : []).slice(0, 8).map((o) => ({ name: clean(o?.name, 120), url: clean(o?.url, 600) })).filter((o) => o.url),
    facts: (Array.isArray(body.facts) ? body.facts : []).slice(0, 40).map((f, i) => ({ id: clean(f?.id, 10) || `f${i + 1}`, statement: clean(f?.statement || f?.text || f?.claim || f?.fact, 600), kind: clean(f?.kind, 20) || "other", sourceName: clean(f?.sourceName, 160), sourceUrl: clean(f?.sourceUrl, 600), verdict: ["confirmed", "corrected", "removed"].includes(f?.verdict) ? f.verdict : null, corrected: clean(f?.corrected, 600), note: clean(f?.note, 300) })),
    comparisons: [...(Array.isArray(body.connections) ? body.connections : []), ...(Array.isArray(body.comparisons) ? body.comparisons : [])].slice(0, 6).map((c) => ({ text: clean(c?.text, 300), storyId: clean(c?.storyId, 40), sourceUrl: clean(c?.sourceUrl ?? c?.url, 600) })).filter((c) => c.text),
    keywords: Object.fromEntries(["where", "agency", "crime", "specifics", "outcome", "people"].map((k) => [k, list(body.keywords?.[k], 20, 80)])),
    hashtags: list(body.hashtags, 12, 40), bigPicture: !!body.bigPicture, why: clean(body.why, 400), rank: Number(body.rank) || null,
    caseKey: { project: clean(body.caseKey?.project, 120), agency: clean(body.caseKey?.agency, 160), details: list(body.caseKey?.details, 8, 80) },
    thread: [], buffer: { status: "none" },
  };
  fillKeywords(s);
  const names = list(body.namesInSources, 60, 120);
  const { texts, labels } = textsOf(s);
  const why = [...refusals({ texts, labels, names, facts: s.facts, sourceNames: sourceNamesOf(s), sourceUrl: s.source.url, required: requiredOf(s) }, { governmentDomains: FILE_SOURCES.governmentDomains, officialDomains: [] })];
  if (kind === "post" && (night?.picked ?? []).filter((p) => p.kind === "post").length >= (q.settings?.perNight?.posts ?? 2)) why.push(`already has ${q.settings?.perNight?.posts ?? 2} posts tonight; send it as a brief`);
  if (kind === "post" && (night?.picked ?? []).some((p) => p.kind === "post" && p.type === s.type)) why.push("tonight's other post is on the same subject; the two posts must be on different subjects");
  if ((night?.picked ?? []).length >= (q.settings?.perNight?.articles ?? 10)) why.push(`already has ${q.settings?.perNight?.articles ?? 10} stories tonight`);
  // Never the same story twice: against what is already in the library (live stories against live ones; a sample
  // against samples and live), back 60 days. A new step in a known case goes under "updates", not as a new story.
  {
    const since = Date.now() - 60 * 86400000;
    const pool = (await getIndex()).filter((e) => Date.parse(e.night) >= since && (s.mode === "sample" || e.mode !== "sample"));
    const near = pool.filter((e) => !e.url && e.type === s.type);
    const full = new Map((await Promise.all(near.map((e) => getStory(e.id)))).filter(Boolean).map((x) => [x.id, x]));
    const twin = pool.find((e) => sameStory(s, full.get(e.id) ?? e, { post: kind === "post" && (e.kind ?? "post") === "post" }) || sameStory(s, full.get(e.id) ?? e));
    if (twin) why.push(`already written up on ${longDate(twin.night)} ("${twin.headline}"): one story, one post. If this is a new step in that case, list it under updates; otherwise skip it`);
  }
  const title = s.headline || "(no headline)";
  if (why.length) {
    if (night) { night.refused.push({ title, url: s.source.url, kind, why, at: new Date().toISOString() }); await putMeta(`news:night:${queueId}`, night); }
    return { refused: why };
  }
  s.id = `${q.night.replace(/-/g, "")}-${randomBytes(5).toString("hex")}`;
  if (kind === "post") {
    const png = await renderPost({ type: s.type, kicker: s.image.kicker, headline: s.image.headline, line: s.image.line, figures: s.image.figures, source: s.image.source || s.source.name, date: s.image.date });
    await putImage(s.id, png);
    s.imageKey = s.id;
  }
  await putStory(s);
  await saveToIndex([s]);
  if (night) {
    night.picked.push({ title, url: s.source.url, why: s.why, storyId: s.id, kind, type: s.type });
    night.stories.push(s.id);
    // A refusal of the same story earlier tonight, fixed and sent again, is marked as fixed.
    for (const r of night.refused) if (r.title === title && !r.fixed) r.fixed = true;
    await putMeta(`news:night:${queueId}`, night);
  }
  return { id: s.id, image: s.imageKey ? `/api/newsimg?id=${s.id}` : null };
}

/**
 * The writing task's end of the night: what it skipped and why, and the updates to earlier stories (one post per story:
 * a sure match joins that story's case thread; anything less is logged, not linked). A live night marks what it wrote
 * as covered and records when it finished, for tomorrow's window.
 */
export async function finishNight(queueId, body = {}, now = new Date()) {
  const q = await getQueue(queueId);
  const night = await getNight(queueId);
  if (!q || !night) return { error: "No such night." };
  for (const s of Array.isArray(body.skipped) ? body.skipped.slice(0, 120) : []) night.skipped.push({ title: clean(s?.title, 200), url: clean(s?.url, 600), why: clean(s?.why, 300) });
  for (const e of Array.isArray(body.errors) ? body.errors.slice(0, 20) : []) night.errors.push(clean(e, 300));
  const live = (await getIndex()).filter((s) => s.mode === "live");
  for (const u of Array.isArray(body.updates) ? body.updates.slice(0, 20) : []) {
    const story = live.some((s) => s.id === u?.storyId) ? await getStory(u.storyId) : null;
    const m = story ? caseMatch({ agency: clean(u.agency), city: clean(u.city), project: clean(u.project), details: list(u.details, 8, 80) }, [story], { now: now.getTime() }) : { linked: false, why: "the story it names is not in the library" };
    if (story && m.linked && q.mode === "live") {
      (story.thread ??= []).push({ at: now.toISOString(), step: clean(u.step, 60), headline: clean(u.title, 200), url: clean(u.url, 600), posted: false });
      await putStory(story); await saveToIndex([story]);
    }
    night.updates.push({ title: clean(u?.title, 200), url: clean(u?.url, 600), storyId: clean(u?.storyId, 40), step: clean(u?.step, 60), linked: !!(story && m.linked), why: story && m.linked ? m.why : `not linked: ${m.why}`, ...(q.mode !== "live" ? { sample: true } : {}) });
  }
  night.finishedAt = now.toISOString(); night.state = "done";
  if (body.note) night.note = clean(body.note, 500);
  await putMeta(`news:night:${queueId}`, night);
  if (q.mode === "live") {
    const mine = await Promise.all(night.stories.map(getStory));
    const add = mine.filter(Boolean).flatMap((s) => [s.source.url, ...s.otherSources.map((o) => o.url)].filter(Boolean).map((u) => ({ url: canonUrl(u), headline: s.headline, storyId: s.id, at: q.night })));
    const keep = (await getCovered()).filter((c) => Date.now() - Date.parse(c.at) < 400 * 86400000);
    await putMeta("news:covered", [...keep, ...add]);
    await putMeta("newsroom:lastok", { at: now.toISOString(), log: queueId });
  }
  return { night };
}

/* ---------- a brief made into a post, on request ---------- */
/**
 * "Make it a post" (Andrew 24 Dec 2026: "in the event I want a different one posted … get Claude to then create the
 * post, and then shoot it over to Buffer"; he chose the instant button). One brief becomes a post: Claude writes the
 * three captions and the image card from the story's own checked facts, the same guards as the nightly posts apply, the
 * image is drawn, and the caller sends it to Buffer as drafts. A small call a person waits on, so it uses the desk's
 * API key (Sonnet; about 2 to 3 cents a story). Nothing is published: Buffer holds drafts.
 */
const POST_SYSTEM = `You turn one news story already written up by ONGIA into a social post. ONGIA is Canada's non-profit for training on street gangs, youth violence, organized crime and human trafficking; its audience is police, corrections, educators, social workers, parents and youth.
Use only the facts given. Every number or year in a caption or on the image must appear in a confirmed fact. Never name a victim, a minor, an accused youth or any accused person. Name the agency. ONGIA's term is "criminals for hire" (not "murder-for-hire").
- commentary: ONGIA's view in one paragraph: the pattern behind the story and why it matters to frontline professionals.
- captions.linkedin: the summary with ONGIA's view woven in, the source link at the end of the story text, then hashtags; 120 to 220 words.
- captions.instagram: 70 to 130 words, ends with "Link in bio", then hashtags.
- captions.x: one short line, the source link, one or two hashtags; 250 characters or fewer in all.
- hashtags: city and province, two or three topic tags, #ONGIA.
- image: kicker like "SEIZURE · HALIFAX, NS"; headline under 90 characters, no names; line: one short sentence; figures: up to three { value, label } taken from the facts (none if there are no figures); source: the agency's release name.
Plain Canadian English. No em dashes, no hype, no "not just X but Y". Return only the JSON.`;
const POST_SCHEMA = { type: "object", additionalProperties: false, required: ["commentary", "captions", "hashtags", "image"], properties: {
  commentary: { type: "string" },
  captions: { type: "object", additionalProperties: false, required: ["linkedin", "instagram", "x"], properties: { linkedin: { type: "string" }, instagram: { type: "string" }, x: { type: "string" } } },
  hashtags: { type: "array", items: { type: "string" } },
  image: { type: "object", additionalProperties: false, required: ["kicker", "headline", "line", "figures", "source"], properties: {
    kicker: { type: "string" }, headline: { type: "string" }, line: { type: "string" }, source: { type: "string" },
    figures: { type: "array", items: { type: "object", additionalProperties: false, required: ["value", "label"], properties: { value: { type: "string" }, label: { type: "string" } } } } } } } };

export async function promoteToPost(id, { client = null, by = "the desk" } = {}) {
  const s = await getStory(id);
  if (!s) return { error: "No such story." };
  if (s.kind === "post") return { already: true, story: s };
  if (s.mode === "sample") return { error: "A sample story isn't made into a post." };
  const facts = (s.facts ?? []).filter((f) => f.verdict !== "removed");
  if (facts.filter((f) => f.verdict === "confirmed" || f.verdict === "corrected").length < 2) return { error: "This story has too few checked facts to make a post safely. Pick another." };
  let api = client;
  if (!api) {
    const { anthropicKey } = await import("./contract.mjs");
    if (!anthropicKey()) return { error: "The desk has no Anthropic API key, so Claude can't write the post." };
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    api = new Anthropic({ apiKey: anthropicKey() });
  }
  const input = { headline: s.headline, summary: s.summary, type: typeOf(s.type).label, city: s.city, province: s.province,
    source: s.source, facts: facts.map((f) => ({ statement: f.corrected || f.statement, kind: f.kind, sourceName: f.sourceName })), keywords: s.keywords };
  const message = await api.messages.create({ model: "claude-sonnet-5-5", max_tokens: 4000, output_config: { format: { type: "json_schema", schema: POST_SCHEMA } },
    system: POST_SYSTEM, messages: [{ role: "user", content: `The story:\n${JSON.stringify(input)}` }] });
  if (message.stop_reason === "refusal") return { error: "Claude declined to write this post." };
  let out;
  try { out = JSON.parse(message.content.filter((b) => b.type === "text").map((b) => b.text).join("")); } catch { return { error: "Claude's answer could not be read. Try again." }; }
  const p = { ...s, kind: "post", commentary: clean(out.commentary, 3000),
    captions: { linkedin: clean(out.captions?.linkedin), instagram: clean(out.captions?.instagram, 2500), x: fitX(clean(out.captions?.x, 1200)) },
    image: { kicker: clean(out.image?.kicker, 80), headline: clean(out.image?.headline, 140), line: clean(out.image?.line, 140), view: "", source: clean(out.image?.source, 120),
      figures: (out.image?.figures ?? []).slice(0, 3).map((f) => ({ value: clean(f?.value, 24), label: clean(f?.label, 50) })).filter((f) => f.value),
      date: longDate(/^\d{4}-\d{2}-\d{2}/.test(String(s.source?.published ?? "")) ? String(s.source.published).slice(0, 10) : s.night) },
    hashtags: list(out.hashtags, 12, 40), andrewComment: "", promoted: { at: new Date().toISOString(), by } };
  const { texts, labels } = textsOf(p);
  const why = [...refusals({ texts, labels, names: [], facts: p.facts, sourceNames: sourceNamesOf(p), sourceUrl: p.source.url, required: requiredOf(p) }, { governmentDomains: FILE_SOURCES.governmentDomains, officialDomains: [] })];
  if (why.length) return { refused: why };
  const png = await renderPost({ type: p.type, kicker: p.image.kicker, headline: p.image.headline, line: p.image.line, figures: p.image.figures, source: p.image.source || p.source.name, date: p.image.date });
  await putImage(p.id, png);
  p.imageKey = p.id;
  p.buffer = { status: "none" };
  await putStory(p);
  await saveToIndex([p]);
  return { story: p, usage: message.usage ?? null };
}

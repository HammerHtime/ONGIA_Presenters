// The night's posts into Buffer as drafts, by the desk (Andrew 1 Dec 2026: "put the newsroom posts, 2 posts, in buffers
// drafts … Instagram, LinkedIn, and X … create a post for all 3"). Buffer stood in by a fake that records each request.
const REPO = new URL("../../", import.meta.url).pathname;
process.env.ADMIN_KEY = "testkey";
const F = REPO + "netlify/functions/";
const N = await import(F + "lib/newsroom.mjs");
const B = await import(F + "lib/newsbuffer.mjs");
const endpoint = (await import(F + "newsroom.mjs")).default;
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n, x); } };

const PERSONAL = "69d87185031bfa423cea5c26";
let asked = [];
const fake = (answer) => async (url, init) => {
  const body = JSON.parse(init.body);
  asked.push({ url, auth: init.headers.authorization, ...body });
  if (/createIdea/.test(body.query)) return new Response(JSON.stringify({ data: { createIdea: { __typename: "Idea", id: "idea00000000000000000001" } } }));
  return new Response(JSON.stringify(answer(body)));
};
let seq = 0;
const allGood = () => ({ data: { createPost: { __typename: "PostActionSuccess", post: { id: `post00000000000000000${String(seq++).padStart(3, "0")}`, status: "draft" } } } });
const story = (id, extra = {}) => ({ id, kind: "post", night: "2026-12-02", mode: "live", headline: "Eleven arrested in a criminals-for-hire network", keywords: {},
  image: { headline: "Police say brokers hired young people" }, buffer: { status: "none" },
  captions: { linkedin: "LinkedIn words https://www.yrp.ca/news/x #ONGIA", instagram: "Instagram words. Link in bio #ONGIA",
    x: "11 arrested, 185 charges: York Regional Police say Project Playmaker took apart a criminals-for-hire network that hired young people to carry out violence across Ontario, police said on Sunday at a news conference in Aurora. https://www.yrp.ca/news/joint-forces-operation-project-playmaker-dismantles-murder-hire-crime-group-11-people-arrested #CriminalsForHire #YouthViolence #OrganizedCrime #ONGIA" },
  andrewComment: "Who is hiring our kids?", ...extra });

console.log("— X fits");
const xLen = (t) => t.replace(/https?:\/\/\S+/g, "x".repeat(23)).length;
const fitted = B.fitX(story("a").captions.x);
ok("an X caption over 280 loses hashtags from the end, never words or the link, and fits", xLen(fitted) <= 280 && /#CriminalsForHire/.test(fitted) && fitted.includes("https://www.yrp.ca/news/joint") && !/#ONGIA$/.test(fitted) && /in Aurora\./.test(fitted), `${xLen(fitted)} ${fitted}`);
ok("one that fits is left alone", B.fitX("Short line https://x.ca/a #ONGIA") === "Short line https://x.ca/a #ONGIA");

ok("the desk no longer cuts an X caption at 300 characters: a long link counts as 23", xLen(B.fitX(story("a").captions.x)) <= 280 && B.fitX(story("a").captions.x).includes("https://www.yrp.ca/news/joint"));
console.log("— a post into Buffer");
await N.putStory(story("20261202-aaaaaaaaaa"));
asked = [];
let r = await B.sendToBuffer("20261202-aaaaaaaaaa", { key: "k-test", fetcher: fake(allGood) });
const posts = asked.filter((a) => /createPost/.test(a.query)).map((a) => a.variables.input);
ok("three drafts, one request each, to Buffer's API with the key", asked[0].url === "https://api.buffer.com" && asked[0].auth === "Bearer k-test" && posts.length === 3 && !Array.isArray(posts[0]));
ok("drafts only: saveToDraft on every one, never a date or publish now", posts.every((p) => p.saveToDraft === true && !p.dueAt && p.mode === "addToQueue"));
ok("only ONGIA's Instagram, LinkedIn page and X; never Andrew's personal LinkedIn", JSON.stringify(posts.map((p) => p.channelId).sort()) === JSON.stringify(["6a2a945838b557934583aa10", "6a62cbcae2638b94d7c4829b", "6a69a3be4b2d03035f5eee9e"]) && !JSON.stringify(asked).includes(PERSONAL));
ok("each with its own caption and the post's picture at its public address, with alt text", posts.find((p) => p.channelId === "6a69a3be4b2d03035f5eee9e").text.startsWith("Instagram words") && posts.every((p) => p.assets[0].image.url === "https://ongia-presenter-agreements.netlify.app/api/newsimg?id=20261202-aaaaaaaaaa" && p.assets[0].image.metadata.altText));
ok("Instagram as a feed post", posts.find((p) => p.channelId === "6a69a3be4b2d03035f5eee9e").metadata.instagram.type === "post");
ok("X gets the fitted caption", xLen(posts.find((p) => p.channelId === "6a62cbcae2638b94d7c4829b").text) <= 280);
ok("Andrew's comment becomes an Idea in ONGIA's organization", asked.some((a) => /createIdea/.test(a.query) && a.variables.input.organizationId === "69d8713e4a6a8cafaf08229d" && /Who is hiring/.test(a.variables.input.content.text)));
let s = await N.getStory("20261202-aaaaaaaaaa");
ok("the story shows Draft, with the three drafts and the Idea", r.ok && s.buffer.status === "draft" && s.buffer.posts.length === 3 && s.buffer.ideaId === "idea00000000000000000001");
asked = [];
r = await B.sendToBuffer("20261202-aaaaaaaaaa", { key: "k-test", fetcher: fake(allGood) });
ok("sent once: a second go makes nothing new", r.skipped && asked.length === 0);

console.log("— when it doesn't go");
await N.putStory(story("20261202-bbbbbbbbbb", { andrewComment: "" }));
r = await B.sendToBuffer("20261202-bbbbbbbbbb", { key: "", fetcher: fake(allGood) });
ok("no key: said plainly, nothing sent", !r.ok && /BUFFER_API_KEY/.test(r.failed[0]));
r = await B.sendToBuffer("20261202-bbbbbbbbbb", { key: "k", fetcher: fake((b) => ({ data: { createPost: b.variables.input.channelId === "6a62cbcae2638b94d7c4829b" ? { __typename: "InvalidInputError", message: "Text is too long" } : { __typename: "PostActionSuccess", post: { id: `p${b.variables.input.channelId.slice(0, 4)}aaaaaaaaaaaaaaaaaaaa` } } } })) });
s = await N.getStory("20261202-bbbbbbbbbb");
ok("one channel refused: the others are kept, and what failed is on the story", !r.ok && s.buffer.status === "draft" && s.buffer.posts.length === 2 && /Text is too long/.test(s.buffer.failed.join(" ")));
await N.putStory(story("20261202-cccccccccc"));
r = await B.sendToBuffer("20261202-cccccccccc", { key: "bad", fetcher: async () => new Response("{}", { status: 401 }) }).catch((e) => ({ thrown: e.message }));
ok("a refused key says so", /refused the API key/.test(r.thrown ?? ""), JSON.stringify(r));
let n = 0;
r = await B.sendToBuffer("20261202-cccccccccc", { key: "k", fetcher: async (u, init) => { n++; const b = JSON.parse(init.body); if (/MutationError/.test(b.query)) return new Response(JSON.stringify({ errors: [{ message: "Unknown type \"MutationError\"." }] })); return fake(allGood)(u, init); } });
ok("if Buffer's schema has no MutationError, it asks again without it", r.ok && n >= 2);
await N.putStory({ ...story("20261202-dddddddddd"), kind: "brief" });
ok("a brief never goes", (await B.sendToBuffer("20261202-dddddddddd", { key: "k", fetcher: fake(allGood) })).skipped);
await N.putStory({ ...story("20261202-eeeeeeeeee"), mode: "sample" });
ok("a sample never goes", (await B.sendToBuffer("20261202-eeeeeeeeee", { key: "k", fetcher: fake(allGood) })).skipped);

console.log("— by hand, from the desk");
delete process.env.BUFFER_API_KEY;
const res = await endpoint(new Request("http://x/api/newsroom?story=20261202-eeeeeeeeee&tobuffer=1", { method: "POST", headers: { "x-admin-key": "testkey" } }));
ok("Send to Buffer on a sample says why not", (await res.json()).skipped === "a sample isn't sent to Buffer");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

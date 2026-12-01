import { getStory, putStory, saveToIndex } from "./newsroom.mjs";

/**
 * The night's posts into Buffer as drafts, by the desk itself (Andrew 1 Dec 2026: "put the newsroom posts, 2 posts, in
 * buffers drafts … Instagram, LinkedIn, and X … create a post for all 3"). The nightly writer can't reach Buffer (scheduled
 * tasks in ONGIA's organization take no connectors), so the desk does it with ONGIA's Buffer API key, BUFFER_API_KEY in
 * Netlify, never in this repository. Drafts only: never queued, scheduled or published. Never Andrew's personal LinkedIn.
 * His comment, when the post has one, becomes an Idea for him to post under ONGIA's LinkedIn post himself.
 */
export const BUFFER_URL = "https://api.buffer.com";
export const ORG = "69d8713e4a6a8cafaf08229d";
export const CHANNELS = [
  { service: "instagram", id: "6a69a3be4b2d03035f5eee9e", name: "Instagram o.n.g.i.a" },
  { service: "linkedin", id: "6a2a945838b557934583aa10", name: "LinkedIn page ONGIA" },
  { service: "x", id: "6a62cbcae2638b94d7c4829b", name: "X ONGIA" },
];
/** The picture, at the address Buffer fetches from (the desk's own domain may sit behind the proxy). */
export const imageUrl = (id) => `https://ongia-presenter-agreements.netlify.app/api/newsimg?id=${encodeURIComponent(id)}`;

/**
 * X counts every link as 23 characters and allows 280. A caption that runs over loses hashtags from the end until it
 * fits, never words or the link (1 Dec 2026: a caption cut at 300 characters ended "#Criminals").
 */
export function fitX(text, max = 280) {
  const len = (t) => t.replace(/https?:\/\/\S+/g, "x".repeat(23)).length;
  let t = String(text ?? "").trim();
  while (len(t) > max) {
    const m = t.match(/\s+#\w+\s*$/);
    if (!m) break;
    t = t.slice(0, m.index).trimEnd();
  }
  return t;
}

const POST = `mutation Draft($input: CreatePostInput!) { createPost(input: $input) { __typename ... on PostActionSuccess { post { id status } } ... on MutationError { message } } }`;
const POST_PLAIN = `mutation Draft($input: CreatePostInput!) { createPost(input: $input) { __typename ... on PostActionSuccess { post { id status } } } }`;
const IDEA = `mutation Idea($input: CreateIdeaInput!) { createIdea(input: $input) { __typename ... on Idea { id } ... on IdeaResponse { idea { id } } } }`;

async function gql(query, variables, { key, fetcher = fetch }) {
  const r = await fetcher(BUFFER_URL, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify({ query, variables }) });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) throw new Error("Buffer refused the API key. Check BUFFER_API_KEY in Netlify.");
  if (r.status === 429) throw new Error("Buffer's limit for now is reached. Press Send to Buffer again later.");
  return { status: r.status, data: j.data, errors: j.errors };
}

/** The three drafts for one post. Returns [{ service, channel, postId }] and a list of what failed, in words. */
async function drafts(s, opts) {
  const alt = String(s.image?.headline || s.headline).slice(0, 300);
  const assets = [{ image: { url: imageUrl(s.id), metadata: { altText: alt } } }];
  const text = { instagram: s.captions?.instagram, linkedin: s.captions?.linkedin, x: fitX(s.captions?.x) };
  const input = CHANNELS.filter((c) => text[c.service]).map((c) => ({
    channelId: c.id, text: text[c.service], schedulingType: "automatic", mode: "addToQueue", saveToDraft: true, assets,
    ...(c.service === "instagram" ? { metadata: { instagram: { type: "post", shouldShareToFeed: true } } } : {}),
  }));
  // One post a request (Buffer's createPost takes a single CreatePostInput, 1 Dec 2026).
  const made = [], failed = [];
  let query = POST;
  for (const inp of input) {
    const c = CHANNELS.find((x) => x.id === inp.channelId);
    let r = await gql(query, { input: inp }, opts);
    // The docs' own example names MutationError; if this schema doesn't have it, ask again without it.
    if (r.errors?.some((e) => /MutationError/.test(e.message ?? ""))) { query = POST_PLAIN; r = await gql(query, { input: inp }, opts); }
    const res = r.data?.createPost;
    if (res?.post?.id) made.push({ service: c.service, channel: c.id, postId: res.post.id });
    else failed.push(`${c.name}: ${r.errors?.map((e) => e.message).join("; ").slice(0, 300) || res?.message || res?.__typename || "no answer"}`);
  }
  return { made, failed };
}

/**
 * One post into Buffer. Skipped when it is already there (unless `again`), when it isn't a live post, or with no key.
 * Returns { ok, story?, failed: [...] , skipped? }.
 */
export async function sendToBuffer(id, { key = process.env.BUFFER_API_KEY, fetcher = fetch, again = false, by = "the desk" } = {}) {
  const s = await getStory(id);
  if (!s) return { ok: false, failed: ["No such story."] };
  if (s.kind !== "post") return { ok: false, skipped: "only posts go to Buffer, not briefs" };
  if (s.mode === "sample") return { ok: false, skipped: "a sample isn't sent to Buffer" };
  if (s.buffer?.status === "draft" && !again) return { ok: true, skipped: "already in Buffer as drafts", story: s };
  if (!key) return { ok: false, failed: ["The desk has no Buffer API key (BUFFER_API_KEY in Netlify)."] };
  const opts = { key, fetcher };
  const { made, failed } = await drafts(s, opts);
  let ideaId = "";
  if (made.length && s.andrewComment) {
    try {
      const r = await gql(IDEA, { input: { organizationId: ORG, content: { title: `Andrew comment: ${s.headline}`.slice(0, 200), text: `For Andrew to post under ONGIA's LinkedIn post.\n\n${s.andrewComment}`, services: ["linkedin"], media: [] } } }, opts);
      const x = r.data?.createIdea;
      ideaId = x?.id || x?.idea?.id || "";
      if (!ideaId) failed.push(`Your comment as an Idea: ${r.errors?.map((e) => e.message).join("; ") || x?.message || "no answer"}`);
    } catch (e) { failed.push(`Your comment as an Idea: ${e.message}`); }
  }
  if (made.length) {
    s.buffer = { status: "draft", posts: made, ...(ideaId ? { ideaId } : {}), at: new Date().toISOString(), by, ...(failed.length ? { failed } : {}) };
  } else s.buffer = { ...(s.buffer ?? {}), status: s.buffer?.status === "draft" ? "draft" : "none", failed, triedAt: new Date().toISOString() };
  await putStory(s); await saveToIndex([s]);
  return { ok: made.length > 0 && !failed.length, story: s, failed };
}

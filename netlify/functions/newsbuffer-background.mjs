import { requireInternal } from "./lib/http.mjs";
import { getMeta } from "./lib/store.mjs";
import { sendToBuffer } from "./lib/newsbuffer.mjs";

/**
 * The end of a live night: that night's posts into Buffer as drafts (lib/newsbuffer.mjs). Started by
 * /api/newsroom?finish=…; a post that doesn't go is kept on the story, in words, with Send to Buffer to try again.
 */
export default async (req) => {
  if (requireInternal(req)) return new Response("Not authorized.", { status: 401 });
  const id = new URL(req.url).searchParams.get("night") ?? "";
  const night = /^[\w-]{6,60}$/.test(id) ? await getMeta(`news:night:${id}`) : null;
  if (!night) return new Response("No such night.", { status: 404 });
  const posts = (night.picked ?? []).filter((p) => p.kind === "post" && p.storyId);
  for (const p of posts) {
    try { const r = await sendToBuffer(p.storyId, { by: "the nightly run" }); if (r.failed?.length) console.error("buffer", p.storyId, r.failed.join(" | ")); }
    catch (e) { console.error("buffer failed", p.storyId, e?.message); }
  }
  return new Response(null, { status: 202 });
};

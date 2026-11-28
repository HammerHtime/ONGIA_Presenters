import { requireInternal } from "./lib/http.mjs";
import { putMeta } from "./lib/store.mjs";
import { gatherNight } from "./lib/newsroom.mjs";

/** Gather one Newsroom night in the background (free: no Claude): the feeds and Google News, collapsed and filtered,
 * saved as the night's queue for the writing task. Started by /api/newsroom (gather) or newsroom-schedule (2 a.m.). */
export default async (req) => {
  if (requireInternal(req)) return new Response("Not authorized.", { status: 401 });
  const job = await req.json().catch(() => ({}));
  try {
    const q = await gatherNight({ daysAgo: job.daysAgo ?? 0, mode: job.mode === "live" ? "live" : "sample", by: job.by || "the nightly run" });
    console.log(`newsroom gathered ${q.id}: ${q.items.length} stories queued`);
  } catch (e) {
    console.error("newsroom gather failed", e?.message);
  } finally {
    await putMeta("newsroom:running", null).catch(() => {});
  }
  return new Response(null, { status: 202 });
};

import { requireInternal } from "./lib/http.mjs";
import { getEvent, getContract, putContractRead } from "./lib/store.mjs";
import { readContract, whyItFailed } from "./lib/contract.mjs";

/**
 * Background reader for a hotel contract (Netlify gives a "-background"
 * function up to 15 minutes and answers its caller 202 at once). Started by
 * /api/contract; the result lands in contractread:<event> for the screen.
 */
export default async (req) => {
  if (requireInternal(req)) return new Response("Not authorized.", { status: 401 });
  const params = new URL(req.url).searchParams;
  // A draft is a contract uploaded on the New event screen, before the event exists.
  const draft = params.get("draft");
  if (draft && !/^[a-z0-9]{16,40}$/i.test(draft)) return new Response("Bad draft.", { status: 400 });
  const base = draft ? `draft-${draft}` : params.get("event");
  // One of the event's other hotels: its contract is kept under <event>~<hotel>.
  const hid = params.get("hotel");
  if (hid && !/^h[a-z0-9]{4,12}$/.test(hid)) return new Response("Bad hotel.", { status: 400 });
  const eventId = hid ? `${base}~${hid}` : base;
  const [event, doc] = await Promise.all([draft ? null : getEvent(base), getContract(eventId)]);
  if ((!draft && !event) || !doc) return new Response("Nothing to read.", { status: 404 });
  try {
    const found = await readContract(doc.bytes, event);
    await putContractRead(eventId, { state: "done", at: new Date().toISOString(), name: doc.name, found });
  } catch (e) {
    console.error("contract read failed", eventId, e?.status ?? "", e?.message);
    await putContractRead(eventId, { state: "failed", at: new Date().toISOString(), name: doc.name, why: whyItFailed(e) });
  }
  return new Response(null, { status: 202 });
};

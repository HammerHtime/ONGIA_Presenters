/**
 * A Wix event page's address as one web address (Andrew 22 Dec 2026: the Website box's registration link read
 * "[object Object]"). Wix gives eventPageUrl as { base, path }, which was saved whole, on all 11 linked events. Takes
 * that, { url }, or a plain string (an address already saved right), and gives "" for anything else.
 */
export function wixLink(v) {
  if (!v) return "";
  if (typeof v === "string") return v;
  if (typeof v.url === "string") return v.url;
  if (typeof v.base === "string" || typeof v.path === "string") return `${String(v.base ?? "").replace(/\/+$/, "")}${v.path ? `/${String(v.path).replace(/^\/+/, "")}` : ""}`;
  return "";
}

/* ALETHEIA Reference Check: retraction and expression-of-concern notices.
 * Reads notices from records the page has ALREADY fetched (no extra requests):
 *   - Crossref works: "updated-by" (notices that update this work; source "publisher" or "retraction-watch"),
 *     and a title that starts with "RETRACTED:" / "WITHDRAWN:" (some publishers mark the work itself this way).
 *   - OpenAlex works: "is_retracted" (a single flag; it has had errors before, so it is shown as a softer hint).
 * Self-references (a notice DOI equal to the work's own DOI) are ignored; the title prefix covers those publishers.
 * A missing notice does NOT mean a paper was not retracted: coverage in Crossref and Retraction Watch is incomplete.
 */
(function (root) {
  "use strict";
  const RETRACT = new Set(["retraction", "partial_retraction", "withdrawal", "removal"]);
  const CONCERN = new Set(["expression_of_concern"]);
  const REINSTATE = new Set(["reinstatement"]);
  const normType = (s) => String(s || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  const normDoi = (s) => String(s || "").trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "");

  function fromCrossref(item) {
    if (!item || typeof item !== "object") return [];
    const own = normDoi(item.DOI);
    const out = [];
    (Array.isArray(item["updated-by"]) ? item["updated-by"] : []).forEach((u) => {
      if (!u || typeof u !== "object") return;
      const type = normType(u.type);
      if (!RETRACT.has(type) && !CONCERN.has(type) && !REINSTATE.has(type)) return; // corrections/errata are not shown
      const doi = normDoi(u.DOI);
      if (doi && own && doi === own) return; // self-reference
      const src = u.source === "retraction-watch" ? "retraction-watch" : "publisher";
      const dp = u.updated && u.updated["date-parts"] && u.updated["date-parts"][0];
      // year must be a whole number (Crossref gives one); anything else in the JSON becomes null (found by test_fuzz.js)
      const y0 = dp && dp[0], y = typeof y0 === "number" || typeof y0 === "string" ? Number(y0) : NaN;
      out.push({ type, doi, source: src, year: Number.isInteger(y) && y > 0 ? y : null });
    });
    const title = Array.isArray(item.title) ? (item.title[0] || "") : (item.title || "");
    const m = String(title).match(/^\s*(retracted|withdrawn)\s*(article)?\s*[:：\-–]/i);
    if (m) out.push({ type: m[1].toLowerCase() === "withdrawn" ? "withdrawal" : "retraction", doi: "", source: "title", year: null });
    return dedupe(out);
  }

  function fromOpenAlex(item) {
    if (!item || item.is_retracted !== true) return [];
    return [{ type: "retraction", doi: "", source: "openalex", year: null }];
  }

  function dedupe(list) {
    const seen = new Set(), out = [];
    for (const n of list) {
      const k = n.type + "|" + n.doi + "|" + n.source;
      if (!seen.has(k)) { seen.add(k); out.push(n); }
    }
    return out;
  }

  // level: "retracted" | "reinstated" (a retraction and a later reinstatement are both listed) | "concern" | null
  function level(notices) {
    const list = notices || [];
    const r = list.some((n) => RETRACT.has(n.type)), c = list.some((n) => CONCERN.has(n.type)), re = list.some((n) => REINSTATE.has(n.type));
    if (r && re) return "reinstated";
    if (r) return "retracted";
    if (c) return "concern";
    return null;
  }
  // true when the only evidence is the OpenAlex flag
  const openAlexOnly = (notices) => !!(notices && notices.length) && notices.every((n) => n.source === "openalex");

  // one compact line for CSV / HTML report, e.g. "retraction 10.5555/x [retraction-watch]; retraction [title]"
  const describe = (notices) => (notices || []).map((n) => [n.type, n.doi].filter(Boolean).join(" ") + " [" + n.source + "]").join("; ");

  const api = { fromCrossref, fromOpenAlex, level, openAlexOnly, describe };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AletheiaRefNotices = api;
})(typeof window !== "undefined" ? window : globalThis);

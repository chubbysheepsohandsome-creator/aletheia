// Node unit tests for refnotices.js (synthetic records only; 10.5555 is Crossref's test prefix).
// Run: node autopilot/qa/test_refnotices.js [site_dir]
const path = require("path"), assert = require("assert");
const R = require(path.resolve(process.argv[2] || ".", "refnotices.js"));
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok " + name); };
const upd = (type, doi, source, y) => ({ type, DOI: doi, source, label: type, updated: { "date-parts": [[y || 2024, 1, 2]] } });

t("no notices on a clean record", () => {
  assert.deepStrictEqual(R.fromCrossref({ DOI: "10.5555/clean", title: ["A tidy study"] }), []);
  assert.strictEqual(R.level([]), null); assert.strictEqual(R.level(undefined), null);
});
t("updated-by retraction from both sources", () => {
  const ns = R.fromCrossref({ DOI: "10.5555/X", title: ["Paper"], "updated-by": [upd("retraction", "10.5555/notice1", "publisher", 2023), upd("retraction", "10.5555/NOTICE1", "retraction-watch", 2023)] });
  assert.strictEqual(ns.length, 2); assert.strictEqual(ns[0].doi, "10.5555/notice1"); assert.strictEqual(ns[0].year, 2023);
  assert.deepStrictEqual(ns.map((x) => x.source).sort(), ["publisher", "retraction-watch"]);
  assert.strictEqual(R.level(ns), "retracted");
});
t("withdrawal, removal and partial retraction count as retracted; type spelling is normalised", () => {
  for (const ty of ["withdrawal", "removal", "partial-retraction", "Partial Retraction"]) assert.strictEqual(R.level(R.fromCrossref({ DOI: "10.5555/a", "updated-by": [upd(ty, "10.5555/b", "publisher")] })), "retracted", ty);
});
t("expression of concern is its own level", () => {
  assert.strictEqual(R.level(R.fromCrossref({ DOI: "10.5555/a", "updated-by": [upd("expression_of_concern", "10.5555/b", "publisher")] })), "concern");
});
t("corrections and errata are not shown", () => {
  assert.deepStrictEqual(R.fromCrossref({ DOI: "10.5555/a", "updated-by": [upd("correction", "10.5555/c", "publisher"), upd("erratum", "10.5555/d", "publisher")] }), []);
});
t("a self-referencing notice is ignored, but a RETRACTED title still counts", () => {
  assert.deepStrictEqual(R.fromCrossref({ DOI: "10.5555/self", title: ["Paper"], "updated-by": [upd("retraction", "10.5555/SELF", "publisher")] }), []);
  const ns = R.fromCrossref({ DOI: "10.5555/self", title: ["RETRACTED: Paper"], "updated-by": [upd("retraction", "10.5555/self", "publisher")] });
  assert.strictEqual(ns.length, 1); assert.strictEqual(ns[0].source, "title"); assert.strictEqual(R.level(ns), "retracted");
  assert.strictEqual(R.fromCrossref({ title: ["WITHDRAWN: Old note"] })[0].type, "withdrawal");
  assert.deepStrictEqual(R.fromCrossref({ title: ["Retracted memories in adolescence"] }), []); // a title word, not a prefix
});
t("retraction plus reinstatement is flagged as reinstated", () => {
  assert.strictEqual(R.level(R.fromCrossref({ DOI: "10.5555/a", "updated-by": [upd("retraction", "10.5555/r", "publisher"), upd("reinstatement", "10.5555/s", "publisher")] })), "reinstated");
});
t("OpenAlex flag is a softer, OpenAlex-only hint", () => {
  const ns = R.fromOpenAlex({ is_retracted: true }); assert.strictEqual(R.level(ns), "retracted"); assert.ok(R.openAlexOnly(ns));
  assert.deepStrictEqual(R.fromOpenAlex({ is_retracted: false }), []); assert.ok(!R.openAlexOnly([]));
});
t("malformed input does not throw", () => {
  assert.deepStrictEqual(R.fromCrossref(null), []); assert.deepStrictEqual(R.fromCrossref({ "updated-by": [null, 5, {}] }), []); assert.deepStrictEqual(R.fromOpenAlex(null), []);
});
t("describe gives one compact line", () => {
  assert.strictEqual(R.describe([{ type: "retraction", doi: "10.5555/n", source: "retraction-watch" }, { type: "retraction", doi: "", source: "title" }]), "retraction 10.5555/n [retraction-watch]; retraction [title]");
});
console.log(`${n} refnotices tests passed`);

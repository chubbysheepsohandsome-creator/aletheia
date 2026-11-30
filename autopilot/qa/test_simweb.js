// Node unit tests for simweb.js (synthetic text only). Run: node autopilot/qa/test_simweb.js [site_dir]
const path = require("path"), assert = require("assert");
const A = require(path.resolve(process.argv[2] || ".", "simweb.js"));
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok " + name); };

const A1 = "the quick brown fox jumps over the lazy dog near the quiet river bank today";
const A2 = "a small red kite flies high above the green hills on a windy spring morning";
const doc = `${A1}. Some words of my own sit between them here. ${A2}.`;
const mk = () => { const P = A.prepare(doc); const src = (id, type, txt) => ({ id, type, title: id, toks: A.tokenize(txt), phraseQ: new Set() });
  // "big" has both passages, "small" only the first one
  return A.recompare(P, [], [src("web:big", "internet", A1 + " and then " + A2), src("lib:small", "local", A1)]); };

t("tokenize lowercases and splits", () => { const k = A.tokenize("Hello, World!  It's fine."); assert.deepStrictEqual(k.map((x) => x.w).slice(0, 2), ["hello", "world"]); });
t("summarise credits each word once and lists ids", () => {
  const S = A.summarise(mk(), {}); assert.ok(S.overall > 0.5 && S.overall <= 1, S.overall);
  assert.strictEqual(S.sources.length, 1); assert.strictEqual(S.sources[0].id, "web:big"); assert.deepStrictEqual(S.excluded, []);
});
t("excluding a source recalculates and moves shared words to the next source", () => {
  const R = mk(), before = A.summarise(R, {}), S = A.summarise(R, { excludeSources: ["web:big"] });
  assert.ok(S.overall < before.overall, `${S.overall} < ${before.overall}`);
  assert.deepStrictEqual(S.sources.map((s) => s.id), ["lib:small"]);
  assert.strictEqual(S.excluded.length, 1); assert.strictEqual(S.excluded[0].id, "web:big");
  assert.deepStrictEqual(S.filters.excludeSources, ["web:big"]);
  assert.ok(S.blocks.every((b) => b.n === 1));
});
t("excluding every source gives 0% and no blocks", () => { const S = A.summarise(mk(), { excludeSources: ["web:big", "lib:small"] }); assert.strictEqual(S.overall, 0); assert.strictEqual(S.blocks.length, 0); assert.strictEqual(S.excluded.length, 2); });
t("unknown ids are ignored", () => { const R = mk(); const S = A.summarise(R, { excludeSources: ["nope"] }); assert.deepStrictEqual(S.filters.excludeSources, []); assert.strictEqual(S.overall, A.summarise(R, {}).overall); });
t("including again restores the original result", () => { const R = mk(); A.summarise(R, { excludeSources: ["web:big"] }); assert.deepStrictEqual(A.summarise(R, { excludeSources: [] }), A.summarise(R, {})); });
console.log(`${n} simweb tests passed`);

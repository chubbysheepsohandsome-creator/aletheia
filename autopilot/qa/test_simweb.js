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

// 2026-12-07: the list of phrases searched online (transparency)
t("searchedPhrases returns original wording, services and counted sources", () => {
  const P = A.prepare(doc), Q = A.pickQueries(P, 40);
  assert.ok(Q.length >= 2, "two long sentences give two phrases");
  Q.forEach((q) => { q.wiki = true; }); Q[0].openalex = true; Q[1].web = true;
  const R = A.recompare(P, Q, [{ id: "web:big", type: "internet", title: "big", toks: A.tokenize(A1), phraseQ: new Set() }]);
  const L = A.searchedPhrases(R, A.summarise(R, {}));
  assert.strictEqual(L.length, Q.length);
  assert.deepStrictEqual(L[0].services, ["wiki", "openalex"]); assert.deepStrictEqual(L[1].services, ["wiki", "web"]);
  assert.ok(doc.includes(L[0].text) && L[0].text.split(" ").length === A.N, L[0].text);
  assert.deepStrictEqual(L[0].sources, [1]); assert.deepStrictEqual(L[1].sources, []);
  // excluding the only source: the phrase is no longer counted anywhere
  assert.deepStrictEqual(A.searchedPhrases(R, A.summarise(R, { excludeSources: ["web:big"] }))[0].sources, []);
});
t("searchedPhrases keeps the original case and punctuation of the text", () => {
  const d = "The Quick, Brown Fox jumped over the Lazy Dog beside the river today.";
  const P = A.prepare(d), Q = A.pickQueries(P, 40); Q.forEach((q) => { q.wiki = true; });
  const L = A.searchedPhrases(A.recompare(P, Q, []), null);
  assert.strictEqual(L.length, 1); assert.ok(d.includes(L[0].text), L[0].text); assert.ok(/[A-Z,]/.test(L[0].text), L[0].text);
});
t("searchedPhrases is empty without online phrases", () => { assert.deepStrictEqual(A.searchedPhrases(A.recompare(A.prepare(doc), [], []), {}), []); assert.deepStrictEqual(A.searchedPhrases(null, null), []); });

(async () => {
  // check() marks where each phrase went: every phrase to Wikipedia, every other one to OpenAlex, all (up to 20) to the relay (mocked fetch, no network)
  const sent = { wiki: 0, oa: 0, web: [] };
  globalThis.fetch = async (url, o) => {
    const u = String(url), ok = (j) => ({ ok: true, status: 200, json: async () => j });
    if (u.includes("wikipedia.org")) { sent.wiki++; return ok({ query: { search: [] } }); }
    if (u.includes("openalex.org")) { sent.oa++; return ok({ results: [] }); }
    if (u.startsWith("http://relay.test/search")) { sent.web = JSON.parse(o.body).queries; return ok({ results: [], searched: sent.web.length }); }
    throw new Error("unexpected request " + u);
  };
  const cap = (x) => x[0].toUpperCase() + x.slice(1), d3 = `${cap(A1)}. ${cap(A2)}. The third long sentence here has more than ten words in it for sure.`;
  const R = await A.check(d3, { online: true, webSearch: "http://relay.test" });
  const L = A.searchedPhrases(R, A.summarise(R, {}));
  assert.strictEqual(L.length, 3); assert.strictEqual(sent.wiki, 3); assert.strictEqual(sent.oa, 2); assert.strictEqual(sent.web.length, 3);
  assert.deepStrictEqual(L.map((p) => p.services), [["wiki", "openalex", "web"], ["wiki", "web"], ["wiki", "openalex", "web"]]);
  assert.deepStrictEqual(sent.web, L.map((p) => p.q), "the relay got exactly the listed phrases");
  const off = await A.check(d3, { online: false }); assert.deepStrictEqual(A.searchedPhrases(off, A.summarise(off, {})), []);
  n++; console.log("ok check() records where each phrase was sent (mocked)");
  console.log(`${n} simweb tests passed`);
})().catch((e) => { console.error(e); process.exit(1); });

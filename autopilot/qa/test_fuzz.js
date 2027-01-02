// Node fuzz test for the pure helpers: refparse.js (Reference Check), readtext.js (Readability Profile), refnotices.js,
// and (since 2026-12-25) the pure parts of simweb.js (Similarity: tokenizer, sentences, quotes, bibliography, citations,
// phrase choice, integrity flags, crediting and filters). No network: check() is never called here.
// Random strings from a fixed seed (repeatable) plus hand-picked adversarial inputs: very long lines, only punctuation,
// runs of brackets and quotes, RTL text, emoji, lone surrogates, zero-width characters, many DOIs/years/URLs.
// Every input is synthetic. Nothing is sent anywhere. Each call must not throw, must return the documented shape,
// and must finish within a time budget (catches catastrophic regex backtracking).
// Run: node autopilot/qa/test_fuzz.js [site_dir] [--cases N] [--seed S]
const path = require("path"), assert = require("assert");
const site = path.resolve(process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : ".");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? Number(process.argv[i + 1]) : d; };
const CASES = arg("--cases", 1500), SEED = arg("--seed", 20261218);
const RP = require(path.join(site, "refparse.js")), RT = require(path.join(site, "readtext.js")), RN = require(path.join(site, "refnotices.js"));
const SW = require(path.join(site, "simweb.js"));

// mulberry32: small seeded PRNG so a failure can be repeated with the same --seed
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const R = rng(SEED), ri = (n) => Math.floor(R() * n), pick = (a) => a[ri(a.length)];
const POOLS = [
  "abcdefghijklmnopqrstuvwxyz", "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "0123456789", "      \t\n\n\r",
  ".,;:!?…()[]{}<>\"'“”‘’«»-–—/\\|&%$#@*_+=~^`", "。！？；：，、「」『』（）",
  "学生写作检测论文参考文献研究方法结果讨论", "مرحبا بالعالم", "שלום עולם", "éèêëàâäôöûüçñßøåÆŒ",
  "\u200b\u200c\u200d\u2060\ufeff\u00ad\u0301\u0308", "😀🎓📚👩🏽‍🔬🇦🇺", "\ud800\udfff\ud83d",
];
const TOKENS = ["https://doi.org/", "doi:", "10.5555/", "10.1016/S0140-6736(97)11096-0", "(2019).", "2020a", "1998", "Retrieved from ", "Available at: ",
  "(Accessed 3 May 2024)", "[Report]", "et al.", "Smith, J.", "\"", "“", "”", "(see ", "[https://", "http://", "www.", "e.g.", "i.e.", "Dr.", "U.S.", "3.5", "?", "!", "\n\n", "\n"];
function randStr(maxLen) {
  const n = ri(maxLen + 1); let s = "";
  while (s.length < n) s += R() < 0.25 ? pick(TOKENS) : (() => { const p = pick(POOLS); let k = 1 + ri(12), o = ""; while (k--) o += p[ri(p.length)]; return o; })();
  return s;
}
const rep = (s, n) => s.repeat(n);
const ADVERSARIAL = [
  "", " ", "\n", ".", "....", rep(".", 20000), rep(" ", 50000), rep("\n", 20000), rep("(", 20000), rep(")", 20000), rep("[", 20000), rep("]", 20000),
  rep("()", 10000), rep("\"", 20000), rep("“", 10000), rep("a", 100000), rep("word ", 20000), rep("A. ", 20000), rep("A.\n", 20000),
  rep("Dr. ", 10000), rep("e.g. ", 10000), rep("10.", 10000), rep("10.5555/", 5000), rep("https://", 5000), rep("doi:", 5000),
  rep("2019 ", 10000), rep("(2019). ", 5000), rep("Retrieved from ", 3000), rep("(see ", 5000), rep("[Report] ", 5000), rep("x, ", 20000),
  "Smith, J. (2019). " + rep("Title words ", 5000) + ". Journal.", "Smith, J. (2019). Title" + rep(")", 20000) + "x",
  "Smith, J. (2019). A title here. Venue" + rep(")", 20000) + "x", "Smith, J. (2019). A title here. " + rep("(", 20000) + "x",
  "Smith, J. (2019). " + rep(" ", 20000) + "[" + rep("y", 20) , "Smith, J. (2019). A long title here " + rep("retrieved from ", 2000),
  rep("学", 50000), rep("学。", 20000), rep("学\n", 20000), rep("مرحبا ", 10000), rep("😀", 20000), rep("\ud800", 10000), rep("\u200b", 20000),
  rep("?! ", 10000), rep("\"A.\" ", 5000), rep("Q? ", 60000), rep("1. ", 30000), rep("x'", 30000), rep("x-", 30000),
  // many short quotations (2026-12-25: Similarity's quote handling was quadratic in the number of quotes)
  rep("\"ab cd\" ", 20000), rep(" 'ab cd' ", 20000), rep("“ab cd” ", 20000), rep("‘ab cd’ ", 20000), rep("\"ab cd\" 'ef gh' ", 10000),
  rep("(Smith, 2019) ", 10000), rep("[1] ", 20000), rep("References\n", 5000), rep("et al. ", 20000),
  // access dates, "(n.d.)" and bracketed title parts (2026-12-30: refparse access-date mask, n.d. anchor, [Ca2+] rule)
  rep("Accessed 3 May. ", 10000), rep("Retrieved May 3, 2024, from ", 5000), rep("(n.d.). ", 15000), rep("n.d. ", 20000),
  "Lee, K. (2020). Snails " + rep("[Ca2+] ", 8000) + "[Report].", rep("[in Chinese] ", 8000), rep("cited 2024 May 3 ", 8000),
];

let n = 0, worst = { ms: 0, what: "" };
const t = (name, fn) => { fn(); n++; console.log("ok " + name); };
function timed(what, fn, budget) {
  const t0 = process.hrtime.bigint(); let out;
  try { out = fn(); } catch (e) { throw new Error(what + " threw " + (e && e.name) + ": " + (e && e.message)); }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  if (ms > worst.ms) worst = { ms, what };
  assert.ok(ms < budget, `${what} took ${ms.toFixed(0)} ms (budget ${budget} ms)`);
  return out;
}
const desc = (s) => `len=${s.length} start=${JSON.stringify(s.slice(0, 40))}`;

// ---------- refparse.js ----------
function checkEntry(s, budget) {
  const r = timed("parseEntry " + desc(s), () => RP.parseEntry(s), budget);
  for (const k of ["raw", "cleaned", "doi", "url", "domain", "surname", "title", "venue"]) assert.strictEqual(typeof r[k], "string", k + " not a string for " + desc(s));
  assert.strictEqual(r.raw, s);
  assert.ok(r.year === null || (Number.isInteger(r.year) && r.year >= 1900 && r.year <= 2099), "year " + r.year);
  assert.ok(r.doi === "" || /^10\.\d{4,9}\//.test(r.doi), "doi " + r.doi.slice(0, 40));
  assert.ok(r.doi === "" || r.cleaned.includes(r.doi), "doi not in the entry");
  assert.ok(r.title.length <= r.cleaned.length, "title longer than the entry");
  assert.ok(!/^\s|\s$/.test(r.title), "title not trimmed: " + JSON.stringify(r.title.slice(0, 40)));
  assert.ok(!/:\/\//.test(r.venue), "venue holds a link");
  const ct = timed("cleanTitle " + desc(s), () => RP.cleanTitle(s), budget), cv = timed("cleanVenue " + desc(s), () => RP.cleanVenue(s), budget);
  assert.strictEqual(typeof ct, "string"); assert.strictEqual(typeof cv, "string");
}
t("refparse: " + ADVERSARIAL.length + " adversarial entries (each < 1 s)", () => ADVERSARIAL.forEach((s) => checkEntry(s, 1000)));
t("refparse: entries are joined as the page does (whitespace collapsed) and still parse", () =>
  ADVERSARIAL.forEach((s) => { const c = s.replace(/\s+/g, " ").trim(); if (c) checkEntry(c, 1000); }));
t(`refparse: ${CASES} random entries (seed ${SEED})`, () => { for (let i = 0; i < CASES; i++) checkEntry(randStr(i % 10 ? 400 : 4000), 500); });
t("refparse: cleanTitle / cleanVenue accept non-strings", () => {
  for (const v of [undefined, null, 0, 42, {}, [], ["a"], true]) { assert.strictEqual(typeof RP.cleanTitle(v), "string"); assert.strictEqual(typeof RP.cleanVenue(v), "string"); }
});

// ---------- readtext.js ----------
function checkProfile(s, opts, budget) {
  const p = timed("profile " + desc(s), () => RT.profile(s, opts), budget);
  assert.ok(p.lang === "en" || p.lang === "zh");
  assert.strictEqual(p.nSent, p.sentences.length);
  assert.strictEqual(p.hist.reduce((a, h) => a + h.count, 0), p.nSent, "histogram total");
  assert.strictEqual(p.sentences.reduce((a, x) => a + x.len, 0), p.total, "total length");
  assert.ok(p.sentences.every((x) => x.len > 0 && typeof x.text === "string" && x.text.trim() === x.text && x.text), "empty or untrimmed sentence");
  assert.ok(p.longCount <= p.nSent && p.veryLongCount <= p.longCount);
  assert.ok(p.limit >= 5 && Number.isFinite(p.limit) && p.vlimit >= p.limit);
  for (const k of ["mean", "median", "maxLen", "shortestLen", "paragraphs"]) assert.ok(Number.isFinite(p[k]), k + " = " + p[k]);
  assert.ok(p.fre === null || Number.isFinite(p.fre)); assert.ok(p.fkgl === null || Number.isFinite(p.fkgl));
  assert.ok(p.longest.length <= 5);
  if (p.unit === "words") assert.strictEqual(p.total, RT.words(s).length, "every word is counted once");
  const q = timed("paragraphProfile " + desc(s), () => RT.paragraphProfile(p), budget);
  assert.strictEqual(q.length, p.paragraphs, "one entry per paragraph");
  assert.strictEqual(q.reduce((a, x) => a + x.nSent, 0), p.nSent, "paragraph sentence counts add up");
  assert.strictEqual(q.reduce((a, x) => a + x.total, 0), p.total, "paragraph lengths add up");
  assert.strictEqual(q.reduce((a, x) => a + x.longCount, 0), p.longCount, "paragraph long counts add up");
  assert.ok(q.every((x, k) => x.n === k + 1 && x.nSent > 0 && Number.isFinite(x.mean) && x.maxLen <= p.maxLen && x.mean <= x.maxLen && x.over === (x.mean > p.limit)), "paragraph entry shape");
  return p;
}
t("readtext: " + ADVERSARIAL.length + " adversarial texts, auto / en / zh (each < 1 s)", () =>
  ADVERSARIAL.forEach((s) => { checkProfile(s, {}, 1000); checkProfile(s, { lang: "en" }, 1000); checkProfile(s, { lang: "zh" }, 1000); }));
t("readtext: very many short sentences (200 000) do not overflow the stack", () => {
  const p = checkProfile(rep("Go. ", 200000), { lang: "en" }, 5000);
  assert.strictEqual(p.nSent, 200000); assert.strictEqual(p.shortestLen, 1); assert.strictEqual(p.maxLen, 1);
});
t("readtext: odd limits fall back to a sane number", () => {
  for (const lim of [undefined, null, 0, -3, 1, 4.6, 1e9, NaN, Infinity, "abc", "30"]) checkProfile("One two three four five six. Seven eight.", { longLimit: lim }, 500);
});
t(`readtext: ${CASES} random texts (seed ${SEED})`, () => { for (let i = 0; i < CASES; i++) checkProfile(randStr(i % 10 ? 800 : 8000), {}, 500); });
t("readtext: syllables() is at least 1 for a word and finite", () => {
  for (let i = 0; i < 3000; i++) { const w = randStr(30); const k = RT.syllables(w); assert.ok(Number.isInteger(k) && k >= 0 && k <= w.length + 1, w); }
});

// ---------- refnotices.js (input is JSON from Crossref / OpenAlex: any shape) ----------
function randJson(depth) {
  const r = R();
  if (depth <= 0 || r < 0.35) return pick([null, true, false, 0, -1, 2019, 1e21, NaN, "", "retraction", "Expression of Concern", "10.5555/x", "RETRACTED: x", randStr(40)]);
  if (r < 0.65) { const a = []; for (let k = ri(4); k--;) a.push(randJson(depth - 1)); return a; }
  const o = {}, keys = ["DOI", "type", "source", "updated", "date-parts", "updated-by", "title", "is_retracted", randStr(6)];
  for (let k = ri(5); k--;) o[pick(keys)] = randJson(depth - 1);
  return o;
}
const TYPES = new Set(["retraction", "partial_retraction", "withdrawal", "removal", "expression_of_concern", "reinstatement"]);
const SOURCES = new Set(["publisher", "retraction-watch", "title", "openalex"]);
function checkNotices(item) {
  const a = timed("fromCrossref", () => RN.fromCrossref(item), 200), b = timed("fromOpenAlex", () => RN.fromOpenAlex(item), 200);
  for (const list of [a, b]) {
    assert.ok(Array.isArray(list));
    for (const x of list) {
      assert.ok(TYPES.has(x.type), "type " + x.type); assert.ok(SOURCES.has(x.source), "source " + x.source);
      assert.strictEqual(typeof x.doi, "string");
      assert.ok(x.year === null || Number.isInteger(x.year), "year " + JSON.stringify(x.year));
    }
    const lv = RN.level(list); assert.ok([null, "retracted", "reinstated", "concern"].includes(lv));
    assert.strictEqual(typeof RN.describe(list), "string"); assert.strictEqual(typeof RN.openAlexOnly(list), "boolean");
  }
}
t(`refnotices: ${CASES * 2} random JSON records (seed ${SEED})`, () => {
  for (let i = 0; i < CASES * 2; i++) {
    const it = randJson(4);
    if (it && typeof it === "object" && !Array.isArray(it) && R() < 0.5) it["updated-by"] = [randJson(3), { type: pick(["retraction", "Expression of Concern", "reinstatement", 7]), DOI: randJson(1), source: randJson(1), updated: randJson(3) }];
    checkNotices(it);
  }
});
t("refnotices: hand-picked odd records", () => {
  const odd = [undefined, null, 0, "x", [], {}, { "updated-by": null }, { "updated-by": "retraction" }, { "updated-by": [null, 1, "x", []] },
    { "updated-by": [{ type: "retraction", updated: { "date-parts": "2019" } }] }, { "updated-by": [{ type: "retraction", updated: { "date-parts": [["2019"]] } }] },
    { "updated-by": [{ type: "retraction", updated: { "date-parts": [[2019.5]] } }] }, { "updated-by": [{ type: "retraction", updated: { "date-parts": [[null]] } }] },
    { title: [null] }, { title: { a: 1 } }, { title: rep("RETRACTED: ", 10000) }, { DOI: {}, "updated-by": [{ type: "retraction", DOI: {} }] }, { is_retracted: "true" }];
  odd.forEach(checkNotices);
  assert.deepStrictEqual(RN.fromCrossref({ "updated-by": [{ type: "retraction", DOI: "10.5555/r", updated: { "date-parts": [["2019", 3]] } }] })[0].year, 2019);
});

// ---------- simweb.js (Similarity), pure helpers only ----------
const normW = (x) => x.normalize("NFKC").toLowerCase().replace(/’/g, "'");
function checkPrepare(s, budget) {
  const P = timed("prepare " + desc(s), () => SW.prepare(s), budget), L = s.length;
  assert.strictEqual(P.text, s);
  let prev = 0;
  for (const k of P.toks) {
    assert.ok(Number.isInteger(k.s) && k.s >= prev && k.e > k.s && k.e <= L, "token offsets " + JSON.stringify([k.s, k.e]) + " for " + desc(s));
    assert.strictEqual(k.w, normW(s.slice(k.s, k.e)), "token word");
    assert.ok(P.sents.length && Number.isInteger(k.sent) && k.sent >= 0 && k.sent < P.sents.length, "token sentence index");
    assert.ok(k.s >= P.sents[k.sent].s || k.sent === 0, "token before its sentence");
    assert.strictEqual(typeof k.bib, "boolean"); assert.strictEqual(typeof k.quote, "boolean");
    assert.strictEqual(k.bib, P.bib >= 0 && k.s >= P.bib);
    prev = k.e;
  }
  prev = 0;
  for (const x of P.sents) { assert.ok(x.s >= prev && x.e > x.s && x.e <= L, "sentence offsets"); assert.strictEqual(x.text, s.slice(x.s, x.e)); assert.ok(x.text.trim(), "empty sentence"); prev = x.e; }
  assert.ok(P.bib === -1 || (Number.isInteger(P.bib) && P.bib >= 0 && P.bib < L), "bib " + P.bib);
  for (const [a, b] of P.quotes) assert.ok(Number.isInteger(a) && a >= 0 && b - a >= 5 && b <= L && /["“'‘]/.test(s[a]), "quote span " + JSON.stringify([a, b]));
  assert.strictEqual(P.cited.length, P.sents.length); assert.ok(P.cited.every((c) => typeof c === "boolean"));
  // the fast "inside a quote?" pass must agree with the plain definition (any span holds the token start)
  if (L <= 6000) for (const k of P.toks) assert.strictEqual(k.quote, P.quotes.some(([a, b]) => k.s >= a && k.s < b), "quote flag at " + k.s + " for " + desc(s));
  // a single-quote span never starts inside another span
  if (L <= 6000) P.quotes.forEach(([a], i) => assert.ok(!P.quotes.some(([x, y], j) => j !== i && a > x && a < y && /['‘]/.test(s[a])), "nested single-quote span"));
  return P;
}
function checkSim(s, P, budget) {
  const Q = timed("pickQueries " + desc(s), () => SW.pickQueries(P, 40), budget);
  assert.ok(Array.isArray(Q) && Q.length <= 40);
  for (const q of Q) {
    assert.strictEqual(q.tok.length, SW.N); assert.ok(q.tok.every((ti, j) => j === 0 || ti === q.tok[j - 1] + 1), "phrase words not consecutive");
    assert.ok(q.tok.every((ti) => !P.toks[ti].bib && P.toks[ti].sent === q.sent), "phrase from the bibliography or across sentences");
    assert.strictEqual(q.q, q.tok.map((ti) => P.toks[ti].w).join(" "));
  }
  // two synthetic sources: one holds a slice of the text itself, one is a phrase-only hit; then random filters
  const a = ri(Math.max(1, P.toks.length)), b = Math.min(P.toks.length, a + 8 + ri(400));
  const sources = [{ id: "fx:slice", type: "internet", title: "x", toks: P.toks.slice(a, b).map((k) => ({ w: k.w })), phraseQ: new Set() },
    { id: "fx:phrase", type: "publication", title: "y", toks: [], phraseQ: new Set(Q.map((q, i) => i).filter(() => R() < 0.5)) }];
  const Rr = timed("recompare " + desc(s), () => SW.recompare(P, Q, sources), budget); Rr.Q = Q;
  for (let k = 0; k < 3; k++) {
    const f = { excludeQuotes: R() < 0.5, excludeBibliography: R() < 0.7, minWords: 8 + ri(13), excludeSources: R() < 0.3 ? [pick(["fx:slice", "fx:phrase", "nope"])] : [] };
    const S = timed("summarise " + desc(s), () => SW.summarise(Rr, f), budget);
    assert.ok(S.overall >= 0 && S.overall <= 1 && S.matched <= S.denom && S.denom <= S.totalWords, "overall/matched/denom");
    assert.strictEqual(S.sources.reduce((x, y) => x + y.words, 0), S.matched, "each word credited once");
    assert.strictEqual(Object.values(S.groups).reduce((x, y) => x + y, 0), S.matched, "match groups add up");
    let end = -1; for (const bl of S.blocks) { assert.ok(bl.from > end && bl.to >= bl.from && bl.to < S.totalWords && bl.n >= 1 && bl.n <= S.sources.length, "block range"); end = bl.to; }
    for (const id of S.filters.excludeSources) assert.ok(!S.sources.some((x) => x.id === id), "excluded source still counted");
    const PH = SW.searchedPhrases(Rr, S); assert.strictEqual(PH.length, Q.length);
    for (const p of PH) { assert.strictEqual(typeof p.text, "string"); assert.ok(p.sources.every((n) => n >= 1 && n <= S.sources.length)); }
    assert.ok(/^(0%|<1%|\d{1,3}%)$/.test(SW.fmtPct(S.overall)), "fmtPct " + SW.fmtPct(S.overall));
  }
}
const FLAGS = new Set(Object.keys(SW.FLAG_EN));
function checkIntegrity(s, xml, budget) {
  const fl = timed("integrity " + desc(s) + (xml ? " xml " + desc(xml) : ""), () => SW.integrity(s, xml), budget);
  assert.ok(Array.isArray(fl)); for (const x of fl) { assert.ok(FLAGS.has(x.key), "flag " + x.key); assert.ok(Number.isInteger(x.n) && x.n > 0, "flag count"); }
}
const XML_TOK = ["<w:p>", "</w:p>", "<w:r>", "</w:r>", "<w:t>", "</w:t>", "<w:tc>", "</w:tc>", "<w:rPr>", "</w:rPr>", "<w:pPr>", "</w:pPr>", "<w:tcPr>", "</w:tcPr>",
  '<w:vanish/>', '<w:vanish w:val="true"/>', '<w:color w:val="FFFFFF"/>', '<w:sz w:val="4"/>', '<w:shd w:val="clear" w:fill="D9D9D9"/>', '<w:highlight w:val="yellow"/>', "word ", "two words ", "<", ">", "\n"];
const randXml = (n) => { let x = ""; for (let k = ri(n); k--;) x += pick(XML_TOK); return x; };
t("simweb: " + ADVERSARIAL.length + " adversarial texts through prepare / phrases / crediting / filters (each < 1 s)", () =>
  ADVERSARIAL.forEach((s) => { const P = checkPrepare(s, 1000); checkSim(s, P, 1000); checkIntegrity(s, null, 1000); }));
t(`simweb: ${CASES} random texts (seed ${SEED})`, () => { for (let i = 0; i < CASES; i++) { const s = randStr(i % 10 ? 800 : 6000); checkSim(s, checkPrepare(s, 500), 500); checkIntegrity(s, null, 500); } });
t("simweb: integrity flags on random Word XML (incl. unclosed runs, cells and paragraphs)", () => {
  for (let i = 0; i < 400; i++) checkIntegrity(randStr(200), randXml(i % 20 ? 200 : 2000), 500);
  // known values on hand-made XML: 3 hidden words, 2 white words (not on a shaded cell), 1 tiny word
  const x = '<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>one two three</w:t></w:r><w:r><w:rPr><w:color w:val="FFFFFF"/></w:rPr><w:t>white words</w:t></w:r>' +
    '<w:r><w:rPr><w:sz w:val="4"/></w:rPr><w:t>tiny</w:t></w:r></w:p><w:tc><w:tcPr><w:shd w:val="clear" w:fill="1F3864"/></w:tcPr><w:p><w:r><w:rPr><w:color w:val="FFFFFF"/></w:rPr><w:t>header cell</w:t></w:r></w:p></w:tc>';
  const got = Object.fromEntries(SW.integrity("plain text", x).map((f) => [f.key, f.n]));
  assert.deepStrictEqual(got, { hidden_text: 3, white_text: 2, tiny_text: 1 });
});
t("simweb: a text quoted many times is still fast and flags quoted words correctly", () => {
  const s = rep("She wrote “a short quoted line” and then kept going in her own words for a while. ", 3000);
  const P = checkPrepare(s, 1000);
  const q = P.toks.filter((k) => k.quote).length, all = P.toks.length;
  assert.strictEqual(q, 3000 * 4); assert.strictEqual(all, 3000 * 17);
});

console.log(`${n} fuzz tests passed (slowest single call ${worst.ms.toFixed(0)} ms: ${worst.what.slice(0, 60)})`);

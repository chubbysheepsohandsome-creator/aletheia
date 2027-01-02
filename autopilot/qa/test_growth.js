// Size-doubling ("time complexity") test for the pure helpers, added 2027-01-01.
// Idea from Chromium's time-complexity tests: time the same kind of input at size n and at 4n and compare. Linear code takes
// about 4x as long, n log n a little more, quadratic code about 16x. A fixed time budget (test_fuzz.js) only catches slow code
// once it is already very slow on the test machine; the ratio catches quadratic growth early and does not depend on the
// machine's speed. Each family repeats one small unit (e.g. "A. " or an unclosed "<w:tc>") so the input shape stays the same
// while it grows. Timing = fastest of several runs (least affected by GC and other load); a family is measured again before it
// fails. Every input is synthetic. Nothing is sent anywhere.
// Run: node autopilot/qa/test_growth.js [site_dir] [--limit R] [--only NAME]
const path = require("path");
const site = path.resolve(process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : ".");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const LIMIT = Number(arg("--limit", 9)), ONLY = arg("--only", "");
const RP = require(path.join(site, "refparse.js")), RT = require(path.join(site, "readtext.js")), RN = require(path.join(site, "refnotices.js"));
const SW = require(path.join(site, "simweb.js"));

const MIN_MS = 6, MAX_LEN = 1 << 21, REPS = 5;
function fastest(fn, input) {
  let best = Infinity;
  for (let k = 0; k < REPS; k++) { const t0 = process.hrtime.bigint(); fn(input); const ms = Number(process.hrtime.bigint() - t0) / 1e6; if (ms < best) best = ms; }
  return best;
}
// grow n until one call takes MIN_MS (or the input is MAX_LEN long), then time n and 4n
function ratio(fam) {
  let n = fam.start || 64;
  fam.fn(fam.make(n)); // warm up (JIT)
  while (fastest(fam.fn, fam.make(n)) < MIN_MS && fam.size(fam.make(n * 4)) <= MAX_LEN) n *= 2;
  const a = fastest(fam.fn, fam.make(n)), b = fastest(fam.fn, fam.make(n * 4));
  return { n, a, b, r: a > 0.05 ? b / a : 0 };
}

const rep = (s, n) => s.repeat(n);
const len = (s) => s.length;
const W = ["river", "lantern", "copper", "meadow", "quartz", "harbour", "willow", "signal", "timber", "falcon", "marble", "saddle"];
const words = (n) => { let s = ""; for (let i = 0; i < n; i++) s += W[(i * 7 + (i >> 3)) % W.length] + (i % 13 === 12 ? ". " : " "); return s; };
const F = [];
const fam = (name, fn, unit, extra) => F.push(Object.assign({ name, fn, make: typeof unit === "function" ? unit : (n) => rep(unit, n), size: len }, extra));

// refparse.js (one reference per call; the page splits the list first, but one pasted "entry" can be huge)
for (const u of ["A. ", "(", ")", "[", "]", "x, ", "10.5555/", "https://", "doi:", "(2019). ", "Retrieved from ", "(see ", "[Report] ",
  "Accessed 3 May. ", "Retrieved May 3, 2024, from ", "(n.d.). ", "[Ca2+] ", "[in Chinese] ", "cited 2024 May 3 ", "word "])
  fam("parseEntry " + JSON.stringify(u), (s) => RP.parseEntry(s), u);
fam("parseEntry title + ')' run", (s) => RP.parseEntry(s), (n) => "Smith, J. (2019). Title" + rep(")", n) + "x");
fam("cleanTitle '[' run", (s) => RP.cleanTitle(s), "[a ");
fam("cleanVenue '(' run", (s) => RP.cleanVenue(s), "(a ");

// readtext.js
for (const u of ["Go. ", "A. ", ".", "\"A.\" ", "学。", "Q? ", "1. ", "e.g. ", "Dr. ", "?! ", "\n", "x'"])
  fam("profile " + JSON.stringify(u), (s) => RT.profile(s), u);
fam("profile plain sentences", (s) => RT.profile(s), (n) => words(n * 4));
fam("profile + paragraphProfile, many paragraphs", (s) => RT.paragraphProfile(RT.profile(s)), "One two three. Four five.\n\n");

// simweb.js (Similarity): tokenizer, sentences, quotes, citations, bibliography, phrase choice, crediting
for (const u of ["\"ab cd\" ", " 'ab cd' ", "“ab cd” ", "‘ab cd’ ", "(Smith, 2019) ", "[1] ", "References\n", "et al. ", "A. ", "\"", "'x ", "word "])
  fam("prepare " + JSON.stringify(u), (s) => SW.prepare(s), u);
fam("prepare plain sentences", (s) => SW.prepare(s), (n) => words(n * 4));
fam("pickQueries + recompare + summarise", (s) => {
  const P = SW.prepare(s), Q = SW.pickQueries(P, 40), half = P.toks.slice(0, P.toks.length >> 1).map((k) => ({ w: k.w }));
  const R = SW.recompare(P, Q, [{ id: "fx:a", type: "internet", title: "a", toks: half, phraseQ: new Set(Q.map((q, i) => i).filter((i) => i % 2 === 0)) }]); R.Q = Q;
  SW.summarise(R, { excludeQuotes: true, excludeBibliography: true, minWords: 8, excludeSources: [] });
}, (n) => words(n * 4));
// integrity() on the Word XML: real files close every tag; damaged or hand-made ones may not
const XRUN = '<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>one two</w:t></w:r><w:r><w:rPr><w:color w:val="FFFFFF"/></w:rPr><w:t>three</w:t></w:r></w:p>';
const XML_UNITS = { "closed runs": XRUN, "unclosed <w:tc>": "<w:tc>x ", "unclosed <w:tc w:a>": '<w:tc w:a="1">x ', "unclosed <w:p>": "<w:p>x ",
  "unclosed <w:r>": "<w:r>x ", "unclosed <w:r> in a paragraph": "<w:p><w:r>x</w:p>", "unclosed <w:tcPr> in a cell": "<w:tcPr>x",
  "unclosed <w:pPr> in a paragraph": "<w:pPr>x", "unclosed <w:rPr> in a run": "<w:rPr>x", "unclosed <w:t>": "<w:t>x ", "<w:t without '>'": "<w:t x",
  "<w:shd without '>'": '<w:shd w:fill="000000" ', "<w:r without '>'": "<w:r x" };
for (const [k, u] of Object.entries(XML_UNITS)) {
  const wrap = k.endsWith("in a cell") ? (x) => "<w:tc>" + x + "</w:tc>" : k.endsWith("in a paragraph") ? (x) => "<w:p>" + x + "</w:p>" : k.endsWith("in a run") ? (x) => "<w:r><w:t>a</w:t>" + x + "</w:r>" : (x) => x;
  fam("integrity XML " + k, (x) => SW.integrity("plain text", x), (n) => wrap(rep(u, n)), { start: 16 });
}
fam("integrity text (zero-width, odd spaces, mixed alphabets)", (s) => SW.integrity(s, null), "a\u200bb\u00a0c wоrd ");
// refnotices.js: a Crossref record with a long "updated-by" list
fam("fromCrossref long updated-by", (o) => RN.fromCrossref(o), (n) => ({ title: ["x"], "updated-by": Array.from({ length: n }, (_, i) =>
  ({ type: i % 3 ? "retraction" : "expression_of_concern", DOI: "10.5555/r" + i, source: "publisher", updated: { "date-parts": [[2019, 3]] } })) }),
  { size: (o) => o["updated-by"].length * 16, start: 16 });

let bad = [], n = 0;
const t0 = Date.now();
for (const f of F) {
  if (ONLY && !f.name.includes(ONLY)) continue;
  let m;
  try { m = ratio(f); if (m.r > LIMIT) m = ratio(f); } catch (e) { bad.push(`${f.name}: threw ${e && e.name}: ${e && e.message}`); continue; }
  n++;
  const line = `${m.r > LIMIT ? "SLOW" : "ok  "} ${f.name}: n=${m.n} ${m.a.toFixed(1)} ms -> 4n ${m.b.toFixed(1)} ms (x${m.r.toFixed(1)})`;
  if (m.r > LIMIT) bad.push(line); if (process.env.GROWTH_VERBOSE || m.r > LIMIT) console.log(line);
}
if (bad.length) { console.error(`${bad.length} of ${n} families grow faster than x${LIMIT} when the input is 4 times longer (quadratic?):\n` + bad.join("\n")); process.exit(1); }
console.log(`${n} growth checks passed: every helper family grows at most x${LIMIT} for a 4x longer input (${((Date.now() - t0) / 1000).toFixed(1)} s)`);

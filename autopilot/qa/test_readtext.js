// Node unit tests for readtext.js (Readability Profile; synthetic text only).
// Run: node autopilot/qa/test_readtext.js [site_dir]
const path = require("path"), assert = require("assert");
const R = require(path.resolve(process.argv[2] || ".", "readtext.js"));
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok " + name); };
const close = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, (msg || "") + " " + a + " vs " + b);

t("syllable heuristic on common words", () => {
  const want = { cat: 1, the: 1, table: 2, makes: 1, jumped: 1, wanted: 2, created: 2, simple: 2, beautiful: 3, readability: 5, education: 4, you: 1 };
  const off = Object.keys(want).filter((w) => Math.abs(R.syllables(w) - want[w]) > (w === "beautiful" ? 1 : 0));
  assert.deepStrictEqual(off, []);
  assert.strictEqual(R.syllables("2026"), 1); assert.strictEqual(R.syllables(""), 0);
});
t("English sentence split keeps abbreviations and initials together", () => {
  const s = R.splitSentences("Dr. Smith met J. Lee at 5 p.m. on Monday. They talked, e.g. about maths! Was it useful? Yes.").map((x) => x.text);
  assert.deepStrictEqual(s, ["Dr. Smith met J. Lee at 5 p.m. on Monday.", "They talked, e.g. about maths!", "Was it useful?", "Yes."]);
});
t("headings and hard-wrapped lines", () => {
  const s = R.splitSentences("Introduction\nThis paragraph was wrapped by\nan old editor. It ends here.\n\nMethods\nWe asked ten people.");
  assert.deepStrictEqual(s.map((x) => x.text), ["Introduction", "This paragraph was wrapped by an old editor.", "It ends here.", "Methods", "We asked ten people."]);
  assert.deepStrictEqual(s.map((x) => x.para), [0, 0, 0, 1, 1]);
});
t("Chinese sentence split and character counts", () => {
  const p = R.profile("我今天去了学校。老师说：“明天考试！”大家都很紧张吗？是的。");
  assert.strictEqual(p.lang, "zh"); assert.strictEqual(p.unit, "chars");
  assert.deepStrictEqual(p.sentences.map((s) => s.len), [7, 7, 7, 2]);
  assert.strictEqual(p.fre, null); assert.strictEqual(p.fkgl, null); assert.strictEqual(p.limit, 50);
});
t("Flesch formulas match a hand calculation", () => {
  // 2 sentences, 13 words, 14 syllables ("happy" has 2)
  const text = "The cat sat on the mat. The happy dog ran to the park.";
  const p = R.profile(text);
  const words = 13, sents = 2, syl = 6 + 8;
  assert.strictEqual(p.total, words); assert.strictEqual(p.nSent, sents);
  close(p.fre, 206.835 - 1.015 * (words / sents) - 84.6 * (syl / words), 0.06, "FRE");
  close(p.fkgl, 0.39 * (words / sents) + 11.8 * (syl / words) - 15.59, 0.06, "FKGL");
  assert.strictEqual(p.band, "veryEasy"); assert.ok(p.shortText);
});
t("long-sentence limit, levels and histogram", () => {
  const long = "Word " + Array.from({ length: 29 }, (_, i) => "word" + i).join(" ") + ".";
  const vlong = "Item " + Array.from({ length: 39 }, (_, i) => "item" + i).join(" ") + ".";
  const p = R.profile("Short one here. " + long + " " + vlong);
  assert.strictEqual(p.limit, 25); assert.strictEqual(p.vlimit, 35);
  assert.deepStrictEqual(p.sentences.map((s) => s.level), [0, 1, 2]);
  assert.strictEqual(p.longCount, 2); assert.strictEqual(p.veryLongCount, 1); assert.strictEqual(p.maxLen, 40);
  assert.strictEqual(p.hist.reduce((a, h) => a + h.count, 0), 3);
  assert.strictEqual(p.hist[0].count, 1); assert.strictEqual(p.hist.find((h) => h.from === 26).count, 1); assert.strictEqual(p.hist.find((h) => h.from === 31).count, 1);
  const q = R.profile("Short one here. " + long, { longLimit: 40 });
  assert.strictEqual(q.longCount, 0); assert.strictEqual(q.limit, 40);
  assert.strictEqual(R.profile("A b c.", { longLimit: 1 }).limit, 5); // floor
});
t("language override and empty input", () => {
  assert.strictEqual(R.profile("Hello there. 你好。", { lang: "zh" }).unit, "chars");
  const e = R.profile("   "); assert.strictEqual(e.nSent, 0); assert.strictEqual(e.mean, 0); assert.strictEqual(e.fre, null);
  assert.strictEqual(R.detectLang(""), "en");
});
t("median and mean", () => {
  const p = R.profile("One two. One two three four. One two three four five six.");
  assert.deepStrictEqual(p.sentences.map((s) => s.len), [2, 4, 6]); assert.strictEqual(p.median, 4); assert.strictEqual(p.mean, 4);
  assert.strictEqual(R.profile("One two. One two three four.").median, 3);
});
t("per-paragraph profile: order, counts, means, limit flag", () => {
  const dense = "Alpha " + Array.from({ length: 29 }, (_, i) => "w" + i).join(" ") + ". Beta " + Array.from({ length: 33 }, (_, i) => "v" + i).join(" ") + ".";
  const p = R.profile("One two three. Four five.\n\n\n\n" + dense + "\n\nShort again here.");
  const q = R.paragraphProfile(p);
  assert.deepStrictEqual(q.map((x) => x.n), [1, 2, 3]);
  assert.deepStrictEqual(q.map((x) => x.nSent), [2, 2, 1]);
  assert.deepStrictEqual(q.map((x) => x.total), [5, 64, 3]);
  assert.deepStrictEqual(q.map((x) => x.mean), [2.5, 32, 3]);
  assert.deepStrictEqual(q.map((x) => x.maxLen), [3, 34, 3]);
  assert.deepStrictEqual(q.map((x) => x.longCount), [0, 2, 0]);
  assert.deepStrictEqual(q.map((x) => x.over), [false, true, false]);
  assert.deepStrictEqual(q.map((x) => x.first), [0, 2, 4]);
  assert.strictEqual(q[1].start.slice(0, 8), "Alpha w0");
  assert.strictEqual(q.length, p.paragraphs);
  assert.deepStrictEqual(R.paragraphProfile(R.profile("   ")), []);
  assert.deepStrictEqual(R.paragraphProfile(null), []);
  const z = R.paragraphProfile(R.profile("我今天去了学校。\n\n老师说：明天考试！"));
  assert.deepStrictEqual(z.map((x) => x.total), [7, 7]); assert.deepStrictEqual(z.map((x) => x.n), [1, 2]);
});
console.log("ALL " + n + " readtext checks passed");

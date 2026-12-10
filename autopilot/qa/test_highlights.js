// Node unit tests for the screen-reader labels on highlighted sentences in index.html (added 2026-12-10, WCAG 1.4.1).
// index.html keeps its code inside one IIFE, so SR_CAT and srLabel are cut out of the page source and run with the page's bz().
// Display only: the labels read s.cat / s.segAI / s.segLead and never change them.
// Run: node autopilot/qa/test_highlights.js [site_dir]
const fs = require("fs"), path = require("path"), assert = require("assert");
const html = fs.readFileSync(path.resolve(process.argv[2] || ".", "index.html"), "utf8");
const grab = (re, what) => { const m = html.match(re); assert.ok(m, "could not find " + what + " in index.html"); return m[0]; };
const src = [
  grab(/const bz = \(en, zh\) => `[^\n]*`;/, "bz"),
  grab(/const SR_CAT = \{[^\n]*\};/, "SR_CAT"),
  grab(/function srLabel\(s\)\{[\s\S]*?\n\}/, "srLabel"),
].join("\n");
const { srLabel } = new Function(src + "\nreturn { srLabel };")();
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok " + name); };
const en = (h) => [...h.matchAll(/<span class="en-i">([^<]*)<\/span>/g)].map((m) => m[1]).join("");
const zh = (h) => [...h.matchAll(/<span class="zh-i">([^<]*)<\/span>/g)].map((m) => m[1]).join("");

t("strong and moderate get an EN and ZH label", () => {
  const s = srLabel({ cat: "strong" }), m = srLabel({ cat: "moderate" });
  assert.strictEqual(en(s), "Strong AI-like signals: "); assert.strictEqual(zh(s), "强烈的 AI 式信号：");
  assert.strictEqual(en(m), "Moderate AI-like signals: "); assert.strictEqual(zh(m), "中等的 AI 式信号：");
  assert.ok(/^<span class="sr-only">/.test(s) && !/srh/.test(s));
});
t("human-like label carries the srh class (read only while 'Show human-like' is on)", () => {
  const h = srLabel({ cat: "human" });
  assert.ok(/^<span class="sr-only srh">/.test(h)); assert.strictEqual(en(h), "Human-like signals: "); assert.strictEqual(zh(h), "像人写的信号：");
});
t("inconclusive and too-short sentences get no label", () => {
  assert.strictEqual(srLabel({ cat: "mixed" }), ""); assert.strictEqual(srLabel({ cat: "excluded" }), ""); assert.strictEqual(srLabel({}), "");
});
t("segment label: AI-like segment vs screening lead", () => {
  const a = srLabel({ cat: "human", segAI: true }), l = srLabel({ cat: "mixed", segAI: true, segLead: true });
  assert.ok(en(a).endsWith("In a highlighted AI-like segment: ")); assert.ok(zh(a).endsWith("位于标注的 AI 式片段："));
  assert.strictEqual(en(l), "Screening lead: "); assert.strictEqual(zh(l), "筛查线索：");
  assert.strictEqual((a.match(/sr-only/g) || []).length, 2); assert.ok(!/srh/.test(a.split("</span></span>")[1] || ""), "segment label is never hidden with the human toggle");
});
t("segLead without segAI is ignored (deep.js always sets both)", () => {
  assert.strictEqual(srLabel({ cat: "mixed", segAI: false, segLead: true }), "");
});
t("labels never contain the sentence text and do not modify the input", () => {
  const s = { cat: "strong", segAI: true, segLead: false, text: "Secret sentence." }, before = JSON.stringify(s);
  const h = srLabel(s); assert.ok(!h.includes("Secret")); assert.strictEqual(JSON.stringify(s), before);
});
t("every ZH label has Chinese characters and no English words except 'AI'", () => {
  for (const s of [{ cat: "strong" }, { cat: "moderate" }, { cat: "human" }, { cat: "x", segAI: true }, { cat: "x", segAI: true, segLead: true }]) {
    const z = zh(srLabel(s)); assert.ok(/[一-鿿]/.test(z), z); assert.ok(!/[A-Za-z]/.test(z.replace(/AI/g, "")), z);
  }
});
t("legend lists the new cues in EN and ZH", () => {
  for (const k of ["AI-like segment (solid underline)", "AI 式片段（实线下划线）", "Screening lead (dashed underline)", "筛查线索（虚线下划线）"]) assert.ok(html.includes(k), k);
  assert.ok(/class="lgmk" aria-hidden="true">▲<\/b>Strong AI-like signals/.test(html)); assert.ok(/class="lgmk" aria-hidden="true">△<\/b>Moderate/.test(html));
});
console.log(`${n} highlight label tests passed`);

// Static EN/ZH audit for the tool pages and the detector page (no browser, no network).
// Run: node autopilot/qa/test_i18n.js [site_dir]
// Checks (added 2026-12-04):
//  1. process.html, references.html, similarity.html, readability.html (added 2026-12-05): the I18N dictionary has the same keys in EN and ZH,
//     the same {placeholders} in both (except English-only {pl…}/{v}), every ZH string has Chinese characters (or is on a short allowlist),
//     and every t('key') / data-i18n key used on the page exists in EN.
//  2. All pages: bilingual HTML (bz(...) or "<span class=en-i>") is never put into textContent or showMsg(),
//     which would show raw <span> markup (the bug fixed on 2026-12-03 and again on 2026-12-04).
//  3. index.html: every plain English literal passed to showMsg() or thrown from the file reader has a ZH entry.
const fs = require("fs"), path = require("path"), assert = require("assert");
const SITE = path.resolve(process.argv[2] || ".");
const read = (f) => fs.readFileSync(path.join(SITE, f), "utf8");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok " + name); };
const CJK = /[㐀-鿿]/;
// ZH values that may stay Latin (brand names, units, symbols)
const ZH_LATIN_OK = new Set(["ALETHEIA", "CSV", "PDF", "DOI", "URL", "OK", "—", "·", "%", "→", "×"]);

function extractObject(src, marker) {
  const i = src.indexOf(marker); if (i < 0) return null;
  let j = src.indexOf("{", i), depth = 0, q = null, esc = false;
  for (let k = j; k < src.length; k++) {
    const c = src[k];
    if (q) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === q) q = null; continue; }
    if (c === "'" || c === '"' || c === "`") { q = c; continue; }
    if (c === "/" && src[k + 1] === "/") { k = src.indexOf("\n", k); continue; }
    if (c === "{") depth++; else if (c === "}") { depth--; if (depth === 0) return src.slice(j, k + 1); }
  }
  return null;
}
const placeholders = (s) => [...new Set(String(s).match(/\{[a-z0-9_]+\}/gi) || [])].sort().join(",");
// English-only grammar placeholders (plural "s", verb agreement) that Chinese does not need
const EN_ONLY = /^\{(pl[a-z0-9]*|v)\}$/;
const enPlaceholders = (s) => placeholders(s).split(",").filter((x) => x && !EN_ONLY.test(x)).join(",");

for (const page of ["process.html", "references.html", "similarity.html", "readability.html"]) {
  const src = read(page);
  const body = extractObject(src, "const I18N = {");
  t(page + ": I18N dictionary found", () => assert.ok(body, "no I18N object"));
  const D = new Function("return " + body)();
  const en = D.en || {}, zh = D.zh || {};
  t(page + ": EN and ZH have the same keys", () => {
    const missZh = Object.keys(en).filter((k) => !(k in zh)), missEn = Object.keys(zh).filter((k) => !(k in en));
    assert.deepStrictEqual({ missZh, missEn }, { missZh: [], missEn: [] });
  });
  t(page + ": EN and ZH use the same {placeholders} (English plural/verb ones excepted)", () => {
    const bad = Object.keys(en).filter((k) => k in zh && typeof en[k] === "string" && enPlaceholders(en[k]) !== placeholders(zh[k])).map((k) => k + " EN[" + enPlaceholders(en[k]) + "] ZH[" + placeholders(zh[k]) + "]");
    assert.deepStrictEqual(bad, []);
  });
  t(page + ": every ZH string is Chinese (or an allowed Latin term)", () => {
    const bad = Object.keys(zh).filter((k) => typeof zh[k] === "string" && /[A-Za-z]/.test(zh[k]) && !CJK.test(zh[k]) && !ZH_LATIN_OK.has(zh[k].trim()));
    assert.deepStrictEqual(bad, []);
  });
  t(page + ": every key used on the page exists in EN", () => {
    const used = new Set();
    for (const m of src.matchAll(/\bt\(\s*'([A-Za-z0-9_]+)'\s*[,)]/g)) used.add(m[1]);
    for (const m of src.matchAll(/data-i18n="([A-Za-z0-9_]+)"/g)) used.add(m[1]);
    const missing = [...used].filter((k) => !(k in en));
    assert.ok(used.size >= 10, "found only " + used.size + " keys; the extractor may be broken");
    assert.deepStrictEqual(missing, []);
  });
}

t("no bilingual markup is set as plain text on any page", () => {
  const bad = [];
  for (const page of ["index.html", "process.html", "references.html", "similarity.html", "readability.html"]) {
    read(page).split("\n").forEach((line, i) => {
      if (/showMsg\(\s*bz\(/.test(line) || /\.(textContent|innerText)\s*=\s*[^;]*\bbz\(/.test(line) || /\.(textContent|innerText)\s*=\s*[^;]*class=["']?(en|zh)-i/.test(line)) bad.push(page + ":" + (i + 1));
    });
  }
  assert.deepStrictEqual(bad, []);
});

t("index.html: every plain English message has a ZH translation", () => {
  const src = read("index.html");
  const zhBody = extractObject(src, "var ZH = {"), zh2Body = extractObject(src, "var ZH2 = {");
  const ZH = Object.assign({}, zh2Body ? new Function("return " + zh2Body)() : {}, new Function("return " + zhBody)());
  // regex rules (RX2 and RX) are arrays of [RegExp, replacement]; take the regex sources only
  const rxSrc = [];
  for (const name of ["var RX2 = [", "var RX = ["]) {
    const i = src.indexOf(name); if (i < 0) continue;
    const end = src.indexOf("\n];", i);
    for (const m of src.slice(i, end).matchAll(/^\s*\[\/(.+?)\/,/gm)) rxSrc.push(new RegExp(m[1]));
  }
  const lits = new Set();
  for (const m of src.matchAll(/showMsg\(\s*"([^"]+)"\s*[,)]/g)) lits.add(m[1]);
  for (const m of src.matchAll(/showMsg\(\s*[^;]*?\?\s*"([^"]+)"\s*:\s*"([^"]+)"\s*\)/g)) { lits.add(m[1]); lits.add(m[2]); }
  const fr = src.slice(src.indexOf("async function handleFile"), src.indexOf("async function handleFile") + 4000);
  for (const m of (src.slice(src.indexOf("async function extractPdf"), src.indexOf("async function extractPdf") + 2000) + fr).matchAll(/throw new Error\("([^"]+)"\)/g)) if (m[1] !== "empty") lits.add(m[1]);
  // messages built from a template: test with a sample value
  lits.add("Extracting text from essay.docx…");
  lits.add("Extracted 1,234 words. Review the text below, then press Analyse.");
  lits.add("Deep Scan could not finish: unknown error. Please try again, or try a shorter extract.");
  const ok = (s) => { const k = s.trim().replace(/\s+/g, " "); if (ZH[k]) return true; return rxSrc.some((r) => { const m = k.match(r); return m && m[0] === k && !/Please try again/.test(m[m.length - 1] || ""); }); };
  const missing = [...lits].filter((s) => !ok(s));
  assert.ok(lits.size >= 10, "found only " + lits.size + " messages; the extractor may be broken");
  assert.deepStrictEqual(missing, []);
});

console.log(`ALL ${n} i18n checks passed`);

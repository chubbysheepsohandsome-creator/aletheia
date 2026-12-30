// Node unit tests for the Reference Check CSV export (added 2026-12-23).
// references.html keeps its code inside one IIFE, so csvCell, tEn and diffText are cut out of the page source and run here.
// csvCell: quoting plus the OWASP CSV-injection guard (a cell starting with = + - @, tab or CR gets a leading apostrophe;
// plain numbers are left alone). diffText: the new "differences" column is always English, whatever the page language.
// Run: node autopilot/qa/test_refcsv.js [site_dir]
const fs = require("fs"), path = require("path"), assert = require("assert");
const html = fs.readFileSync(path.resolve(process.argv[2] || ".", "references.html"), "utf8");
const grab = (re, what) => { const m = html.match(re); assert.ok(m, "could not find " + what + " in references.html"); return m[0]; };
const en = {
  diffYear: grab(/diffYear: '[^']*'/, "diffYear (EN)").slice(11, -1),
  diffAuthor: grab(/diffAuthor: '[^']*'/, "diffAuthor (EN)").slice(13, -1),
  diffTitle: grab(/diffTitle: '[^']*'/, "diffTitle (EN)").slice(12, -1),
  diffDoiTitle: grab(/diffDoiTitle: '[^']*'/, "diffDoiTitle (EN)").slice(15, -1),
};
const src = [
  "const I18N = { en: " + JSON.stringify(en) + ", zh: { diffYear: '年份（{a} 与 {b}）' } };",
  "const t = (k, vars) => { let s = I18N.zh[k] || I18N.en[k] || k; if (vars) for (const key in vars) s = s.replace('{' + key + '}', vars[key]); return s; };",
  grab(/function diffText\(d, tr\) \{[\s\S]*?\n  \}/, "diffText"),
  grab(/function csvCell\(v\) \{[\s\S]*?\n  \}/, "csvCell"),
  grab(/const tEn = \(k, vars\) => \{[\s\S]*?\n  \};/, "tEn"),
].join("\n");
const { csvCell, diffText, tEn } = new Function(src + "\nreturn { csvCell, diffText, tEn };")();
let n = 0; const test = (name, fn) => { fn(); n++; console.log("ok " + name); };

test("plain values are quoted, inner quotes doubled, null/undefined empty", () => {
  assert.strictEqual(csvCell("Smith, J. (2019). \"Coffee\" study"), '"Smith, J. (2019). ""Coffee"" study"');
  assert.strictEqual(csvCell(null), '""'); assert.strictEqual(csvCell(undefined), '""'); assert.strictEqual(csvCell(""), '""');
  assert.strictEqual(csvCell(3), '"3"'); assert.strictEqual(csvCell("0.912"), '"0.912"');
});
test("formula-like cells get a leading apostrophe (= + - @ tab CR)", () => {
  for (const v of ["=HYPERLINK(\"http://x\",\"y\")", "+cmd|' /C calc'!A0", "-2+3+cmd|' /C calc'!A0", "@SUM(1+1)*cmd", "\t=1+1", "\r=1+1", "=1"]) {
    const c = csvCell(v);
    assert.ok(c.startsWith("\"'"), "not guarded: " + JSON.stringify(v) + " -> " + c);
    assert.strictEqual(c.slice(2, -1).replace(/""/g, '"'), v, "content otherwise unchanged");
  }
});
test("plain numbers (incl. signed) stay numbers; text that only contains = later is untouched", () => {
  for (const v of ["-1", "+2", "-0.5", "2019", "12.000"]) assert.strictEqual(csvCell(v), '"' + v + '"');
  assert.strictEqual(csvCell("a = b"), '"a = b"'); assert.strictEqual(csvCell(" =1"), '" =1"');
  assert.strictEqual(csvCell("10.5555/rn.notice"), '"10.5555/rn.notice"');
});
test("differences column text is English even when the page language is Chinese", () => {
  const d = [{ k: "doiTitle" }, { k: "year", a: 2011, b: 2018 }, { k: "author", a: "garcia" }, { k: "title", v: "62" }];
  assert.strictEqual(d.map(x => diffText(x, tEn)).filter(Boolean).join("; "),
    "the DOI belongs to a record with a different title; year (2011 vs 2018); author (garcia); title similarity 62%");
  assert.strictEqual(diffText({ k: "year", a: 2011, b: 2018 }), "年份（2011 与 2018）", "page text still follows the page language");
});
test("diffText ignores unknown kinds and tolerates odd input", () => {
  assert.strictEqual(diffText({ k: "nope" }, tEn), ""); assert.strictEqual(diffText(null, tEn), ""); assert.strictEqual(diffText("x", tEn), "x");
});
test("array.map(diffText) pitfall avoided: page code never passes the index as tr", () => {
  assert.ok(!/\.map\(diffText\)/.test(html), "use .map(d => diffText(d)) so the index is not taken as the translation function");
});
// Added 2026-12-30: a '$&' / '$1' in a surname must stay literal ('{a}' is filled by a replacer function, not a string).
test("placeholder values with $ patterns are inserted literally (t and tEn)", () => {
  const tPage = grab(/const t = \(k, vars\) => \{[\s\S]*?\n  \};/, "t (page)");
  assert.ok(/=>\s*String\(vars\[key\]\)/.test(tPage), "t must use a replacer function: " + tPage);
  const tP = new Function("const I18N = { en: " + JSON.stringify(en) + " }; let lang = 'en';\n" + tPage + "\nreturn t;")();
  for (const f of [tEn, tP]) {
    assert.strictEqual(f("diffAuthor", { a: "o$&neil" }), en.diffAuthor.replace("{a}", () => "o$&neil"));
    assert.ok(f("diffAuthor", { a: "o$&neil" }).includes("o$&neil"));
    assert.ok(f("diffYear", { a: "$1", b: "$'" }).includes("$1") && f("diffYear", { a: "$1", b: "$'" }).includes("$'"));
    assert.ok(f("diffYear", { a: 2011, b: 2018 }).includes("2011") && f("diffYear", { a: 2011, b: 2018 }).includes("2018"));
  }
});
console.log(`${n} tests passed`);

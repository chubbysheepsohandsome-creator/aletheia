// Node unit tests for refparse.js (Reference Check entry parser). Synthetic references only; 10.5555 is Crossref's test prefix.
// The 1998 Lancet DOI is used only as a well-known DOI shape with brackets inside it (no network call is made).
// Run: node autopilot/qa/test_refparse.js [site_dir]
const path = require("path"), assert = require("assert");
const { parseEntry, cleanTitle, cleanVenue } = require(path.resolve(process.argv[2] || ".", "refparse.js"));
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok " + name); };

t("APA entry: DOI, URL, year, surname, title, venue", () => {
  const r = parseEntry("Smith, J. (2019). Coffee intake and lunar sleep cycles in adults. Journal of Synthetic Tests, 4(2), 1-9. https://doi.org/10.5555/rn.retracted");
  assert.strictEqual(r.doi, "10.5555/rn.retracted");
  assert.strictEqual(r.domain, "doi.org");
  assert.strictEqual(r.year, 2019);
  assert.strictEqual(r.surname, "smith");
  assert.strictEqual(r.title, "Coffee intake and lunar sleep cycles in adults");
  assert.strictEqual(r.venue, "Journal of Synthetic Tests");
});
t("numbered prefixes [3] / 12. / 4) are removed", () => {
  for (const pre of ["[3] ", "12. ", "4) "]) {
    const r = parseEntry(pre + "Lee, K. (2020). A tidy study of garden snails. Journal of Synthetic Tests, 2, 3-4.");
    assert.ok(r.cleaned.startsWith("Lee, K."), pre); assert.strictEqual(r.surname, "lee", pre);
  }
});
t("trailing full stop after the DOI is trimmed; raw text is kept", () => {
  const raw = "Smith, J. (2019). Coffee intake. J. Synth., 4. https://doi.org/10.5555/rn.retracted.";
  const r = parseEntry(raw);
  assert.strictEqual(r.doi, "10.5555/rn.retracted"); assert.strictEqual(r.url, "https://doi.org/10.5555/rn.retracted"); assert.strictEqual(r.raw, raw);
});
t("balanced brackets inside a DOI are kept (doi: form)", () => {
  const r = parseEntry("Wakefield, A. J. (1998). Ileal-lymphoid-nodular hyperplasia. The Lancet, 351. doi:10.1016/S0140-6736(97)11096-0.");
  assert.strictEqual(r.doi, "10.1016/S0140-6736(97)11096-0"); assert.strictEqual(r.year, 1998);
  assert.ok(!/doi:/i.test(r.title), r.title);
});
t("an unbalanced closing bracket after a DOI is trimmed", () => {
  assert.strictEqual(parseEntry("Lee, K. (2020a). A tidy study of garden snails (see https://doi.org/10.5555/abc).").doi, "10.5555/abc");
  assert.strictEqual(parseEntry("Lee, K. (2020). Snails [https://doi.org/10.5555/abc]").doi, "10.5555/abc");
});
t("year with a letter suffix (2020a) and a bare year (Harvard 2018.)", () => {
  assert.strictEqual(parseEntry("Lee, K. (2020a). A tidy study of garden snails. J, 2.").year, 2020);
  const r = parseEntry("Brown, A. 2018. Concerns about rainfall maps in coastal towns. Journal of Synthetic Tests 7: 10-20.");
  assert.strictEqual(r.year, 2018); assert.strictEqual(r.surname, "brown"); assert.strictEqual(r.title, "Concerns about rainfall maps in coastal towns");
});
t("MLA: quoted title and an accented, hyphenated surname", () => {
  const r = parseEntry("García-López, M. \"Rain gardens and the shape of small streets.\" Synthetic Review, vol. 3, 2021, pp. 4-9.");
  assert.strictEqual(r.title, "Rain gardens and the shape of small streets"); assert.strictEqual(r.surname, "garcía-lópez");
  assert.strictEqual(r.year, 2021); assert.strictEqual(r.doi, "");
});
t("apostrophe surname keeps the apostrophe", () => {
  assert.strictEqual(parseEntry("O'Neil, P. (2015). Bridges over quiet rivers. Synthetic Review, 1.").surname, "o'neil");
});
t("web page without DOI: URL and domain, no DOI, organisation author gives no surname", () => {
  const r = parseEntry("Ministry of Synthetic Data. Guidelines for testing reference parsers. https://example.org/guide, accessed 2024.");
  assert.strictEqual(r.doi, ""); assert.strictEqual(r.url, "https://example.org/guide"); assert.strictEqual(r.domain, "example.org");
  assert.strictEqual(r.title, "Guidelines for testing reference parsers");
});
t("no year: still returns a title and no crash on odd input", () => {
  const r = parseEntry("Nobody, A. An undated note about synthetic bridges. Nowhere Press.");
  assert.strictEqual(r.year, null); assert.ok(r.title.length >= 8, r.title);
  for (const odd of ["", "   ", "10.5555/", "(((", "https://", "\"\""]) assert.doesNotThrow(() => parseEntry(odd), odd);
});
t("years outside 1900-2099 are not taken (page numbers, volumes)", () => {
  assert.strictEqual(parseEntry("Old, B. A study of 1850 maps. Journal, 1234, 5-6.").year, null);
});

// Added 2026-12-16: title / venue / URL cleanup (quirks found by the 2026-12-09 tests).
const SN = "A tidy study of garden snails";
t("a removed link leaves no '(see', '(available at', '[' or trailing comma in the title", () => {
  for (const raw of [
    "Lee, K. (2020a). A tidy study of garden snails (see https://doi.org/10.5555/abc).",
    "Lee, K. (2020). A tidy study of garden snails (available at https://example.org/snails).",
    "Lee, K. (2020). A tidy study of garden snails [https://doi.org/10.5555/abc]",
    "Lee, K. 2020. A tidy study of garden snails, https://doi.org/10.5555/abc",
    "Lee, K. (2020). A tidy study of garden snails (doi:10.5555/abc)."]) assert.strictEqual(parseEntry(raw).title, SN, raw);
});
t("'Retrieved from' / 'Available at: … (Accessed …)' are not part of the title or venue", () => {
  for (const raw of [
    "Lee, K. (2020). A tidy study of garden snails. Retrieved from https://example.org/snails",
    "Lee, K. (2020). A tidy study of garden snails. Available at: https://example.org/snails (Accessed: 3 May 2024)."]) {
    const r = parseEntry(raw); assert.strictEqual(r.title, SN, raw); assert.strictEqual(r.venue, "", raw);
  }
});
t("venue is never a link fragment ('https://doi', 'doi:10')", () => {
  assert.strictEqual(parseEntry("Lee, K. (2020). A tidy study of garden snails. https://doi.org/10.5555/abc").venue, "");
  assert.strictEqual(parseEntry("Brown, A. (2018). Rainfall in towns: a synthetic note (doi:10.5555/rain).").venue, "");
  for (const v of ["https://doi", "www.example", "doi:10", "Retrieved from https://x", "(see", "Available at"]) assert.strictEqual(cleanVenue(v), "", v);
  assert.strictEqual(cleanVenue("Journal of Synthetic Tests"), "Journal of Synthetic Tests");
});
t("APA description in square brackets is dropped from the title; the publisher becomes the venue", () => {
  const r = parseEntry("Lee, K. (2020). A tidy study of garden snails [Report]. Synthetic Press. https://example.org/x");
  assert.strictEqual(r.title, SN); assert.strictEqual(r.venue, "Synthetic Press");
  assert.strictEqual(cleanTitle("Rivers and towns [Doctoral dissertation, Synthetic University]"), "Rivers and towns");
});
t("a closed bracket inside a title is kept; a short title is not emptied", () => {
  assert.strictEqual(cleanTitle("Snails (Helix aspersa) in school gardens"), "Snails (Helix aspersa) in school gardens");
  assert.strictEqual(cleanTitle("Garden snails (Helix aspersa)"), "Garden snails (Helix aspersa)");
  assert.strictEqual(cleanTitle("Snails [Report]"), "Snails [Report]");
});
t("a link written as [https://…] does not keep the closing square bracket", () => {
  assert.strictEqual(parseEntry("Lee, K. (2020). Snails [https://doi.org/10.5555/abc]").url, "https://doi.org/10.5555/abc");
  assert.strictEqual(parseEntry("Lee, K. (2020). Snails. https://example.org/a[1]").url, "https://example.org/a[1]");
});
t("existing APA / Harvard / MLA results are unchanged by the cleanup", () => {
  const r = parseEntry("Smith, J. (2019). Coffee intake and lunar sleep cycles in adults. Journal of Synthetic Tests, 4(2), 1-9. https://doi.org/10.5555/rn.retracted");
  assert.strictEqual(r.title, "Coffee intake and lunar sleep cycles in adults"); assert.strictEqual(r.venue, "Journal of Synthetic Tests");
  assert.strictEqual(parseEntry("García-López, M. \"Rain gardens and the shape of small streets.\" Synthetic Review, vol. 3, 2021, pp. 4-9.").venue, "Synthetic Review");
});

// Added 2026-12-30: real bracketed title parts are kept; access / retrieval dates are not the year; "(n.d.)" anchors the title.
t("a real bracketed title part ([Ca2+], [18F], [sic]) is kept; APA descriptions, language notes and translations are dropped", () => {
  const r = parseEntry("Lee, K. (2021). Calcium signalling in neurons [Ca2+]. Journal of Synthetic Tests, 3, 1-9.");
  assert.strictEqual(r.title, "Calcium signalling in neurons [Ca2+]"); assert.strictEqual(r.venue, "Journal of Synthetic Tests");
  for (const keep of ["Snail shells in school gardens [sic]", "Imaging garden snails with [18F]", "Rates of change [dx/dt]", "Small particles [\u03b1-decay]"])
    assert.strictEqual(cleanTitle(keep), keep, keep);
  for (const d of ["[Report]", "[Data set]", "[Video]", "[Computer software]", "[Doctoral dissertation, Synthetic University]",
    "[Master's thesis, Synthetic College]", "[Review of the book Snails, by A. Brown]", "[Unpublished manuscript]", "[Fact sheet]",
    "[in Chinese]", "[In Spanish]", "[English translation]", "[Snails in quiet school gardens]", "[Data set, version 2]", "[Report No. 12]"])
    assert.strictEqual(cleanTitle("Snails in school gardens " + d), "Snails in school gardens", d);
  assert.strictEqual(cleanTitle("\u6821\u56ed\u91cc\u7684\u8717\u725b\u7814\u7a76 [Snails in school gardens]"), "\u6821\u56ed\u91cc\u7684\u8717\u725b\u7814\u7a76", "English translation after a Chinese title");
  assert.strictEqual(cleanTitle("Snails in school gardens [\u6821\u56ed\u8717\u725b]"), "Snails in school gardens", "Chinese translation after an English title");
  assert.strictEqual(cleanTitle("\u6821\u56ed\u91cc\u7684\u8717\u725b [\u7b2c\u4e8c\u7248]"), "\u6821\u56ed\u91cc\u7684\u8717\u725b [\u7b2c\u4e8c\u7248]", "CJK bracket after a CJK title is part of it");
});
t("MLA 'Accessed 3 May 2024.' is never the year, the title or the venue", () => {
  const a = parseEntry("Lee, Ana. \"Snail Habits in Urban Gardens.\" Garden Notes, www.example.org/snails. Accessed 3 May 2024.");
  assert.strictEqual(a.year, null); assert.strictEqual(a.title, "Snail Habits in Urban Gardens"); assert.strictEqual(a.venue, "Garden Notes");
  const b = parseEntry("Lee, Ana. \"Snail Habits in Urban Gardens.\" Garden Notes, 12 Mar. 2021, www.example.org/snails. Accessed 3 Mar. 2024.");
  assert.strictEqual(b.year, 2021); assert.strictEqual(b.title, "Snail Habits in Urban Gardens"); assert.strictEqual(b.venue, "Garden Notes");
  const c = parseEntry("Synthetic Council. Snails of the Quiet Valley. Synthetic Press, 2019. Accessed 3 May 2024.");
  assert.strictEqual(c.year, 2019);
  for (const raw of ["Lee, Ana. Snail habits in urban gardens. Accessed May 3, 2024.", "Lee, Ana. Snail habits in urban gardens. Accessed on 3rd May 2024."]) {
    const r = parseEntry(raw); assert.strictEqual(r.year, null, raw); assert.ok(!/accessed|2024/i.test(r.title + r.venue), raw + " -> " + r.title + " | " + r.venue);
  }
});
t("APA 'Retrieved May 3, 2024, from' and Harvard '(Accessed: 3 May 2024)' are not the year; '(n.d.)' anchors the title", () => {
  const a = parseEntry("Synthetic Council. (n.d.). Garden snails in school yards. Retrieved May 3, 2024, from https://example.org/snails");
  assert.strictEqual(a.year, null); assert.strictEqual(a.title, "Garden snails in school yards"); assert.strictEqual(a.venue, "");
  const b = parseEntry("Lee, K. (n.d.). A tidy study of garden snails. Synthetic Press. Available at: https://example.org/snails (Accessed: 3 May 2024).");
  assert.strictEqual(b.year, null); assert.strictEqual(b.title, SN); assert.strictEqual(b.venue, "Synthetic Press"); assert.strictEqual(b.surname, "lee");
  const c = parseEntry("Lee, K. (2020). A tidy study of garden snails. Retrieved 03/05/2024, from https://example.org/snails");
  assert.strictEqual(c.year, 2020); assert.strictEqual(c.title, SN);
  assert.strictEqual(parseEntry("Ministry of Synthetic Data. Guidelines for testing reference parsers. https://example.org/guide, accessed 2024.").year, null);
  assert.strictEqual(parseEntry("Lee, K. Garden snails. Synthetic Press; 2019 [cited 2024 May 3].").year, 2019);
});
t("a year that is only part of the title wording is still taken (no access phrase)", () => {
  assert.strictEqual(parseEntry("Kim, H. How students accessed libraries in 2019. Journal of Synthetic Tests, 1, 2-3.").year, 2019);
});
t("venue keeps balanced brackets; unmatched ones are still stripped", () => {
  assert.strictEqual(cleanVenue("Journal of Studies (Online)"), "Journal of Studies (Online)");
  assert.strictEqual(parseEntry("Lee, K. (2020). A tidy study of garden snails. Journal of Studies (Online), 2, 1-3.").venue, "Journal of Studies (Online)");
  for (const [v, w] of [["(Journal of Tests", "Journal of Tests"], ["Journal of Tests)", "Journal of Tests"], ["[Synthetic Press]", "Synthetic Press"], ["(Synthetic Press)", "Synthetic Press"]])
    assert.strictEqual(cleanVenue(v), w, v);
});
console.log("ALL " + n + " refparse tests passed");

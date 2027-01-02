/* ALETHEIA Readability Profile: sentence-length profile and classic readability formulas.
 * Pure functions, no network, no DOM (UMD like simweb.js / refnotices.js, so node can test it).
 * This is a writing aid. It is NOT an AI detector and is not used by the ALETHEIA score.
 *   - English: words per sentence, Flesch Reading Ease and Flesch-Kincaid Grade Level
 *     (FRE = 206.835 - 1.015 * words/sentence - 84.6 * syllables/word;
 *      FKGL = 0.39 * words/sentence + 11.8 * syllables/word - 15.59).
 *     Syllables are counted with a common vowel-group heuristic, so scores are approximate.
 *   - Chinese: characters per sentence only. There is no widely agreed Chinese formula, so no grade is given.
 * Long-sentence limit defaults: 25 words (GOV.UK content guidance) and 50 Chinese characters (a rough guide chosen for this tool).
 */
(function (root) {
  "use strict";
  const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/g, CJK1 = /[\u3400-\u9fff\uf900-\ufaff]/;
  const WORD_RE = /[A-Za-z0-9\u00C0-\u024F]+(?:['\u2019\-][A-Za-z0-9\u00C0-\u024F]+)*/g;
  const ABBR = new Set(["mr", "mrs", "ms", "dr", "prof", "st", "jr", "sr", "vs", "etc", "al", "fig", "figs", "no", "nos", "cf", "vol", "pp", "p", "ed", "eds", "approx", "dept", "inc", "ltd", "co", "e.g", "i.e", "u.s", "u.k", "a.m", "p.m"]);
  const DEFAULTS = { en: 25, zh: 50 };

  const cjkCount = (s) => (String(s).match(CJK_RE) || []).length;
  const words = (s) => String(s).replace(CJK_RE, " ").match(WORD_RE) || [];

  function detectLang(text) {
    const c = cjkCount(text), w = words(text).length;
    if (!c && !w) return "en";
    return c > w ? "zh" : "en";
  }

  // Syllables in one English word (vowel-group heuristic; approximate by design).
  function syllables(word) {
    let w = String(word).toLowerCase().replace(/[^a-z]/g, "");
    if (!w) return /\d/.test(String(word)) ? 1 : 0;
    if (w.length <= 3) return 1;
    w = w.replace(/(?:[^laeiouy]es|[^laeiouy]e|[^td]ed)$/, (m) => m.charAt(0)).replace(/^y/, "");
    const g = w.match(/[aeiouy]{1,2}/g);
    return Math.max(1, g ? g.length : 1);
  }

  // Lines inside a paragraph: a line break ends a sentence after end punctuation, or after a short heading-like line.
  function paragraphChunks(text) {
    const paras = String(text).replace(/\r\n?/g, "\n").split(/\n\s*\n/);
    const out = [];
    paras.forEach((p) => {
      const lines = p.split("\n").map((l) => l.trim()).filter(Boolean);
      if (!lines.length) return;
      const chunks = []; let cur = "";
      lines.forEach((l, k) => {
        cur = cur ? cur + (CJK1.test(cur.slice(-1)) ? "" : " ") + l : l;
        const endsPunct = /[.!?\u2026\u3002\uff01\uff1f:\uff1a;\uff1b]["'\u201d\u2019\u300d\u300f)\uff09\]]*$/.test(l);
        // a short line followed by a line that starts a new sentence looks like a heading or list item
        const next = lines[k + 1] || "";
        const heading = words(l).length + cjkCount(l) / 2 <= 8 && !/[,\uff0c\u3001]$/.test(l) && /^["'\u201c\u2018(\[]?[A-Z0-9\u3400-\u9fff\u2022\-*]/.test(next);
        if (endsPunct || heading) { chunks.push(cur); cur = ""; }
      });
      if (cur) chunks.push(cur);
      out.push(chunks);
    });
    return out;
  }

  const RE_SPLIT_SRC = "([.!?\\u2026]+)([\"'\\u201d\\u2019)\\]]*)(\\s+)(?=[\"'\\u201c\\u2018(\\[]?[A-Z0-9\\u3400-\\u9fff])|([\\u3002\\uff01\\uff1f!?\\uff1b\\u2026]+)([\"'\\u201d\\u2019\\u300d\\u300f)\\uff09]*)";
  let RE_LB = null; try { RE_LB = new RegExp("(?<![.!?\\u2026])" + RE_SPLIT_SRC); } catch (e) { RE_LB = null; }
  // Split one chunk into sentences (English and Chinese punctuation).
  function splitChunk(chunk) {
    const s = chunk.replace(/\s+/g, " ").trim(); if (!s) return [];
    const out = []; let start = 0;
    // (?<!…) starts a match only at the start of a run of end marks, so a long run ("......") is not re-scanned
    // from every position inside it; a match starting inside the run could never succeed anyway (same end).
    // Built with RegExp() so browsers without lookbehind (Safari < 16.4) still parse this file; they get the same pattern
    // without the lookbehind (the V1.9.11 splitting, only slower on very long runs of end marks).
    const re = new RegExp(RE_LB ? RE_LB.source : RE_SPLIT_SRC, "g");
    let m;
    while ((m = re.exec(s))) {
      if (m[1]) {
        // Look only at the last 64 characters for the last word (same result whenever they contain a space), so a long
        // run of abbreviations or initials with no sentence break is not re-scanned from the start each time (found by test_fuzz.js).
        const w0 = Math.max(start, m.index - 64);
        let before = s.slice(w0, m.index);
        if (w0 > start && !/\s/.test(before)) before = s.slice(start, m.index);
        const last = (before.match(/(\S+)$/) || ["", ""])[1].toLowerCase().replace(/^["'(\[\u201c\u2018]+/, "");
        if (m[1] === "." && (ABBR.has(last) || /^[a-z]$/.test(last) || /^(?:[a-z]\.)+[a-z]$/.test(last))) continue;
        const end = m.index + m[1].length + m[2].length;
        out.push(s.slice(start, end).trim()); start = end + m[3].length;
      } else {
        const end = m.index + m[0].length;
        if (end >= s.length || s.slice(start, end).trim()) { out.push(s.slice(start, end).trim()); start = end; }
      }
    }
    if (start < s.length && s.slice(start).trim()) out.push(s.slice(start).trim());
    return out.filter(Boolean);
  }

  function splitSentences(text) {
    const res = [];
    paragraphChunks(text).forEach((chunks, pi) => chunks.forEach((c) => splitChunk(c).forEach((t) => res.push({ text: t, para: pi }))));
    return res;
  }

  function median(a) {
    if (!a.length) return 0; const b = a.slice().sort((x, y) => x - y), h = b.length >> 1;
    return b.length % 2 ? b[h] : (b[h - 1] + b[h]) / 2;
  }

  const BUCKETS = { en: [10, 15, 20, 25, 30, 40], zh: [15, 30, 45, 60, 80, 100] };
  // Flesch's own bands for Reading Ease
  function freBand(fre) {
    if (fre == null) return null;
    return fre >= 90 ? "veryEasy" : fre >= 80 ? "easy" : fre >= 70 ? "fairlyEasy" : fre >= 60 ? "standard" : fre >= 50 ? "fairlyDifficult" : fre >= 30 ? "difficult" : "veryDifficult";
  }

  function profile(text, opts) {
    opts = opts || {};
    const lang = opts.lang || detectLang(text);
    const unit = lang === "zh" ? "chars" : "words";
    const limRaw = Number(opts.longLimit); // a non-finite limit (Infinity) falls back to the default, like 0 or NaN
    const limit = Math.max(5, Math.round(Number.isFinite(limRaw) && limRaw ? limRaw : DEFAULTS[lang]));
    const vlimit = Math.round(limit * 1.4);
    let totalSyl = 0, totalEnWords = 0;
    const sents = splitSentences(text).map((s, i) => {
      const ws = words(s.text);
      const len = unit === "chars" ? cjkCount(s.text) + ws.length : ws.length;
      if (unit === "words") { totalEnWords += ws.length; ws.forEach((w) => { totalSyl += syllables(w); }); }
      return { i, para: s.para, text: s.text, len, level: len > vlimit ? 2 : len > limit ? 1 : 0 };
    }).filter((s) => s.len > 0);
    const lens = sents.map((s) => s.len), total = lens.reduce((a, b) => a + b, 0), n = sents.length;
    const edges = BUCKETS[lang], hist = edges.map((e, k) => ({ from: k ? edges[k - 1] + 1 : 1, to: e, count: 0 })).concat([{ from: edges[edges.length - 1] + 1, to: null, count: 0 }]);
    lens.forEach((l) => { const k = edges.findIndex((e) => l <= e); hist[k < 0 ? hist.length - 1 : k].count++; });
    let fre = null, fkgl = null, spw = null;
    if (unit === "words" && n && totalEnWords) {
      const asl = totalEnWords / n; spw = totalSyl / totalEnWords;
      fre = Math.round((206.835 - 1.015 * asl - 84.6 * spw) * 10) / 10;
      fkgl = Math.round((0.39 * asl + 11.8 * spw - 15.59) * 10) / 10;
    }
    const longest = sents.slice().sort((a, b) => b.len - a.len || a.i - b.i);
    return {
      lang, unit, limit, vlimit, sentences: sents, nSent: n, total,
      paragraphs: new Set(sents.map((s) => s.para)).size,
      mean: n ? Math.round(total / n * 10) / 10 : 0, median: median(lens),
      longest: longest.slice(0, 5), maxLen: n ? longest[0].len : 0, shortestLen: n ? lens.reduce((a, b) => (b < a ? b : a), Infinity) : 0, // no spread: 100 000+ sentences would overflow the stack
      longCount: sents.filter((s) => s.level >= 1).length, veryLongCount: sents.filter((s) => s.level === 2).length,
      hist, fre, fkgl, band: freBand(fre), syllablesPerWord: spw == null ? null : Math.round(spw * 100) / 100,
      shortText: unit === "words" ? total < 100 : total < 200
    };
  }

  // Per-paragraph view of a profile: one entry per paragraph that has sentences, in text order
  // (the same order as the paragraphs of the marked text). n is the 1-based paragraph number.
  function paragraphProfile(p) {
    const out = [];
    const sents = (p && p.sentences) || [];
    const limit = p && p.limit;
    let cur = null;
    for (let k = 0; k < sents.length; k++) {
      const s = sents[k];
      if (!cur || s.para !== cur.para) {
        cur = { n: out.length + 1, para: s.para, first: k, nSent: 0, total: 0, maxLen: 0, longCount: 0, mean: 0, over: false, start: s.text };
        out.push(cur);
      }
      cur.nSent++; cur.total += s.len;
      if (s.len > cur.maxLen) cur.maxLen = s.len;
      if (s.level >= 1) cur.longCount++;
    }
    out.forEach((q) => { q.mean = Math.round(q.total / q.nSent * 10) / 10; q.over = limit != null && q.mean > limit; });
    return out;
  }

  const api = { profile, paragraphProfile, splitSentences, syllables, detectLang, words, cjkCount, freBand, DEFAULTS };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AletheiaReadText = api;
})(typeof window !== "undefined" ? window : globalThis);

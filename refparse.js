/* ALETHEIA Reference Check: parse one reference entry (DOI, URL, year, first-author surname, title, venue).
 * Pure function, no network. Moved out of references.html on 2026-12-09 so node can unit-test it
 * (autopilot/qa/test_refparse.js). Behaviour is unchanged.
 */
(function (root) {
  "use strict";
  function parseEntry(raw) {
    const cleaned = raw.replace(/^\s*(?:\[\d+\]|\d+[.)])\s+/, '').trim();
    const doiMatch = cleaned.match(/\b(10\.\d{4,9}\/[^\s"<>]+)/i);
    let doi = doiMatch ? doiMatch[1] : '';
    // Trim trailing punctuation and any unbalanced closing brackets, but keep balanced ones inside the DOI.
    for (let guard = 0; doi && guard < 10; guard++) {
      const before = doi;
      doi = doi.replace(/[.,;:]+$/, '');
      const opens = (doi.match(/\(/g) || []).length, closes = (doi.match(/\)/g) || []).length;
      if (/\)$/.test(doi) && closes > opens) doi = doi.slice(0, -1);
      if (/\]$/.test(doi)) doi = doi.slice(0, -1);
      if (doi === before) break;
    }
    const urlMatch = cleaned.match(/https?:\/\/[^\s<>"\)]+/i);
    const url = urlMatch ? urlMatch[0].replace(/[.,;]+$/, '') : '';
    let domain = '';
    if (url) {
      try { domain = new URL(url).hostname; } catch (e) { domain = url; }
    }

    const yearMatch = cleaned.match(/(?:^|[\s(\[,])((?:19|20)\d{2})[a-z]?(?:[\s)\],.:;]|$)/);
    const year = yearMatch ? parseInt(yearMatch[1], 10) : null;

    // First author surname heuristic
    let surname = '';
    const beforeYear = yearMatch ? cleaned.slice(0, yearMatch.index) : cleaned.split('.')[0];
    const authorClean = beforeYear.replace(/^["“]+/, '').trim();
    const commaPart = authorClean.split(',')[0].trim();
    if (commaPart && commaPart.length < 40 && !/\d/.test(commaPart)) {
      const parts = commaPart.split(/\s+/);
      surname = parts[parts.length - 1].replace(/[^A-Za-zÀ-ÖØ-öø-ÿ\-']/g, '').toLowerCase();
    }

    // Title heuristic: quoted title, or segment after (Year). before next period, or longest sentence-like segment
    let title = '';
    const quoted = cleaned.match(/["“]([^"”]{12,})["”]/);
    if (quoted) {
      title = quoted[1].trim();
    } else if (yearMatch) {
      const afterYear = cleaned.slice(yearMatch.index + yearMatch[0].length).replace(/^[.):\s\-–]+/, '');
      const segs = afterYear.split(/\.\s+/);
      title = (segs[0] || '').trim();
    }
    if (!title || title.length < 8) {
      const segs = cleaned.split(/\.\s+/).filter(s => s.length >= 12 && !/^https?:/i.test(s) && !/^doi:/i.test(s));
      title = (segs[1] || segs[0] || cleaned).slice(0, 220).trim();
    }
    title = title.replace(/https?:\/\/\S+/gi, '').replace(/\bdoi:\s*\S+/gi, '').replace(/[.,;:]+$/, '').trim();

    // Venue / publisher heuristic
    let venue = '';
    if (title && cleaned.includes(title)) {
      const afterTitle = cleaned.slice(cleaned.indexOf(title) + title.length).replace(/^[."”\s,;:]+/, '');
      venue = (afterTitle.split(/[.,;]/)[0] || '').trim();
    }

    return { raw, cleaned, doi, url, domain, year, surname, title, venue };
  }

  const api = { parseEntry };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AletheiaRefParse = api;
})(typeof window !== "undefined" ? window : globalThis);

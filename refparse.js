/* ALETHEIA Reference Check: parse one reference entry (DOI, URL, year, first-author surname, title, venue).
 * Pure function, no network. Moved out of references.html on 2026-12-09 so node can unit-test it
 * (autopilot/qa/test_refparse.js).
 * 2026-12-16: title and venue cleanup (see cleanTitle / cleanVenue): no "(see", "(available at", "[" or
 * trailing comma left by a removed link, APA descriptions such as "[Report]" dropped from the title,
 * no link fragment ("https://doi", "Retrieved from …", "doi:10") as the venue, no "]" at the end of a URL.
 */
(function (root) {
  "use strict";
  // Remove links, then whatever a removed link leaves at the end of a title: trailing punctuation,
  // an unclosed bracket fragment such as "(see" or "(available at", "Retrieved from" / "Available at:",
  // and a trailing APA description in square brackets ("[Report]", "[Doctoral dissertation, …]").
  function cleanTitle(t) {
    t = String(t || '').replace(/https?:\/\/\S+/gi, ' ').replace(/\bdoi:\s*\S+/gi, ' ').replace(/\s+/g, ' ');
    for (let guard = 0; guard < 6; guard++) {
      const before = t;
      t = t.trim().replace(/[.,;:]+$/, '').trim();
      t = t.replace(/\s*[(\[][^()\[\]]{0,25}$/, '');
      t = t.replace(/\s*\b(?:retrieved from|available (?:at|from|online)|accessed(?: on)?)\s*:?$/i, '');
      const desc = t.match(/\s*\[[^\[\]]{1,60}\]$/);
      if (desc && t.length - desc[0].length >= 8) t = t.slice(0, t.length - desc[0].length);
      if (t === before) break;
    }
    return t.trim();
  }
  // A venue is the text after the title; drop it when it is only the start of a link or a retrieval phrase.
  function cleanVenue(v) {
    v = String(v || '').trim();
    if (!v || /:\/\/|^[(\[]?\s*(?:https?|www\.|doi\b|retrieved\b|available\b|accessed\b|see\b)/i.test(v)) return '';
    return v.replace(/^[(\[]+|[)\]]+$/g, '').trim();
  }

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
    let url = urlMatch ? urlMatch[0].replace(/[.,;]+$/, '') : '';
    // A link written as "[https://…]" must not keep the closing square bracket.
    // Count the brackets once (a loop that recounts was quadratic on input ending in thousands of "]").
    let extra = (url.match(/\]/g) || []).length - (url.match(/\[/g) || []).length;
    while (extra > 0 && /\]$/.test(url)) { url = url.slice(0, -1).replace(/[.,;]+$/, ''); extra--; }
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
    title = cleanTitle(title);

    // Venue / publisher heuristic
    let venue = '';
    if (title && cleaned.includes(title)) {
      const afterTitle = cleaned.slice(cleaned.indexOf(title) + title.length).replace(/^[."”\s,;:]+/, '')
        .replace(/^\[[^\[\]]{1,60}\][.,;:\s]*/, '');
      venue = cleanVenue(afterTitle.split(/[.,;]/)[0] || '');
    }

    return { raw, cleaned, doi, url, domain, year, surname, title, venue };
  }

  const api = { parseEntry, cleanTitle, cleanVenue };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AletheiaRefParse = api;
})(typeof window !== "undefined" ? window : globalThis);

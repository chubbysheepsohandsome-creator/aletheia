/* ALETHEIA Reference Check: parse one reference entry (DOI, URL, year, first-author surname, title, venue).
 * Pure function, no network. Moved out of references.html on 2026-12-09 so node can unit-test it
 * (autopilot/qa/test_refparse.js).
 * 2026-12-16: title and venue cleanup (see cleanTitle / cleanVenue): no "(see", "(available at", "[" or
 * trailing comma left by a removed link, APA descriptions such as "[Report]" dropped from the title,
 * no link fragment ("https://doi", "Retrieved from …", "doi:10") as the venue, no "]" at the end of a URL.
 * 2026-12-30: a real bracketed title part ("[Ca2+]") is kept; an access/retrieval date is never the year;
 * balanced brackets in a venue ("(Online)") are kept.
 */
(function (root) {
  "use strict";
  // 2026-12-30: a trailing "[…]" is dropped only when it is an APA-style description ("[Report]",
  // "[Doctoral dissertation, …]", "[Data set]", "[Video]", "[Review of the book …]"), a language note
  // ("[in Chinese]"), or a translated title (3+ plain words, or CJK after a non-CJK title). A real part of
  // the title such as "[Ca2+]", "[18F]" or "[sic]" (digits, symbols, or 1–2 other words) is kept.
  const DESC_RE = /^(?:abstract|album|audio(?:book)?|blog|book|brochure|chart|code(?:book)?|computer|conference|course|data(?:\s*set|base)?|dataset|diagram|dissertation|doctoral|e-?book|editorial|fact\s+sheet|facebook|figure|film|graph|image|illustration|infographic|instagram|interview|keynote|kindle|lecture|letter|manuscript|map|master'?s|masters|mobile|motion\s+picture|online|painting|paper|photo(?:graph)?|podcast|policy|poster|power\s*point|preprint|presentation|press|raw\s+data|report|review|slides?|software|song|source\s+code|special|speech|status|supplement(?:al|ary)?|symposium|table|technical|television|thesis|translation|translated|tv|tweet|unpublished|video|webinar|web\s*page|website|white\s+paper|working\s+paper|youtube)\b/i;
  const LANG_RE = /^(?:in\s+)?(?:arabic|chinese|dutch|english|french|german|italian|japanese|korean|portuguese|russian|spanish|turkish)$/i;
  const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
  function isDescription(inner, rest) {
    const b = String(inner).trim();
    if (DESC_RE.test(b) || LANG_RE.test(b) || /^in\s+[a-z]+$/i.test(b) || /\btranslat/i.test(b)) return true;
    if (CJK_RE.test(b)) return !CJK_RE.test(rest);
    if (/[0-9+\u2212=\/^_\u00b1\u00b7\u0370-\u03ff\u2070-\u209f]/.test(b)) return false;
    return b.split(/\s+/).filter(Boolean).length >= 3;
  }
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
      const desc = t.match(/\s*\[([^\[\]]{1,60})\]$/);
      if (desc && t.length - desc[0].length >= 8 && isDescription(desc[1], t.slice(0, t.length - desc[0].length)))
        t = t.slice(0, t.length - desc[0].length);
      if (t === before) break;
    }
    return t.trim();
  }
  // A venue is the text after the title; drop it when it is only the start of a link or a retrieval phrase.
  function cleanVenue(v) {
    v = String(v || '').trim();
    if (!v || /:\/\/|^[(\[]?\s*(?:https?|www\.|doi\b|retrieved\b|available\b|accessed\b|see\b)/i.test(v)) return '';
    // Strip a leading "(" / "[" or a trailing ")" / "]" only when it has no partner inside the venue,
    // so "Journal of Studies (Online)" keeps its brackets (V1.9.12 review).
    const count = (re) => (v.match(re) || []).length;
    for (let guard = 0; guard < 8; guard++) {
      const before = v;
      if (/^[(]/.test(v) && count(/\(/g) > count(/\)/g)) v = v.slice(1).trim();
      if (/^\[/.test(v) && count(/\[/g) > count(/\]/g)) v = v.slice(1).trim();
      if (/[)]$/.test(v) && count(/\)/g) > count(/\(/g)) v = v.slice(0, -1).trim();
      if (/\]$/.test(v) && count(/\]/g) > count(/\[/g)) v = v.slice(0, -1).trim();
      if (v === before) break;
    }
    // A venue wrapped whole in one pair, "(Synthetic Press)" or "[Synthetic Press]", loses the pair (as before).
    return v.replace(/^[(\[]([^()\[\]]*)[)\]]$/, '$1').trim();
  }

  const MON = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
  const DAY = '\\d{1,2}(?:st|nd|rd|th)?';
  const ACCESS_RE = new RegExp('\\b(?:accessed|retrieved|viewed|cited)(?:\\s+on)?[\\s:]+(?:(?:' + DAY + '\\s+)?' + MON +
    '\\s+(?:' + DAY + ',?\\s+)?|\\d{1,2}[/.\\-]\\d{1,2}[/.\\-])?(?:19|20)\\d{2}\\b', 'gi');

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

    // An access or retrieval date ("Accessed 3 May 2024", "Retrieved May 3, 2024, from", "(Accessed: 3 May 2024)",
    // "[cited 2024 May 3]") is not the publication year: blank it out (same length, so indexes stay valid).
    const yearSrc = cleaned.replace(ACCESS_RE, m => ' '.repeat(m.length));
    const yearMatch = yearSrc.match(/(?:^|[\s(\[,])((?:19|20)\d{2})[a-z]?(?:[\s)\],.:;]|$)/);
    const year = yearMatch ? parseInt(yearMatch[1], 10) : null;
    // With no year, APA "(n.d.)" ("no date") marks the same place: the author is before it, the title after it.
    const anchor = yearMatch || yearSrc.match(/(?:^|\s)\(n\.\s?d\.?\)|(?:^|\s)n\.\s?d\.(?=\s|$)/i);

    // First author surname heuristic
    let surname = '';
    const beforeYear = anchor ? cleaned.slice(0, anchor.index) : cleaned.split('.')[0];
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
    } else if (anchor) {
      const afterYear = cleaned.slice(anchor.index + anchor[0].length).replace(/^[.):\s\-–]+/, '');
      const segs = afterYear.split(/\.\s+/);
      title = (segs[0] || '').trim();
    }
    if (!title || title.length < 8) {
      const segs = cleaned.split(/\.\s+/).filter(s => s.length >= 12 && !/^https?:/i.test(s) && !/^doi:/i.test(s)
        && !/^\(?(?:accessed|retrieved|available|viewed|cited)\b/i.test(s));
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

#!/usr/bin/env python3
"""ALETHEIA release QA (autopilot). Usage:
    python3 run_qa.py SITE_DIR [--expect-version 1.9.10] [--out /tmp/qa_out]
Serves SITE_DIR on localhost:8766, drives Chrome with Playwright, prints PASS/FAIL lines and exits 1 on any FAIL.
All network calls to Wikipedia, OpenAlex and the web-search relay are mocked: QA never spends search credits.
"""
import sys, os, re, unicodedata, json, glob, time, threading, subprocess, argparse, urllib.parse, http.server, functools
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser(); ap.add_argument("site"); ap.add_argument("--expect-version", default=None); ap.add_argument("--out", default="/tmp/qa_out"); ap.add_argument("--chrome", default=None)
ap.add_argument("--update-snapshot", action="store_true", help="rewrite autopilot/qa/snapshot.json from this run (only when the owner has deliberately changed the detector)")
ap.add_argument("--write-control", action="store_true", help="write autopilot/qa/control.json only (done once on 2027-01-01 to create it; never while the detector is frozen)")
A = ap.parse_args(); os.makedirs(A.out, exist_ok=True)
HERE = os.path.dirname(os.path.abspath(__file__)); PORT = 8766; B = f"http://localhost:{PORT}/"
FAILS = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (f"  [{info}]" if info else "")); (None if ok else FAILS.append(name))

class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), functools.partial(Q, directory=os.path.abspath(A.site)))
threading.Thread(target=srv.serve_forever, daemon=True).start()

ESSAY = open(os.path.join(HERE, "sample_essay.txt")).read()
WIKI = "A Markov chain or Markov process is a stochastic process describing a sequence of possible events in which the probability of each event depends only on the state attained in the previous event. Informally, this may be thought of as what happens next depends only on the state of affairs now."
WEBPAGE = "Music maths blog. Python turns the chords into counts and Excel uses matrix powers and random numbers to generate twelve chord sections of a new piece of music for the listener."
SIMDOC = open(os.path.join(HERE, "sample_similarity.txt")).read()
ALLOWED_EXT = ("pagead2.googlesyndication.com",)
# detector snapshot (added 2026-12-11): the headline % and highlight counts the detector gives the synthetic QA texts.
# Any change fails QA: the detector is frozen while the owner is away. Rewrite only with --update-snapshot.
SNAP_PATH = os.path.join(HERE, "snapshot.json"); OBS = {}
# human-style control text (added 2027-01-01): a synthetic, informal lab reflection, checked against its own fixed file, so a
# change that moves a low or mid score is caught too (the 34 snapshot values are all from texts the detector rates highly).
# control.json was written once from the frozen detector on 2027-01-01; snapshot.json was not touched. Same rule: never rewrite
# it while the owner is away (--update-snapshot rewrites both).
CTRL_PATH = os.path.join(HERE, "control.json"); CONTROL = open(os.path.join(HERE, "control_human.txt")).read(); CTRL = {}
def pct(t):
    m = re.search(r"(\d{1,3}(?:\.\d+)?)\s*%", t or ""); return float(m.group(1)) if m else None
def fingerprint(t, key, into=None):
    """Finer values from the Deep Scan panel text (whitespace collapsed), so a change hidden under a 100% headline is still caught. Timing is left out."""
    g = lambda rx: (lambda m: m.group(1) if m else None)(re.search(rx, t or ""))
    w = g(r"Wording that raised the score\s*(.*?)\s*In our samples")
    (OBS if into is None else into).update({key + " %": pct(t), key + " whole-document score": g(r"Whole-document score (\d+) / 100"), key + " after seg-0.6 %": g(r"seg-0\.6\s*(\d+)%"),
                key + " style": g(r"(?i)writing style\D{0,20}?(\d)\s*/\s*5"), key + " interval": g(r"interval (\d+[–-]\d+)"), key + " words": re.sub(r"\s+", " ", w).strip() if w else None})

# 0. node unit tests for simweb.js (no browser)
try:
    r = subprocess.run(["node", os.path.join(HERE, "test_simweb.js"), os.path.abspath(A.site)], capture_output=True, text=True, timeout=60)
    check("simweb unit tests (node)", r.returncode == 0, (r.stdout.strip().splitlines() or [""])[-1] if r.returncode == 0 else (r.stderr or r.stdout)[-200:])
except FileNotFoundError: print("SKIP simweb unit tests (node not installed)")
try:
    r = subprocess.run(["node", os.path.join(HERE, "test_refnotices.js"), os.path.abspath(A.site)], capture_output=True, text=True, timeout=60)
    check("refnotices unit tests (node)", r.returncode == 0, (r.stdout.strip().splitlines() or [""])[-1] if r.returncode == 0 else (r.stderr or r.stdout)[-200:])
except FileNotFoundError: print("SKIP refnotices unit tests (node not installed)")
try:
    r = subprocess.run(["node", os.path.join(HERE, "test_refparse.js"), os.path.abspath(A.site)], capture_output=True, text=True, timeout=60)
    check("refparse unit tests (node)", r.returncode == 0, (r.stdout.strip().splitlines() or [""])[-1] if r.returncode == 0 else (r.stderr or r.stdout)[-200:])
except FileNotFoundError: print("SKIP refparse unit tests (node not installed)")
try:
    r = subprocess.run(["node", os.path.join(HERE, "test_i18n.js"), os.path.abspath(A.site)], capture_output=True, text=True, timeout=60)
    check("EN/ZH audit (node)", r.returncode == 0, (r.stdout.strip().splitlines() or [""])[-1] if r.returncode == 0 else (r.stderr or r.stdout)[-300:])
except FileNotFoundError: print("SKIP EN/ZH audit (node not installed)")
try:
    r = subprocess.run(["node", os.path.join(HERE, "test_readtext.js"), os.path.abspath(A.site)], capture_output=True, text=True, timeout=60)
    check("readtext unit tests (node)", r.returncode == 0, (r.stdout.strip().splitlines() or [""])[-1] if r.returncode == 0 else (r.stderr or r.stdout)[-200:])
except FileNotFoundError: print("SKIP readtext unit tests (node not installed)")
try:
    r = subprocess.run(["node", os.path.join(HERE, "test_highlights.js"), os.path.abspath(A.site)], capture_output=True, text=True, timeout=60)
    check("highlight label unit tests (node)", r.returncode == 0, (r.stdout.strip().splitlines() or [""])[-1] if r.returncode == 0 else (r.stderr or r.stdout)[-200:])
except FileNotFoundError: print("SKIP highlight label unit tests (node not installed)")
try:  # added 2026-12-18: seeded fuzz of refparse.js / readtext.js / refnotices.js, + simweb.js pure helpers since 2026-12-25 (no throw, right shape, time budget)
    r = subprocess.run(["node", os.path.join(HERE, "test_fuzz.js"), os.path.abspath(A.site)], capture_output=True, text=True, timeout=120)
    check("helper fuzz tests (node)", r.returncode == 0, (r.stdout.strip().splitlines() or [""])[-1] if r.returncode == 0 else (r.stderr or r.stdout)[-300:])
except FileNotFoundError: print("SKIP helper fuzz tests (node not installed)")
try:  # added 2027-01-01: size-doubling test (time each helper at n and 4n; quadratic code grows about x16, linear about x4)
    r = subprocess.run(["node", os.path.join(HERE, "test_growth.js"), os.path.abspath(A.site)], capture_output=True, text=True, timeout=240)
    check("helper growth tests: no quadratic slow paths (node)", r.returncode == 0, (r.stdout.strip().splitlines() or [""])[-1] if r.returncode == 0 else (r.stderr or r.stdout)[-400:])
except FileNotFoundError: print("SKIP helper growth tests (node not installed)")
try:  # added 2026-12-23: Reference Check CSV cells (formula-injection guard) and the English "differences" column
    r = subprocess.run(["node", os.path.join(HERE, "test_refcsv.js"), os.path.abspath(A.site)], capture_output=True, text=True, timeout=60)
    check("reference CSV unit tests (node)", r.returncode == 0, (r.stdout.strip().splitlines() or [""])[-1] if r.returncode == 0 else (r.stderr or r.stdout)[-300:])
except FileNotFoundError: print("SKIP reference CSV unit tests (node not installed)")

# synthetic Crossref / OpenAlex records for the Reference Check (10.5555 is Crossref's test prefix)
def cr_work(doi, title, fam, year, upd=()):
    return {"DOI": doi, "title": [title], "author": [{"family": fam, "given": "J."}], "published": {"date-parts": [[year]]}, "container-title": ["Journal of Synthetic Tests"],
            "updated-by": [{"type": ty, "DOI": nd, "source": so, "label": ty, "updated": {"date-parts": [[2024, 3, 1]]}} for ty, nd, so in upd]}
CR = {"10.5555/rn.retracted": cr_work("10.5555/rn.retracted", "Coffee intake and lunar sleep cycles in adults", "Smith", 2019,
                                      [("retraction", "10.5555/rn.notice", "publisher"), ("retraction", "10.5555/rn.notice", "retraction-watch")]),
      "10.5555/rn.clean": cr_work("10.5555/rn.clean", "A tidy study of garden snails", "Lee", 2020),
      "10.5555/rn.eoc": cr_work("10.5555/rn.eoc", "Concerns about rainfall maps in coastal towns", "Brown", 2018, [("expression_of_concern", "10.5555/rn.eocnote", "publisher")]),
      # added 2026-12-09: a DOI whose record has a different title than the reference, and that record is retracted
      "10.5555/rn.other": cr_work("10.5555/rn.other", "Magnetic fields of distant synthetic asteroids", "Nguyen", 2017, [("retraction", "10.5555/rn.othernotice", "retraction-watch")]),
      # added 2026-12-30: a title whose last part is a real bracketed term (kept by refparse since 2026-12-30)
      "10.5555/rn.calcium": cr_work("10.5555/rn.calcium", "Calcium signalling in neurons [Ca2+]", "Lee", 2021)}
# two references whose DOI resolves to a record with a different title (one of those records lists a retraction notice)
REFS_DOI = ("Taylor, R. (2017). School gardens and reading scores in rural towns. Journal of Synthetic Tests, 3, 5-9. https://doi.org/10.5555/rn.other\n\n"
            "Lee, K. (2020). Weekend sleep and maths homework in teenagers. Journal of Synthetic Tests, 2, 3-4. https://doi.org/10.5555/rn.clean")
# added 2026-12-16: a DOI-mismatch reference whose year and first author also differ from the DOI's record (rn.eoc: Brown 2018),
# and a reference whose "(available at <DOI link>)" used to leave "(available at" in the parsed title (rn.clean: same title -> Record found)
REFS_DIFF = ("Garcia, P. (2011). Ocean noise and the hearing of reef fish. Journal of Synthetic Tests, 9, 1-5. https://doi.org/10.5555/rn.eoc\n\n"
             "Lee, K. (2020). A tidy study of garden snails (available at https://doi.org/10.5555/rn.clean).")
# added 2026-12-30: "[Ca2+]" is part of the title (was dropped as if it were "[Report]"), and an MLA access date is not the
# publication year (the 2024 access year used to give "year (2024 vs 2021)" against the 2021 record)
REFS_BRACKET = ("Lee, K. (2021). Calcium signalling in neurons [Ca2+]. Journal of Synthetic Tests, 3, 1-9. https://doi.org/10.5555/rn.calcium\n\n"
                "Park, M. \"Night-time lunar tides and sleep quality in students.\" Dream Journal, www.example.org/tides. Accessed 3 May 2024.")
OA_RETRACTED = {"title": "Night-time lunar tides and sleep quality in students", "authorships": [{"author": {"display_name": "M. Park"}}], "publication_year": 2021, "is_retracted": True, "doi": "https://doi.org/10.5555/rn.oa"}
REFS = ("Smith, J. (2019). Coffee intake and lunar sleep cycles in adults. Journal of Synthetic Tests, 4(2), 1-9. https://doi.org/10.5555/rn.retracted\n\n"
        "Lee, K. (2020). A tidy study of garden snails. Journal of Synthetic Tests, 2, 3-4. https://doi.org/10.5555/rn.clean\n\n"
        "Brown, A. (2018). Concerns about rainfall maps in coastal towns. Journal of Synthetic Tests, 7, 10-20. https://doi.org/10.5555/rn.eoc\n\n"
        "Park, M. (2021). Night-time lunar tides and sleep quality in students. Dream Journal, 1, 1-2.")

def norm(s): return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]", " ", s.lower())).strip()
def mock(route):
    u = route.request.url; H = {"Access-Control-Allow-Origin": "*"}
    if "wikipedia.org" in u and "list=search" in u:
        q = urllib.parse.parse_qs(urllib.parse.urlparse(u).query)["srsearch"][0].strip('"')
        return route.fulfill(json={"query": {"search": [{"title": "Markov chain"}] if q in norm(WIKI) else []}}, headers=H)
    if "wikipedia.org" in u: return route.fulfill(json={"query": {"pages": {"1": {"extract": WIKI}}}}, headers=H)
    if "api.openalex.org" in u:
        q = urllib.parse.unquote_plus(u).lower()
        return route.fulfill(json={"meta": {"count": 0}, "results": [OA_RETRACTED] if "search=" in q and "lunar tides" in q else []}, headers=H)
    if "api.crossref.org/works/" in u:
        d = urllib.parse.unquote(u.split("api.crossref.org/works/")[1].split("?")[0]).lower()
        return route.fulfill(json={"message": CR[d]}, headers=H) if d in CR else route.fulfill(status=404, body="Resource not found.", headers=H)
    if "api.crossref.org/works" in u: return route.fulfill(json={"message": {"items": []}}, headers=H)
    if "workers.dev" in u or "localhost:8787" in u:
        if route.request.method == "OPTIONS": return route.fulfill(status=204, headers=dict(H, **{"Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "POST"}))
        body = json.loads(route.request.post_data or "{}")
        if u.endswith("/search"):
            qs = body.get("queries", []); hit = [i for i, q in enumerate(qs) if q in norm(WEBPAGE)]
            res = [{"url": "https://example.org/music-maths", "title": "Music maths blog", "snippet": WEBPAGE, "queries": hit, "sig": "x"}] if hit else []
            return route.fulfill(json={"provider": "mock", "searched": len(qs), "failed": 0, "results": res}, headers=H)
        if u.endswith("/page"): return route.fulfill(json={"url": body.get("url"), "text": WEBPAGE}, headers=H)
    if u.startswith(B) or u.startswith("data:") or u.startswith("blob:"): return route.continue_()
    if any(h in u for h in ALLOWED_EXT): return route.abort()
    return route.continue_()

with sync_playwright() as p:
    kw = {"executable_path": A.chrome} if A.chrome else ({"executable_path": "/usr/bin/google-chrome"} if os.path.exists("/usr/bin/google-chrome") else {})
    b = p.chromium.launch(**kw)
    errs, ext = [], set()
    def page(lang="en", w=1360, theme=None):
        pg = b.new_page(viewport={"width": w, "height": 900}, accept_downloads=True)
        if theme: pg.add_init_script(f"try{{localStorage.setItem('aletheia.theme','{theme}')}}catch(e){{}}")
        pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
        pg.on("request", lambda r: ext.add(r.url.split("?")[0]) if not (r.url.startswith(B) or r.url.startswith("data:") or r.url.startswith("blob:")) else None)
        pg.route("**/*", mock); pg.add_init_script(f"try{{localStorage.setItem('aletheia.lang','{lang}')}}catch(e){{}}")
        return pg
    # print view (added 2026-12-19): text must stay readable on white paper whatever theme is on screen (dark is the default).
    # Every visible text element must reach WCAG contrast 4.5:1 (3:1 for large text) against white, since browsers drop
    # backgrounds when printing. The wait lets the colour transitions on body/buttons finish after the media switch.
    PRINT_JS = r"""() => {
  const lum = c => { const v = c.map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const parse = s => { const m = s.match(/[\d.]+/g) || [0, 0, 0, 1]; return [+m[0], +m[1], +m[2], m[3] === undefined ? 1 : +m[3]]; };
  const out = []; let n = 0;
  for (const el of document.querySelectorAll('body *')) {
    if (!el.getClientRects().length) continue;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || +cs.opacity === 0) continue;
    if (el.closest('.sr-only,svg,[aria-hidden="true"]')) continue;
    const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
    if (![...el.childNodes].some(t => t.nodeType === 3 && t.textContent.trim())) continue;
    n++;
    const c = parse(cs.color); const a = c[3];
    const fg = [0, 1, 2].map(i => c[i] * a + 255 * (1 - a));   // paper is white: backgrounds are not printed by default
    const L = lum(fg), ratio = (1.05) / (L + 0.05);
    const big = parseFloat(cs.fontSize) >= 24 || (parseFloat(cs.fontSize) >= 18.66 && +cs.fontWeight >= 700);
    if (ratio < (big ? 3 : 4.5)) out.push({ t: (el.tagName + '.' + el.className).slice(0, 40), txt: el.textContent.trim().slice(0, 30), ratio: +ratio.toFixed(2), col: cs.color });
  }
  return { n, bad: out };
}"""
    # screen contrast (added 2026-12-26): the same WCAG test on screen, in the dark and the light theme. The background is the
    # stack of background colours from <html> down to the element (alpha-blended; Chrome reports color-mix() as color(srgb …)),
    # the text colour is blended with the element's opacity. Elements over a gradient or an unknown colour format are counted
    # in "skip" and must stay at 0, so the check can't silently go blind. Disabled controls are exempt (WCAG 1.4.3).
    SCREEN_JS = r"""() => {
  const lum = c => { const v = c.map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const parse = s => { const srgb = /^color\(srgb/.test(s); const m = (srgb ? s.slice(10) : s).match(/[\d.]+(e-?\d+)?/g) || [0, 0, 0, 0];
    const k = srgb ? 255 : 1; if (!/^(rgb|color\(srgb)/.test(s)) return null; return [m[0] * k, m[1] * k, m[2] * k, m[3] === undefined ? 1 : +m[3]]; };
  const bad = new Set();
  const over = (top, bot) => [0, 1, 2].map(i => top[i] * top[3] + bot[i] * (1 - top[3]));
  const out = [], skip = []; let n = 0;
  for (const el of document.querySelectorAll('body *')) {
    if (!el.getClientRects().length) continue;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden') continue;
    if (el.closest('.sr-only,svg,[aria-hidden="true"],textarea,input,select,option,:disabled')) continue;
    const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
    if (![...el.childNodes].some(t => t.nodeType === 3 && t.textContent.trim())) continue;
    const chain = []; let op = 1, grad = false;
    for (let a = el; a; a = a.parentElement) { const s = getComputedStyle(a); chain.push(s.backgroundColor); op *= +s.opacity; if (s.backgroundImage !== 'none' && !/url\(/.test(s.backgroundImage)) grad = true; }
    if (op === 0) continue;
    if (grad) { skip.push((el.tagName + '.' + el.className).slice(0, 40)); continue; }
    n++;
    let bg = [255, 255, 255];
    let unk = false; for (const c of chain.reverse()) { const p = parse(c); if (!p) { unk = true; bad.add(c); continue; } if (p[3] > 0) bg = over(p, bg); }
    if (unk) { skip.push('fmt'); continue; }
    const c = parse(cs.color); const fg = over([c[0], c[1], c[2], c[3] * op], bg);
    const L1 = lum(fg), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const big = parseFloat(cs.fontSize) >= 24 || (parseFloat(cs.fontSize) >= 18.66 && +cs.fontWeight >= 700);
    if (ratio < (big ? 3 : 4.5)) out.push({ t: (el.tagName + '.' + el.className).slice(0, 40), txt: el.textContent.trim().slice(0, 30), ratio: +ratio.toFixed(2), col: cs.color, bg: 'rgb(' + bg.map(Math.round) + ')' });
  }
  return { n, fmts: [...bad], bad: out, skip: skip.length, skipped: [...new Set(skip)].slice(0, 8) };
}"""
    def screen_low(pg):
        pg.wait_for_timeout(450)   # colour transitions (.18–.38 s) after a theme or language switch
        return pg.evaluate(SCREEN_JS)
    def print_low(pg):
        pg.emulate_media(media="print"); pg.wait_for_timeout(700)
        r = pg.evaluate(PRINT_JS); pg.emulate_media(media="screen"); pg.wait_for_timeout(100)
        return r

    # 1. detector: version, Deep scan at General / High / Very high, models, ZH, PDF
    pg = page(); pg.goto(B + "index.html#detect"); pg.wait_for_timeout(1500)
    badge = pg.text_content(".vbadge") or ""
    check("version badge", (A.expect_version is None) or badge.strip() == "V" + A.expect_version, badge)
    pg.fill("#input", ESSAY)
    def run(lv, student):
        if pg.is_checked("#studentMode") != student: pg.click("label[for=studentMode]")
        if lv: pg.click("#pickBtn"); pg.click(f'#pickList [data-lv="{lv}"]')
        pg.evaluate("document.getElementById('deepPanel').innerHTML=''"); pg.click("#go")
        pg.wait_for_selector("#deepPanel .evbox, #deepPanel .covbox", timeout=180000); pg.wait_for_timeout(400)
        return re.sub(r"\s+", " ", pg.text_content("#deepPanel") or "")
    for lv, st, nm in [(None, False, "General"), ("1", True, "High"), ("2", True, "Very high")]:
        t = run(lv, st); check(f"deep scan {nm}", "%" in t and "undefined" not in t and "NaN" not in t, t[:90]); fingerprint(t, f"sample_essay {nm}")
    # 1b. accessibility (2026-12-03): live announcement, focus to results, progressbar, arrow keys in tabs and radio groups
    try:
        sr = pg.inner_text("#srStatus").strip(); foc = pg.evaluate("document.activeElement && document.activeElement.id")
        pv = pg.get_attribute("#deepTrack", "aria-valuenow"); role = pg.get_attribute("#deepTrack", "role")
        check("a11y: result announced and focus on results", "Analysis finished" in sr and foc == "resHead" and role == "progressbar" and pv and 1 <= int(pv) <= 100, f"sr={sr!r}, focus={foc}, valuenow={pv}")
        pg.focus('.modes [data-mode="deep"]'); pg.keyboard.press("ArrowRight"); pg.wait_for_timeout(150)
        a1 = pg.evaluate("[document.activeElement.dataset.mode, document.querySelector('.modes [data-mode=supreme]').getAttribute('aria-checked'), document.querySelector('.modes [data-mode=deep]').tabIndex]")
        pg.keyboard.press("ArrowLeft"); pg.wait_for_timeout(150)
        a2 = pg.evaluate("[document.activeElement.dataset.mode, document.querySelector('.modes [data-mode=deep]').getAttribute('aria-checked'), document.querySelector('#go').textContent]")
        check("a11y: arrow keys in the mode radio group", a1 == ["supreme", "true", -1] and a2[0] == "deep" and a2[1] == "true" and "Deep" in a2[2], f"{a1} {a2}")
        pg.focus("#tabBtnPaste"); pg.keyboard.press("ArrowRight"); pg.wait_for_timeout(150)
        t1 = pg.evaluate("[document.activeElement.id, document.getElementById('tabBtnUpload').getAttribute('aria-selected'), getComputedStyle(document.getElementById('tab-upload')).display, document.getElementById('tabBtnPaste').tabIndex]")
        pg.keyboard.press("Home"); pg.wait_for_timeout(150)
        t2 = pg.evaluate("[document.activeElement.id, document.getElementById('tabBtnPaste').getAttribute('aria-selected'), getComputedStyle(document.getElementById('tab-paste')).display]")
        check("a11y: arrow keys in the input tabs", t1 == ["tabBtnUpload", "true", "block", -1] and t2 == ["tabBtnPaste", "true", "block"], f"{t1} {t2}")
        m2 = page(); m2.goto(B + "index.html#detect"); m2.wait_for_timeout(1000)
        m2.fill("#input", SIMDOC); m2.click('.modes [data-mode="similarity"]'); m2.wait_for_function("!!window.AletheiaSim", timeout=20000)
        m2.evaluate("() => { window.AletheiaSim.check = async () => { throw new Error('mock failure'); }; }"); m2.click("#go"); m2.wait_for_timeout(800)
        mt = m2.inner_text("#msg"); st2 = m2.inner_text("#srStatus")
        check("similarity error message renders (no raw markup) and is announced", "could not finish" in mt and "<span" not in mt and "mock failure" in mt and "could not finish" in st2, f"{mt[:80]!r} / {st2[:40]!r}")
        m2.close()
    except Exception as e: check("a11y checks", False, str(e)[:160])
    # 1c. highlighted document (2026-12-10, WCAG 1.4.1): levels differ by shape marker + underline style + sr label, not colour alone
    HL = """() => { const q = s => [...document.querySelectorAll('#doc ' + s)], cs = (e, p) => getComputedStyle(e, p || null);
        const vis = e => [...e.querySelectorAll('.en-i,.zh-i')].filter(x => cs(x).display !== 'none').map(x => x.textContent).join('');
        const lab = el => [...el.querySelectorAll(':scope > .sr-only')].filter(x => cs(x).display !== 'none').map(vis).join('');
        const st = q('.s.strong'), md = q('.s.moderate'), hu = q('.s.human'), sg = q('.s.segai:not(.seglead)'), ld = q('.s.seglead');
        return { ns: st.length, nm: md.length, nh: hu.length, nsg: sg.length, nld: ld.length, labelled: [...st, ...md].filter(e => lab(e).length).length,
          mS: st[0] ? cs(st[0], '::before').content : '', mM: md[0] ? cs(md[0], '::before').content : '', mH: hu[0] ? cs(hu[0], '::before').content : '',
          lS: st[0] ? lab(st[0]) : '', lM: md[0] ? lab(md[0]) : '', lH: hu[0] ? lab(hu[0]) : '', lSeg: sg[0] ? lab(sg[0]) : '',
          bS: sg[0] ? cs(sg[0]).borderBottomStyle : '', bL: ld[0] ? cs(ld[0]).borderBottomStyle : '',
          lgSeg: cs(document.getElementById('lgSeg')).display !== 'none', lgLead: cs(document.getElementById('lgLead')).display !== 'none',
          copy: document.querySelector('#doc .sr-only') ? cs(document.querySelector('#doc .sr-only')).userSelect : '' }; }"""
    try:
        hd = pg.evaluate(HL)
        OBS.update({"sample_essay strong": hd["ns"], "sample_essay moderate": hd["nm"], "sample_essay human-like": hd["nh"], "sample_essay segment sentences": hd["nsg"], "sample_essay leads": hd["nld"]})
        okseg = hd["nsg"] > 0 and hd["bS"] == "solid" and "In a highlighted AI-like segment" in hd["lSeg"] and hd["lgSeg"] and hd["lgLead"] == (hd["nld"] > 0) and (hd["nld"] == 0 or hd["bL"] == "dashed") and hd["copy"] == "none"
        check("highlights: AI-like segments solid underline + sr label, legend matches", okseg, f"segai={hd['nsg']}({hd['bS']}) leads={hd['nld']}({hd['bL']}) legend={hd['lgSeg']}/{hd['lgLead']} label={hd['lSeg'][:45]!r} copy={hd['copy']}")
        RV = "() => document.querySelectorAll('#doc .s[tabindex]').length"
        # a synthetic human-like sentence outside any segment (in sample_essay every human-like sentence is also in a segment)
        pg.evaluate("() => { const p = document.createElement('p'); p.id = 'qaHuP'; p.innerHTML = '<span class=\"s human\" data-i=\"0\" id=qaHu>Synthetic.</span>'; document.getElementById('doc').appendChild(p); }")
        HU = "() => document.getElementById('qaHu').getAttribute('tabindex')"
        hoff = (hd["mH"], hd["lH"]); rvoff = pg.evaluate(RV); pg.check("#showHuman"); hon = pg.evaluate(HL); rvon = pg.evaluate(RV); huon = pg.evaluate(HU); pg.uncheck("#showHuman")
        huoff = pg.evaluate(HU); rvback = pg.evaluate(RV); pg.evaluate("() => document.getElementById('qaHuP').remove()")
        check("keyboard: human-like sentences join the keyboard list only while shown", rvoff == hd["nsg"] + hd["nld"] and rvon == rvoff + 1 and huon == "-1" and huoff is None and rvback == rvoff, f"off={rvoff} on={rvon} synthetic on={huon} off={huoff}")
        check("highlights: human-like marker and label only while shown", hd["nh"] > 0 and hoff[0] == "none" and "Human-like" not in hoff[1] and "○" in hon["mH"] and hon["lH"].startswith("Human-like signals"), f"human={hd['nh']} off={hoff} on={(hon['mH'], hon['lH'][:30])}")
        h2 = page(); h2.goto(B + "index.html#detect"); h2.wait_for_timeout(1000)
        h2.select_option("#sample", "ai"); h2.wait_for_timeout(300); h2.click("#go")
        h2.wait_for_selector("#deepPanel .evbox, #deepPanel .covbox", timeout=180000); h2.wait_for_timeout(400)
        h3 = h2.evaluate(HL)
        fingerprint(re.sub(r"\s+", " ", h2.text_content("#deepPanel") or ""), "demo ai sample"); OBS.update({"demo ai sample strong": h3["ns"], "demo ai sample moderate": h3["nm"]})
        okh = h3["ns"] + h3["nm"] > 0 and h3["labelled"] == h3["ns"] + h3["nm"] and (h3["ns"] == 0 or ("▲" in h3["mS"] and h3["lS"].startswith("Strong AI-like signals: "))) and (h3["nm"] == 0 or ("△" in h3["mM"] and h3["lM"].startswith("Moderate AI-like signals: ")))
        check("highlights: shape marker and sr label on every strong/moderate sentence", okh, f"strong={h3['ns']} moderate={h3['nm']} labelled={h3['labelled']} marker={h3['mS']!r}/{h3['mM']!r} label={h3['lS'][:30]!r}")
        # 1d. keyboard access to sentence details (2026-12-17): one Tab stop, arrows/Home/End, Enter shows #detail, Escape closes
        # (2026-12-20 review: #detail sits inside an always-rendered polite live region #detailLive, so it is announced when shown)
        try:
            KB = """() => { const ae = document.activeElement, all = [...document.querySelectorAll('#doc .s')], hu = document.getElementById('doc').classList.contains('showhuman');
                const want = all.filter(x => x.matches('.strong,.moderate,.segai') || (hu && x.matches('.human'))), rov = [...document.querySelectorAll('#doc .s[tabindex]')];
                const d = document.getElementById('detail');
                return { want: want.length, rov: rov.length, zero: document.querySelectorAll('#doc .s[tabindex="0"]').length, idx: rov.indexOf(ae), onS: !!(ae && ae.matches && ae.matches('#doc .s')),
                  role: rov[0] ? rov[0].getAttribute('role') : '', same: want.every((x, i) => rov[i] === x), det: getComputedStyle(d).display, live: (() => { const w = d.parentElement && d.parentElement.closest('[aria-live]'); return w && getComputedStyle(w).display !== 'none' && !d.hasAttribute('aria-live') ? w.getAttribute('aria-live') : null; })(), drole: d.getAttribute('role'),
                  dtxt: d.textContent.slice(0, 200), atxt: ae && ae.dataset && ae.dataset.i != null ? (() => { const c = ae.cloneNode(true); c.querySelectorAll('.sr-only').forEach(x => x.remove()); return c.textContent.trim(); })() : '', sel: ae && ae.classList ? ae.classList.contains('sel') : false, focVis: ae && ae.matches ? ae.matches(':focus-visible') : false }; }"""
            h2.focus("#showHuman"); h2.keyboard.press("Tab"); h2.wait_for_timeout(100); k0 = h2.evaluate(KB)
            h2.keyboard.press("ArrowDown"); h2.wait_for_timeout(60); k1 = h2.evaluate(KB)
            h2.keyboard.press("End"); h2.wait_for_timeout(60); k2 = h2.evaluate(KB)
            h2.keyboard.press("Home"); h2.wait_for_timeout(60); h2.keyboard.press("ArrowLeft"); h2.wait_for_timeout(60); k3 = h2.evaluate(KB)
            h2.keyboard.press("ArrowRight"); h2.keyboard.press("Enter"); h2.wait_for_timeout(100); k4 = h2.evaluate(KB)
            h2.keyboard.press("Escape"); h2.wait_for_timeout(80); k5 = h2.evaluate(KB)
            okk = (k0["want"] > 1 and k0["rov"] == k0["want"] and k0["same"] and k0["zero"] == 1 and k0["onS"] and k0["idx"] == 0 and k0["role"] == "button" and k0["focVis"]
                   and k1["idx"] == 1 and k1["zero"] == 1 and k2["idx"] == k0["want"] - 1 and k3["idx"] == 0
                   and k4["idx"] == 1 and k4["det"] == "block" and k4["live"] == "polite" and k4["drole"] == "region" and k4["sel"] and len(k4["atxt"]) > 5 and k4["atxt"][:40] in k4["dtxt"]
                   and k5["det"] == "none" and not k5["sel"] and k5["idx"] == 1)
            check("keyboard: sentence details reachable (Tab, arrows, Home/End, Enter, Escape)", okk, f"n={k0['want']} rov={k0['rov']} zero={k0['zero']} idx={[k['idx'] for k in (k0, k1, k2, k3, k4, k5)]} det={k4['det']}/{k5['det']} live={k4['live']}")
            # human-like joins the keyboard list only while shown; a mouse click moves the Tab stop
            h2.check("#showHuman"); h2.wait_for_timeout(60); kh = h2.evaluate(KB); h2.uncheck("#showHuman"); h2.wait_for_timeout(60); kh2 = h2.evaluate(KB)
            h2.click("#doc .s[tabindex] >> nth=-1"); h2.wait_for_timeout(60)
            kc = h2.evaluate("() => { const r = [...document.querySelectorAll('#doc .s[tabindex]')]; return [r.findIndex(x => x.getAttribute('tabindex') === '0'), r.length, document.querySelectorAll('#doc .s[tabindex=\"0\"]').length]; }")
            with h2.expect_download() as dl: h2.click("#dlRep")
            rep = open(dl.value.path(), encoding="utf-8").read()
            okh2 = (kh["rov"] == kh["want"] and kh["same"] and kh["zero"] == 1 and kh2["rov"] == k0["want"] and kc[1] == k0["want"] and kc[0] == kc[1] - 1 and kc[2] == 1
                    and 'class="s ' in rep and 'tabindex=' not in rep and 'role="button"' not in rep)
            check("keyboard: list follows Show human-like, click moves the Tab stop, report has no keyboard attributes", okh2, f"human on={kh['rov']}/{kh['want']} off={kh2['rov']} click={kc} report_tabindex={'tabindex=' in rep}")
            h2.evaluate("() => window.AletheiaLang.set('zh')"); h2.wait_for_timeout(300)
            kz = h2.evaluate("() => { const h = document.getElementById('docKbHint'); return [h.innerText.trim(), document.getElementById('detail').getAttribute('aria-label'), getComputedStyle(h).display]; }")
            h2.evaluate("() => window.AletheiaLang.set('en')"); h2.wait_for_timeout(300)
            ke = h2.evaluate("() => [document.getElementById('docKbHint').innerText.trim(), document.getElementById('detail').getAttribute('aria-label')]")
            check("keyboard: hint and details label in EN and ZH", kz[0].startswith("键盘：") and "Keyboard" not in kz[0] and kz[1] == "句子详情" and kz[2] != "none" and ke[0].startswith("Keyboard:") and ke[1] == "Sentence details", f"zh={kz} en={ke[0][:30]!r}/{ke[1]!r}")
        except Exception as e: check("keyboard sentence-detail checks", False, str(e)[:160])
        # 1e. hover tooltip (2026-12-24, WCAG 1.4.13): hoverable (pointer can move onto it), dismissible (Escape, pointer not moved), persistent
        try:
            TP = """() => { const t = document.getElementById('tip'), cs = getComputedStyle(t), r = t.getBoundingClientRect(), d = document.getElementById('detail');
                return { vis: cs.display !== 'none', pe: cs.pointerEvents, txt: t.textContent.slice(0, 80), top: r.top, bottom: r.bottom, left: r.left, right: r.right, det: getComputedStyle(d).display }; }"""
            LN = """(n) => { const el = [...document.querySelectorAll('#doc .s.strong, #doc .s.moderate')][n]; el.scrollIntoView({block: 'center'}); const q = el.getClientRects()[0]; return { x: q.left + Math.min(20, q.width / 2), y: (q.top + q.bottom) / 2, top: q.top, bottom: q.bottom }; }"""
            h2.mouse.move(5, 5); h2.wait_for_timeout(400)
            a = h2.evaluate(LN, 0); h2.wait_for_timeout(150); h2.mouse.move(a["x"], a["y"]); h2.wait_for_timeout(120); t0 = h2.evaluate(TP)
            onLine = t0["vis"] and (t0["top"] >= a["bottom"] - 1 or t0["bottom"] <= a["top"] + 1)
            cx, cy = (t0["left"] + t0["right"]) / 2, (t0["top"] + t0["bottom"]) / 2
            h2.mouse.move(cx, cy, steps=12); h2.wait_for_timeout(500); t1 = h2.evaluate(TP)
            h2.mouse.move(a["x"], a["y"], steps=6); h2.wait_for_timeout(120); h2.keyboard.press("Escape"); h2.wait_for_timeout(80); t2 = h2.evaluate(TP)
            h2.mouse.move(a["x"] + 2, a["y"]); h2.wait_for_timeout(400); t3 = h2.evaluate(TP)
            b2 = h2.evaluate(LN, 3); h2.wait_for_timeout(150); h2.mouse.move(b2["x"], b2["y"], steps=4); h2.wait_for_timeout(450); t4 = h2.evaluate(TP)
            h2.mouse.move(5, 5, steps=4); h2.wait_for_timeout(100); t5a = h2.evaluate(TP); h2.wait_for_timeout(400); t5 = h2.evaluate(TP)
            okt = (onLine and t0["pe"] == "auto" and t1["vis"] and t1["txt"] == t0["txt"] and not t2["vis"] and not t3["vis"] and t4["vis"] and t4["txt"] != t0["txt"] and t5a["vis"] and not t5["vis"])
            check("hover tooltip: below/above the line, pointer can move onto it, Escape hides it, hides after leaving", okt,
                  f"onLine={onLine} pe={t0['pe']} onTip={t1['vis']}/{t1['txt'] == t0['txt']} esc={t2['vis']} stays_hidden={not t3['vis']} next={t4['vis']} leave={t5a['vis']}->{t5['vis']}")
            # one Escape, one thing: with details open and the tooltip shown, the first Escape hides only the tooltip
            a = h2.evaluate(LN, 1); h2.wait_for_timeout(150); h2.mouse.click(a["x"], a["y"]); h2.wait_for_timeout(150); t6 = h2.evaluate(TP)
            h2.keyboard.press("Escape"); h2.wait_for_timeout(80); t7 = h2.evaluate(TP); h2.keyboard.press("Escape"); h2.wait_for_timeout(80); t8 = h2.evaluate(TP)
            h2.mouse.move(5, 5); h2.wait_for_timeout(400)
            check("hover tooltip: first Escape hides the tooltip, the second closes the details", t6["vis"] and t6["det"] == "block" and not t7["vis"] and t7["det"] == "block" and t8["det"] == "none",
                  f"tip={t6['vis']}/{t7['vis']} detail={t6['det']}/{t7['det']}/{t8['det']}")
        except Exception as e: check("hover tooltip checks", False, str(e)[:160])
        # 1f. paragraph bars by keyboard (2026-12-31): buttons, one Tab stop, arrows/Home/End, Enter goes to the paragraph
        # and moves focus there; a mouse click only scrolls; EN/ZH names. Escape closes the details whatever has focus.
        try:
            PB = """() => { const rows = [...document.querySelectorAll('#pbars .prow')], ae = document.activeElement, g = document.getElementById('pbars');
                const vis = (e) => e && getComputedStyle(e).display !== 'none';
                const nm = rows.map(r => { const sr = r.querySelector('.sr-only'); return [...sr.querySelectorAll('.en-i,.zh-i')].filter(vis).map(x => x.textContent).join(''); });
                const r0 = ae && ae.matches && ae.matches('#doc p[data-b]') ? ae.getBoundingClientRect() : null;
                return { n: rows.length, btn: rows.every(r => r.tagName === 'BUTTON' && r.type === 'button'), zero: rows.filter(r => r.getAttribute('tabindex') === '0').length,
                  idx: rows.indexOf(ae), hid: rows.every(r => [...r.children].filter(c => !c.classList.contains('sr-only')).every(c => c.getAttribute('aria-hidden') === 'true')),
                  nm0: nm[0] || '', nm1: nm[1] || '', blocks: rows.map(r => r.dataset.block), onP: r0 ? ae.dataset.b : null, inView: r0 ? (r0.bottom > 0 && r0.top < innerHeight) : false,
                  focVis: ae && ae.matches ? ae.matches(':focus-visible') : false, role: g.getAttribute('role'), lab: (document.getElementById(g.getAttribute('aria-labelledby')) || {}).textContent || '',
                  hint: (() => { const h = document.getElementById('pbarsKbHint'); return h && vis(h) ? h.innerText.trim() : ''; })() }; }"""
            h2.mouse.move(5, 5); h2.wait_for_timeout(400)
            h2.focus("#pbars .prow[tabindex='0']"); h2.wait_for_timeout(60); p0 = h2.evaluate(PB)
            h2.keyboard.press("ArrowDown"); h2.wait_for_timeout(60); p1 = h2.evaluate(PB)
            h2.keyboard.press("End"); h2.wait_for_timeout(60); p2 = h2.evaluate(PB)
            h2.keyboard.press("Home"); h2.wait_for_timeout(60); h2.keyboard.press("ArrowUp"); h2.wait_for_timeout(60); p3 = h2.evaluate(PB)
            h2.keyboard.press("ArrowRight"); h2.wait_for_timeout(60); h2.keyboard.press("Tab"); h2.wait_for_timeout(60); p4 = h2.evaluate(PB)
            h2.keyboard.press("Shift+Tab"); h2.wait_for_timeout(60); p5 = h2.evaluate(PB)
            h2.keyboard.press("Enter"); h2.wait_for_timeout(900); p6 = h2.evaluate(PB)
            okp = (p0["n"] >= 2 and p0["btn"] and p0["zero"] == 1 and p0["idx"] == 0 and p0["hid"] and p0["role"] == "group" and p0["lab"] == "Distribution by paragraph"
                   and re.match(r"^Paragraph 1: AI-like signal level \d+ of 100\. Go to this paragraph", p0["nm0"]) and p0["nm1"].startswith("Paragraph 2:")
                   and p1["idx"] == 1 and p1["zero"] == 1 and p2["idx"] == p0["n"] - 1 and p3["idx"] == 0
                   and p4["idx"] == -1 and p5["idx"] == 1 and p6["onP"] == p0["blocks"][1] and p6["inView"] and p6["focVis"] and p6["hint"].startswith("Keyboard:"))
            check("paragraph bars: buttons with one Tab stop, arrows/Home/End, Enter goes to the paragraph", okp,
                  f"n={p0['n']} btn={p0['btn']} zero={p0['zero']} idx={[q['idx'] for q in (p0, p1, p2, p3, p4, p5)]} onP={p6['onP']}/{p0['blocks'][1:2]} view={p6['inView']} name={p0['nm0'][:50]!r}")
            # mouse click: scrolls, moves the Tab stop, focus not moved into the document
            h2.click("#pbars .prow >> nth=-1"); h2.wait_for_timeout(900); p7 = h2.evaluate(PB)
            # Escape closes the details from the page body (mouse click on a sentence, then focus lost) and from a bar
            h2.click("#doc .s >> nth=0"); h2.mouse.move(5, 5); h2.wait_for_timeout(450); h2.evaluate("() => document.activeElement && document.activeElement.blur()")
            e0 = h2.evaluate("() => [getComputedStyle(document.getElementById('detail')).display, document.activeElement === document.body]")
            h2.keyboard.press("Escape"); h2.wait_for_timeout(80); e1 = h2.evaluate("() => getComputedStyle(document.getElementById('detail')).display")
            h2.click("#doc .s >> nth=1"); h2.mouse.move(5, 5); h2.wait_for_timeout(450); h2.focus("#pbars .prow[tabindex='0']"); h2.keyboard.press("Escape"); h2.wait_for_timeout(80)
            e2 = h2.evaluate("() => [getComputedStyle(document.getElementById('detail')).display, !!document.activeElement.closest('#pbars')]")
            # not from a text field, and not while the account dialog is open (Escape closes only the dialog)
            h2.click("#doc .s >> nth=1"); h2.mouse.move(5, 5); h2.wait_for_timeout(450); h2.focus("#input"); h2.keyboard.press("Escape"); h2.wait_for_timeout(80)
            e3 = h2.evaluate("() => getComputedStyle(document.getElementById('detail')).display")
            h2.evaluate("() => document.activeElement.blur()"); h2.click("#acctBtn"); h2.wait_for_timeout(200)
            mo = h2.evaluate("() => !document.getElementById('acctModal').hidden"); h2.evaluate("() => document.activeElement.blur()")
            h2.keyboard.press("Escape"); h2.wait_for_timeout(120)
            e4 = h2.evaluate("() => [document.getElementById('acctModal').hidden, getComputedStyle(document.getElementById('detail')).display]")
            h2.evaluate("() => document.activeElement && document.activeElement.blur()"); h2.keyboard.press("Escape"); h2.wait_for_timeout(80); e5 = h2.evaluate("() => getComputedStyle(document.getElementById('detail')).display")
            oke = (p7["idx"] == p0["n"] - 1 and p7["zero"] == 1 and p7["onP"] is None and e0 == ["block", True] and e1 == "none" and e2 == ["none", True]
                   and e3 == "block" and mo and e4 == [True, "block"] and e5 == "none")
            check("paragraph bars: mouse click keeps focus; Escape closes the details from anywhere but text fields and dialogs", oke,
                  f"click idx={p7['idx']} onP={p7['onP']} esc body={e0}->{e1} bar={e2} textarea={e3} modal={mo}/{e4}->{e5}")
            h2.evaluate("() => window.AletheiaLang.set('zh')"); h2.wait_for_timeout(300); pz = h2.evaluate(PB)
            h2.evaluate("() => window.AletheiaLang.set('en')"); h2.wait_for_timeout(300)
            check("paragraph bars: names and hint in EN and ZH", pz["nm0"].startswith("第 1 段：AI 信号强度") and "Paragraph" not in pz["nm0"] and pz["hint"].startswith("键盘：") and pz["lab"] == "按段落分布",
                  f"zh={pz['nm0'][:30]!r} hint={pz['hint'][:12]!r} lab={pz['lab']!r}")
        except Exception as e: check("paragraph bar keyboard checks", False, str(e)[:160])
        h2.evaluate("() => { const p = document.createElement('p'); p.innerHTML = '<span class=\"s strong segai seglead\" id=qaLead>Synthetic lead.</span>'; document.getElementById('doc').appendChild(p); }")
        fl = h2.evaluate("() => getComputedStyle(document.getElementById('qaLead')).borderBottomStyle")
        h2.emulate_media(forced_colors="active"); h2.wait_for_timeout(100)
        fc = h2.evaluate("() => { const e = document.getElementById('qaLead'); return [getComputedStyle(e).borderBottomStyle, getComputedStyle(e, '::before').content, getComputedStyle(e).borderBottomColor]; }")
        check("highlights: screening lead dashed; cues survive forced colours", fl == "dashed" and fc[0] == "dashed" and "▲" in fc[1], f"lead={fl} forced={fc}")
        h2.close()
    except Exception as e: check("highlight cue checks", False, str(e)[:160])
    for m in ["v196", "seg07", "current"]:
        if pg.locator(f'#modelBar [data-model="{m}"]').count():
            pg.click(f'#modelBar [data-model="{m}"]'); t = run(None, True); check(f"model {m}", "%" in t and "NaN" not in t); OBS[f"sample_essay model {m} %"] = pct(t)
    if A.update_snapshot:
        json.dump(OBS, open(SNAP_PATH, "w"), indent=1, sort_keys=True); print("WROTE " + SNAP_PATH)
    try:
        SNAP = json.load(open(SNAP_PATH))
        diff = {k: (SNAP.get(k), OBS.get(k)) for k in sorted(set(SNAP) | set(OBS)) if SNAP.get(k) != OBS.get(k)}
        check("detector snapshot unchanged", not diff and len(OBS) >= 30, f"{len(OBS)} values" if not diff else "expected/got " + "; ".join(f"{k}: {a} -> {b}" for k, a, b in [(k,) + v for k, v in diff.items()])[:300])
    except FileNotFoundError: check("detector snapshot unchanged", False, "autopilot/qa/snapshot.json missing")
    try:  # control text on its own page: General level, student mode off, current model (the defaults)
        cp = page(); cp.goto(B + "index.html#detect"); cp.wait_for_timeout(1200); cp.fill("#input", CONTROL); cp.click("#go")
        cp.wait_for_selector("#deepPanel .evbox, #deepPanel .covbox", timeout=180000); cp.wait_for_timeout(400)
        ct = re.sub(r"\s+", " ", cp.text_content("#deepPanel") or ""); fingerprint(ct, "control General", CTRL)
        CTRL["control strong"], CTRL["control moderate"], CTRL["control human-like"], CTRL["control segment sentences"], CTRL["control leads"] = cp.evaluate(
            "['.s.strong','.s.moderate','.s.human','.s.segai:not(.seglead)','.s.seglead'].map(c => document.querySelectorAll('#doc ' + c).length)")
        CTRL["control paragraph levels"] = cp.evaluate("[...document.querySelectorAll('#pbars .prow .val')].map(v => v.textContent.trim()).join(' ')")
        cp.close()
        if A.update_snapshot or A.write_control:
            json.dump(CTRL, open(CTRL_PATH, "w"), indent=1, sort_keys=True, ensure_ascii=False); print("WROTE " + CTRL_PATH)
        EXP = json.load(open(CTRL_PATH))
        cd = {k: (EXP.get(k), CTRL.get(k)) for k in sorted(set(EXP) | set(CTRL)) if EXP.get(k) != CTRL.get(k)}
        check("detector control text (synthetic human-style) unchanged", not cd and CTRL.get("control General %") is not None and len(CTRL) >= 8,
              f"{len(CTRL)} values, headline {CTRL.get('control General %')}%" if not cd else "expected/got " + "; ".join(f"{k}: {a} -> {b}" for k, (a, b) in cd.items())[:300])
    except FileNotFoundError: check("detector control text (synthetic human-style) unchanged", False, "autopilot/qa/control.json missing")
    except Exception as e: check("detector control text (synthetic human-style) unchanged", False, str(e)[:160])
    pg.click("#langBtn"); pg.wait_for_timeout(400)
    zh = pg.eval_on_selector_all("#deepPanel .zh-i", "a=>a.filter(x=>getComputedStyle(x).display!=='none').length")
    check("Chinese toggle shows ZH text", zh > 0, str(zh))
    try:
        zl = pg.evaluate("""() => { const vis = e => e ? [...e.querySelectorAll('.en-i,.zh-i')].filter(x => getComputedStyle(x).display !== 'none').map(x => x.textContent).join('') : '';
            const s = document.querySelector('#doc .s > .sr-only:not(.srh)'), seg = document.getElementById('lgSeg');
            return [vis(s), getComputedStyle(seg).display !== 'none' ? vis(seg) : '-', document.querySelector('.legend').innerText]; }""")
        check("highlights: sr label and legend in ZH", re.search(r"[一-鿿]", zl[0] or "") and "AI-like" not in zl[0] and (zl[1] == "-" or "实线下划线" in zl[1]) and "强烈的 AI 式信号" in zl[2], str(zl)[:120])
    except Exception as e: check("highlights: sr label and legend in ZH", False, str(e)[:120])
    pg.click("#langBtn"); pg.wait_for_timeout(300)
    try:
        with pg.expect_download(timeout=120000) as d:
            pg.click("#mkPdf"); pg.wait_for_timeout(3000); pg.click("#pdfSave")
        pdfp = os.path.join(A.out, "report.pdf"); d.value.save_as(pdfp)
        from pypdf import PdfReader
        txt = " ".join((x.extract_text() or "") for x in PdfReader(pdfp).pages)
        check("detector PDF", "undefined" not in txt and "NaN" not in txt and (A.expect_version is None or A.expect_version in txt), f"{len(txt)} chars")
    except Exception as e: check("detector PDF", False, str(e)[:120])
    try:
        r = print_low(pg); th = pg.evaluate("document.documentElement.dataset.theme")
        check("detector result print view readable (dark theme on screen)", th == "dark" and r["n"] > 30 and not r["bad"], f"theme={th}, {r['n']} text elements, low contrast={r['bad'][:3]}")
    except Exception as e: check("detector result print view readable (dark theme on screen)", False, str(e)[:160])

    # 2. similarity mode (mocked), EN and ZH
    for lang in ["en", "zh"]:
        pg = page(lang); pg.goto(B + "index.html#detect"); pg.wait_for_timeout(1000)
        pg.fill("#input", SIMDOC); pg.click('.modes [data-mode="similarity"]'); pg.wait_for_timeout(300)
        pg.click("#go"); pg.wait_for_selector("#simPanel .simbig", timeout=120000); pg.wait_for_timeout(500)
        big = pg.text_content("#simPanel .simbig"); srcs = pg.text_content("#simPanel .srcs") or ""
        check(f"similarity {lang} score", big and big.strip() not in ("0%", ""), big)
        check(f"similarity {lang} sources", "Markov" in srcs, srcs[:80].replace("\n", " "))
        # 2026-12-07: the list of phrases searched online (transparency); EN and ZH
        try:
            ph = pg.evaluate("""() => { const d = document.querySelector('#simPanel #simPhrases'); if (!d) return null; d.open = true;
                const li = [...d.querySelectorAll('.phr li')]; return { sum: d.querySelector('summary').innerText, n: li.length, txt: d.innerText,
                  counted: li.filter(x => x.querySelector('.snum')).length, quotes: li.map(x => x.querySelector('q').textContent) }; }""")
            okp = ph and ph["n"] >= 2 and ph["counted"] >= 1 and str(ph["n"]) in ph["sum"] and all(re.sub(r"\s+", " ", q) in re.sub(r"\s+", " ", SIMDOC) for q in ph["quotes"])
            if lang == "en": okp = okp and "Phrases searched online" in ph["sum"] and "Wikipedia" in ph["txt"] and "OpenAlex" in ph["txt"] and "Web" in ph["txt"] and "Counted in" in ph["txt"]
            else: okp = okp and "在线搜索的短语" in ph["sum"] and "计入来源" in ph["txt"] and "网络搜索" in ph["txt"] and "Searched on" not in ph["txt"]
            check(f"similarity {lang} phrases searched list", bool(okp), f"{ph and ph['n']} phrases, {ph and ph['counted']} counted, {ph and ph['sum'][:40]!r}")
            if lang == "en":
                pg.uncheck("#sfQuote") if pg.is_checked("#sfQuote") else pg.check("#sfQuote"); pg.wait_for_timeout(300)
                st = pg.evaluate("() => { const d = document.querySelector('#simPanel #simPhrases'); return !!(d && d.open); }")
                pg.click("#sfQuote"); pg.wait_for_timeout(300)
                check("phrases list stays open after a filter change", st)
            pg.set_viewport_size({"width": 390, "height": 900}); pg.wait_for_timeout(300)
            ov = pg.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
            pg.locator("#simPhrases").screenshot(path=os.path.join(A.out, f"sim_phrases_{lang}_390.png"))
            check(f"similarity {lang} phrases list fits 390 px", ov <= 0, f"overflow {ov}px"); pg.set_viewport_size({"width": 1360, "height": 900}); pg.wait_for_timeout(200)
        except Exception as e: check(f"similarity {lang} phrases searched list", False, str(e)[:160])
        sr = pg.inner_text("#srStatus"); check(f"similarity {lang} result announced", ("Similarity check finished" if lang == "en" else "相似度检查完成") in sr, sr[:40])
        if lang == "en":
            check("similarity web source (mock relay)", "Music maths" in srcs, srcs[:120].replace("\n", " "))
            # exclude one source: recalculated without a new search, listed as excluded, then included again
            try:
                reqs = []; pg.on("request", lambda r: reqs.append(r.url) if "workers.dev" in r.url or "wikipedia.org" in r.url else None)
                pg.click('#simPanel .srcs li:has-text("Music maths") .sx'); pg.wait_for_timeout(300)
                big2 = pg.text_content("#simPanel .simbig").strip(); srcs2 = pg.text_content("#simPanel .srcs") or ""; ex = pg.text_content("#simPanel .srcx") or ""
                check("exclude source recalculates", "Music maths" not in srcs2 and "Music maths" in ex and big2 != big.strip() and not reqs, f"{big.strip()} -> {big2}, {len(reqs)} new requests")
                pg.click("#simPanel .srcx .si"); pg.wait_for_timeout(300)
                check("include source again restores", pg.text_content("#simPanel .simbig").strip() == big.strip() and pg.locator("#simPanel .srcx").count() == 0 and "Music maths" in (pg.text_content("#simPanel .srcs") or ""))
                pg.click('#simPanel .srcs li:has-text("Music maths") .sx'); pg.wait_for_timeout(300)
                with pg.expect_download(timeout=60000) as d: pg.click("#simPdf")
                sp = os.path.join(A.out, "similarity_excluded.pdf"); d.value.save_as(sp)
                from pypdf import PdfReader
                t = " ".join((x.extract_text() or "") for x in PdfReader(sp).pages)
                check("similarity PDF lists excluded source", "excluded by the reviewer" in t and "Music maths" in t and "NaN" not in t, f"{len(t)} chars")
                pg.click("#simPanel .srcx .si"); pg.wait_for_timeout(300)
            except Exception as e: check("exclude source", False, str(e)[:160])
            pg.uncheck("#sfBib"); pg.wait_for_timeout(300); check("filters recompute", pg.is_visible("#simPanel .simbig"))
            try:
                with pg.expect_download(timeout=60000) as d: pg.click("#simPdf")
                sp = os.path.join(A.out, "similarity.pdf"); d.value.save_as(sp)
                from pypdf import PdfReader
                t = " ".join((x.extract_text() or "") for x in PdfReader(sp).pages); check("similarity PDF", "undefined" not in t and "NaN" not in t and "Sources" in t, f"{len(t)} chars")
                check("similarity PDF lists phrases searched online", "PHRASES SEARCHED ONLINE" in t and "Searched on: Wikipedia" in t and "Counted in:" in t, f"{len(t)} chars")
            except Exception as e: check("similarity PDF", False, str(e)[:120])
            pg.click('.modes [data-mode="deep"]'); pg.wait_for_timeout(300); check("mode switch hides similarity panel", pg.is_hidden("#simPanel"))
        if lang == "zh":
            # 2026-12-04: a failed similarity PDF showed raw <span> markup (bilingual text set as plain text)
            try:
                pg.evaluate("() => { const S = window.AletheiaSim; S._pdf = S.pdf; S.pdf = () => { throw new Error('mock pdf failure'); }; }")
                pg.click("#simPdf"); pg.wait_for_function("() => /mock pdf failure/.test(document.getElementById('msg').textContent)", timeout=60000)
                mt = pg.inner_text("#msg"); pg.evaluate("() => { const S = window.AletheiaSim; S.pdf = S._pdf; }")
                check("similarity PDF error renders in ZH (no raw markup)", "无法生成 PDF" in mt and "<span" not in mt and "Could not build" not in mt, mt[:60])
            except Exception as e: check("similarity PDF error renders in ZH (no raw markup)", False, str(e)[:160])
            # 2026-12-04: the Deep Scan error used to stay half English in ZH
            pg.evaluate("() => { const m = document.getElementById('msg'); m.hidden = false; m.textContent = 'Deep Scan could not finish: unknown error. Please try again, or try a shorter extract.'; }"); pg.wait_for_timeout(200)
            mt = pg.inner_text("#msg"); check("Deep Scan error message fully in ZH", "深度扫描未能完成" in mt and "未知错误" in mt and not re.search(r"[A-Za-z]{3,}", mt), mt[:60])

    # 2026-12-28: failed searches are shown per phrase (OpenAlex and the relay fail, Wikipedia answers only phrases from the mock article)
    FAILJS = """(keep) => { const f = window.fetch; window.fetch = (u, o) => { const s = decodeURIComponent(String(u));
        if (s.includes('openalex.org')) return Promise.resolve(new Response('{}', { status: 400 }));
        if (s.includes('workers.dev') || s.includes('localhost:8787')) return Promise.resolve(new Response('{}', { status: 503 }));
        if (s.includes('wikipedia.org') && s.includes('list=search')) { const m = s.match(/srsearch="([^"]*)"/); if (!m || !keep.includes(m[1])) return Promise.resolve(new Response('{}', { status: 400 })); }
        return f(u, o); }; }"""
    for lang in ["en", "zh"]:
        try:
            pg = page(lang); pg.goto(B + "index.html#detect"); pg.wait_for_timeout(1000)
            pg.evaluate(FAILJS, norm(WIKI))
            pg.fill("#input", SIMDOC); pg.click('.modes [data-mode="similarity"]'); pg.wait_for_timeout(300)
            pg.click("#go"); pg.wait_for_selector("#simPanel .simbig", timeout=120000); pg.wait_for_timeout(500)
            ph = pg.evaluate("""() => { const d = document.querySelector('#simPanel #simPhrases'); if (!d) return null; d.open = true;
                const li = [...d.querySelectorAll('.phr li')]; return { sum: d.querySelector('summary').innerText, n: li.length, txt: d.innerText,
                  counted: li.filter(x => x.querySelector('.snum')).length, unchecked: li.filter(x => /Not checked|未能检查/.test(x.innerText)).length,
                  marks: d.querySelectorAll('.phr .phfail').length }; }""")
            okf = ph and ph["n"] >= 3 and ph["counted"] >= 1 and ph["unchecked"] >= 1 and ph["counted"] + ph["unchecked"] <= ph["n"] and ph["marks"] > ph["n"]
            if lang == "en": okf = okf and "with a failed search" in ph["sum"] and "OpenAlex (failed)" in ph["txt"] and "Web (failed)" in ph["txt"] and "Not checked: every search for this phrase failed" in ph["txt"] and "got no answer" in ph["txt"]
            else: okf = okf and "个有搜索失败" in ph["sum"] and "OpenAlex（失败）" in ph["txt"] and "网络搜索（失败）" in ph["txt"] and "未能检查" in ph["txt"] and "没有得到回应" in ph["txt"] and "(failed)" not in ph["txt"] and "Not checked" not in ph["txt"]
            check(f"similarity {lang} phrases list shows failed searches", bool(okf), f"{ph and ph['n']} phrases, {ph and ph['counted']} counted, {ph and ph['unchecked']} not checked, {ph and ph['marks']} marks, {ph and ph['sum'][:60]!r}")
            if lang == "en":
                pg.locator("#simPhrases").screenshot(path=os.path.join(A.out, "sim_phrases_failed_en.png"))
                with pg.expect_download(timeout=60000) as d: pg.click("#simPdf")
                sp = os.path.join(A.out, "similarity_failed.pdf"); d.value.save_as(sp)
                from pypdf import PdfReader
                t = re.sub(r"\s+", " ", " ".join((x.extract_text() or "") for x in PdfReader(sp).pages))
                check("similarity PDF marks failed searches per phrase", "OpenAlex (failed)" in t and "every search for this phrase failed" in t and "have at least one failed search" in t and "NaN" not in t and "undefined" not in t, f"{len(t)} chars")
            pg.close()
        except Exception as e: check(f"similarity {lang} phrases list shows failed searches", False, str(e)[:160])

    # 3. writing process page with fixtures
    os.makedirs(os.path.join(HERE, "fx"), exist_ok=True)
    if not os.path.exists(os.path.join(HERE, "fx", "rich.docx")): subprocess.run([sys.executable, os.path.join(HERE, "make_fixture.py"), os.path.join(HERE, "fx", "rich.docx")], check=False)
    multi = [f for f in sorted(glob.glob(os.path.join(HERE, "fx", "draft*.docx"))) + glob.glob(os.path.join(HERE, "fx", "pasted.docx")) if os.path.exists(f)]
    cases = [("en", [os.path.join(HERE, "fx", "rich.docx")]), ("zh", [os.path.join(HERE, "fx", "rich.docx")])] + ([("en", multi)] if len(multi) > 1 else [])
    for lang, files in cases:
        pg = page(lang); pg.goto(B + "process.html"); pg.wait_for_timeout(500)
        pg.set_input_files("#file-input", files); pg.wait_for_selector("#main-results:not(.hidden)", timeout=60000); pg.wait_for_timeout(600)
        t = pg.inner_text("#main-results"); check(f"writing process {lang} x{len(files)}", len(t) > 400 and "undefined" not in t and "NaN" not in t, f"{len(t)} chars")
        # PDF report (English in both UIs): sections present, no paragraph text, no file names while hidden, no new requests
        try:
            reqs = []; pg.on("request", lambda r: reqs.append(r.url) if not r.url.startswith(B) else None)
            lbl = pg.text_content("#btn-dl-pdf").strip()
            with pg.expect_download(timeout=60000) as d: pg.click("#btn-dl-pdf")
            pp = os.path.join(A.out, f"process_{lang}_x{len(files)}.pdf"); d.value.save_as(pp)
            from pypdf import PdfReader
            pt = " ".join((x.extract_text() or "") for x in PdfReader(pp).pages); ptn = re.sub(r"\s+", " ", pt)
            need = ["WRITING PROCESS REPORT", "What the file shows", "Editing sessions", "Not a verdict", "Page 1 of"] + (["Between drafts"] if len(files) > 1 else ["Revisions and comments"])
            leak = [x for x in ["one chord follows another", "secret white words", "Added after feedback", "Teacher"] if x in ptn] + [os.path.basename(f) for f in files if os.path.basename(f) in ptn]
            okl = ("PDF" in lbl) and (("英文" in lbl) if lang == "zh" else True)
            check(f"writing process PDF {lang} x{len(files)}", all(x in ptn for x in need) and not leak and not reqs and okl and "undefined" not in pt and "NaN" not in pt and "PDF" in pg.text_content("#status-msg"),
                  f"{len(pt)} chars, missing={[x for x in need if x not in ptn]}, leak={leak}, ext={len(reqs)}, label={lbl}")
        except Exception as e: check(f"writing process PDF {lang} x{len(files)}", False, str(e)[:160])

    # 3a. writing process wording (added 2026-12-12): session order is approximate (IJDC 2023), empty sessions explained,
    # and a Word template given as a full path (may contain a user name) is hidden while file names are hidden (page + PDF)
    import zipfile
    def with_template(src, dst, tmpl):
        with zipfile.ZipFile(src) as zi, zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zo:
            for it in zi.infolist():
                data = zi.read(it.filename)
                if it.filename == "docProps/app.xml": data = data.replace(b"</Properties>", f"<Template>{tmpl}</Template></Properties>".encode())
                zo.writestr(it, data)
        return dst
    want = {"en": ["in the order Word lists them", "approximate", "First session (approx.)", "saved as RTF or sent by email"],
            "zh": ["按 Word 列出的顺序", "只是大致的", "第一次（大致）", "另存为 RTF"]}
    for lang in ["en", "zh"]:
        try:
            pg = page(lang); pg.goto(B + "process.html"); pg.wait_for_timeout(300)
            pg.set_input_files("#file-input", os.path.join(HERE, "fx", "rich.docx")); pg.wait_for_selector("#main-results:not(.hidden)", timeout=60000); pg.wait_for_timeout(300)
            tl = pg.inner_text("#p-timeline"); miss = [x for x in want[lang] if x not in tl]
            check(f"writing process {lang} session order approximate + empty sessions explained", not miss, f"missing={miss}")
        except Exception as e: check(f"writing process {lang} session wording", False, str(e)[:160])
    try:
        PATH_T = "C:\\Users\\Synthetic Tester\\AppData\\Roaming\\Microsoft\\Templates\\Normal.dotm"
        fpath = with_template(os.path.join(HERE, "fx", "rich.docx"), os.path.join(A.out, "template_path.docx"), PATH_T)
        fplain = with_template(os.path.join(HERE, "fx", "rich.docx"), os.path.join(A.out, "template_plain.docx"), "Normal.dotm")
        pg = page(); pg.goto(B + "process.html"); pg.wait_for_timeout(300)
        pg.set_input_files("#file-input", fpath); pg.wait_for_selector("#main-results:not(.hidden)", timeout=60000); pg.wait_for_timeout(300)
        kv_hidden = pg.text_content("#kv") or ""
        with pg.expect_download(timeout=60000) as d: pg.click("#btn-dl-pdf")
        pp = os.path.join(A.out, "process_template_hidden.pdf"); d.value.save_as(pp)
        from pypdf import PdfReader
        pt = re.sub(r"\s+", " ", " ".join((x.extract_text() or "") for x in PdfReader(pp).pages))
        pg.click("#btn-reveal"); pg.wait_for_timeout(300); kv_shown = pg.text_content("#kv") or ""
        pg2 = page(); pg2.goto(B + "process.html"); pg2.wait_for_timeout(300)
        pg2.set_input_files("#file-input", fplain); pg2.wait_for_selector("#main-results:not(.hidden)", timeout=60000); pg2.wait_for_timeout(300)
        kv_plain = pg2.text_content("#kv") or ""
        ok = "Synthetic Tester" not in kv_hidden and "Template[hidden" in kv_hidden and "Synthetic Tester" not in pt and "Template [hidden" in pt and "Synthetic Tester" in kv_shown and "Normal.dotm" in kv_plain
        check("writing process template path hidden with names (page + PDF)", ok, f"hidden={'Synthetic Tester' not in kv_hidden}, pdf={'Synthetic Tester' not in pt}, shown={'Synthetic Tester' in kv_shown}, plain={'Normal.dotm' in kv_plain}")
    except Exception as e: check("writing process template path hidden with names (page + PDF)", False, str(e)[:160])
    # 2026-12-25: Math.max(...list) over sessions / paragraphs threw "Maximum call stack size exceeded" for a file with
    # very many Word session ids or paragraphs (the timeline caption and the paragraph map were then missing). Synthetic
    # file built at QA time: rich.docx + 200 000 extra session ids + 150 000 one-word paragraphs. Page and PDF must work.
    try:
        many = os.path.join(A.out, "many_sessions.docx")
        with zipfile.ZipFile(os.path.join(HERE, "fx", "rich.docx")) as zi, zipfile.ZipFile(many, "w", zipfile.ZIP_DEFLATED) as zo:
            for it in zi.infolist():
                data = zi.read(it.filename)
                if it.filename == "word/settings.xml": data = data.replace(b"</w:rsids>", "".join(f'<w:rsid w:val="{i + 0x100000:08X}"/>' for i in range(200000)).encode() + b"</w:rsids>")
                if it.filename == "word/document.xml": data = data.replace(b"<w:sectPr/>", b'<w:p w:rsidR="00A1"><w:r w:rsidR="00A1"><w:t>x</w:t></w:r></w:p>' * 150000 + b"<w:sectPr/>")
                zo.writestr(it, data)
        pg = page(); perr = []; pg.on("pageerror", lambda e: perr.append(str(e)[:120])); pg.goto(B + "process.html"); pg.wait_for_timeout(300)
        pg.set_input_files("#file-input", many); pg.wait_for_selector("#main-results:not(.hidden)", timeout=90000); pg.wait_for_timeout(500)
        cap, nmap, nrows = pg.text_content("#tl-cap") or "", pg.locator("#pmap button").count(), pg.locator("#sess-tbody tr").count()
        with pg.expect_download(timeout=90000) as d: pg.click("#btn-dl-pdf")
        pp = os.path.join(A.out, "process_many_sessions.pdf"); d.value.save_as(pp)
        from pypdf import PdfReader
        pt = " ".join((x.extract_text() or "") for x in PdfReader(pp).pages)
        ok = not perr and "200,005 sessions" in cap and nmap >= 150000 and nrows == 4 and "200,005" in pt
        check("writing process: 200 000 session ids + 150 000 paragraphs (no stack overflow; page + PDF)", ok, f"errors={perr[:2]}, cap={cap[:50]!r}, map={nmap}, rows={nrows}, pdf={'200,005' in pt}")
    except Exception as e: check("writing process: 200 000 session ids + 150 000 paragraphs (no stack overflow; page + PDF)", False, str(e)[:160])

    # 3b. reference check: retraction / concern notices from already-fetched records (mocked Crossref + OpenAlex), EN and ZH
    for lang in ["en", "zh"]:
        try:
            pg = page(lang); pg.goto(B + "references.html"); pg.wait_for_timeout(500)
            pg.fill("#entries-box", REFS); pg.click("#btn-check")
            pg.wait_for_selector("#results-panel:not(.hidden) .entry-card", timeout=60000); pg.wait_for_timeout(300)
            cards = pg.locator("#entry-list .entry-card"); txt = [cards.nth(i).inner_text() for i in range(cards.count())]
            nb = [cards.nth(i).locator(".rn-badge").count() for i in range(cards.count())]
            summ = pg.text_content("#rn-summary") or ""; stats = pg.text_content("#stats-row") or ""
            if lang == "en":
                ok = (len(txt) == 4 and nb == [1, 0, 1, 1] and "Retraction notice listed" in txt[0] and "10.5555/rn.notice" in txt[0] and "Retraction Watch data" in txt[0]
                      and "Expression of concern listed" in txt[2] and "Only OpenAlex flags" in txt[3] and "Retraction / concern notices" in stats and "3 matched record" in summ and "Record found" in txt[0])
                with pg.expect_download(timeout=30000) as d: pg.click("#btn-dl-csv")
                cp = os.path.join(A.out, "references.csv"); d.value.save_as(cp); csv = open(cp, encoding="utf-8").read()
                ok_csv = '"notices"' in csv.splitlines()[0] and "retraction 10.5555/rn.notice [retraction-watch]" in csv and "expression_of_concern" in csv and csv.count("[openalex]") == 1
                check("reference check CSV lists notices", ok_csv, csv.splitlines()[0][-40:])
            else:
                ok = len(txt) == 4 and nb == [1, 0, 1, 1] and "列有撤稿声明" in txt[0] and "列有关注声明" in txt[2] and "撤稿或关注声明" in stats and "OpenAlex" in txt[3] and "有 3 条" in summ
            check(f"reference check {lang} retraction notices", ok, f"badges={nb}, cards={len(txt)}")
        except Exception as e: check(f"reference check {lang} retraction notices", False, str(e)[:160])
    # 3b2. reference check: DOI resolves to a record with a different title (added 2026-12-09) -> DOI badge + softer notice box, EN and ZH
    for lang in ["en", "zh"]:
        try:
            pg = page(lang); pg.goto(B + "references.html"); pg.wait_for_timeout(500)
            pg.fill("#entries-box", REFS_DOI); pg.click("#btn-check")
            pg.wait_for_selector("#results-panel:not(.hidden) .entry-card", timeout=60000); pg.wait_for_timeout(300)
            cards = pg.locator("#entry-list .entry-card"); n = cards.count(); txt = [cards.nth(i).inner_text() for i in range(n)]
            cnt = lambda sel: [cards.nth(i).locator(sel).count() for i in range(n)]
            db, sb, rb, soft = cnt(".doi-badge"), cnt(".rn-doi-badge"), cnt(".rn-badge"), cnt(".rn-box.soft")
            summ = pg.text_content("#rn-summary") or ""; stats = pg.text_content("#stats-row") or ""
            base = n == 2 and db == [1, 1] and sb == [1, 0] and rb == [0, 0] and soft == [1, 0] and "10.5555/rn.othernotice" in txt[0]
            if lang == "en":
                ok = (base and "DOI points to a different title" in txt[1] and "Notice on the DOI's record" in txt[0] and "may not be about the work" in txt[0]
                      and "the DOI belongs to a record with a different title" in txt[1] and "DOI → different title2" in stats
                      and "Retraction / concern notices" not in stats and "1 reference(s) have a DOI" in summ and "matched record" not in summ)
                with pg.expect_download(timeout=30000) as d: pg.click("#btn-dl-csv")
                cp = os.path.join(A.out, "references_doi.csv"); d.value.save_as(cp); csv = open(cp, encoding="utf-8").read()
                ok_csv = csv.splitlines()[0].endswith('"doi_title_mismatch","differences"') and "[record of the cited DOI; title differs] retraction 10.5555/rn.othernotice [retraction-watch]" in csv and csv.count('"yes"') == 2
                check("reference check CSV marks DOI title mismatch", ok_csv, csv.splitlines()[0][-60:])
                with pg.expect_download(timeout=30000) as d: pg.click("#btn-dl-html")
                hp = os.path.join(A.out, "references_doi.html"); d.value.save_as(hp); html = open(hp, encoding="utf-8").read()
                check("reference check HTML report explains DOI mismatch", html.count('class="dm"') == 3 and "1 reference(s) have a DOI" in html, str(html.count('class="dm"')))
            else:
                eng = [w for w in ["different title", "Notice on", "belongs to", "Differs", "title similarity"] if any(w in x for x in txt)]
                ok = (base and "DOI 指向其他标题" in txt[1] and "DOI 对应记录列有声明" in txt[0] and "这个 DOI 对应的记录标题不同" in txt[1]
                      and "DOI 指向其他标题" in stats and "撤稿或关注声明" not in stats and "有 1 条参考文献" in summ and not eng)
            check(f"reference check {lang} DOI points to a different title", ok, f"doi={db}, soft={sb}, rn={rb}, box={soft}, stats={stats[-60:]!r}")
        except Exception as e: check(f"reference check {lang} DOI points to a different title", False, str(e)[:160])
    # 3b3. (added 2026-12-16) DOI-mismatch records also list year / author differences (display only, status unchanged);
    # a link inside "(available at …)" no longer stays in the parsed title, so the entry is a full match; the HTML report repeats "Differs:"
    for lang in ["en", "zh"]:
        try:
            pg = page(lang); pg.goto(B + "references.html"); pg.wait_for_timeout(500)
            pg.fill("#entries-box", REFS_DIFF); pg.click("#btn-check")
            pg.wait_for_selector("#results-panel:not(.hidden) .entry-card", timeout=60000); pg.wait_for_timeout(300)
            cards = pg.locator("#entry-list .entry-card"); n = cards.count(); txt = [cards.nth(i).inner_text() for i in range(n)]
            db = [cards.nth(i).locator(".doi-badge").count() for i in range(n)]
            if lang == "en":
                ok = (n == 2 and db == [1, 0] and "the DOI belongs to a record with a different title" in txt[0] and "year (2011 vs 2018)" in txt[0]
                      and "author (garcia)" in txt[0] and "Record found" in txt[1] and "Differs" not in txt[1])
                with pg.expect_download(timeout=30000) as d: pg.click("#btn-dl-html")
                hp = os.path.join(A.out, "references_diff.html"); d.value.save_as(hp); html = open(hp, encoding="utf-8").read()
                check("reference check HTML report lists differences", html.count('class="df"') == 1 and "year (2011 vs 2018)" in html and "author (garcia)" in html, str(html.count('class="df"')))
            else:
                ok = (n == 2 and db == [1, 0] and "年份（2011 与 2018）" in txt[0] and "作者（garcia）" in txt[0] and "差异项" not in txt[1]
                      and not any(w in txt[0] for w in ["Differs", "year (", "author ("]))
            # added 2026-12-23: the CSV has a "differences" column, in English in both page languages (like its header and notices)
            with pg.expect_download(timeout=30000) as d: pg.click("#btn-dl-csv")
            cp = os.path.join(A.out, f"references_diff_{lang}.csv"); d.value.save_as(cp)
            import csv as _csv
            rows = list(_csv.reader(open(cp, encoding="utf-8", newline="")))
            hd = rows[0]; di = hd.index("differences") if "differences" in hd else -1
            ok_c = (di == len(hd) - 1 and len(rows) == 3 and all(len(r) == len(hd) for r in rows)
                    and rows[1][di] == "the DOI belongs to a record with a different title; year (2011 vs 2018); author (garcia)" and rows[2][di] == "")
            check(f"reference check {lang} CSV differences column (English)", ok_c, repr([r[di] for r in rows[1:]] if di >= 0 else hd[-3:])[:200])
            check(f"reference check {lang} DOI mismatch lists year/author differences; link in brackets parsed", ok, " | ".join(x[-120:].replace("\n", " ") for x in txt)[:240])
        except Exception as e: check(f"reference check {lang} DOI mismatch lists year/author differences; link in brackets parsed", False, str(e)[:160])
    # 3b4. (added 2026-12-30) a real bracketed title part is kept and an MLA "Accessed …" date is not the year: both entries are full
    # matches with no "Differs:" line, in EN and ZH, and the CSV parsed_year is empty for the MLA entry
    for lang in ["en", "zh"]:
        try:
            pg = page(lang); pg.goto(B + "references.html"); pg.wait_for_timeout(500)
            pg.fill("#entries-box", REFS_BRACKET); pg.click("#btn-check")
            pg.wait_for_selector("#results-panel:not(.hidden) .entry-card", timeout=60000); pg.wait_for_timeout(300)
            cards = pg.locator("#entry-list .entry-card"); n = cards.count(); txt = [cards.nth(i).inner_text() for i in range(n)]
            found, differs = ("Record found", "Differs") if lang == "en" else ("找到匹配记录", "差异项")
            ok = n == 2 and all(found in x and differs not in x for x in txt)
            with pg.expect_download(timeout=30000) as d: pg.click("#btn-dl-csv")
            cp = os.path.join(A.out, f"references_bracket_{lang}.csv"); d.value.save_as(cp)
            import csv as _csv
            rows = list(_csv.reader(open(cp, encoding="utf-8", newline=""))); hd = rows[0]
            yi, si = hd.index("parsed_year"), hd.index("status")
            ok_c = len(rows) == 3 and rows[1][yi] == "2021" and rows[2][yi] == "" and rows[1][si] == rows[2][si] == "verified"
            check(f"reference check {lang} bracketed title part kept, MLA access date not the year", ok and ok_c,
                  " | ".join(x[-100:].replace("\n", " ") for x in txt)[:220] + f" csv={[(r[si], r[yi]) for r in rows[1:]]}")
        except Exception as e: check(f"reference check {lang} bracketed title part kept, MLA access date not the year", False, str(e)[:160])
    m = page(w=390); m.goto(B + "references.html"); m.wait_for_timeout(400); m.fill("#entries-box", REFS + "\n\n" + REFS_DOI); m.click("#btn-check")
    m.wait_for_selector("#results-panel:not(.hidden) .entry-card", timeout=60000); m.wait_for_timeout(300); m.screenshot(path=os.path.join(A.out, "references_mobile.png"), full_page=True)
    check("references mobile no overflow with results", m.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2"))

    # 3c. readability profile (added 2026-12-05): EN essay, ZH synthetic text, .docx upload, 390 px, no network at all
    ZHTEXT = "今天的作业是写一篇关于城市交通的短文。很多城市在早上和傍晚都会出现严重的交通拥堵，这不仅浪费了大家的时间，也让空气变得更差，所以越来越多的人开始讨论应该怎样改善公共交通、鼓励骑自行车和步行，以及如何更合理地规划道路和住宅区。公交车更准时以后，坐车的人就多了。"
    for lang in ["en", "zh"]:
        try:
            pg = page(lang); pg.goto(B + "readability.html"); pg.wait_for_timeout(400); n0 = len(ext)
            pg.fill("#rd-text", ESSAY); pg.click("#btn-run"); pg.wait_for_selector("#results-panel:not(.hidden)", timeout=10000); pg.wait_for_timeout(200)
            stats = (pg.text_content("#rd-stats") or ""); marks = pg.locator("#rd-doc .rl-long, #rd-doc .rl-vlong").count(); bars = pg.locator("#rd-hist svg rect.bar").count()
            sr = (pg.locator("#rd-doc .sr-only").first.text_content() or "") if marks else ""; foc = pg.evaluate("document.activeElement.id"); st = pg.inner_text("#rd-status")
            if lang == "en": ok = "Flesch Reading Ease" in stats and "Flesch-Kincaid" in stats and "long sentence" in sr and "Profile ready" in st
            else: ok = "Flesch 易读度" in stats and "长句" in sr and "概况已生成" in st and "按英文计数" in pg.inner_text("#rd-detected")
            ok = ok and marks >= 1 and bars == 7 and foc == "res-title" and "NaN" not in stats and "undefined" not in stats and len(ext) == n0
            check(f"readability {lang} essay profile", ok, f"marks={marks}, bars={bars}, focus={foc}")
            if lang == "zh":
                pg.fill("#rd-text", ZHTEXT); pg.click("#btn-run"); pg.wait_for_timeout(300)
                stats = (pg.text_content("#rd-stats") or ""); det = pg.inner_text("#rd-detected"); notes = pg.inner_text("#rd-notes")
                ok = "按中文计数" in det and "Flesch" not in stats and "没有公认" in notes and pg.locator("#rd-doc .rl-vlong").count() == 1 and "个字" in stats and not re.search(r"[A-Za-z]{3,}", stats)
                check("readability zh text in characters, no English formula", ok, f"{det[:20]} / {stats[:60]!r}")
                pg.click("#btn-lang"); pg.wait_for_timeout(200)
                check("readability language switch re-renders", "Counted as Chinese" in pg.inner_text("#rd-detected") and "Longest sentence" in (pg.text_content("#rd-stats") or ""))
            else:
                pg.fill("#rd-limit", "60"); pg.click("#btn-run"); pg.wait_for_timeout(200)
                n60 = pg.locator("#rd-doc .rl-long, #rd-doc .rl-vlong").count()
                pg.click("#btn-clear"); pg.wait_for_timeout(100)
                pg.set_input_files("#file-input", os.path.join(HERE, "fx", "rich.docx")); pg.wait_for_function("document.getElementById('rd-text').value.length > 50", timeout=15000)
                pg.click("#btn-run"); pg.wait_for_timeout(300)
                okd = pg.is_visible("#results-panel") and int(re.sub(r"\D", "", pg.locator("#rd-stats .stat-card .v").first.text_content()) or 0) >= 1
                pg.set_input_files("#file-input", {"name": "x.pdf", "mimeType": "application/pdf", "buffer": b"%PDF-1.4"}); pg.wait_for_timeout(200)
                check("readability limit, .docx upload, unsupported type", n60 == 0 and okd and "Only .txt and .docx" in pg.inner_text("#rd-status") and len(ext) == n0, f"marks@60={n60}, docx={okd}")
        except Exception as e: check(f"readability {lang}", False, str(e)[:160])
    m = page(w=390); m.goto(B + "readability.html"); m.wait_for_timeout(300); m.fill("#rd-text", ESSAY); m.click("#btn-run"); m.wait_for_timeout(500)
    m.screenshot(path=os.path.join(A.out, "readability_mobile.png"), full_page=True)
    check("readability mobile no overflow with results", m.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2"))
    # 2026-12-12: hatch set through a class (no inline fill), so forced-colors can restyle it; honest privacy chip wording
    try:
        HJS = """() => { const g = e => e ? getComputedStyle(e) : {}; const o = document.querySelector('#rd-hist rect.bar.over'), n = document.querySelector('#rd-hist rect.bar:not(.over)');
            return { inl: o ? o.getAttribute('style') : 'none', of: g(o).fill, os: g(o).stroke, nf: g(n).fill, hb: g(document.querySelector('#rdHatch .hb')).fill, hl: g(document.querySelector('#rdHatch .hl')).stroke,
                     chip: [...document.querySelectorAll('.hchip')].map(c => c.innerText).join(' | ') }; }"""
        res = {}
        for fc, lang in [("none", "en"), ("active", "zh")]:
            h = page(lang); h.emulate_media(forced_colors=fc); h.goto(B + "readability.html"); h.wait_for_timeout(300)
            h.fill("#rd-text", ESSAY); h.click("#btn-run"); h.wait_for_timeout(400); res[fc] = h.evaluate(HJS)
        a, f = res["none"], res["active"]
        ok = (a["inl"] is None and "rdHatch" in a["of"] and a["nf"] != a["hb"] and "Your text is not sent anywhere" in a["chip"] and "network" not in a["chip"]
              and "rdHatch" in f["of"] and f["hb"] != f["hl"] and f["nf"] == f["hl"] and "不会被发送到任何地方" in f["chip"] and "网络请求" not in f["chip"])
        check("readability hatch by class survives forced colours; privacy chip EN/ZH", ok, f"normal={a}, forced={f}")
    except Exception as e: check("readability hatch by class survives forced colours; privacy chip EN/ZH", False, str(e)[:160])
    # 2026-12-18: very many short sentences used to throw "Maximum call stack size exceeded" (Math.min spread) and a long
    # run of initials or dots took seconds (found by test_fuzz.js). Both must now give a profile quickly and without page errors.
    try:
        h = page("en"); herr = []; h.on("pageerror", lambda e: herr.append(str(e)[:120])); h.goto(B + "readability.html"); h.wait_for_timeout(300)
        h.evaluate("t => { document.getElementById('rd-text').value = t; }", "Go. " * 150000)
        t0 = time.time(); h.click("#btn-run"); h.wait_for_selector("#results-panel:not(.hidden)", timeout=30000); big = time.time() - t0
        st1 = h.inner_text("#rd-status")
        h.evaluate("t => { document.getElementById('rd-text').value = t; }", "A. " * 20000 + "\n\n" + "." * 60000)
        t0 = time.time(); h.click("#btn-run"); h.wait_for_function("s => document.getElementById('rd-status').innerText !== s", arg=st1, timeout=30000); odd = time.time() - t0
        ok = not herr and re.sub(r"\D", "", st1) == "150000" and odd < 5
        check("readability 150 000 sentences and long runs of initials/dots (no stack overflow, fast)", ok, f"status={st1[:40]!r}, big={big:.1f}s, odd={odd:.1f}s, errors={herr[:2]}")
    except Exception as e: check("readability 150 000 sentences and long runs of initials/dots (no stack overflow, fast)", False, str(e)[:160])
    # 2027-01-02: per-paragraph strip (average sentence length per paragraph, display only). Synthetic texts: paragraph 3 (EN) /
    # paragraph 2 (ZH) is the dense one. One bar per paragraph, only that bar hatched, list names it first, its button moves focus
    # to that paragraph of the marked text; one-paragraph text hides the strip; 20 000 paragraphs draw as paths, fast, no errors.
    try:
        lw = lambda k, m: " ".join(f"{m}{i}" for i in range(k))
        PTEXT_EN = ("We met at nine. The room was cold.\n\nEveryone had a notebook. Nobody spoke much.\n\n"
                    f"Long one {lw(30, 'a')}. Another long one {lw(28, 'b')}.\n\nThen we left. It rained.")
        PTEXT_ZH = "我们九点见面。教室很冷。\n\n" + "这一段" + "很长很长的句子" * 9 + "。" + "第二句" + "也写得非常非常长" * 8 + "。\n\n最后大家回家了。外面在下雨。"
        PJS = """() => { const s = document.querySelector('#rd-pstrip svg'); const lis = [...document.querySelectorAll('#rd-pdense li')];
            return { vis: !document.getElementById('rd-para').classList.contains('hidden'), bars: s ? s.querySelectorAll('rect.bar').length : 0,
                     over: s ? [...s.querySelectorAll('rect.bar.over')].map(r => r.dataset.p) : [], lim: s ? s.querySelectorAll('line.lim').length : 0,
                     aria: s ? s.getAttribute('aria-label') : '', first: lis.length ? lis[0].innerText : '', n: lis.length,
                     btn: lis.length ? lis[0].querySelector('button.plink').getAttribute('aria-label') : '',
                     paras: document.querySelectorAll('#rd-doc p').length, title: document.querySelector('#rd-para h2').innerText }; }"""
        res = {}
        for lang, txt, dense in [("en", PTEXT_EN, 3), ("zh", PTEXT_ZH, 2)]:
            h = page(lang); herr = []; h.on("pageerror", lambda e: herr.append(str(e)[:120])); h.goto(B + "readability.html"); h.wait_for_timeout(300)
            h.fill("#rd-text", txt); h.click("#btn-run"); h.wait_for_selector("#results-panel:not(.hidden)"); h.wait_for_timeout(200)
            r = h.evaluate(PJS); h.click("#rd-pdense li button.plink"); h.wait_for_timeout(500)
            r["focus"] = h.evaluate("() => { const a = document.activeElement, ps = [...document.querySelectorAll('#rd-doc p')]; return ps.indexOf(a) + 1; }")
            r["ring"] = h.evaluate("() => getComputedStyle(document.activeElement).outlineStyle")
            h.fill("#rd-text", "Only one paragraph here. It has two sentences."); h.click("#btn-run"); h.wait_for_timeout(200)
            r["hid1"] = h.evaluate("() => document.getElementById('rd-para').classList.contains('hidden')")
            r["err"] = herr; res[lang] = r
        e, z = res["en"], res["zh"]
        ok = (all(r["vis"] and r["bars"] == r["paras"] and r["over"] == [str(d)] and r["lim"] == 1 and r["focus"] == d and r["ring"] != "none" and r["hid1"] and not r["err"] and r["n"] >= 2
                  for r, d in [(e, 3), (z, 2)])
              and e["bars"] == 4 and z["bars"] == 3 and e["first"].startswith("Paragraph 3:") and "average" in e["first"] and "over the limit" in e["first"] and "Starts: “Long one a0" in e["first"]
              and "4 paragraphs" in e["aria"] and "Highest: paragraph 3" in e["aria"] and "go to it" in e["btn"] and e["title"] == "Average sentence length by paragraph"
              and z["first"].startswith("第 2 段：") and "平均每句" in z["first"] and "开头：“这一段" in z["first"] and "3 个段落" in z["aria"] and "最高的是第 2 段" in z["aria"]
              and "跳到" in z["btn"] and z["title"] == "各段平均句长" and not re.search(r"[A-Za-z]{3,}", z["first"].replace("P", "")))
        h = page("en"); herr = []; h.on("pageerror", lambda e: herr.append(str(e)[:120])); h.goto(B + "readability.html"); h.wait_for_timeout(300)
        h.evaluate("t => { document.getElementById('rd-text').value = t; }", "One two three. Four five.\n\n" * 20000)
        t0 = time.time(); h.click("#btn-run"); h.wait_for_selector("#results-panel:not(.hidden)", timeout=30000); h.wait_for_timeout(100); big = time.time() - t0
        mp = h.evaluate("() => ({ rects: document.querySelectorAll('#rd-pstrip rect.bar').length, paths: document.querySelectorAll('#rd-pstrip path.bar').length, aria: document.querySelector('#rd-pstrip svg').getAttribute('aria-label') })")
        ok = ok and not herr and mp["rects"] == 0 and mp["paths"] == 1 and "20,000 paragraphs" in mp["aria"] and big < 8
        check("readability per-paragraph strip: bars, dense paragraph, jump to it, EN/ZH, many paragraphs", ok,
              f"en={ {k: e[k] for k in ('bars', 'over', 'focus', 'n', 'hid1', 'err')} } {e['first'][:60]!r}, zh={ {k: z[k] for k in ('bars', 'over', 'focus', 'n', 'hid1', 'err')} } {z['first'][:40]!r}, many={mp['rects']}/{mp['paths']} {big:.1f}s {herr[:1]}")
    except Exception as ex: check("readability per-paragraph strip: bars, dense paragraph, jump to it, EN/ZH, many paragraphs", False, str(ex)[:160])
    pg = page(); pg.goto(B + "index.html#tools"); pg.wait_for_timeout(500)
    check("tools page lists the readability tool", pg.locator('#p-tools .en-v a.toolcard[href="readability.html"]').count() == 1 and pg.locator('#p-tools .zh-v a.toolcard[href="readability.html"]').count() == 1)

    # 3e. print view of the tool pages with results (added 2026-12-19): tools.css used to keep the dark palette in print
    # (light grey text on white, contrast down to 1.15:1). Also the Readability print layout: no input panel, header or
    # Print button; histogram hatch and underline styles kept; the printed PDF has the profile.
    try:
        bad = []
        for url, prep in [("readability.html", lambda q: (q.fill("#rd-text", ESSAY), q.click("#btn-run"), q.wait_for_selector("#results-panel:not(.hidden)"))),
                          ("references.html", lambda q: (q.fill("#entries-box", REFS), q.click("#btn-check"), q.wait_for_selector("#results-panel:not(.hidden) .entry-card", timeout=60000))),
                          ("process.html", lambda q: (q.set_input_files("#file-input", os.path.join(HERE, "fx", "rich.docx")), q.wait_for_selector("#main-results:not(.hidden)", timeout=60000))),
                          ("similarity.html", lambda q: None)]:
            for lang in ["en", "zh"]:
                q = page(lang); q.goto(B + url); q.wait_for_timeout(400); prep(q); q.wait_for_timeout(400)
                r = print_low(q)
                if r["n"] < 5 or r["bad"]: bad.append(f"{url} {lang}: n={r['n']} {r['bad'][:2]}")
                q.close()
        check("tool pages print readable in the dark theme (EN/ZH, with results)", not bad, "; ".join(bad)[:300] or "4 pages x 2 languages")
    except Exception as e: check("tool pages print readable in the dark theme (EN/ZH, with results)", False, str(e)[:160])
    try:
        out = {}
        for lang in ["en", "zh"]:
            q = page(lang); q.goto(B + "readability.html"); q.wait_for_timeout(300); q.fill("#rd-text", ESSAY); q.click("#btn-run"); q.wait_for_timeout(400)
            q.emulate_media(media="print"); q.wait_for_timeout(700)
            out[lang] = q.evaluate("""() => { const v = s => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0; };
                const o = document.querySelector('#rd-hist rect.bar.over'), l = document.querySelector('#rd-doc .rl-long, #rd-doc .rl-vlong');
                return { input: v('#input-panel'), header: v('header.top'), btn: [...document.querySelectorAll('.no-print')].some(e => e.getClientRects().length),
                         hatch: o ? getComputedStyle(o).fill : '', ul: l ? getComputedStyle(l).textDecorationStyle : '', pca: l ? getComputedStyle(l).printColorAdjust : '',
                         doc: getComputedStyle(document.getElementById('rd-doc')).maxHeight }; }""")
            pp = os.path.join(A.out, f"readability_print_{lang}.pdf"); q.pdf(path=pp)
            from pypdf import PdfReader
            out[lang]["pdf"] = re.sub(r"\s+", " ", " ".join((x.extract_text() or "") for x in PdfReader(pp).pages))
            q.close()
        e, z = out["en"], out["zh"]
        ok = all(not x["input"] and not x["header"] and not x["btn"] and "rdHatch" in x["hatch"] and x["ul"] in ("dotted", "double") and x["pca"] == "exact" and x["doc"] == "none" for x in (e, z))
        zp = re.sub(r"\s+", "", unicodedata.normalize("NFKC", z["pdf"]))   # Chrome's PDF text uses CJK radical code points; NFKC maps them back
        ok = ok and "Sentence lengths" in e["pdf"] and "Longest sentences" in e["pdf"] and "Analyse" not in e["pdf"] and "Print" not in e["pdf"] and "易读性概况" in zp and "带斜线的橙色柱子" in zp and "打印" not in zp
        check("readability print layout (no input/header/button, hatch + underline kept, PDF EN/ZH)", ok, f"en={ {k: v for k, v in e.items() if k != 'pdf'} }, zh={ {k: v for k, v in z.items() if k != 'pdf'} }, zh pdf={zp[:40]!r}")
    except Exception as e: check("readability print layout (no input/header/button, hatch + underline kept, PDF EN/ZH)", False, str(e)[:160])

    # 3f. screen contrast in both themes (added 2026-12-26): muted text (--fg-3) was 3.3–3.8:1 in the light theme and 4.0:1 on
    # dark cards; the evidence-tier colours were below 4.5:1 on light backgrounds. Every visible text element on the home page,
    # Tools, the detector result (demo sample, EN and ZH), the Similarity mode result and the four tool pages with results (EN
    # and ZH) must reach 4.5:1 (3:1 large) against the background it is actually drawn on, in the dark and the light theme.
    try:
        bad, tot, skp = [], 0, []
        def scr(q, tag):
            r = screen_low(q); seen = set()
            for x in r["bad"]:
                k = (x["t"], x["col"], x["bg"])
                if k not in seen: seen.add(k); bad.append(f"{tag}: {x['t']} {x['txt'][:18]!r} {x['ratio']} ({x['col']} on {x['bg']})")
            if r["skip"]: skp.append(f"{tag}: {r['skip']} {r['skipped'][:3]} {r['fmts'][:2]}")
            return r["n"]
        for th in ["dark", "light"]:
            q = page("en", theme=th); q.goto(B + "index.html"); q.wait_for_timeout(800); tot += scr(q, f"{th} home")
            q.goto(B + "index.html#tools"); q.wait_for_timeout(600); tot += scr(q, f"{th} tools")
            q.goto(B + "index.html#detect"); q.wait_for_timeout(1000); q.select_option("#sample", "ai"); q.wait_for_timeout(300); q.click("#go")
            q.wait_for_selector("#deepPanel .evbox, #deepPanel .covbox", timeout=180000); q.wait_for_timeout(400)
            tot += scr(q, f"{th} detector result en"); q.click("#langBtn"); tot += scr(q, f"{th} detector result zh"); q.close()
            q = page("en", theme=th); q.goto(B + "index.html#detect"); q.wait_for_timeout(1000)
            q.fill("#input", SIMDOC); q.click('.modes [data-mode="similarity"]'); q.wait_for_timeout(300)
            q.click("#go"); q.wait_for_selector("#simPanel .simbig", timeout=120000); q.wait_for_timeout(500)
            q.evaluate("() => { const d = document.querySelector('#simPanel #simPhrases'); if (d) d.open = true; }"); tot += scr(q, f"{th} similarity mode"); q.close()
            for url, prep in [("readability.html", lambda q: (q.fill("#rd-text", ESSAY), q.click("#btn-run"), q.wait_for_selector("#results-panel:not(.hidden)"))),
                              ("references.html", lambda q: (q.fill("#entries-box", REFS), q.click("#btn-check"), q.wait_for_selector("#results-panel:not(.hidden) .entry-card", timeout=60000))),
                              ("process.html", lambda q: (q.set_input_files("#file-input", os.path.join(HERE, "fx", "rich.docx")), q.wait_for_selector("#main-results:not(.hidden)", timeout=60000))),
                              ("similarity.html", lambda q: None)]:
                for lang in ["en", "zh"]:
                    q = page(lang, theme=th); q.goto(B + url); q.wait_for_timeout(400); prep(q); q.wait_for_timeout(600)
                    tot += scr(q, f"{th} {url} {lang}"); q.close()
        check("screen contrast: text readable in the dark and light themes (detector, similarity mode, tools; EN/ZH)", not bad and not skp and tot > 600,
              f"{tot} text elements" + ("; low: " + "; ".join(bad) if bad else "") + ("; skipped: " + "; ".join(skp) if skp else ""))
    except Exception as e: check("screen contrast: text readable in the dark and light themes (detector, similarity mode, tools; EN/ZH)", False, str(e)[:160])
    # 3d. upload fuzz (added 2026-12-11): malformed .docx files from make_fuzz.py must give a readable EN/ZH message,
    # never a page error, a hang, raw library text or (for a damaged body) a silent empty report; valid odd files still load.
    try:
        fzd = os.path.join(A.out, "fuzz"); r = subprocess.run([sys.executable, os.path.join(HERE, "make_fuzz.py"), fzd], capture_output=True, text=True, timeout=120)
        FZ = json.loads(r.stdout); RAW = re.compile(r"ZIP archive|Failed to fetch|Missing word|Unsupported ZIP|Corrupted|Bug :|jszip|xmldom|End of data|TypeError|undefined")
        CJK = re.compile(r"[一-鿿]")
        PART_LBL = {"en": {"core": "document properties", "app": "app statistics", "settings": "list of editing sessions", "comments": "comments", "styles": "styles and theme fonts"},
                    "zh": {"core": "文档属性", "app": "应用统计", "settings": "编辑会话列表", "comments": "批注", "styles": "样式和主题字体"}}
        PART_ST = {"en": "partly damaged", "zh": "部分损坏"}
        for lang in ["en", "zh"]:
            bad = []; e0 = len(errs)
            for c in FZ:
                pg = page(lang); pg.goto(B + "process.html"); pg.wait_for_timeout(200); t0 = time.time()
                pg.set_input_files("#file-input", os.path.join(fzd, c["file"]))
                pg.wait_for_function("document.getElementById('status-msg').textContent.trim() || !document.getElementById('main-results').classList.contains('hidden')", timeout=30000)
                pg.wait_for_timeout(150); st = pg.text_content("#status-msg").strip(); shown = pg.is_visible("#main-results"); dt = time.time() - t0
                pv = pg.is_visible("#v-partial"); pt_ = (pg.text_content("#v-partial") or "") if pv else ""
                if c["expect"] == "ok": ok = shown and not st and not pv
                elif c["expect"] == "partial":  # 2026-12-29: report loads, status + summary box name the missing details
                    lbl = PART_LBL[lang]; ok = (shown and pv and not RAW.search(st + pt_) and (PART_ST[lang] in st) and all(lbl[k] in pt_ for k in c["parts"])
                                                and not [k for k in lbl if k not in c["parts"] and lbl[k] in pt_] and dt < 10)
                else: ok = st and not shown and not RAW.search(st) and (lang == "en" or CJK.search(st)) and dt < 10
                if c["kind"] == "ole": ok = ok and ("password" in st if lang == "en" else "密码" in st)
                if c["kind"] == "toobig": ok = ok and "100 MB" in st
                if not ok: bad.append(f"{c['file']}: {st[:60]!r} shown={shown} {dt:.1f}s")
                pg.close()
            check(f"upload fuzz: Writing Process, {len(FZ)} malformed/odd .docx files ({lang})", not bad and len(errs) == e0, "; ".join(bad)[:300] or f"{len(FZ)} files")
        # 2026-12-29: partly damaged file -> PDF and JSON export say which details are missing; the text-based numbers match a clean read
        try:
            pg = page(); pg.goto(B + "process.html"); pg.wait_for_timeout(200)
            pg.set_input_files("#file-input", os.path.join(fzd, "core_corrupt.docx")); pg.wait_for_selector("#main-results:not(.hidden)", timeout=30000); pg.wait_for_timeout(300)
            facts_bad = pg.text_content("#facts") or ""
            with pg.expect_download(timeout=60000) as d: pg.click("#btn-dl-pdf")
            pp = os.path.join(A.out, "process_partial.pdf"); d.value.save_as(pp)
            from pypdf import PdfReader
            ptx = re.sub(r"\s+", " ", " ".join((x.extract_text() or "") for x in PdfReader(pp).pages))
            with pg.expect_download(timeout=30000) as d: pg.click("#btn-dl-json")
            jp = os.path.join(A.out, "process_partial.json"); d.value.save_as(jp); J = json.load(open(jp, encoding="utf-8"))
            jd = (J[0] if isinstance(J, list) else (J.get("files") or [J])[0]).get("damagedParts")
            pg.close(); pg = page(); pg.goto(B + "process.html"); pg.wait_for_timeout(200)
            pg.set_input_files("#file-input", os.path.join(HERE, "fx", "rich.docx")); pg.wait_for_selector("#main-results:not(.hidden)", timeout=30000); pg.wait_for_timeout(300)
            facts_ok = pg.text_content("#facts") or ""
            ok = "Some details could not be read" in ptx and "document properties" in ptx and jd == ["core"] and facts_bad == facts_ok
            check("upload fuzz: partly damaged file named in the PDF and JSON export; same summary facts as a clean read", ok,
                  f"pdf={'document properties' in ptx}, json={jd}, facts_same={facts_bad == facts_ok}")
            pg.close()
        except Exception as e: check("upload fuzz: partly damaged file named in the PDF and JSON export; same summary facts as a clean read", False, str(e)[:160])
        pg = page(); pg.goto(B + "process.html"); pg.wait_for_timeout(200)
        pg.set_input_files("#file-input", [os.path.join(fzd, "bad_xml.docx"), os.path.join(HERE, "fx", "rich.docx")]); pg.wait_for_timeout(1500)
        st = pg.text_content("#status-msg")
        check("upload fuzz: a damaged file next to a good one (good one still loads)", pg.is_visible("#main-results") and "damaged" in st, f"{st[:70]!r}")
        pg.close()
        SUB = ["empty.docx", "ole_header.docx", "truncated_half.docx", "corrupt_deflate.docx", "no_paragraphs.docx", "stored.docx"]
        for url, inp, box in [("index.html#detect", "#file", "#msg"), ("readability.html", "#file-input", "#rd-status")]:
            for lang in ["en", "zh"]:
                pg = page(lang); pg.goto(B + url); pg.wait_for_timeout(600); bad = []; e0 = len(errs)
                for f in SUB:
                    pg.evaluate(f"document.querySelector('{box}').textContent=''")
                    pg.set_input_files(inp, os.path.join(fzd, f))
                    pg.wait_for_function(f"(()=>{{const t=document.querySelector('{box}').textContent.trim(); return t && !/…$/.test(t)}})()", timeout=30000)
                    st = pg.inner_text(box).strip(); good = f == "stored.docx"
                    ok = not RAW.search(st) and (lang == "en" or CJK.search(st))
                    if good: ok = ok and (("421" in st) if "index" in url else ("loaded" in st or "已载入" in st))
                    if f == "ole_header.docx": ok = ok and ("password" in st if lang == "en" else "密码" in st)
                    if f == "no_paragraphs.docx": ok = ok and ("No text was found" in st if lang == "en" else "没有找到文字" in st)
                    if not ok: bad.append(f"{f}: {st[:60]!r}")
                pg.close()
                check(f"upload fuzz: {url.split('#')[0]} damaged .docx messages ({lang})", not bad and len(errs) == e0, "; ".join(bad)[:300] or f"{len(SUB)} files")
    except Exception as e: check("upload fuzz", False, str(e)[:200])

    # 4. other pages, theme, mobile
    for f in ["index.html#tools", "index.html#privacy", "index.html#changelog", "similarity.html", "references.html", "process.html", "readability.html"]:
        pg = page(); pg.goto(B + f); pg.wait_for_timeout(700); check("loads " + f, len(pg.inner_text("body")) > 200)
    m = page(w=390); m.goto(B + "index.html#detect"); m.wait_for_timeout(800); m.screenshot(path=os.path.join(A.out, "mobile.png"))
    check("mobile no horizontal overflow", m.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2"))

    check("no page errors", not errs, "; ".join(errs[:3]))
    bad = [u for u in ext if not any(h in u for h in ALLOWED_EXT) and not any(h in u for h in ("wikipedia.org", "openalex.org", "workers.dev", "api.crossref.org"))]
    check("no unexpected external requests", not bad, ", ".join(sorted(bad)[:5]))
    b.close()
srv.shutdown()
print(f"\n{len(FAILS)} failed" if FAILS else "\nALL PASS"); sys.exit(1 if FAILS else 0)

#!/usr/bin/env python3
"""Make malformed .docx files for the upload fuzz checks in run_qa.py (added 2026-12-11).
Usage: python3 make_fuzz.py OUT_DIR   -> writes OUT_DIR/*.docx and prints a JSON list of {file, kind, expect}.
All content is synthetic (built from autopilot/qa/fx/rich.docx, itself synthetic). Nothing here is committed as a binary:
the files are rebuilt on every QA run, so the large "bomb" case never sits in the repo.
expect: "ok"  = the file is valid and must load;
        "err" = the page must show a readable error, keep working, and raise no page error;
        "partial" (added 2026-12-29) = only optional parts are damaged: the report must load and name the missing details
                  ("parts" lists the damaged part keys used by process.html: core, app, settings, comments, styles).
"""
import io, os, sys, json, zipfile, random, struct

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "fx", "rich.docx")

def entries():
    with zipfile.ZipFile(SRC) as z: return [(i.filename, z.read(i.filename)) for i in z.infolist()]

def build(items, method=zipfile.ZIP_DEFLATED):
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", method) as z:
        for n, d in items: z.writestr(n, d)
    return b.getvalue()

def corrupt_entries(data, names):
    """XOR the compressed bytes of the named entries so their deflate streams are damaged."""
    with zipfile.ZipFile(io.BytesIO(data)) as z: infos = [i for i in z.infolist() if i.filename in names]
    b = bytearray(data)
    for i in infos:
        p = i.header_offset; n, x = struct.unpack("<HH", b[p + 26:p + 30]); start = p + 30 + n + x
        for k in range(start, start + i.compress_size): b[k] ^= 0xA5
    return bytes(b)

def main(out):
    os.makedirs(out, exist_ok=True); rnd = random.Random(20261211); E = entries(); good = open(SRC, "rb").read()
    cases = []
    def put(name, data, kind, expect="err"):
        open(os.path.join(out, name), "wb").write(data); cases.append({"file": name, "kind": kind, "expect": expect})
    put("empty.docx", b"", "notzip")
    put("random.docx", bytes(rnd.getrandbits(8) for _ in range(4096)), "notzip")
    put("text_renamed.docx", ("This is a plain text file that was renamed to .docx. " * 20).encode(), "notzip")
    put("truncated_half.docx", good[: len(good) // 2], "notzip")
    # an encrypted (password-protected) Word file is an OLE compound file, not a ZIP: same header bytes as an old .doc
    put("ole_header.docx", bytes.fromhex("D0CF11E0A1B11AE1") + bytes(rnd.getrandbits(8) for _ in range(2040)), "ole")
    put("no_document_xml.docx", build([(n, d) for n, d in E if n != "word/document.xml"]), "nobody")
    put("bad_xml.docx", build([(n, (d[: len(d) // 2] if n == "word/document.xml" else d)) for n, d in E]), "badxml")
    put("no_paragraphs.docx", build([(n, (b'<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>' if n == "word/document.xml" else d)) for n, d in E]), "empty", "ok")  # Writing Process shows "too short to judge"; the detector and Readability say no text was found
    # flip bytes inside the compressed document.xml so the deflate stream is corrupt
    z = bytearray(good); i = good.find(b"word/document.xml") + len("word/document.xml") + 200
    for k in range(i, i + 64): z[k] ^= 0xA5
    put("corrupt_deflate.docx", bytes(z), "corrupt")
    # unsupported compression method (12 = bzip2) on every entry: rewrite the method fields in the local and central headers
    s = bytearray(build(E)); p = 0
    while True:
        p = s.find(b"PK\x03\x04", p)
        if p < 0: break
        s[p + 8:p + 10] = struct.pack("<H", 12); p += 4
    p = 0
    while True:
        p = s.find(b"PK\x01\x02", p)
        if p < 0: break
        s[p + 10:p + 12] = struct.pack("<H", 12); p += 4
    put("method12.docx", bytes(s), "method")
    # end-of-central-directory points past the end of the file
    s = bytearray(good); e = s.rfind(b"PK\x05\x06"); s[e + 16:e + 20] = struct.pack("<I", len(s) + 1000)
    put("cd_offset_past_end.docx", bytes(s), "nobody")
    # entry count says 65535 but only a few entries exist (the reader must stop at the real end)
    s = bytearray(good); e = s.rfind(b"PK\x05\x06"); s[e + 8:e + 12] = struct.pack("<HH", 65535, 65535)
    put("entry_count_lies.docx", bytes(s), "valid", "ok")
    # valid file with no compression at all (stored entries): must load
    put("stored.docx", build(E, zipfile.ZIP_STORED), "valid", "ok")
    # "bomb": document.xml unpacks to about 120 MB of whitespace (about 120 KB on disk). The reader must stop early.
    big = io.BytesIO()
    with zipfile.ZipFile(big, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zz:
        for n, d in E:
            if n == "word/document.xml":
                zi = zipfile.ZipInfo(n); zi.compress_type = zipfile.ZIP_DEFLATED
                with zz.open(zi, "w", force_zip64=False) as w:
                    w.write(d[:-len(b"</w:document>")] if d.endswith(b"</w:document>") else d)
                    chunk = b" " * (1 << 20)
                    for _ in range(120): w.write(chunk)
                    w.write(b"</w:document>")
            else: zz.writestr(n, d)
    put("bomb.docx", big.getvalue(), "toobig")
    # 2026-12-29: only optional parts damaged -> the document must still be read, and the report says which details are missing
    def put_partial(name, data, parts):
        put(name, data, "partial", "partial"); cases[-1]["parts"] = parts
    half = lambda d: d[: len(d) // 2]
    put_partial("core_corrupt.docx", corrupt_entries(build(E), {"docProps/core.xml"}), ["core"])
    put_partial("app_badxml.docx", build([(n, (half(d) if n == "docProps/app.xml" else d)) for n, d in E]), ["app"])
    put_partial("settings_styles_bad.docx", corrupt_entries(build([(n, (half(d) if n == "word/styles.xml" else d)) for n, d in E]), {"word/settings.xml"}), ["settings", "styles"])
    put_partial("comments_badxml.docx", build(E + [("word/comments.xml", b'<?xml version="1.0"?><w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:comment w:id="0"')]), ["comments"])
    print(json.dumps(cases))

if __name__ == "__main__": main(sys.argv[1])

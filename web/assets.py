"""Regenerate vendored artwork after npm ci. Not needed to run the app."""
from pathlib import Path
from base64 import b64encode
import re
import urllib.request
import server

ui = """search moon sun bookmark calendar-days chevron-down chevron-right arrow-up-right arrow-down-narrow-wide arrow-up-narrow-wide
x check layers-3 layout-grid messages-square image video audio-lines boxes building-2 list-filter arrow-left
calendar-range history chart-no-axes-column clock-3 arrow-right circle-help filter clock arrow-up
sliders-horizontal panel-left timeline link-2 book-open circle-check code-2 sparkles database inbox git-compare-arrows
calendar-clock chart-gantt network copy globe text-align-start hash brain circuit-board orbit""".split()
node = server.ROOT / "node_modules"
p = server.PUBLIC
p.mkdir(exist_ok=True)
server.initialize()
symbols = []
for name in ui + ["github"] + [v["icon"] for v in server.catalog()["vendors"]]:
    lib = "lucide-static" if name in ui else "@lobehub/icons-static-svg"
    src = node / lib / "icons" / (name + ".svg")
    if not src.exists():
        print("not available:",name)
        continue
    svg = src.read_text(encoding="utf8")
    dims = re.search('viewBox="([^"]+)"', svg)[1]
    content = re.search('<svg[^>]*>(.*)</svg>',svg,re.S)[1]
    content = re.sub(r'<title>.*?</title>', '',content)
    content = re.sub(r'(id="|url\(#|href="#)([^")]+)', rf'\g<1>{name}-\2',content)
    symbols.append(f'<symbol id="i-{name}" viewBox="{dims}">{content}</symbol>')
symbols.append('<symbol id="i-social-x" viewBox="0 0 24 24"><path fill-rule="evenodd" d="M1 2h6.6l5.49 7.34L19.42 2H22l-7.73 8.93L22.55 22h-6.6l-6.01-8.04L3 22H.43l8.34-9.61L1 2zm3.39 1.7 12.42 16.6h2.35L6.75 3.7z"/></symbol>')
(p/"symbols.svg").write_text('<svg xmlns="http://www.w3.org/2000/svg" style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true">' + ''.join(symbols) + '</svg>',encoding='utf8')
inter = node / '@fontsource-variable/inter'
font = b64encode((inter/"files/inter-latin-wght-normal.woff2").read_bytes()).decode()
(p/"font.css").write_text("@font-face{font-family:Inter;src:url(data:font/woff2;base64,"+font+") format('woff2');font-weight:100 900;font-display:swap}",encoding='utf8')
lobe = p/"lobe.txt"
if not lobe.exists():
    urllib.request.urlretrieve("https://raw.githubusercontent.com/lobehub/lobe-icons/master/LICENSE",lobe)
(p/"LICENSES.txt").write_text("Lobe Icons\n"+lobe.read_text(encoding="utf-8")+"\nLucide\n"+(node/"lucide-static/LICENSE").read_text(encoding="utf8")+"\nInter\n"+(inter/"LICENSE").read_text(encoding="utf8"),encoding="utf8")

# Keep the same offline QR encoder in the single-file page and the Node renderer.
qr = (node/"qrcode-generator/dist/qrcode.js").read_text(encoding="utf8")
(p/"qrcode.js").write_text("\n".join(line.rstrip() for line in qr.strip().splitlines())+"\n", encoding="utf8")
with (p/"LICENSES.txt").open("a", encoding="utf8") as licenses:
    mit = lobe.read_text(encoding="utf8")
    licenses.write("\nQR Code Generator for JavaScript\nMIT License\n\nCopyright (c) 2009 Kazuhiko Arase\n\n"
                   + mit[mit.index("Permission is hereby granted"):])

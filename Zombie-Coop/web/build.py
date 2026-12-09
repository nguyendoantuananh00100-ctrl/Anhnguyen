"""Ghep game.js + app.js vao index.src.html -> index.html (1 file, de dua len GitHub Pages)."""
import re
from pathlib import Path

here = Path(__file__).parent
game = (here / "game.js").read_text(encoding="utf-8")
app = (here / "app.js").read_text(encoding="utf-8")
game = re.sub(r"^export ", "", game, flags=re.M)
app = re.sub(r"^import [^\n]*from './game.js';\n", "", app, flags=re.M)
assert not re.search(r"^export ", game, re.M)
html = (here / "index.src.html").read_text(encoding="utf-8")
assert "/*APP*/" in html
html = html.replace("/*APP*/", game + "\n" + app)
assert "</script>" not in (game + app)
(here / "index.html").write_text(html, encoding="utf-8")
print("index.html", len(html) // 1024, "KB")

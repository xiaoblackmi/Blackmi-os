"""Build a separate ESP compatibility client from the frozen release."""
import json
import re
from pathlib import Path

here = Path(__file__).resolve().parent
base = here.parent / "client/Blackmi_OS_V3.4.1_Archers_RC2.html"
text = base.read_text(encoding="utf8")
text = text.replace("Archers RC2 · 弓箭手们", "Archers RC2 · ESP Workspace 2")
for anchor, source in [
    ("var coreFrame=null", "panel.js"),
    ("var service=new Lobby()", "game.js"),
    ("const room = new Room(T, {listen: onRoom});", "chat.js"),
]:
    path = here / source
    if not path.exists():
        continue
    js = path.read_text(encoding="utf8")
    if source == "chat.js":
        match = re.search(r'id="blackmi-core-source">(.*?)</script>', text, re.S)
        core = json.loads(match[1])
        assert core.count(anchor) == 1
        core = core.replace(anchor, anchor + "\n" + js)
        text = text[:match.start(1)] + json.dumps(core, ensure_ascii=False).replace("<", r"\u003c") + text[match.end(1):]
    else:
        assert text.count(anchor) == 1
        text = text.replace(anchor, js + "\n" + anchor)
base.with_name("Blackmi_ESP_Workspace_2.html").write_text(text,encoding="utf8")

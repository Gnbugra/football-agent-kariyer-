"""Bundle the playable site in one HTML file, with the original guide languages."""
import argparse
import base64
import gzip
import json
from pathlib import Path
import re

PUBLIC = Path(__file__).resolve().parents[1] / "public"
LOGO_DIRS = ("club_img_download/club", "images/club")
KNOWN_MISSING_LOGOS = {15016}  # Zonguldak: neither original asset directory has this crest.
PLAYER_COLUMNS = (
    "id name nclub nnat age club ca pa value maas poz poz_l_r nat sakla "
    "tec men phy spe att def boy kilo ayak karakter sez_bit"
)
COLUMNS = {
    **{table: PLAYER_COLUMNS for table in ("Players2", "Players25", "Players24")},
    "clubs": (
        "id name lig rep butce uid ulke stad tesis saglik akademi commercial "
        "analytics fans uye stadium formation kaptan"
    ),
    "ligs": "id name ulke seviye rep ysinir kita tip cham uefa conf",
    "nats": "id name kisa kita",
    "sponsor": "name rep sektor",
    "pla_names": "id name nat",
    "fifa_clubs": "id name lig game_cid rivalteamid leaguetitles domesticcups",
}


def encode(mime, data):
    return f"data:{mime};base64," + base64.b64encode(data).decode("ascii")


def safe_json(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")


def club_logos(clubs):
    logos = {}
    missing = set()
    uids = {club["uid"] for club in clubs if club["id"] > 0 and isinstance(club["uid"], int) and club["uid"] > 0}
    for uid in sorted(uids):
        for directory in LOGO_DIRS:
            path = PUBLIC / "assets" / directory / f"{uid}.png"
            if not path.is_file():
                continue
            data = path.read_bytes()
            if data.startswith(b"\x89PNG\r\n\x1a\n") and data.endswith(b"IEND\xaeB`\x82"):
                logos[uid] = encode("image/png", data)
                break
        else:
            missing.add(uid)
    if unexpected := missing - KNOWN_MISSING_LOGOS:
        raise ValueError(f"Missing or invalid club logos: {sorted(unexpected)}")
    return logos


def bundle(output):
    world = json.loads((PUBLIC / "world.json").read_text(encoding="utf-8"))
    offline_world = {
        table: [{key: entry.get(key) for key in fields.split()} for entry in world[table]]
        for table, fields in COLUMNS.items()
    }
    texts = {
        "./assets/locale/" + file.name: json.loads(file.read_text(encoding="utf-8"))
        for file in sorted((PUBLIC / "assets/locale").glob("i18n_*.json"))
    }
    values = {"./world.json": offline_world, **texts}
    packed = base64.b64encode(gzip.compress(safe_json(values).encode(), mtime=0)).decode("ascii")
    logos = club_logos(offline_world["clubs"])

    imports = {}
    for module in PUBLIC.glob("*.mjs"):
        code = module.read_text(encoding="utf-8")
        code = re.sub(r"""(['"])\./([a-z-]+\.mjs)\1""", r'"football-agent/\2"', code)
        imports[f"football-agent/{module.name}"] = encode("text/javascript", code.encode())
    css = (PUBLIC / "style.css").read_text(encoding="utf-8")
    for name, mime in (("fonts/Lato-Regular.ttf", "font/ttf"), ("images/green7.jpg", "image/jpeg")):
        css = css.replace("./assets/" + name, encode(mime, (PUBLIC / "assets" / name).read_bytes()))
    html = (PUBLIC / "index.html").read_text(encoding="utf-8").replace(
        '<link rel="stylesheet" href="./style.css">', f"<style>\n{css}\n</style>"
    ).replace('<script type="module" src="./app.mjs"></script>', "")
    loader = f"""
<script type="text/plain" id="offline-data">{packed}</script>
<script type="importmap">{safe_json({"imports": imports})}</script>
<script type="module">
const bytes = Uint8Array.from(atob(document.querySelector('#offline-data').textContent), c => c.charCodeAt(0));
const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
const payload = await new Response(stream).json();
globalThis.footballAgentOffline = new Map(Object.entries(payload).map(([key, value]) => [key, () => value]));
globalThis.footballAgentLogos = {safe_json(logos)};
await import('football-agent/app.mjs');
</script>
"""
    output.write_text(html.replace("</body>", loader + "</body>"), encoding="utf-8")
    print(output, output.stat().st_size)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    bundle(parser.parse_args().output)

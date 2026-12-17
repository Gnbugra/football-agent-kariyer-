import base64
import json
from pathlib import Path
import runpy
import unittest


ROOT = Path(__file__).resolve().parents[1]
BUILDER = runpy.run_path(str(ROOT / "scripts/build-offline.py"))


class ClubLogosTest(unittest.TestCase):
    def test_packs_colored_crests_across_all_leagues(self):
        world = json.loads((ROOT / "public/world.json").read_text())
        clubs = world["clubs"]
        pack = BUILDER["club_logos"](clubs)
        known_missing = BUILDER["KNOWN_MISSING_LOGOS"]
        expected = {club["uid"] for club in clubs if club["id"] > 0 and club["uid"] > 0}
        self.assertEqual(set(pack), expected - known_missing)
        for name in ("Galatasaray", "Arsenal", "Barcelona"):
            club = next(club for club in clubs if club["name"] == name)
            uid = club["uid"]
            color = ROOT / f"public/assets/club_img_download/club/{uid}.png"
            self.assertEqual(base64.b64decode(pack[uid].split(",", 1)[1]), color.read_bytes())

    def test_unexpected_missing_crest_fails_build(self):
        with self.assertRaisesRegex(ValueError, "99999999"):
            BUILDER["club_logos"]([{"id": 1, "uid": 99999999}])

"""Recover the supplied Android packages and prepare the playable web build."""
import argparse
import json
from pathlib import Path, PurePosixPath
import shutil
import sqlite3
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
MAIN = "Football_Agent-10.4.27.apk"
PREFIX = "assets/flutter_assets/"
TABLES = (
    "Players2", "Players25", "Players24", "clubs", "ligs",
    "nats", "sponsor", "pla_names", "fifa_clubs",
)


def copy_entry(archive, member, destination):
    destination.parent.mkdir(parents=True, exist_ok=True)
    with archive.open(member) as source, destination.open("wb") as target:
        shutil.copyfileobj(source, target)


def recover(source_path):
    android = ROOT / "android"
    android.mkdir(exist_ok=True)
    public = ROOT / "public"
    with ZipFile(source_path) as bundle:
        for entry in bundle.infolist():
            name = PurePosixPath(entry.filename)
            if len(name.parts) == 1 and name.suffix == ".apk":
                copy_entry(bundle, entry, android / name.name)

    with ZipFile(android / MAIN) as apk:
        for entry in apk.infolist():
            if entry.is_dir() or not entry.filename.startswith(PREFIX):
                continue
            path = PurePosixPath(entry.filename.removeprefix(PREFIX))
            if path.is_absolute() or ".." in path.parts:
                raise ValueError(f"Invalid asset path: {path}")
            copy_entry(apk, entry, public / "assets" / path)

    database = public / "assets/data/names.db"
    with sqlite3.connect(database.as_uri() + "?immutable=1", uri=True) as db:
        db.row_factory = sqlite3.Row
        if db.execute("PRAGMA quick_check").fetchone()[0] != "ok":
            raise ValueError("Invalid SQLite database")
        data = {}
        for table in TABLES:
            data[table] = [dict(row) for row in db.execute(f'SELECT * FROM "{table}"')]
    (public / "world.json").write_text(
        json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    print({name: len(rows) for name, rows in data.items()})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    recover(parser.parse_args().archive)

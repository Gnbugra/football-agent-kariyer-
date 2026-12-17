"""Serve Football Agent and its invite-only web matches."""
import argparse
from dataclasses import dataclass, field
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import random
import re
import secrets
from threading import Lock
from time import monotonic
from urllib.parse import parse_qs, unquote, urlsplit

if __name__ == "__main__":
    from online_profiles import OnlineProfiles, SESSION_SECONDS, matching_state
else:
    from scripts.online_profiles import OnlineProfiles, SESSION_SECONDS, matching_state

PUBLIC = Path(__file__).resolve().parents[1] / "public"
API = "/api/matches"
CODE = re.compile(r"[A-Z2-9]{7}")
ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
TACTICS = {"defend": (0.67, 1.33), "balance": (1.0, 1.0), "attack": (1.31, 0.75)}
MAX_ROOMS = 250
TTL = 90 * 60


@dataclass
class Room:
    code: str
    home: dict
    away: dict | None = None
    touched: float = field(default_factory=monotonic)
    stages: list = field(default_factory=list)
    picks: dict = field(default_factory=dict)
    forfeited: str | None = None
    goals: list = field(default_factory=lambda: [0, 0])
    seed: int = field(default_factory=lambda: secrets.randbits(64))
    similar: bool = False

    def seat(self, token):
        if not token or not re.fullmatch(r"[a-f0-9]{48}", token):
            return None
        for side, seat in (("home", self.home), ("away", self.away)):
            if seat and secrets.compare_digest(seat["token"], token):
                return side
        return None

    def snapshot(self, side):
        return {
            "code": self.code, "you": side,
            "home": self.home["club"], "away": self.away["club"] if self.away else None,
            "stage": len(self.stages) + 1, "submitted": side in self.picks,
            "goals": list(self.goals), "ended": len(self.stages) == 9 or bool(self.forfeited),
            "forfeited": self.forfeited,
            "similar": self.similar,
            "homeUsername": self.home.get("username"), "awayUsername": self.away.get("username") if self.away else None,
            "results": list(self.stages),
        }

    def resolve(self):
        if len(self.picks) != 2:
            return
        current = len(self.stages) + 1
        dice = random.Random(self.seed ^ (current * 0x9E3779B97F4A7C15))
        home, away = self.home["club"], self.away["club"]
        home_attack, home_defense = TACTICS[self.picks["home"]]
        away_attack, away_defense = TACTICS[self.picks["away"]]
        gap = max(-0.15, min(0.15, (home["rating"] - away["rating"]) * 0.025))
        chances = ((0.26 + gap) * home_attack / away_defense,
                   (0.23 - gap) * away_attack / home_defense)
        result = [sum(dice.random() < chance for _ in range(2)) for chance in chances]
        for index, scored in enumerate(result):
            self.goals[index] += scored
        self.stages.append({"minute": current * 10, "goals": result, "tactics": dict(self.picks)})
        self.picks.clear()


class MatchServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address, profile_db=":memory:"):
        self.rooms = {}
        self.lock = Lock()
        self.profiles = OnlineProfiles(profile_db)
        world = json.loads((PUBLIC / "world.json").read_text(encoding="utf-8"))
        self.clubs = {row["id"]: {"id": row["id"], "name": row["name"], "rating": int(row["rep"] or 0)}
                      for row in world["clubs"] if row["id"] > 0 and row["rep"] > 0}
        super().__init__(address, partial(Handler, directory=PUBLIC))

    def server_close(self):
        super().server_close()
        self.profiles.db.close()

    def expire(self):
        now = monotonic()
        for code in [code for code, room in self.rooms.items() if now - room.touched > TTL]:
            del self.rooms[code]


class Handler(SimpleHTTPRequestHandler):
    def log_request(self, code="-", size="-"):
        if "/api/auth/" in self.path:
            self.log_message("Authentication request %s", code)
        else:
            super().log_request(code, size)

    def json_response(self, status, payload):
        encoded = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(encoded)

    def json_error(self, status, message):
        self.json_response(status, {"error": message})

    def do_GET(self):
        url = urlsplit(self.path)
        path = url.path
        if path == "/api/profile":
            with self.server.lock:
                session = self.server.profiles.session(self.headers)
                result = {"providers": list(self.server.profiles.config), "signedIn": bool(session),
                          "username": session[1] if session else None}
            return self.json_response(200, result)
        if path.startswith("/api/auth/"):
            return self.auth_request(path, parse_qs(url.query))
        if not path.startswith("/api/"):
            return super().do_GET()
        parts = path.split("/")
        if len(parts) != 4 or parts[1:3] != ["api", "matches"] or not CODE.fullmatch(parts[3]):
            return self.json_error(404, "Adres bulunamadı.")
        with self.server.lock:
            self.server.expire()
            room = self.server.rooms.get(parts[3])
            side = room and room.seat(self.headers.get("X-Game-Seat"))
            result = room.snapshot(side) if side else None
        if result is None:
            return self.json_error(404, "Oda kapandı veya bu oturuma ait değil.")
        self.json_response(200, result)

    def do_POST(self):
        path = unquote(urlsplit(self.path).path)
        if path == "/api/auth/apple/callback":
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if not 0 < length <= 16384 or self.headers.get_content_type() != "application/x-www-form-urlencoded":
                    raise ValueError
                return self.auth_request(path, parse_qs(self.rfile.read(length).decode()))
            except (UnicodeError, ValueError):
                return self.json_error(400, "Geçersiz giriş dönüşü.")
        if self.headers.get("Sec-Fetch-Site") == "cross-site":
            return self.json_error(403, "Geçersiz istek kaynağı.")
        if self.headers.get_content_type() != "application/json":
            return self.json_error(415, "JSON bekleniyor.")
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 2048:
                return self.json_error(413, "İstek boyutu geçersiz.")
            body = json.loads(self.rfile.read(length))
            if not isinstance(body, dict):
                raise ValueError
        except (ValueError, UnicodeError):
            return self.json_error(400, "Geçersiz istek.")
        with self.server.lock:
            self.server.expire()
            if path == "/api/profile":
                status, result = self.server.profiles.set_name(self.headers, body.get("username"))
            elif path == "/api/profile/logout":
                self.server.profiles.clear_session(self.headers)
                status, result = 200, {"signedIn": False}
            else:
                status, result = self.match_request(path, body)
        self.json_response(status, result)

    def auth_redirect(self, destination, cookies):
        self.send_response(303)
        self.send_header("Location", destination)
        self.send_header("Cache-Control", "no-store")
        for value in cookies:
            self.send_header("Set-Cookie", value)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def auth_request(self, path, values):
        parts = path.split("/")
        if len(parts) != 5:
            return self.json_error(404, "Adres bulunamadı.")
        provider, action = parts[3:]
        profiles = self.server.profiles
        if provider not in profiles.config:
            return self.json_error(503, "Bu giriş sağlayıcısı yapılandırılmamış.")
        if action == "start" and self.command == "GET":
            state = provider + "." + secrets.token_urlsafe(32)
            return self.auth_redirect(profiles.authorize(provider, state), [
                f"fa_auth={state}; Path=/api/auth; Secure; HttpOnly; SameSite=None; Max-Age=600",
            ])
        state = values.get("state", [""])[0]
        code = values.get("code", [""])[0]
        if action != "callback" or not state.startswith(provider + ".") or not matching_state(self.headers, state) or not code:
            return self.json_error(400, "Giriş süresi doldu veya giriş iptal edildi.")
        try:
            identity = profiles.exchange(provider, code, state)
            with self.server.lock:
                token = profiles.sign_in(identity)
        except Exception as error:
            self.log_error("Identity verification failed: %s", type(error).__name__)
            return self.json_error(502, "Giriş sağlayıcısı kimliği doğrulayamadı.")
        self.auth_redirect("/#online", [
            "fa_auth=; Path=/api/auth; Secure; HttpOnly; SameSite=None; Max-Age=0",
            f"fa_online={token}; Path=/api; Secure; HttpOnly; SameSite=Lax; Max-Age={SESSION_SECONDS}",
        ])

    def match_request(self, path, body):
        club_id = body.get("club")
        club = self.server.clubs.get(club_id) if type(club_id) is int else None
        if path == API:
            if not club:
                return 400, {"error": "Oyuna uygun bir kulüp seç."}
            if len(self.server.rooms) >= MAX_ROOMS:
                return 503, {"error": "Şu anda yeni oda açılamıyor."}
            code = "".join(secrets.choice(ALPHABET) for _ in range(7))
            while code in self.server.rooms:
                code = "".join(secrets.choice(ALPHABET) for _ in range(7))
            session = self.server.profiles.session(self.headers)
            room = Room(code, {"club": club, "token": secrets.token_hex(24), "username": session[1] if session else None},
                        similar=body.get("similar") is True)
            self.server.rooms[code] = room
            return 201, {"token": room.home["token"], **room.snapshot("home")}

        parts = path.split("/")
        if len(parts) != 5 or parts[1:3] != ["api", "matches"] or not CODE.fullmatch(parts[3]):
            return 404, {"error": "Adres bulunamadı."}
        room = self.server.rooms.get(parts[3])
        if not room:
            return 404, {"error": "Oda bulunamadı veya süresi doldu."}
        if parts[4] == "join":
            if room.away:
                return 409, {"error": "Oda dolu."}
            if not club or club["id"] == room.home["club"]["id"]:
                return 400, {"error": "Rakibinden farklı bir kulüp seç."}
            if room.similar and abs(club["rating"] - room.home["club"]["rating"]) > 1:
                return 409, {"error": "Bu oda için rakibe benzer saygınlıkta bir kulüp seç."}
            session = self.server.profiles.session(self.headers)
            room.away = {"club": club, "token": secrets.token_hex(24), "username": session[1] if session else None}
            room.touched = monotonic()
            return 200, {"token": room.away["token"], **room.snapshot("away")}

        if parts[4] not in ("move", "leave"):
            return 404, {"error": "Adres bulunamadı."}
        side = room.seat(self.headers.get("X-Game-Seat"))
        if not side:
            return 403, {"error": "Oyuncu oturumu geçersiz."}
        if parts[4] == "leave":
            if not room.away:
                del self.server.rooms[room.code]
                return 200, {"ended": True}
            if len(room.stages) < 9 and not room.forfeited:
                room.forfeited = side
                room.picks.clear()
                room.touched = monotonic()
            return 200, room.snapshot(side)
        if not room.away or len(room.stages) >= 9 or room.forfeited:
            return 409, {"error": "Maç henüz başlamadı veya tamamlandı."}
        tactic = body.get("tactic")
        if not isinstance(tactic, str) or tactic not in TACTICS:
            return 400, {"error": "Bir taktik seç."}
        if type(body.get("stage")) is not int or body["stage"] != len(room.stages) + 1:
            return 409, {"error": "Bu tur tamamlandı. Güncel maç durumunu bekle."}
        if side in room.picks:
            return 409, {"error": "Bu turdaki kararın zaten kaydedildi."}
        room.picks[side] = tactic
        room.touched = monotonic()
        room.resolve()
        return 200, room.snapshot(side)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bind", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=3000)
    parser.add_argument("--profile-db", type=Path, default=Path.home() / ".local/share/football-agent/profiles.sqlite3")
    args = parser.parse_args()
    args.profile_db.parent.mkdir(parents=True, exist_ok=True)
    with MatchServer((args.bind, args.port), args.profile_db) as server:
        server.serve_forever()

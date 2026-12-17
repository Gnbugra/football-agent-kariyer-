"""Optional Google/Apple identity and permanent match profiles."""
import base64
import hashlib
import hmac
from http.cookies import SimpleCookie
import json
import os
import re
import secrets
import sqlite3
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen

PROVIDERS = {
    "google": ("https://accounts.google.com", "https://accounts.google.com/o/oauth2/v2/auth",
               "https://oauth2.googleapis.com/token", "https://www.googleapis.com/oauth2/v3/certs"),
    "apple": ("https://appleid.apple.com", "https://appleid.apple.com/auth/authorize",
              "https://appleid.apple.com/auth/token", "https://appleid.apple.com/auth/keys"),
}
USERNAME = re.compile(r"[A-Za-z0-9_]{3,15}")
SESSION_SECONDS = 30 * 24 * 3600


def cookie(headers, key):
    cookies = SimpleCookie()
    cookies.load(headers.get("Cookie", ""))
    return cookies[key].value if key in cookies else ""


def url_json(url, payload=None):
    data = urlencode(payload).encode() if payload is not None else None
    with urlopen(Request(url, data=data), timeout=10) as response:
        return json.load(response)


def decode_part(part):
    return base64.urlsafe_b64decode(part + "=" * (-len(part) % 4))


class OnlineProfiles:
    def __init__(self, path=":memory:"):
        self.db = sqlite3.connect(path, check_same_thread=False)
        with self.db:
            self.db.executescript("""
                CREATE TABLE IF NOT EXISTS profiles (
                    identity TEXT PRIMARY KEY, username TEXT UNIQUE COLLATE NOCASE
                );
                CREATE TABLE IF NOT EXISTS sessions (
                    digest TEXT PRIMARY KEY, identity TEXT NOT NULL, expires INTEGER NOT NULL
                );
            """)
        self.origin = os.environ.get("FA_AUTH_ORIGIN", "").rstrip("/")
        self.config = {}
        if self.origin.startswith("https://"):
            for provider in PROVIDERS:
                root = "FA_" + provider.upper()
                client = os.environ.get(root + "_CLIENT_ID")
                secret = os.environ.get(root + "_CLIENT_SECRET")
                if client and secret:
                    self.config[provider] = (client, secret)

    def callback(self, provider):
        return f"{self.origin}/api/auth/{provider}/callback"

    def authorize(self, provider, state):
        client, _ = self.config[provider]
        scope = "openid" if provider == "google" else None
        query = {"client_id": client, "redirect_uri": self.callback(provider), "response_type": "code",
                 "state": state, "nonce": state}
        if scope:
            query["scope"] = scope
        if provider == "apple":
            query["response_mode"] = "form_post"
        return PROVIDERS[provider][1] + "?" + urlencode(query)

    def exchange(self, provider, code, nonce):
        from cryptography.hazmat.primitives import hashes
        from cryptography.hazmat.primitives.asymmetric import padding, rsa

        client, secret = self.config[provider]
        issuer, _, token_url, keys_url = PROVIDERS[provider]
        tokens = url_json(token_url, {"client_id": client, "client_secret": secret,
            "redirect_uri": self.callback(provider), "code": code, "grant_type": "authorization_code"})
        header, payload, signature = tokens["id_token"].split(".")
        meta = json.loads(decode_part(header))
        claims = json.loads(decode_part(payload))
        if meta.get("alg") != "RS256":
            raise ValueError("Unexpected signing algorithm")
        key = next(item for item in url_json(keys_url)["keys"] if item.get("kid") == meta.get("kid") and item["kty"] == "RSA")
        integer = lambda field: int.from_bytes(decode_part(key[field]), "big")
        public = rsa.RSAPublicNumbers(integer("e"), integer("n")).public_key()
        public.verify(decode_part(signature), f"{header}.{payload}".encode(), padding.PKCS1v15(), hashes.SHA256())
        if claims.get("iss") not in (issuer, issuer.removeprefix("https://") if provider == "google" else issuer):
            raise ValueError("Unexpected identity issuer")
        if claims.get("aud") != client or claims.get("nonce") != nonce or claims["exp"] <= time.time() or not claims["sub"]:
            raise ValueError("Unexpected identity claims")
        return f"{provider}:{claims['sub']}"

    def sign_in(self, identity):
        token = secrets.token_hex(32)
        now = int(time.time())
        with self.db:
            self.db.execute("INSERT OR IGNORE INTO profiles (identity) VALUES (?)", (identity,))
            self.db.execute("DELETE FROM sessions WHERE expires <= ?", (now,))
            self.db.execute("INSERT INTO sessions VALUES (?, ?, ?)", (self.digest(token), identity, now + SESSION_SECONDS))
        return token

    @staticmethod
    def digest(token):
        return hashlib.sha256(token.encode()).hexdigest()

    def session(self, headers):
        token = cookie(headers, "fa_online")
        if not re.fullmatch(r"[a-f0-9]{64}", token):
            return None
        return self.db.execute("""SELECT profiles.identity, profiles.username FROM sessions JOIN profiles USING (identity)
            WHERE digest = ? AND expires > ?""", (self.digest(token), time.time())).fetchone()

    def set_name(self, headers, name):
        session = self.session(headers)
        if not session:
            return 401, {"error": "Önce Google veya Apple ile giriş yap."}
        if not isinstance(name, str) or not USERNAME.fullmatch(name):
            return 400, {"error": "Kullanıcı adı 3–15 harf, rakam veya alt çizgi içermeli."}
        if session[1]:
            return 409, {"error": "Kullanıcı adı bir kez seçilebilir."}
        try:
            with self.db:
                self.db.execute("UPDATE profiles SET username = ? WHERE identity = ?", (name, session[0]))
        except sqlite3.IntegrityError:
            return 409, {"error": "Bu kullanıcı adı alınmış."}
        return 200, {"username": name}

    def clear_session(self, headers):
        with self.db:
            self.db.execute("DELETE FROM sessions WHERE digest = ?", (self.digest(cookie(headers, "fa_online")),))


def matching_state(headers, value):
    saved = cookie(headers, "fa_auth")
    return bool(value and saved and hmac.compare_digest(saved, value))

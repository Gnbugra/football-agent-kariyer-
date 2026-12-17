import base64
import importlib.util
import json
from pathlib import Path
import sys
import threading
import time
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

path = Path(__file__).resolve().parents[1] / "scripts" / "serve-web.py"
spec = importlib.util.spec_from_file_location("football_web_server", path)
server_module = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = server_module
spec.loader.exec_module(server_module)

from scripts.online_profiles import OnlineProfiles, PROVIDERS


class OnlineMatchTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = server_module.MatchServer(("127.0.0.1", 0))
        cls.worker = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.worker.start()
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}/api/matches"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.worker.join()

    def request(self, suffix="", payload=None, token=None, profile=None):
        headers = {"Content-Type": "application/json"}
        if token:
            headers["X-Game-Seat"] = token
        if profile:
            headers["Cookie"] = f"fa_online={profile}"
        body = json.dumps(payload).encode() if payload is not None else None
        target = self.base.removesuffix("/matches") + suffix if suffix.startswith("/profile") else self.base + suffix
        request = Request(target, data=body, headers=headers)
        try:
            with urlopen(request, timeout=5) as response:
                return response.status, json.load(response)
        except HTTPError as error:
            return error.code, json.load(error)

    def test_two_sessions_complete_nine_authoritative_turns(self):
        status, host = self.request(payload={"club": 2186})
        self.assertEqual(status, 201)
        code = "/" + host["code"]
        self.assertEqual(self.request(code)[0], 404)
        self.assertEqual(self.request(code + "/join", {"club": 2186})[0], 400)
        status, guest = self.request(code + "/join", {"club": 3256})
        self.assertEqual(status, 200)
        for stage in range(1, 10):
            move = {"stage": stage, "tactic": "attack"}
            self.assertEqual(self.request(code + "/move", move, "a" * 48)[0], 403)
            status, state = self.request(code + "/move", move, host["token"])
            self.assertEqual(status, 200)
            self.assertTrue(state["submitted"])
            self.assertEqual(self.request(code + "/move", move, host["token"])[0], 409)
            status, result = self.request(code + "/move", {"stage": stage, "tactic": "defend"}, guest["token"])
            self.assertEqual(status, 200)
            self.assertEqual(len(result["results"]), stage)
        self.assertTrue(result["ended"])
        self.assertEqual(self.request(code, token=host["token"])[1]["goals"], result["goals"])
        self.assertEqual(self.request(code + "/move", {"stage": 10, "tactic": "balance"}, host["token"])[0], 409)

    def test_orphan_rooms_and_forfeit(self):
        _, cancelled = self.request(payload={"club": 2186})
        code = "/" + cancelled["code"]
        self.assertEqual(self.request(code + "/leave", {}, cancelled["token"])[0], 200)
        self.assertEqual(self.request(code + "/join", {"club": 3256})[0], 404)
        _, host = self.request(payload={"club": 2186})
        code = "/" + host["code"]
        _, guest = self.request(code + "/join", {"club": 3256})
        self.assertEqual(self.request(code + "/leave", {}, guest["token"])[0], 200)
        final = self.request(code, token=host["token"])[1]
        self.assertTrue(final["ended"])
        self.assertEqual(final["forfeited"], "away")

    def test_permanent_profile_name_and_similar_club_room(self):
        with self.server.lock:
            first = self.server.profiles.sign_in("google:test-home")
            second = self.server.profiles.sign_in("apple:test-away")
        self.assertEqual(self.request("/profile", {"username": "HomeAgent"}, profile=first)[0], 200)
        self.assertEqual(self.request("/profile", {"username": "homeagent"}, profile=second)[0], 409)
        self.assertEqual(self.request("/profile", {"username": "Another"}, profile=first)[0], 409)
        status, host = self.request(payload={"club": 2186, "similar": True}, profile=first)
        self.assertEqual(status, 201)
        self.assertEqual(host["homeUsername"], "HomeAgent")
        code = "/" + host["code"]
        self.assertEqual(self.request(code + "/join", {"club": 3430})[0], 409)
        self.assertEqual(self.request(code + "/join", {"club": 2192})[0], 200)

    def test_external_identity_signatures_and_nonce(self):
        try:
            from cryptography.hazmat.primitives import hashes
            from cryptography.hazmat.primitives.asymmetric import padding, rsa
        except ImportError:
            self.skipTest("cryptography is required for external sign-in")

        def encoded(data):
            return base64.urlsafe_b64encode(data).rstrip(b"=").decode()

        def integer(value):
            return encoded(value.to_bytes((value.bit_length() + 7) // 8, "big"))

        private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        public = private.public_key().public_numbers()
        key = {"kid": "test-key", "kty": "RSA", "e": integer(public.e), "n": integer(public.n)}
        profiles = OnlineProfiles()
        self.addCleanup(profiles.db.close)
        profiles.config = {"google": ("test-client", "secret"), "apple": ("test-client", "secret")}
        for provider, (issuer, _, endpoint, keys) in PROVIDERS.items():
            with self.subTest(provider=provider):
                header = encoded(json.dumps({"alg": "RS256", "kid": "test-key"}).encode())
                payload = encoded(json.dumps({"iss": issuer, "aud": "test-client", "nonce": "known",
                                              "sub": "example", "exp": time.time() + 300}).encode())
                message = f"{header}.{payload}"
                signature = private.sign(message.encode(), padding.PKCS1v15(), hashes.SHA256())
                responses = {endpoint: {"id_token": f"{message}.{encoded(signature)}"}, keys: {"keys": [key]}}
                with patch("scripts.online_profiles.url_json", side_effect=lambda url, *args: responses[url]):
                    self.assertEqual(profiles.exchange(provider, "code", "known"), f"{provider}:example")
                    with self.assertRaises(ValueError):
                        profiles.exchange(provider, "code", "different")

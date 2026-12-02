"""Net view ("Neuronales Netz" / Neural Net): the proxy to the NetView engine – unit tests of arena/net_view.py and the HTTP routes of server.py."""
from __future__ import annotations

import json
import struct
import unittest
import urllib.request
from unittest import mock

from tests import environment
from tests.fake_engine import FakeEngine, VALUES, WEIGHT

from arena import net_view, settings


class EngineAddress(unittest.TestCase):
    def test_default_is_the_ollama_host_on_port_11436(self):
        with mock.patch.object(settings, "get", return_value=""), mock.patch.dict("os.environ", {"NET_ENGINE_URL": ""}):
            with mock.patch.object(settings, "ollama_url", return_value="http://gpu-server:11434"):
                self.assertEqual(net_view.engine_url(), "http://gpu-server:11436")
            with mock.patch.object(settings, "ollama_url", return_value="http://[fd7a::1]:11434"):
                self.assertEqual(net_view.engine_url(), "http://[fd7a::1]:11436")

    def test_setting_wins(self):
        with mock.patch.object(settings, "get", return_value="http://engine:9000/"):
            self.assertEqual(net_view.engine_url(), "http://engine:9000")


class Proxy(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = FakeEngine().start()
        cls.patch = mock.patch.object(net_view, "engine_url", return_value=cls.engine.url)
        cls.patch.start()

    @classmethod
    def tearDownClass(cls):
        cls.patch.stop()
        cls.engine.stop()

    def test_start_sends_the_conversation_with_system_prompt_and_limits(self):
        messages = [{"role": "user", "content": "Hallo"}, {"role": "assistant", "content": "Hi"}, {"role": "tool", "content": "x"},
                    {"role": "user", "content": "Und?"}]
        net_view.start("fake:mini", messages, 99999, True, "Sei kurz.")
        method, path, body = self.engine.requests[-1]
        self.assertEqual((method, path), ("POST", "/session"))
        self.assertEqual(body["messages"], [{"role": "system", "content": "Sei kurz."}, {"role": "user", "content": "Hallo"},
                                            {"role": "assistant", "content": "Hi"}, {"role": "user", "content": "Und?"}])
        self.assertEqual(body["max_tokens"], net_view.MAX_TOKENS)
        self.assertTrue(body["think"])

    def test_start_needs_a_question_last(self):
        for messages in ([], [{"role": "assistant", "content": "Hi"}], [{"role": "user", "content": "  "}], "Hallo"):
            with self.assertRaises(ValueError):
                net_view.start("fake:mini", messages, 10, False)

    def test_engine_errors_keep_status_and_message(self):
        with self.assertRaises(net_view.EngineError) as caught:
            net_view.start("fake:broken", [{"role": "user", "content": "x"}], 5, False)
        self.assertEqual(caught.exception.status, 400)
        self.assertIn("could not load the model", str(caught.exception))

    def test_overview_and_values_pass_through_unchanged(self):
        raw = net_view.overview(1, -1, 128)
        length = struct.unpack("<I", raw[:4])[0]
        header = json.loads(raw[4:4 + length])
        self.assertTrue(header["recomputed"] and header["verified"])
        self.assertEqual([node["n"] for node in header["nodes"]], [4, 3])
        body, headers = net_view.values(1, 0, -1, 0, 100)
        self.assertEqual(list(struct.unpack("<4f", body)), VALUES[1][0])
        self.assertEqual(headers, {"X-Hash": "00000000000000ab", "X-Verified": "1", "X-Recomputed": "1", "X-Total": "4"})

    def test_contributions_add_up_and_ids_are_cleaned(self):
        j = net_view.contrib(1, 1, -1, 3, 4, "2, 0,x,-1")
        self.assertEqual([r["j"] for r in j["rows"]], [2, 0])
        for row, line in zip(j["rows"], j["c"]):
            self.assertAlmostEqual(sum(line) + row["rest"], row["y"])
        self.assertEqual(self.engine.requests[-1][2]["ids"], "2,0")
        picked = net_view.pick(0, 0, -1, "3,1", 2)
        self.assertEqual(picked["values"], [VALUES[0][0][3], VALUES[0][0][1]])
        self.assertEqual(picked["top"], [2, 1])
        self.assertEqual(net_view._ids(",".join(str(i) for i in range(400))).count(","), 255)   # at most 256 numbers

    def test_unreachable_engine(self):
        with mock.patch.object(net_view, "engine_url", return_value="http://127.0.0.1:9"):
            self.assertFalse(net_view.status()["available"])
            with self.assertRaises(net_view.EngineError) as caught:
                net_view.session(0, 0)
            self.assertEqual(caught.exception.status, 503)

    def test_slow_engine_says_it_is_still_loading(self):
        # an engine that accepts the connection but answers too late (e.g. while it loads a big model)
        import socket
        with socket.socket() as server:
            server.bind(("127.0.0.1", 0))
            server.listen(1)
            with mock.patch.object(net_view, "engine_url", return_value=f"http://127.0.0.1:{server.getsockname()[1]}"):
                with self.assertRaises(net_view.EngineError) as caught:
                    net_view._json("/session", {}, timeout=0.5)
        self.assertEqual(caught.exception.status, 504)
        self.assertIn("lädt vermutlich noch", str(caught.exception))


class Routes(unittest.TestCase):
    """server.py forwards /api/net/* to the engine; models are checked, a running benchmark keeps the graphics card."""

    @classmethod
    def setUpClass(cls):
        cls.engine = FakeEngine().start()
        cls.app = environment.AppServer(extra_env={"NET_ENGINE_URL": cls.engine.url})

    @classmethod
    def tearDownClass(cls):
        cls.app.stop()
        cls.engine.stop()

    def test_session_flow(self):
        self.assertTrue(self.app.get("/api/net/status")["available"])
        code, started = self.app.post("/api/net/session", {"model": "fake:mini", "messages": [{"role": "user", "content": "Hallo?"}], "max_tokens": 5})
        self.assertEqual(code, 200, started)
        self.assertEqual(started["gpu_layers_used"], 99)
        session = self.app.get("/api/net/session?since=0&schemas=0")
        self.assertEqual([step["chosen"] for step in session["steps"]], ["Hi", "<|im_end|>"])
        self.assertEqual(session["schemas"][0]["nodes"][0]["name"], "ffn_up-0")
        self.assertEqual(len(self.app.get("/api/net/session?since=2&schemas=1")["steps"]), 0)
        with urllib.request.urlopen(self.app.url + "/api/net/values?step=0&node=1&from=1&count=2") as response:
            self.assertEqual(list(struct.unpack("<2f", response.read())), VALUES[0][1][1:3])
            self.assertEqual(response.headers["X-Verified"], "1")
        contrib = self.app.get("/api/net/contrib?step=1&node=1&rows=3&cols=4")
        self.assertEqual(contrib["weight"], "output.weight")
        self.assertAlmostEqual(contrib["rows"][0]["y"], sum(w * x for w, x in zip(WEIGHT[0], VALUES[1][0])))
        self.assertEqual(self.app.get("/api/net/pick?step=1&node=0&ids=0,3")["values"], [VALUES[1][0][0], VALUES[1][0][3]])
        with urllib.request.urlopen(self.app.url + "/api/net/overview?step=0&bins=64") as response:
            self.assertEqual(response.headers["Content-Type"], "application/octet-stream")
        self.assertEqual(self.app.post("/api/net/stop", {})[0], 200)
        self.assertEqual(self.app.post("/api/net/unload", {})[0], 200)

    def test_checks(self):
        code, error = self.app.post("/api/net/session", {"model": "not:installed", "messages": [{"role": "user", "content": "x"}]})
        self.assertEqual(code, 400)
        code, error = self.app.post("/api/net/session", {"model": "fake:mini", "messages": []})
        self.assertEqual(code, 400)
        code, error = self.app.request("GET", "/api/net/overview?step=7")
        self.assertEqual(code, 404)
        code, error = self.app.post("/api/net/session", {"model": "fake:broken", "messages": [{"role": "user", "content": "x"}]})
        self.assertIn(code, (400,))


if __name__ == "__main__":
    unittest.main()

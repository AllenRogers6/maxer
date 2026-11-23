import asyncio
import json
import os
import socket
import sys
import tempfile
import unittest
from unittest import mock
from pathlib import Path
from types import ModuleType, SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from browser_worker import MAX_FIELD_BYTES, BrowserWorker, is_public_hostname, permitted_url, selector_source, unpack_evaluation_result, valid_callback, valid_selector, serve_client, watch_parent, upload_limits_for_provider, PROVIDER_HOSTS


class BrowserPolicyTests(unittest.TestCase):
    def test_exact_provider_hosts_are_allowed(self):
        self.assertTrue(permitted_url("https://boards.greenhouse.io/acme/jobs/1", "greenhouse"))
        self.assertTrue(permitted_url("https://jobs.lever.co/acme/role", "lever"))
        self.assertTrue(permitted_url("https://jobs.eu.lever.co/acme/role", "lever"))
        self.assertTrue(permitted_url("https://jobs.ashbyhq.com/acme/role", "ashby"))
        self.assertTrue(permitted_url("https://nvidia.wd5.myworkdayjobs.com/en-US/Careers", "workday"))
        self.assertTrue(permitted_url("https://careers-example.icims.com/jobs/123", "icims"))
        self.assertTrue(permitted_url("https://jobs.smartrecruiters.com/Acme/123", "smartrecruiters"))
        self.assertTrue(permitted_url("https://www.google.com/recaptcha/api.js", "greenhouse"))

    def test_greenhouse_geocoding_is_allowed_only_on_the_exact_host(self):
        self.assertTrue(permitted_url(
            "https://api-geocode-earth-proxy.greenhouse.io/v1/autocomplete",
            "greenhouse",
            "job-boards.greenhouse.io",
        ))
        self.assertFalse(permitted_url(
            "https://api-geocode-earth-proxy.greenhouse.io/v1/autocomplete",
            "lever",
            "jobs.lever.co",
        ))
        self.assertFalse(permitted_url(
            "https://sub.api-geocode-earth-proxy.greenhouse.io/v1/autocomplete",
            "greenhouse",
            "job-boards.greenhouse.io",
        ))

    def test_registered_ats_provider_hosts_are_available_to_nodriver(self):
        fixtures = [
            ("oracle-taleo", "careers.example.taleo.net"),
            ("successfactors", "jobs.example.successfactors.com"),
            ("bamboohr", "jobs.example.bamboohr.com"),
            ("adp", "jobs.adp.com"),
            ("ukg", "recruiting.ultipro.com"),
            ("jobvite", "jobs.jobvite.com"),
            ("workable", "apply.workable.com"),
            ("jazzhr", "careers.applytojob.com"),
            ("breezyhr", "jobs.example.breezy.hr"),
            ("recruitee", "jobs.example.recruitee.com"),
            ("teamtailor", "jobs.example.teamtailor.com"),
            ("pinpoint", "jobs.example.pinpointhq.com"),
            ("rippling", "ats.rippling.com"),
            ("comeet", "jobs.example.comeet.com"),
            ("personio", "example.jobs.personio.com"),
            ("zoho-recruit", "recruit.zohorecruit.com"),
            ("avature", "careers.example.avature.net"),
            ("phenom", "jobs.phenompeople.com"),
            ("eightfold", "jobs.eightfold.ai"),
            ("clearcompany", "careers.clearcompany.com"),
            ("dayforce", "jobs.dayforcehcm.com"),
            ("paylocity", "recruiting.paylocity.com"),
            ("paycom", "careers.paycom.com"),
            ("careerplug", "jobs.careerplug.com"),
            ("applicantpro", "careers.applicantpro.com"),
            ("jobscore", "careers.jobscore.com"),
            ("fountain", "jobs.fountain.com"),
            ("workstream", "jobs.workstream.us"),
            ("hireology", "jobs.hireology.com"),
            ("bullhorn", "careers.bullhorn.com"),
        ]
        for provider, host in fixtures:
            with self.subTest(provider=provider):
                self.assertIn(provider, PROVIDER_HOSTS)
                self.assertTrue(permitted_url("https://" + host + "/jobs/123", provider))
                self.assertFalse(permitted_url("https://" + host + ".attacker.invalid/jobs/123", provider))

    def test_greenhouse_upload_limits_match_vendor_cap_without_raising_other_ats_limits(self):
        self.assertEqual(upload_limits_for_provider("greenhouse"), (100_000_000, 100_000_000))
        self.assertEqual(upload_limits_for_provider("lever"), (10 * 1024 * 1024, 30 * 1024 * 1024))
        self.assertEqual(upload_limits_for_provider("custom"), (10 * 1024 * 1024, 30 * 1024 * 1024))

    def test_custom_employer_hosts_are_exact_and_public_only(self):
        with mock.patch('browser_worker.is_public_hostname', return_value=True):
            self.assertTrue(permitted_url('https://careers.acme.com/jobs/123', 'custom', 'careers.acme.com'))
            self.assertFalse(permitted_url('https://other.acme.com/jobs/123', 'custom', 'careers.acme.com'))
            self.assertFalse(permitted_url('https://careers.acme.com.attacker.example/jobs/123', 'custom', 'careers.acme.com'))
        with mock.patch('browser_worker.is_public_hostname', return_value=False):
            self.assertFalse(permitted_url('https://careers.acme.com/jobs/123', 'custom', 'careers.acme.com'))
        self.assertFalse(permitted_url('https://www.indeed.com/viewjob/123', 'custom', 'www.indeed.com'))

    def test_employer_apply_redirects_allow_only_recognized_ats_hosts(self):
        with mock.patch('browser_worker.is_public_hostname', return_value=True):
            self.assertTrue(permitted_url('https://jobs.lever.co/acme/role', 'custom', 'careers.acme.com'))
            self.assertTrue(permitted_url('https://jobs.ashbyhq.com/acme/role', 'greenhouse'))
            self.assertFalse(permitted_url('https://apply.attacker.example/acme/role', 'custom', 'careers.acme.com'))
            self.assertFalse(permitted_url('https://www.indeed.com/viewjob/123', 'custom', 'careers.acme.com'))

    def test_public_hostname_rejects_private_and_reserved_dns_answers(self):
        with mock.patch('browser_worker.socket.getaddrinfo', return_value=[(socket.AF_INET, socket.SOCK_STREAM, 6, '', ('93.184.216.34', 0))]):
            self.assertTrue(is_public_hostname('careers.acme.com'))
        with mock.patch('browser_worker.socket.getaddrinfo', return_value=[(socket.AF_INET, socket.SOCK_STREAM, 6, '', ('127.0.0.1', 0))]):
            self.assertFalse(is_public_hostname('careers.acme.com'))
        with mock.patch('browser_worker.socket.getaddrinfo', side_effect=OSError('unresolved')):
            self.assertFalse(is_public_hostname('careers.acme.com'))

    def test_untrusted_hosts_and_url_forms_are_rejected(self):
        values = [
            "http://boards.greenhouse.io/acme/jobs/1",
            "https://boards.greenhouse.io.attacker.example/acme/jobs/1",
            "https://user@boards.greenhouse.io/acme/jobs/1",
            "https://boards.greenhouse.io:8443/acme/jobs/1",
            "https://127.0.0.1/acme/jobs/1",
            "file:///etc/passwd",
        ]
        for value in values:
            with self.subTest(value=value):
                self.assertFalse(permitted_url(value, "greenhouse"))
        self.assertTrue(permitted_url("https://boards.greenhouse.io/acme/jobs/1", "lever"))
        self.assertFalse(permitted_url("https://jobs.ashbyhq.com.attacker.example/acme/job", "ashby"))
        self.assertFalse(permitted_url("https://nvidia.wd5.myworkdayjobs.com:8443/en-US/Careers", "workday"))

    def test_unwraps_falsy_cdp_values(self):
        self.assertIs(unpack_evaluation_result(False), False)
        self.assertEqual(unpack_evaluation_result(0), 0)
        self.assertEqual(unpack_evaluation_result(""), "")
        self.assertIsNone(unpack_evaluation_result(None))

    def test_selector_and_evaluation_callbacks_are_bounded(self):
        self.assertTrue(valid_selector("input[type=password]:visible"))
        self.assertFalse(valid_selector("x" * 513))
        self.assertFalse(valid_selector("input\nbody"))
        self.assertTrue(valid_callback("(element) => element.value"))
        self.assertTrue(valid_callback("(elements) => elements.map((element) => element.id)"))
        self.assertFalse(valid_callback("window.location='https://attacker.example'"))
        selector, visible_only = selector_source("input:visible")
        self.assertEqual(json.loads(selector), "input")
        self.assertTrue(visible_only)
        selector, visible_only = selector_source("input, textarea")
        self.assertEqual(json.loads(selector), "input, textarea")
        self.assertFalse(visible_only)


class ParentWatchdogTests(unittest.IsolatedAsyncioTestCase):
    async def test_worker_stops_when_parent_process_disappears(self):
        stopped = asyncio.Event()
        await asyncio.wait_for(watch_parent(-1, stopped), timeout=1)
        self.assertTrue(stopped.is_set())


class BrowserWorkerTests(unittest.TestCase):
    def test_stopping_browser_preserves_profile_for_encrypted_parent_snapshot(self):
        worker = BrowserWorker()
        with tempfile.TemporaryDirectory() as root:
            profile = Path(root) / "profile"
            profile.mkdir(mode=0o700)
            worker.profile_dir = str(profile)
            asyncio.run(worker._stop())
            self.assertTrue(profile.exists())

    def test_health_does_not_import_or_launch_nodriver(self):
        result = asyncio.run(BrowserWorker().handle({"op": "health"}))
        self.assertEqual(result, {"active": False})

    def test_pause_blocks_automation_but_keeps_session_inspectable_and_resumable(self):
        worker = BrowserWorker()
        worker.browser = SimpleNamespace(stopped=False)
        worker.tab = SimpleNamespace(url="https://boards.greenhouse.io/acme/jobs/1")
        worker.session_id = "01234567-89ab-cdef-0123-456789abcdef"
        worker.provider = "greenhouse"
        request = {"sessionId": worker.session_id}
        self.assertEqual(asyncio.run(worker.handle({"op": "pause", **request})), {"paused": True})
        with self.assertRaisesRegex(ValueError, "paused for manual attention"):
            asyncio.run(worker.handle({"op": "count", **request, "selector": "body"}))
        with self.assertRaisesRegex(ValueError, "paused for manual attention"):
            asyncio.run(worker.handle({"op": "set_files", **request, "selector": "input[type=file]", "files": []}))
        with self.assertRaisesRegex(ValueError, "paused for manual attention"):
            asyncio.run(worker.handle({"op": "scroll", **request, "x": 0, "y": 100}))
        for operation in [
            {"op": "click", "selector": "button", "index": 0},
            {"op": "press", "selector": "input", "index": 0, "key": "ArrowDown"},
            {"op": "type_text", "selector": "input", "index": 0, "value": "query"},
        ]:
            with self.subTest(operation=operation["op"]):
                with self.assertRaisesRegex(ValueError, "paused for manual attention"):
                    asyncio.run(worker.handle({**operation, **request}))
        self.assertTrue(asyncio.run(worker.handle({"op": "status", **request}))["paused"])
        self.assertEqual(asyncio.run(worker.handle({"op": "resume", **request})), {"paused": False})
        self.assertFalse(asyncio.run(worker.handle({"op": "status", **request}))["paused"])

    def test_scroll_restoration_accepts_bounded_coordinates(self):
        worker = BrowserWorker()
        calls = []

        async def evaluate(expression, return_by_value=False):
            calls.append(expression)
            return SimpleNamespace(value=True)

        worker.browser = SimpleNamespace(stopped=False)
        worker.tab = SimpleNamespace(url="https://boards.greenhouse.io/acme/jobs/1", evaluate=evaluate)
        worker.session_id = "01234567-89ab-cdef-0123-456789abcdef"
        result = asyncio.run(worker.handle({"op": "scroll", "sessionId": worker.session_id, "x": 25, "y": 400}))
        self.assertEqual(result, {"scrolled": True})
        self.assertIn("window.scrollTo(25, 400)", calls[0])
        for x, y in [(-1, 0), (0, 200001), (float("inf"), 0), (True, 0)]:
            with self.subTest(x=x, y=y):
                with self.assertRaisesRegex(ValueError, "Invalid employer page scroll position"):
                    asyncio.run(worker.handle({"op": "scroll", "sessionId": worker.session_id, "x": x, "y": y}))

    def test_fill_allows_replacement_only_when_the_exact_current_value_is_confirmed(self):
        worker = BrowserWorker()
        scripts = []

        async def evaluate(script, return_by_value=False):
            scripts.append(script)
            return SimpleNamespace(value=True)

        worker.browser = SimpleNamespace(stopped=False)
        worker.tab = SimpleNamespace(url="https://job-boards.greenhouse.io/embed/job_app", evaluate=evaluate)
        worker.session_id = "01234567-89ab-cdef-0123-456789abcdef"
        worker.provider = "greenhouse"
        result = asyncio.run(worker.handle({
            "op": "fill",
            "sessionId": worker.session_id,
            "selector": "#phone",
            "index": 0,
            "value": "6125550133",
            "expectedCurrentValue": "+1",
        }))
        self.assertEqual(result, {"filled": True})
        self.assertIn('expected = "+1"', scripts[0])
        self.assertIn('current !== String(expected).trim()', scripts[0])
        self.assertIn('current.length > 0', scripts[0])

    def test_trusted_click_and_keyboard_operations_use_bounded_cdp_input(self):
        worker = BrowserWorker()
        calls = []
        scripts = []

        async def evaluate(script, return_by_value=False):
            scripts.append(script)
            if "return {x:" in script:
                return SimpleNamespace(value={"x": 45, "y": 28})
            return SimpleNamespace(value=True)

        async def send(command):
            calls.append(command)

        input_api = SimpleNamespace(
            MouseButton=SimpleNamespace(LEFT="left"),
            dispatch_mouse_event=lambda *args, **kwargs: ("mouse", args, kwargs),
            dispatch_key_event=lambda *args, **kwargs: ("key", args, kwargs),
            insert_text=lambda value: ("text", value),
        )
        nodriver = ModuleType("nodriver")
        nodriver.cdp = SimpleNamespace(input_=input_api)
        worker.browser = SimpleNamespace(stopped=False)
        worker.tab = SimpleNamespace(
            url="https://boards.greenhouse.io/acme/jobs/1",
            evaluate=evaluate,
            send=send,
        )
        worker.session_id = "01234567-89ab-cdef-0123-456789abcdef"
        worker.provider = "greenhouse"

        with mock.patch.dict(sys.modules, {"nodriver": nodriver}):
            clicked = asyncio.run(worker.handle({
                "op": "click",
                "sessionId": worker.session_id,
                "selector": '[role="option"]',
                "index": 2,
            }))
            pressed = asyncio.run(worker.handle({
                "op": "press",
                "sessionId": worker.session_id,
                "selector": '[role="combobox"]',
                "index": 0,
                "key": "ArrowDown",
            }))

        self.assertEqual(clicked, {"clicked": True})
        self.assertEqual(pressed, {"pressed": True})
        self.assertEqual(len(calls), 5)
        self.assertIn("getBoundingClientRect", scripts[0])
        self.assertIn("document.activeElement === el", scripts[1])

    def test_trusted_text_entry_requires_an_empty_enabled_control(self):
        worker = BrowserWorker()
        scripts = []
        calls = []

        async def evaluate(script, return_by_value=False):
            scripts.append(script)
            return SimpleNamespace(value=True)

        async def send(command):
            calls.append(command)

        input_api = SimpleNamespace(insert_text=lambda value: ("text", value))
        nodriver = ModuleType("nodriver")
        nodriver.cdp = SimpleNamespace(input_=input_api)
        worker.browser = SimpleNamespace(stopped=False)
        worker.tab = SimpleNamespace(
            url="https://boards.greenhouse.io/acme/jobs/1",
            evaluate=evaluate,
            send=send,
        )
        worker.session_id = "01234567-89ab-cdef-0123-456789abcdef"
        worker.provider = "greenhouse"

        with mock.patch.dict(sys.modules, {"nodriver": nodriver}):
            result = asyncio.run(worker.handle({
                "op": "type_text",
                "sessionId": worker.session_id,
                "selector": '[role="combobox"]',
                "index": 0,
                "value": "Minneapolis, MN",
            }))

        self.assertEqual(result, {"typed": True})
        self.assertIn("'value' in el", scripts[0])
        self.assertIn("supportsText", scripts[0])
        self.assertIn("current !== String(expected).trim()", scripts[0])
        self.assertEqual(calls, [("text", "Minneapolis, MN")])

    def test_trusted_text_entry_supports_contenteditable_and_aria_text_with_exact_repair_value(self):
        worker = BrowserWorker()
        scripts = []
        calls = []

        async def evaluate(script, return_by_value=False):
            scripts.append(script)
            return SimpleNamespace(value=True)

        async def send(command):
            calls.append(command)

        input_api = SimpleNamespace(insert_text=lambda value: ("text", value))
        nodriver = ModuleType("nodriver")
        nodriver.cdp = SimpleNamespace(input_=input_api)
        worker.browser = SimpleNamespace(stopped=False)
        worker.tab = SimpleNamespace(
            url="https://jobs.example.test/application",
            evaluate=evaluate,
            send=send,
        )
        worker.session_id = "01234567-89ab-cdef-0123-456789abcdef"
        worker.provider = "custom"

        with mock.patch.dict(sys.modules, {"nodriver": nodriver}):
            result = asyncio.run(worker.handle({
                "op": "type_text",
                "sessionId": worker.session_id,
                "selector": '[role="textbox"]',
                "index": 0,
                "value": "Updated response",
                "expectedCurrentValue": "Previous response",
            }))

        self.assertEqual(result, {"typed": True})
        self.assertIn("el.isContentEditable", scripts[0])
        self.assertIn("['textbox','searchbox','spinbutton'].includes(role)", scripts[0])
        self.assertIn('expected = "Previous response"', scripts[0])
        self.assertEqual(calls, [("text", "Updated response")])

    def test_text_entry_rejects_existing_custom_value_without_exact_repair_approval(self):
        worker = BrowserWorker()
        scripts = []
        calls = []

        async def evaluate(script, return_by_value=False):
            scripts.append(script)
            return SimpleNamespace(value=False)

        async def send(command):
            calls.append(command)

        input_api = SimpleNamespace(insert_text=lambda value: ("text", value))
        nodriver = ModuleType("nodriver")
        nodriver.cdp = SimpleNamespace(input_=input_api)
        worker.browser = SimpleNamespace(stopped=False)
        worker.tab = SimpleNamespace(
            url="https://jobs.example.test/application",
            evaluate=evaluate,
            send=send,
        )
        worker.session_id = "01234567-89ab-cdef-0123-456789abcdef"
        worker.provider = "custom"

        with mock.patch.dict(sys.modules, {"nodriver": nodriver}):
            with self.assertRaisesRegex(ValueError, "populated, changed, or cannot receive text"):
                asyncio.run(worker.handle({
                    "op": "type_text",
                    "sessionId": worker.session_id,
                    "selector": '[role="textbox"]',
                    "index": 0,
                    "value": "Replacement",
                }))

        self.assertIn("current.length > 0", scripts[0])
        self.assertEqual(calls, [])

    def test_text_entry_rejects_invalid_or_oversized_expected_values(self):
        worker = BrowserWorker()
        worker.browser = SimpleNamespace(stopped=False)
        worker.tab = SimpleNamespace(url="https://jobs.example.test/application")
        worker.session_id = "01234567-89ab-cdef-0123-456789abcdef"
        worker.provider = "custom"
        for expected in [7, "x" * (MAX_FIELD_BYTES + 1)]:
            with self.subTest(expected_type=type(expected).__name__):
                with self.assertRaisesRegex(ValueError, "Invalid browser text input"):
                    asyncio.run(worker.handle({
                        "op": "type_text",
                        "sessionId": worker.session_id,
                        "selector": '[role="textbox"]',
                        "index": 0,
                        "value": "safe",
                        "expectedCurrentValue": expected,
                    }))

    def test_control_a_dispatches_a_bounded_modifier_sequence(self):
        worker = BrowserWorker()
        calls = []
        scripts = []

        async def evaluate(script, return_by_value=False):
            scripts.append(script)
            return SimpleNamespace(value=True)

        async def send(command):
            calls.append(command)

        input_api = SimpleNamespace(
            dispatch_key_event=lambda *args, **kwargs: ("key", args, kwargs)
        )
        nodriver = ModuleType("nodriver")
        nodriver.cdp = SimpleNamespace(input_=input_api)
        worker.browser = SimpleNamespace(stopped=False)
        worker.tab = SimpleNamespace(
            url="https://jobs.example.test/application",
            evaluate=evaluate,
            send=send,
        )
        worker.session_id = "01234567-89ab-cdef-0123-456789abcdef"
        worker.provider = "custom"

        with mock.patch.dict(sys.modules, {"nodriver": nodriver}):
            result = asyncio.run(worker.handle({
                "op": "press",
                "sessionId": worker.session_id,
                "selector": '[role="textbox"]',
                "index": 0,
                "key": "Control+A",
            }))

        self.assertEqual(result, {"pressed": True})
        self.assertIn("document.activeElement === el", scripts[0])
        self.assertEqual(len(calls), 4)
        self.assertEqual(calls[0][2]["windows_virtual_key_code"], 17)
        self.assertEqual(calls[1][2]["windows_virtual_key_code"], 65)
        self.assertEqual(calls[1][2]["modifiers"], 2)

    def test_keyboard_operation_rejects_unapproved_keys(self):
        worker = BrowserWorker()
        worker.browser = SimpleNamespace(stopped=False)
        worker.tab = SimpleNamespace(url="https://boards.greenhouse.io/acme/jobs/1")
        worker.session_id = "01234567-89ab-cdef-0123-456789abcdef"
        worker.provider = "greenhouse"
        with mock.patch.dict(sys.modules, {"nodriver": None}):
            with self.assertRaisesRegex(ValueError, "Invalid browser keyboard input"):
                asyncio.run(worker.handle({
                    "op": "press",
                    "sessionId": worker.session_id,
                    "selector": "input",
                    "index": 0,
                    "key": "Delete",
                }))

    def test_document_upload_rejects_paths_outside_temporary_storage(self):
        worker = BrowserWorker()
        worker.browser = SimpleNamespace()
        worker.tab = SimpleNamespace()
        worker.session_id = "01234567-89ab-cdef-0123-456789abcdef"
        worker.provider = "greenhouse"
        outside = str(Path(__file__).resolve())
        with self.assertRaisesRegex(ValueError, "private temporary upload area"):
            asyncio.run(worker.handle({
                "op": "set_files",
                "sessionId": worker.session_id,
                "selector": "input[type=file]",
                "index": 0,
                "files": [outside],
            }))

    def test_unknown_operation_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "Unsupported browser IPC operation"):
            asyncio.run(BrowserWorker().handle({"op": "unknown"}))


class LocalIpcTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.directory = tempfile.TemporaryDirectory()
        os.chmod(self.directory.name, 0o700)
        self.socket_path = str(Path(self.directory.name) / "worker.sock")
        self.token = "a" * 43
        self.worker = BrowserWorker()
        self.server = await asyncio.start_unix_server(
            lambda reader, writer: serve_client(reader, writer, self.worker, self.token),
            path=self.socket_path,
            limit=2 * 1024 * 1024 + 1,
        )
        os.chmod(self.socket_path, 0o600)

    async def asyncTearDown(self):
        self.server.close()
        await self.server.wait_closed()
        self.directory.cleanup()

    async def exchange(self, request):
        reader, writer = await asyncio.open_unix_connection(self.socket_path)
        writer.write((json.dumps(request) + "\n").encode("utf-8"))
        await writer.drain()
        response = json.loads(await reader.readline())
        writer.close()
        await writer.wait_closed()
        return response

    async def test_authenticated_versioned_health_request(self):
        result = await self.exchange({
            "v": 1, "id": "request-1", "token": self.token, "op": "health"
        })
        self.assertEqual(result, {
            "v": 1, "id": "request-1", "ok": True, "result": {"active": False}
        })

    async def test_wrong_token_is_rejected_without_echoing_it(self):
        token = "do-not-echo-this-token"
        result = await self.exchange({
            "v": 1, "id": "request-2", "token": token, "op": "health"
        })
        self.assertFalse(result["ok"])
        self.assertNotIn(token, json.dumps(result))

    async def test_unknown_protocol_version_is_rejected(self):
        result = await self.exchange({
            "v": 2, "id": "request-3", "token": self.token, "op": "health"
        })
        self.assertFalse(result["ok"])
        self.assertEqual(result["error"], "The browser worker rejected an invalid request.")
        self.assertNotIn("Unsupported local IPC protocol version", json.dumps(result))


if __name__ == "__main__":
    unittest.main()

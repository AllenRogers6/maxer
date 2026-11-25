from __future__ import annotations

import argparse
import asyncio
import hmac
import ipaddress
import json
import math
import os
import re
import signal
import shutil
import socket
import stat
import struct
import tempfile
import sys
import traceback
from typing import Any
from urllib.parse import urlsplit

MAX_MESSAGE_BYTES = 2 * 1024 * 1024
MAX_SELECTOR_BYTES = 512
MAX_EVALUATION_BYTES = 24 * 1024
MAX_FIELD_BYTES = 8192
MAX_UPLOAD_FILE_BYTES = 10 * 1024 * 1024
MAX_UPLOAD_TOTAL_BYTES = 30 * 1024 * 1024
MAX_GREENHOUSE_UPLOAD_FILE_BYTES = 100_000_000
MAX_GREENHOUSE_UPLOAD_TOTAL_BYTES = 100_000_000
PROVIDER_HOSTS = {
    "greenhouse": {"boards.greenhouse.io", "job-boards.greenhouse.io", "boards.eu.greenhouse.io", "job-boards.eu.greenhouse.io", "job-boards.cdn.greenhouse.io"},
    "lever": {"jobs.lever.co", "jobs.eu.lever.co"},
    "ashby": {"jobs.ashbyhq.com"},
    "workday": {"myworkdayjobs.com", "myworkdaysite.com"},
    "icims": {"icims.com"},
    "smartrecruiters": {"jobs.smartrecruiters.com", "careers.smartrecruiters.com"},
    "oracle-taleo": {"taleo.net", "oraclecloud.com"},
    "successfactors": {"successfactors.com"},
    "bamboohr": {"bamboohr.com"},
    "adp": {"adp.com"},
    "ukg": {"ultipro.com", "ukg.com"},
    "jobvite": {"jobvite.com"},
    "workable": {"workable.com"},
    "jazzhr": {"jazz.co", "applytojob.com"},
    "breezyhr": {"breezy.hr"},
    "recruitee": {"recruitee.com"},
    "teamtailor": {"teamtailor.com"},
    "pinpoint": {"pinpointhq.com"},
    "rippling": {"rippling.com"},
    "comeet": {"comeet.com"},
    "personio": {"personio.com"},
    "zoho-recruit": {"zohorecruit.com", "zoho.com"},
    "avature": {"avature.net"},
    "phenom": {"phenompeople.com"},
    "eightfold": {"eightfold.ai"},
    "clearcompany": {"clearcompany.com"},
    "dayforce": {"dayforcehcm.com", "dayforce.com"},
    "paylocity": {"paylocity.com"},
    "paycom": {"paycom.com"},
    "careerplug": {"careerplug.com"},
    "applicantpro": {"applicantpro.com"},
    "jobscore": {"jobscore.com"},
    "fountain": {"fountain.com"},
    "workstream": {"workstream.us"},
    "hireology": {"hireology.com"},
    "bullhorn": {"bullhorn.com"},
}
CUSTOM_BLOCKED_HOSTS = {
    "indeed.com",
    "linkedin.com",
    "ziprecruiter.com",
    "glassdoor.com",
    "monster.com",
    "careerbuilder.com",
    "simplyhired.com",
    "dice.com",
    "handshake.com",
    "joinhandshake.com",
}
AUXILIARY_HOSTS = {
    "www.google.com",
    "www.gstatic.com",
    "www.recaptcha.net",
    "recaptcha.net",
    "www.hcaptcha.com",
    "hcaptcha.com",
}
SESSION_ID_RE = re.compile(r"^[0-9a-f-]{36}$")
SELECTOR_REJECT_RE = re.compile(r"[\x00-\x1f]")
CALLBACK_RE = re.compile(r"^(?:async\s*)?(?:function\b|\(?[\w\s,]*\)?\s*=>)", re.S)


def report_exception(event: str, error: BaseException) -> None:
    payload = {
        "event": event[:120],
        "exceptionType": type(error).__name__[:100],
        "traceback": "".join(traceback.format_exception(type(error), error, error.__traceback__))[-12000:],
    }
    try:
        sys.stderr.write("MAXER_DIAGNOSTIC " + json.dumps(payload, separators=(",", ":"), ensure_ascii=True) + "\n")
        sys.stderr.flush()
    except Exception:
        pass


def is_public_hostname(host: str) -> bool:
    try:
        addresses = {record[4][0] for record in socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)}
        return bool(addresses) and all(ipaddress.ip_address(address).is_global for address in addresses)
    except (OSError, ValueError):
        return False


def host_matches_provider(host: str, provider: str, expected_host: str | None = None) -> bool:
    normalized = host.lower()
    if provider == "greenhouse" and normalized == "api-geocode-earth-proxy.greenhouse.io":
        return True
    supported_ats_host = any(
        normalized == domain or normalized.endswith("." + domain)
        for domains in PROVIDER_HOSTS.values()
        for domain in domains
    )
    if supported_ats_host:
        return True
    if provider == "custom":
        blocked = any(normalized == domain or normalized.endswith("." + domain) for domain in CUSTOM_BLOCKED_HOSTS)
        return bool(expected_host and normalized == expected_host.lower() and not blocked)
    return False

def permitted_url(value: str, provider: str, expected_host: str | None = None) -> bool:
    if (provider not in PROVIDER_HOSTS and provider != "custom") or not isinstance(value, str) or len(value) > 2048:
        return False
    try:
        parsed = urlsplit(value)
        host = parsed.hostname.lower() if parsed.hostname else ""
        return (
            parsed.scheme == "https"
            and bool(host)
            and (host_matches_provider(host, provider, expected_host) or host in AUXILIARY_HOSTS)
            and (provider != "custom" or is_public_hostname(host))
            and parsed.username is None
            and parsed.password is None
            and parsed.port is None
        )
    except ValueError:
        return False


def upload_limits_for_provider(provider: str | None) -> tuple[int, int]:
    if provider == "greenhouse":
        return MAX_GREENHOUSE_UPLOAD_FILE_BYTES, MAX_GREENHOUSE_UPLOAD_TOTAL_BYTES
    return MAX_UPLOAD_FILE_BYTES, MAX_UPLOAD_TOTAL_BYTES


def valid_selector(value: Any) -> bool:
    return (
        isinstance(value, str)
        and 0 < len(value.encode("utf-8")) <= MAX_SELECTOR_BYTES
        and SELECTOR_REJECT_RE.search(value) is None
    )


def selector_source(selector: str) -> tuple[str, bool]:
    visible_only = ":visible" in selector
    normalized = selector.replace(":visible", "")
    if not normalized.strip():
        raise ValueError("Invalid browser selector.")
    return json.dumps(normalized), visible_only


def valid_callback(value: Any) -> bool:
    return (
        isinstance(value, str)
        and 0 < len(value.encode("utf-8")) <= MAX_EVALUATION_BYTES
        and CALLBACK_RE.match(value.strip()) is not None
    )


def unpack_evaluation_result(result: Any) -> Any:
    if hasattr(result, "exception"):
        raise ValueError("The browser page rejected a DOM inspection operation.")
    return getattr(result, "value", result)


class BrowserWorker:
    def __init__(self) -> None:
        self.operation_lock = asyncio.Lock()
        self.profile_dir: str | None = None
        self.browser: Any = None
        self.tab: Any = None
        self.session_id: str | None = None
        self.provider: str | None = None
        self.expected_host: str | None = None
        self.paused = False
        self.last_http_status: int | None = None
        self.main_frame_id: str | None = None
        self.geocoding_network_issues: list[str] = []
        self.geocoding_request_ids: dict[str, str] = {}

    def emit_event(self, event_type: str, status: int | None = None) -> None:
        if not isinstance(self.session_id, str) or SESSION_ID_RE.fullmatch(self.session_id) is None:
            return
        if event_type not in {"navigation", "response"}:
            return
        payload: dict[str, Any] = {"sessionId": self.session_id, "type": event_type}
        if event_type == "response":
            if not isinstance(status, int) or status < 100 or status > 599:
                return
            payload["status"] = status
        try:
            sys.stderr.write("MAXER_EVENT " + json.dumps(payload, separators=(",", ":"), ensure_ascii=True) + chr(10))
            sys.stderr.flush()
        except Exception:
            pass

    async def _stop(self) -> None:
        browser, self.browser = self.browser, None
        self.tab = None
        self.session_id = None
        self.provider = None
        self.expected_host = None
        self.paused = False
        self.main_frame_id = None
        self.last_http_status = None
        if browser is not None:
            try:
                result = browser.stop()
                if asyncio.iscoroutine(result):
                    await asyncio.wait_for(result, timeout=5)
            except Exception:
                pass
            process = getattr(browser, "_process", None)
            if process is not None and process.returncode is None:
                try:
                    process.terminate()
                    await asyncio.wait_for(process.wait(), timeout=3)
                except (ProcessLookupError, asyncio.TimeoutError):
                    try:
                        process.kill()
                        await asyncio.wait_for(process.wait(), timeout=3)
                    except (ProcessLookupError, asyncio.TimeoutError):
                        pass
    async def _start(self, request: dict[str, Any]) -> dict[str, Any]:
        import nodriver as uc
        from nodriver import cdp

        session_id = request.get("sessionId")
        provider = request.get("provider")
        url = request.get("url")
        expected_host = request.get("expectedHost")
        if not isinstance(session_id, str) or SESSION_ID_RE.fullmatch(session_id) is None:
            raise ValueError("Invalid browser session identifier.")
        if not isinstance(provider, str) or not await asyncio.wait_for(asyncio.to_thread(permitted_url, url, provider, expected_host), timeout=5):
            raise ValueError("The browser destination is not permitted.")
        if self.browser is not None:
            raise ValueError("A browser session is already active.")
        headless = request.get("headless", False)
        if not isinstance(headless, bool):
            raise ValueError("Invalid browser visibility setting.")

        if not self.profile_dir:
            raise RuntimeError('The private browser profile directory is unavailable.')
        try:
            os.makedirs(self.profile_dir, mode=0o700, exist_ok=True)
            os.chmod(self.profile_dir, 0o700)
            browser = await uc.start(
                headless=headless,
                user_data_dir=self.profile_dir,
                expert=False,
                sandbox=True,
            )
            self.browser = browser
            self.tab = browser.main_tab
            self.session_id = session_id
            self.provider = provider
            self.expected_host = expected_host if isinstance(expected_host, str) else None
            self.paused = False
            self.last_http_status = None
            self.main_frame_id = None
            self.geocoding_network_issues = []
            self.geocoding_request_ids = {}
            tab = self.tab
            async def on_frame_navigated(event: Any) -> None:
                try:
                    frame = event.frame
                    if getattr(frame, "parent_id", None) is None:
                        self.main_frame_id = str(frame.id)
                        self.emit_event("navigation")
                except Exception:
                    pass

            async def on_request_will_be_sent(event: Any) -> None:
                try:
                    frame_id = str(getattr(event, "frame_id", ""))
                    resource_type = str(getattr(event, "type_", "")).lower().rsplit(".", 1)[-1]
                    if resource_type == "document" and frame_id and (
                        self.main_frame_id is None or frame_id == self.main_frame_id
                    ):
                        self.last_http_status = None
                        if self.main_frame_id is None:
                            self.main_frame_id = frame_id
                except Exception:
                    pass

            async def on_response(event: Any) -> None:
                try:
                    response = event.response
                    host = urlsplit(response.url).hostname
                    if host and provider == "greenhouse" and host.lower() == "api-geocode-earth-proxy.greenhouse.io":
                        request_id = str(event.request_id)
                        method = self.geocoding_request_ids.pop(request_id, "OTHER")
                        mime_type = str(getattr(response, "mime_type", "")).split(";", 1)[0].strip().lower()
                        safe_mime = mime_type if re.fullmatch(r"[a-z0-9.+-]+/[a-z0-9.+-]+", mime_type) else "unknown"
                        headers = getattr(response, "headers", {}) or {}
                        raw_length = headers.get("content-length", headers.get("Content-Length", ""))
                        try:
                            length = int(raw_length)
                            length_label = " bytes=" + str(length) if 0 < length <= 10_000_000 else ""
                        except (TypeError, ValueError):
                            length_label = ""
                        self.geocoding_network_issues.append(
                            method + " HTTP " + str(int(response.status)) + " " + safe_mime + length_label
                        )
                        self.geocoding_network_issues = self.geocoding_network_issues[-5:]
                    resource_type = str(getattr(event, "type_", "")).lower().rsplit(".", 1)[-1]
                    frame_id = str(getattr(event, "frame_id", ""))
                    if resource_type == "document" and frame_id and (
                        self.main_frame_id is None or frame_id == self.main_frame_id
                    ):
                        self.main_frame_id = frame_id
                        self.last_http_status = int(response.status) if host and host_matches_provider(host, provider, self.expected_host) else None
                        self.emit_event("response", int(response.status))
                    elif resource_type in {"xhr", "fetch"}:
                        self.emit_event("response", int(response.status))
                except Exception:
                    pass

            async def on_loading_failed(event: Any) -> None:
                try:
                    request_id = str(event.request_id)
                    if request_id in self.geocoding_request_ids:
                        method = self.geocoding_request_ids.pop(request_id, "OTHER")
                        error = str(getattr(event, "error_text", ""))
                        safe_error = error if re.fullmatch(r"[A-Z0-9_:-]{1,80}", error, re.IGNORECASE) else "NETWORK_FAILURE"
                        self.geocoding_network_issues.append(method + " " + safe_error)
                        self.geocoding_network_issues = self.geocoding_network_issues[-5:]
                except Exception:
                    pass

            tab.add_handler(cdp.page.FrameNavigated, on_frame_navigated)
            tab.add_handler(cdp.network.RequestWillBeSent, on_request_will_be_sent)
            tab.add_handler(cdp.network.ResponseReceived, on_response)
            tab.add_handler(cdp.network.LoadingFailed, on_loading_failed)
            await tab.send(cdp.page.enable())
            await tab.send(cdp.network.enable())
            await browser.send(cdp.browser.set_download_behavior(behavior='deny'))
            await tab.send(cdp.network.set_bypass_service_worker(True))
            await tab.send(cdp.network.set_blocked_ur_ls(urls=['ws://*', 'wss://*']))

            async def on_target_created(event: Any) -> None:
                target = event.target_info
                if target.type_ == 'page' and target.target_id != tab.target.target_id:
                    await browser.send(cdp.target.close_target(target.target_id))

            browser.add_handler(cdp.target.TargetCreated, on_target_created)
            await browser.send(cdp.target.set_discover_targets(discover=True))

            async def on_request(event: Any) -> None:
                request_id = str(event.request_id)
                try:
                    request_host = urlsplit(event.request.url).hostname or ""
                    is_geocoding = provider == "greenhouse" and request_host.lower() == "api-geocode-earth-proxy.greenhouse.io"
                    allowed = await asyncio.wait_for(asyncio.to_thread(permitted_url, event.request.url, provider, self.expected_host), timeout=5)
                except TimeoutError:
                    allowed = False
                    is_geocoding = False
                if allowed:
                    if is_geocoding:
                        method = str(getattr(event.request, "method", "OTHER")).upper()
                        self.geocoding_request_ids[request_id] = method if method in {"GET", "POST", "OPTIONS", "HEAD"} else "OTHER"
                    await tab.send(cdp.fetch.continue_request(event.request_id))
                else:
                    if is_geocoding:
                        method = str(getattr(event.request, "method", "OTHER")).upper()
                        safe_method = method if method in {"GET", "POST", "OPTIONS", "HEAD"} else "OTHER"
                        self.geocoding_network_issues.append(safe_method + " BLOCKED_BY_POLICY")
                        self.geocoding_network_issues = self.geocoding_network_issues[-5:]
                    await tab.send(
                        cdp.fetch.fail_request(
                            event.request_id,
                            error_reason=cdp.network.ErrorReason.BLOCKED_BY_CLIENT,
                        )
                    )

            tab.add_handler(cdp.fetch.RequestPaused, on_request)
            await tab.send(
                cdp.fetch.enable(
                    patterns=[
                        cdp.fetch.RequestPattern(
                            url_pattern="*",
                            request_stage=cdp.fetch.RequestStage.REQUEST,
                        )
                    ]
                )
            )
            await tab.get(url)
            return {"active": True, "url": str(tab.url)}
        except Exception:
            await self._stop()
            raise

    def _require_session(self, request: dict[str, Any]) -> Any:
        session_id = request.get("sessionId")
        if (
            self.tab is None
            or self.browser is None
            or not isinstance(session_id, str)
            or session_id != self.session_id
        ):
            raise ValueError("The browser session is not active.")
        return self.tab

    async def handle(self, request: dict[str, Any]) -> dict[str, Any]:
        async with self.operation_lock:
            return await self._handle(request)

    async def _handle(self, request: dict[str, Any]) -> dict[str, Any]:
        op = request.get("op")
        if op == "health":
            return {"active": self.tab is not None}
        if op == "start":
            return await self._start(request)
        if op == "stop":
            self._require_session(request)
            await self._stop()
            return {"stopped": True}
        if op == "status":
            tab = self._require_session(request)
            if self.browser.stopped:
                await self._stop()
                return {"active": False, "url": "", "paused": False}
            return {"active": True, "url": str(tab.url), "paused": self.paused}
        if op == "navigate":
            tab = self._require_session(request)
            if self.paused:
                raise ValueError("Browser assistance is paused for manual attention.")
            url = request.get("url")
            try:
                allowed = await asyncio.wait_for(
                    asyncio.to_thread(permitted_url, url, self.provider, self.expected_host),
                    timeout=5,
                )
            except TimeoutError:
                allowed = False
            if not allowed:
                raise ValueError("The browser destination is not permitted.")
            await tab.get(url)
            return {"url": str(tab.url)}
        if op == "pause":
            self._require_session(request)
            self.paused = True
            return {"paused": True}
        if op == "resume":
            self._require_session(request)
            self.paused = False
            return {"paused": False}
        if op == "inspect":
            tab = self._require_session(request)
            result = await tab.evaluate(
                "JSON.stringify((() => { const visible = el => { const s=getComputedStyle(el), r=el.getBoundingClientRect(); return r.width>=120 && r.height>=50 && el.getClientRects().length>0 && s.visibility!=='hidden' && s.display!=='none' && el.getAttribute('aria-hidden')!=='true' && !el.closest('[aria-hidden=true]'); }; const captchaChallengeVisible=Array.from(document.querySelectorAll('iframe')).some(frame => { if(!visible(frame)) return false; const src=frame.getAttribute('src')||'', title=frame.getAttribute('title')||''; return /recaptcha.*bframe|hcaptcha.*(?:challenge|frame=challenge)|challenges.cloudflare.com.*turnstile/i.test(src) || /captcha challenge|human verification/i.test(title); }); const otpInputVisible=Array.from(document.querySelectorAll('input')).some(input => { if(input.getClientRects().length===0 || getComputedStyle(input).visibility==='hidden' || getComputedStyle(input).display==='none' || input.closest('[aria-hidden=true]')) return false; if((input.getAttribute('autocomplete')||'').toLowerCase()==='one-time-code') return true; const hint=[input.getAttribute('aria-label'),input.getAttribute('name'),input.id,input.getAttribute('placeholder')].filter(Boolean).join(' '); return /one[- ]?time|verification|security|authentication|authenticator|passcode|(^|[^a-z])otp([^a-z]|$)/i.test(hint) && ['text','tel','number'].includes(input.type) && input.maxLength>=4 && input.maxLength<=8; }); return {title:document.title,text:(document.body?.innerText||'').slice(0,8000),verificationSignals:{captchaChallengeVisible,otpInputVisible}}; })())",
                return_by_value=True,
            )
            payload = json.loads(unpack_evaluation_result(result) or "{}")
            signals = payload.get("verificationSignals", {})
            return {
                "url": str(tab.url),
                "title": str(payload.get("title", ""))[:300],
                "text": str(payload.get("text", ""))[:8000],
                "httpStatus": self.last_http_status,
                "geocodingNetworkIssues": self.geocoding_network_issues[-5:],
                "verificationSignals": {
                    "captchaChallengeVisible": signals.get("captchaChallengeVisible") is True,
                    "otpInputVisible": signals.get("otpInputVisible") is True,
                },
            }
        if op == "scroll":
            tab = self._require_session(request)
            if self.paused:
                raise ValueError("Browser assistance is paused for manual attention.")
            x = request.get("x")
            y = request.get("y")
            if (
                not isinstance(x, (int, float)) or isinstance(x, bool) or not math.isfinite(x)
                or not isinstance(y, (int, float)) or isinstance(y, bool) or not math.isfinite(y)
                or not 0 <= x <= 200000 or not 0 <= y <= 200000
            ):
                raise ValueError("Invalid employer page scroll position.")
            await tab.evaluate("window.scrollTo(" + str(x) + ", " + str(y) + "); true", return_by_value=True)
            return {"scrolled": True}
        if op in {"count", "evaluate", "fill", "select_option", "set_files", "click", "press", "type_text"} and self.paused:
            raise ValueError("Browser assistance is paused for manual attention.")
        if op == "count":
            tab = self._require_session(request)
            selector = request.get("selector")
            if not valid_selector(selector):
                raise ValueError("Invalid browser selector.")
            selector_json, visible_only = selector_source(selector)
            script = (
                "(() => { const all = Array.from(document.querySelectorAll(" + selector_json + ")); "
                "const selected = " + ("all.filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none')" if visible_only else "all") + "; "
                "return selected.length; })()"
            )
            result = await tab.evaluate(script, return_by_value=True)
            return {"count": int(unpack_evaluation_result(result) or 0)}
        if op == "evaluate":
            tab = self._require_session(request)
            selector = request.get("selector")
            expression = request.get("expression")
            mode = request.get("mode")
            if not valid_selector(selector) or not valid_callback(expression) or mode not in {"one", "all"}:
                raise ValueError("Invalid browser inspection request.")
            index = request.get("index", 0)
            if not isinstance(index, int) or isinstance(index, bool) or index < 0 or index > 1000:
                raise ValueError("Invalid browser element index.")
            selector_json, visible_only = selector_source(selector)
            callback = expression.strip()
            try:
                argument_json = json.dumps(request.get("argument"), ensure_ascii=True, separators=(",", ":"), allow_nan=False)
            except (TypeError, ValueError):
                raise ValueError("Invalid browser evaluation argument.")
            if len(argument_json.encode("utf-8")) > MAX_FIELD_BYTES:
                raise ValueError("Browser evaluation argument exceeds the size limit.")
            filter_expression = (
                "all.filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none')"
                if visible_only else "all"
            )
            if mode == "all":
                script = (
                    "(() => { const all = Array.from(document.querySelectorAll(" + selector_json + ")); "
                    "const selected = " + filter_expression + "; return (" + callback + ")(selected, " + argument_json + "); })()"
                )
            else:
                script = (
                    "(() => { const all = Array.from(document.querySelectorAll(" + selector_json + ")); "
                    "const selected = " + filter_expression + "; const element = selected[" + str(index) + "]; "
                    "if (!element) return null; return (" + callback + ")(element, " + argument_json + "); })()"
                )
            result = await tab.evaluate(script, return_by_value=True)
            return {"value": unpack_evaluation_result(result)}
        if op == "click":
            tab = self._require_session(request)
            selector = request.get("selector")
            index = request.get("index", 0)
            if (
                not valid_selector(selector)
                or not isinstance(index, int)
                or isinstance(index, bool)
                or index < 0
                or index > 1000
            ):
                raise ValueError("Invalid browser click request.")
            from nodriver import cdp
            selector_json, visible_only = selector_source(selector)
            filter_expression = (
                "all.filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none')"
                if visible_only else "all"
            )
            script = (
                "(() => { const all = Array.from(document.querySelectorAll(" + selector_json + ")); "
                "const selected = " + filter_expression + "; const el = selected[" + str(index) + "]; "
                "if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return null; "
                "el.scrollIntoView({block:'center',inline:'center'}); "
                "const r = el.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) return null; "
                "return {x:r.left + r.width / 2, y:r.top + r.height / 2}; })()"
            )
            coordinates = await tab.evaluate(script, return_by_value=True)
            point = unpack_evaluation_result(coordinates)
            if not isinstance(point, dict):
                raise ValueError("The selected browser control is not visible or enabled.")
            x = float(point.get("x", -1))
            y = float(point.get("y", -1))
            if not math.isfinite(x) or not math.isfinite(y) or x < 0 or y < 0:
                raise ValueError("The selected browser control has invalid click coordinates.")
            await tab.send(cdp.input_.dispatch_mouse_event("mouseMoved", x, y))
            await tab.send(cdp.input_.dispatch_mouse_event("mousePressed", x, y, button=cdp.input_.MouseButton.LEFT, click_count=1))
            await tab.send(cdp.input_.dispatch_mouse_event("mouseReleased", x, y, button=cdp.input_.MouseButton.LEFT, click_count=1))
            return {"clicked": True}

        if op == "type_text":
            tab = self._require_session(request)
            selector = request.get("selector")
            value = request.get("value")
            expected_current_value = request.get("expectedCurrentValue")
            index = request.get("index", 0)
            if (
                not valid_selector(selector)
                or not isinstance(value, str)
                or not value
                or len(value.encode("utf-8")) > MAX_FIELD_BYTES
                or (expected_current_value is not None and (
                    not isinstance(expected_current_value, str)
                    or len(expected_current_value.encode("utf-8")) > MAX_FIELD_BYTES
                ))
                or not isinstance(index, int)
                or isinstance(index, bool)
                or index < 0
                or index > 1000
            ):
                raise ValueError("Invalid browser text input.")
            selector_json, visible_only = selector_source(selector)
            filter_expression = (
                "all.filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none')"
                if visible_only else "all"
            )
            expected_json = json.dumps(expected_current_value)
            script = (
                "(() => { const all = Array.from(document.querySelectorAll(" + selector_json + ")); "
                "const selected = " + filter_expression + "; const el = selected[" + str(index) + "]; "
                "if (!el || el.disabled || el.readOnly || el.getAttribute('aria-disabled') === 'true' || "
                "el.getAttribute('aria-readonly') === 'true') return false; "
                "const editable = el.isContentEditable || el.getAttribute('contenteditable') === 'true' || "
                "el.getAttribute('contenteditable') === ''; "
                "const role = el.getAttribute('role') || ''; "
                "const supportsText = 'value' in el || editable || ['textbox','searchbox','spinbutton'].includes(role); "
                "if (!supportsText) return false; "
                "const raw = 'value' in el ? el.value : (el.getAttribute('aria-valuetext') || "
                "el.getAttribute('aria-valuenow') || el.innerText || el.textContent || ''); "
                "const current = String(raw).trim(); const expected = " + expected_json + "; "
                "if (expected === null ? current.length > 0 : current !== String(expected).trim()) return false; "
                "el.focus({preventScroll:true}); return document.activeElement === el; })()"
            )
            focused = await tab.evaluate(script, return_by_value=True)
            if unpack_evaluation_result(focused) is not True:
                raise ValueError("The selected browser field is populated, changed, or cannot receive text.")
            from nodriver import cdp
            await tab.send(cdp.input_.insert_text(value))
            return {"typed": True}

        if op == "press":
            tab = self._require_session(request)
            selector = request.get("selector")
            key = request.get("key")
            index = request.get("index", 0)
            key_codes = {"ArrowDown": 40, "ArrowUp": 38, "Enter": 13, "Escape": 27, "Control+A": 0}
            if (
                not valid_selector(selector)
                or key not in key_codes
                or not isinstance(index, int)
                or isinstance(index, bool)
                or index < 0
                or index > 1000
            ):
                raise ValueError("Invalid browser keyboard input.")
            from nodriver import cdp
            selector_json, visible_only = selector_source(selector)
            filter_expression = (
                "all.filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none')"
                if visible_only else "all"
            )
            script = (
                "(() => { const all = Array.from(document.querySelectorAll(" + selector_json + ")); "
                "const selected = " + filter_expression + "; const el = selected[" + str(index) + "]; "
                "if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return false; "
                "el.focus({preventScroll:true}); return document.activeElement === el; })()"
            )
            focused = await tab.evaluate(script, return_by_value=True)
            if unpack_evaluation_result(focused) is not True:
                raise ValueError("The selected browser control could not receive keyboard focus.")
            if key == "Control+A":
                await tab.send(cdp.input_.dispatch_key_event(
                    "keyDown", key="Control", code="ControlLeft", windows_virtual_key_code=17
                ))
                await tab.send(cdp.input_.dispatch_key_event(
                    "keyDown", key="a", code="KeyA", modifiers=2, windows_virtual_key_code=65
                ))
                await tab.send(cdp.input_.dispatch_key_event(
                    "keyUp", key="a", code="KeyA", modifiers=2, windows_virtual_key_code=65
                ))
                await tab.send(cdp.input_.dispatch_key_event(
                    "keyUp", key="Control", code="ControlLeft", windows_virtual_key_code=17
                ))
            else:
                code = key_codes[key]
                await tab.send(cdp.input_.dispatch_key_event("keyDown", key=key, code=key, windows_virtual_key_code=code))
                await tab.send(cdp.input_.dispatch_key_event("keyUp", key=key, code=key, windows_virtual_key_code=code))
            return {"pressed": True}

        if op == "fill":
            tab = self._require_session(request)
            selector = request.get("selector")
            value = request.get("value")
            expected_current_value = request.get("expectedCurrentValue")
            index = request.get("index", 0)
            if (
                not valid_selector(selector)
                or not isinstance(value, str)
                or len(value.encode("utf-8")) > MAX_FIELD_BYTES
                or (expected_current_value is not None and (
                    not isinstance(expected_current_value, str)
                    or len(expected_current_value.encode("utf-8")) > MAX_FIELD_BYTES
                ))
                or not isinstance(index, int)
                or isinstance(index, bool)
                or index < 0
                or index > 1000
            ):
                raise ValueError("Invalid browser field update.")
            selector_json, visible_only = selector_source(selector)
            filter_expression = (
                "all.filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none')"
                if visible_only else "all"
            )
            expected_json = json.dumps(expected_current_value)
            script = (
                "(() => { const all = Array.from(document.querySelectorAll(" + selector_json + ")); "
                "const selected = " + filter_expression + "; const el = selected[" + str(index) + "]; "
                "if (!el || !('value' in el) || el.disabled || el.readOnly) return false; "
                "const current = String(el.value).trim(); const expected = " + expected_json + "; "
                "if (expected === null ? current.length > 0 : current !== String(expected).trim()) return false; "
                "const proto = Object.getPrototypeOf(el); const desc = Object.getOwnPropertyDescriptor(proto, 'value'); "
                "if (!desc || typeof desc.set !== 'function') return false; "
                "desc.set.call(el, " + json.dumps(value) + "); "
                "el.dispatchEvent(new Event('input', {bubbles:true})); "
                "el.dispatchEvent(new Event('change', {bubbles:true})); return true; })()"
            )
            result = await tab.evaluate(script, return_by_value=True)
            if unpack_evaluation_result(result) is not True:
                raise ValueError("The selected browser field is missing, populated, disabled, or read-only.")
            return {"filled": True}

        if op == "set_files":
            tab = self._require_session(request)
            selector = request.get("selector")
            index = request.get("index", 0)
            files = request.get("files")
            if (
                not valid_selector(selector)
                or not isinstance(index, int)
                or isinstance(index, bool)
                or index < 0
                or index > 1000
                or not isinstance(files, list)
                or not 1 <= len(files) <= 10
                or any(not isinstance(path, str) or len(path) > 4096 for path in files)
            ):
                raise ValueError("Invalid employer document upload request.")
            temp_root = os.path.realpath(tempfile.gettempdir())
            max_upload_file_bytes, max_upload_total_bytes = upload_limits_for_provider(self.provider)
            safe_paths: list[str] = []
            total_size = 0
            for raw_path in files:
                if os.path.islink(raw_path):
                    raise ValueError("The temporary upload file is not a regular file.")
                path = os.path.realpath(raw_path)
                try:
                    inside_temp = os.path.commonpath([temp_root, path]) == temp_root
                    info = os.stat(path, follow_symlinks=False)
                except (OSError, ValueError):
                    inside_temp = False
                    info = None
                if not inside_temp or info is None or not stat.S_ISREG(info.st_mode) or info.st_size > max_upload_file_bytes:
                    raise ValueError("An employer upload file is outside the private temporary upload area or exceeds its size limit.")
                total_size += info.st_size
                safe_paths.append(path)
            if total_size > max_upload_total_bytes:
                raise ValueError("The selected employer documents exceed the combined upload limit.")
            from nodriver import cdp
            document = await tab.send(cdp.dom.get_document(depth=-1, pierce=True))
            nodes = await tab.send(cdp.dom.query_selector_all(document.root.node_id, selector))
            if index >= len(nodes):
                raise ValueError("The employer file upload field was not found.")
            target_node = nodes[index]
            state_script = (
                "(() => { const all = Array.from(document.querySelectorAll(" + json.dumps(selector) + ")); "
                "const el = all[" + str(index) + "]; return !!el && el instanceof HTMLInputElement && "
                "el.type === 'file' && !el.disabled && (!el.files || el.files.length === 0) && "
                "(" + str(len(safe_paths)) + " === 1 || el.multiple); })()"
            )
            state = await tab.evaluate(state_script, return_by_value=True)
            if unpack_evaluation_result(state) is not True:
                raise ValueError("The employer upload field is populated, disabled, incompatible, or missing.")
            await tab.send(cdp.dom.set_file_input_files(files=safe_paths, node_id=target_node))
            return {"uploaded": len(safe_paths)}

        if op == "select_option":
            tab = self._require_session(request)
            selector = request.get("selector")
            value = request.get("value")
            index = request.get("index", 0)
            values = value if isinstance(value, list) else [value]
            if (
                not valid_selector(selector)
                or not values
                or len(values) > 20
                or any(not isinstance(item, str) or not item or len(item.encode("utf-8")) > 1024 for item in values)
                or len(set(values)) != len(values)
                or len(json.dumps(value).encode("utf-8")) > MAX_FIELD_BYTES
                or not isinstance(index, int)
                or isinstance(index, bool)
                or index < 0
                or index > 1000
            ):
                raise ValueError("Invalid browser select update.")
            selector_json, visible_only = selector_source(selector)
            filter_expression = (
                "all.filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none')"
                if visible_only else "all"
            )
            script = (
                "(() => { const all = Array.from(document.querySelectorAll(" + selector_json + ")); "
                "const selected = " + filter_expression + "; const el = selected[" + str(index) + "]; "
                "const requested = " + json.dumps(values) + "; "
                "if (!(el instanceof HTMLSelectElement) || el.disabled) return false; "
                "if (el.multiple) { "
                "if (el.selectedOptions.length) return false; "
                "if (!Array.isArray(" + json.dumps(value) + ")) return false; "
                "const matches = requested.map(v => Array.from(el.options).filter(o => o.value === v && !o.disabled)); "
                "if (matches.some(group => group.length !== 1)) return false; "
                "for (const option of el.options) option.selected = requested.includes(option.value); "
                "} else { "
                "if (String(el.value).trim() || Array.isArray(" + json.dumps(value) + ") || requested.length !== 1) return false; "
                "const option = Array.from(el.options).find(item => item.value === requested[0] && !item.disabled); "
                "if (!option) return false; "
                "const proto = Object.getPrototypeOf(el); const desc = Object.getOwnPropertyDescriptor(proto, 'value'); "
                "if (!desc || typeof desc.set !== 'function') return false; desc.set.call(el, requested[0]); "
                "} "
                "el.dispatchEvent(new Event('input', {bubbles:true})); "
                "el.dispatchEvent(new Event('change', {bubbles:true})); return true; })()"
            )
            result = await tab.evaluate(script, return_by_value=True)
            if unpack_evaluation_result(result) is not True:
                raise ValueError("The selected browser option is missing, populated, disabled, or incompatible.")
            return {"selected": True}

        raise ValueError("Unsupported browser IPC operation.")


async def serve_client(reader: asyncio.StreamReader, writer: asyncio.StreamWriter, worker: BrowserWorker, token: str) -> None:
    request_id = ""
    try:
        peer = writer.get_extra_info("socket")
        if peer is not None and hasattr(socket, "SO_PEERCRED"):
            credentials = peer.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, struct.calcsize("3i"))
            _, uid, _ = struct.unpack("3i", credentials)
            if uid != os.getuid():
                raise PermissionError("Local IPC peer identity rejected.")

        raw = await reader.readline()
        if not raw or len(raw) > MAX_MESSAGE_BYTES or not raw.endswith(b"\n"):
            raise ValueError("Invalid local IPC message.")
        request = json.loads(raw)
        if not isinstance(request, dict) or request.get("v") != 1:
            raise ValueError("Unsupported local IPC protocol version.")
        request_id = request.get("id", "")
        if not isinstance(request_id, str) or len(request_id) > 64:
            raise ValueError("Invalid local IPC request identifier.")
        supplied_token = request.get("token")
        if not isinstance(supplied_token, str) or not hmac.compare_digest(supplied_token, token):
            raise PermissionError("Local IPC authentication failed.")
        result = await worker.handle(request)
        response = {"v": 1, "id": request_id, "ok": True, "result": result}
    except ValueError as error:
        report_exception("browser.worker.request_rejected", error)
        response = {"v": 1, "id": request_id, "ok": False, "error": "The browser worker rejected an invalid request."}
    except Exception as error:
        report_exception("browser.worker.request_exception", error)
        response = {"v": 1, "id": request_id, "ok": False, "error": "Browser worker request failed."}
    try:
        encoded = (json.dumps(response, separators=(",", ":"), ensure_ascii=True) + "\n").encode("utf-8")
        if len(encoded) > MAX_MESSAGE_BYTES:
            encoded = (json.dumps({
                "v": 1,
                "id": request_id,
                "ok": False,
                "error": "The browser IPC response is too large.",
            }) + "\n").encode("utf-8")
        writer.write(encoded)
        await writer.drain()
    except Exception:
        pass
    finally:
        writer.close()
        try:
            await writer.wait_closed()
        except Exception:
            pass


async def watch_parent(parent_pid: int, stop_event: asyncio.Event) -> None:
    while not stop_event.is_set():
        if os.getppid() != parent_pid:
            stop_event.set()
            return
        await asyncio.sleep(0.5)


async def run_server(socket_path: str, parent_pid: int) -> None:
    if parent_pid < 2 or os.getppid() != parent_pid:
        raise RuntimeError("The browser worker parent process is not valid.")
    token = os.environ.get("MAXER_BROWSER_WORKER_TOKEN", "")
    if len(token) < 43 or len(token) > 128:
        raise RuntimeError("The browser worker has no valid IPC authentication token.")
    path = os.path.abspath(socket_path)
    parent = os.path.dirname(path)
    parent_info = os.lstat(parent)
    if (
        not stat.S_ISDIR(parent_info.st_mode)
        or parent_info.st_uid != os.getuid()
        or stat.S_IMODE(parent_info.st_mode) & 0o077
    ):
        raise RuntimeError("The browser IPC directory is not private to this user.")
    if os.path.lexists(path):
        raise RuntimeError("The browser IPC socket path already exists.")

    old_umask = os.umask(0o077)
    worker = BrowserWorker()
    worker.profile_dir = os.path.join(parent, 'profile')
    stop_event = asyncio.Event()
    loop = asyncio.get_running_loop()
    for signum in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(signum, stop_event.set)
        except NotImplementedError:
            pass
    server = None
    parent_watch: asyncio.Task[None] | None = None
    try:
        server = await asyncio.start_unix_server(
            lambda reader, writer: serve_client(reader, writer, worker, token),
            path=path,
            limit=MAX_MESSAGE_BYTES + 1,
        )
        os.chmod(path, 0o600)
        parent_watch = asyncio.create_task(watch_parent(parent_pid, stop_event))
        await stop_event.wait()
    finally:
        if parent_watch is not None:
            parent_watch.cancel()
            await asyncio.gather(parent_watch, return_exceptions=True)
        if server is not None:
            server.close()
            await server.wait_closed()
        await worker._stop()
        if worker.profile_dir:
            shutil.rmtree(worker.profile_dir, ignore_errors=True)
        try:
            os.unlink(path)
        except FileNotFoundError:
            pass
        os.umask(old_umask)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--socket", required=True)
    parser.add_argument("--parent-pid", type=int, required=True)
    args = parser.parse_args()
    try:
        import nodriver as uc
        loop = uc.loop()
    except ImportError:
        loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)

    def handle_asyncio_exception(_loop: asyncio.AbstractEventLoop, context: dict[str, Any]) -> None:
        exception = context.get("exception")
        if isinstance(exception, BaseException):
            report_exception("browser.worker.asyncio_unhandled", exception)
        else:
            report_exception("browser.worker.asyncio_unhandled", RuntimeError("An unhandled asyncio task failed."))

    loop.set_exception_handler(handle_asyncio_exception)
    try:
        loop.run_until_complete(run_server(args.socket, args.parent_pid))
    except Exception as error:
        report_exception("browser.worker.runtime_failed", error)
        raise SystemExit(1) from None
    finally:
        try:
            loop.run_until_complete(loop.shutdown_asyncgens())
        except Exception as error:
            report_exception("browser.worker.asyncio_shutdown_failed", error)
        loop.close()


if __name__ == "__main__":
    main()

from __future__ import annotations

import argparse
import asyncio
import hmac
import json
import os
import re
import signal
import shutil
import socket
import stat
import struct
from typing import Any
from urllib.parse import urlsplit

MAX_MESSAGE_BYTES = 2 * 1024 * 1024
MAX_SELECTOR_BYTES = 512
MAX_EVALUATION_BYTES = 24 * 1024
MAX_FIELD_BYTES = 8192
PROVIDER_HOSTS = {
    "greenhouse": {"boards.greenhouse.io", "job-boards.greenhouse.io"},
    "lever": {"jobs.lever.co"},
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


def permitted_url(value: str, provider: str) -> bool:
    if provider not in PROVIDER_HOSTS or not isinstance(value, str) or len(value) > 2048:
        return False
    try:
        parsed = urlsplit(value)
        return (
            parsed.scheme == "https"
            and parsed.hostname is not None
            and parsed.hostname.lower() in PROVIDER_HOSTS[provider] | AUXILIARY_HOSTS
            and parsed.username is None
            and parsed.password is None
            and parsed.port is None
        )
    except ValueError:
        return False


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

    async def _stop(self) -> None:
        browser, self.browser = self.browser, None
        self.tab = None
        self.session_id = None
        self.provider = None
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
        if not isinstance(session_id, str) or SESSION_ID_RE.fullmatch(session_id) is None:
            raise ValueError("Invalid browser session identifier.")
        if not isinstance(provider, str) or not permitted_url(url, provider):
            raise ValueError("The browser destination is not permitted.")
        if self.browser is not None:
            raise ValueError("A browser session is already active.")

        if not self.profile_dir:
            raise RuntimeError('The private browser profile directory is unavailable.')
        try:
            os.makedirs(self.profile_dir, mode=0o700, exist_ok=True)
            os.chmod(self.profile_dir, 0o700)
            browser = await uc.start(
                headless=False,
                user_data_dir=self.profile_dir,
                expert=False,
                sandbox=True,
            )
            self.browser = browser
            self.tab = browser.main_tab
            self.session_id = session_id
            self.provider = provider
            tab = self.tab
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
                if permitted_url(event.request.url, provider):
                    await tab.send(cdp.fetch.continue_request(event.request_id))
                else:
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
                return {"active": False, "url": ""}
            return {"active": True, "url": str(tab.url)}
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
            filter_expression = (
                "all.filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none')"
                if visible_only else "all"
            )
            if mode == "all":
                script = (
                    "(() => { const all = Array.from(document.querySelectorAll(" + selector_json + ")); "
                    "const selected = " + filter_expression + "; return (" + callback + ")(selected); })()"
                )
            else:
                script = (
                    "(() => { const all = Array.from(document.querySelectorAll(" + selector_json + ")); "
                    "const selected = " + filter_expression + "; const element = selected[" + str(index) + "]; "
                    "if (!element) return null; return (" + callback + ")(element); })()"
                )
            result = await tab.evaluate(script, return_by_value=True)
            return {"value": unpack_evaluation_result(result)}
        if op == "fill":
            tab = self._require_session(request)
            selector = request.get("selector")
            value = request.get("value")
            index = request.get("index", 0)
            if (
                not valid_selector(selector)
                or not isinstance(value, str)
                or len(value.encode("utf-8")) > MAX_FIELD_BYTES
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
            script = (
                "(() => { const all = Array.from(document.querySelectorAll(" + selector_json + ")); "
                "const selected = " + filter_expression + "; const el = selected[" + str(index) + "]; "
                "if (!el || !('value' in el) || el.disabled || el.readOnly || String(el.value).trim()) return false; "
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

        if op == "upload":
            tab = self._require_session(request)
            selector = request.get("selector")
            paths = request.get("files")
            index = request.get("index", 0)
            if (
                not valid_selector(selector)
                or not isinstance(paths, list)
                or not 1 <= len(paths) <= 5
                or not isinstance(index, int)
                or isinstance(index, bool)
                or index < 0
                or index > 20
                or not self.profile_dir
            ):
                raise ValueError("Invalid attachment selection.")
            private_root = os.path.realpath(os.path.dirname(self.profile_dir))
            attachment_root = os.path.realpath(os.path.join(private_root, "attachments"))
            if not attachment_root.startswith(private_root + os.sep):
                raise ValueError("The attachment directory is invalid.")
            safe_paths = []
            for candidate in paths:
                if not isinstance(candidate, str) or len(candidate) > 4096:
                    raise ValueError("Invalid attachment path.")
                resolved = os.path.realpath(candidate)
                if not resolved.startswith(attachment_root + os.sep):
                    raise ValueError("Attachment path escaped the private worker directory.")
                info = os.stat(resolved, follow_symlinks=False)
                extension = os.path.splitext(resolved)[1].lower()
                if not stat.S_ISREG(info.st_mode) or info.st_size < 1 or info.st_size > 10 * 1024 * 1024 or extension not in {".pdf", ".docx"}:
                    raise ValueError("Attachment file type or size is not permitted.")
                with open(resolved, "rb") as handle:
                    signature = handle.read(8)
                if (extension == ".pdf" and not signature.startswith(b"%PDF-")) or (extension == ".docx" and not signature.startswith(b"PK\x03\x04")):
                    raise ValueError("Attachment content does not match its file type.")
                safe_paths.append(resolved)
            selector_json, visible_only = selector_source(selector)
            inspect_script = (
                "(() => { const all = Array.from(document.querySelectorAll(" + selector_json + ")); "
                "const selected = " + ("all.filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none')" if visible_only else "all") + "; "
                "const el = selected[" + str(index) + "]; return !!el && el instanceof HTMLInputElement && el.type === 'file' && !el.disabled; })()"
            )
            inspected = await tab.evaluate(inspect_script, return_by_value=True)
            if unpack_evaluation_result(inspected) is not True:
                raise ValueError("The selected attachment field is not a visible enabled file input.")
            visibility_script = (
                "(() => Array.from(document.querySelectorAll(" + selector_json + ")).map((e, i) => "
                "e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && "
                "getComputedStyle(e).display !== 'none' && e instanceof HTMLInputElement && "
                "e.type === 'file' && !e.disabled ? i : -1).filter(i => i >= 0))()"
            )
            visible_indexes = unpack_evaluation_result(
                await tab.evaluate(visibility_script, return_by_value=True)
            )
            if not isinstance(visible_indexes, list) or index >= len(visible_indexes):
                raise ValueError("The selected attachment field could not be found.")
            from nodriver import cdp
            document = await tab.send(cdp.dom.get_document(depth=-1, pierce=True))
            node_ids = await tab.send(cdp.dom.query_selector_all(
                node_id=document.node_id,
                selector=selector.replace(":visible", "")
            ))
            node_index = visible_indexes[index]
            if not isinstance(node_ids, list) or not isinstance(node_index, int) or node_index >= len(node_ids):
                raise ValueError("The selected attachment field could not be found.")
            await tab.send(cdp.dom.set_file_input_files(files=safe_paths, node_id=node_ids[node_index]))
            return {"attached": len(safe_paths)}
        if op == "submit":
            tab = self._require_session(request)
            script = (
                "(() => { const items = Array.from(document.querySelectorAll('button[type=submit],input[type=submit]'))"
                ".filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none'); "
                "if (items.length !== 1 || items[0].disabled) return false; items[0].click(); return true; })()"
            )
            result = await tab.evaluate(script, return_by_value=True)
            if unpack_evaluation_result(result) is not True:
                raise ValueError("Automatic submission requires exactly one visible enabled submit control.")
            return {"clicked": True}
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
        response = {"v": 1, "id": request_id, "ok": False, "error": str(error)[:200]}
    except Exception:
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
    try:
        loop.run_until_complete(run_server(args.socket, args.parent_pid))
    finally:
        loop.run_until_complete(loop.shutdown_asyncgens())
        loop.close()


if __name__ == "__main__":
    main()

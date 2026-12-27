"""Real HTTP/1.1 connections with isolated routing at the socket boundary."""

from __future__ import annotations

import asyncio
import http.client
import socket
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from app.services import safe_remote_fetch as remote
from app.services.safe_http_pool import SafeHTTPConnectionPool


@pytest.fixture
def http_pool(monkeypatch):
    requests = []

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *args):
            pass

        def do_POST(self):
            self.rfile.read(int(self.headers.get("Content-Length", "0")))
            self.do_GET()

        def do_GET(self):
            requests.append((self.path, self.client_address, self.headers.get("Host")))
            if self.path == "/disconnect":
                self.close_connection = True
                return
            if self.path == "/redirect":
                self.send_response(302)
                self.send_header("Location", "https://127.0.0.1/private")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            payload = b"x" * 100 if self.path == "/oversize" else b"ok"
            self.send_response(200)
            self.send_header(
                "Content-Length",
                "100" if self.path == "/truncated" else str(len(payload)),
            )
            if self.path in {"/close", "/truncated"}:
                self.send_header("Connection", "close")
                self.close_connection = True
            self.end_headers()
            self.wfile.write(payload)

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = True
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    original_connection = remote._PinnedHTTPConnection

    class IsolatedConnection(original_connection):
        def connect(self):
            assert self._resolved_ip in {"93.184.216.34", "93.184.216.35"}
            self.sock = socket.socket()
            self.sock.settimeout(self.timeout)
            self.sock.connect(server.server_address)

    pool = SafeHTTPConnectionPool(2, 30)
    monkeypatch.setattr(remote, "safe_http_pool", pool)
    monkeypatch.setattr(remote, "_PinnedHTTPConnection", IsolatedConnection)
    monkeypatch.setattr(
        remote, "_resolve_public_addresses", lambda *args: ["93.184.216.34"]
    )
    try:
        yield pool, requests
    finally:
        pool.close()
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


def fetch(path="/ok", *, host="public.example", **kwargs):
    return remote.request_remote_bytes(
        f"http://{host}{path}",
        allow_http=True,
        max_bytes=10,
        reuse_connections=True,
        timeout=1,
        **kwargs,
    )


@pytest.mark.asyncio
async def test_cancelled_ai_pool_waiter_does_not_send_after_capacity_frees(
    http_pool, monkeypatch,
):
    from app.ai.client import _request_remote_joined

    pool, requests = http_pool
    key = ("http", "occupied.example", 80, "93.184.216.34", "")
    held = [
        pool.acquire(key, lambda: http.client.HTTPConnection("occupied.example"),
                     time.monotonic() + 2)
        for _ in range(pool.maximum)
    ]
    acquiring = asyncio.Event()
    loop = asyncio.get_running_loop()
    acquire = pool.acquire

    def observed_acquire(*args, **kwargs):
        loop.call_soon_threadsafe(acquiring.set)
        return acquire(*args, **kwargs)

    monkeypatch.setattr(pool, "acquire", observed_acquire)
    task = asyncio.create_task(_request_remote_joined(
        "http://public.example/ok", method="POST", body=b"request",
        max_bytes=10, allow_http=True, reuse_connections=True,
        deadline=time.monotonic() + 3,
    ))
    try:
        await asyncio.wait_for(acquiring.wait(), 1)
        task.cancel()
        # Let the caller record cancellation before the worker can acquire.
        await asyncio.sleep(0)
        await asyncio.sleep(0)
        assert requests == []
    finally:
        for connection, _, generation in held:
            pool.release(key, connection, generation, reusable=False)
        with pytest.raises(asyncio.CancelledError):
            await asyncio.wait_for(task, 2)

    assert requests == []
    assert pool.snapshot()["open"] == 0
    assert await asyncio.to_thread(fetch) == remote.RemoteResponse(
        status=200, data=b"ok", content_type="", final_url="http://public.example/ok",
    )


def test_completed_responses_reuse_the_same_socket(http_pool):
    pool, requests = http_pool
    assert fetch().data == fetch().data == b"ok"
    assert requests[0][1] == requests[1][1]
    assert requests[0][2] == "public.example"
    assert pool.snapshot()["reused"] == 1
    assert pool.snapshot()["idle"] == 1


def test_host_credential_and_validated_ip_partition_reuse(http_pool, monkeypatch):
    pool, requests = http_pool
    fetch(headers={"Authorization": str(1)})
    fetch(headers={"Authorization": str(2)})
    fetch(host="second.example", headers={"Authorization": str(2)})
    monkeypatch.setattr(
        remote, "_resolve_public_addresses", lambda *args: ["93.184.216.35"]
    )
    fetch(host="second.example", headers={"Authorization": str(2)})
    assert len({entry[1] for entry in requests}) == 4
    assert pool.snapshot()["open"] <= 2


@pytest.mark.parametrize("path", ["/close", "/truncated", "/oversize", "/disconnect"])
def test_bad_or_closed_connections_never_return_to_pool(http_pool, path):
    pool, requests = http_pool
    if path == "/close":
        assert fetch(path).data == b"ok"
    else:
        with pytest.raises(remote.UnsafeRemoteURLError):
            fetch(path)
    assert pool.snapshot()["open"] == 0
    assert len(requests) == 1
    assert fetch().data == b"ok"
    assert requests[0][1] != requests[1][1]


def test_post_failure_is_not_replayed(http_pool):
    _, requests = http_pool
    with pytest.raises(remote.UnsafeRemoteURLError):
        fetch("/disconnect", method="POST", body=b"synthetic")
    assert len(requests) == 1


def test_dns_is_revalidated_even_when_connection_is_available(http_pool, monkeypatch):
    _, requests = http_pool
    fetch()

    def reject(*args):
        raise remote.UnsafeRemoteURLError("non-public address")

    monkeypatch.setattr(remote, "_resolve_public_addresses", reject)
    with pytest.raises(remote.UnsafeRemoteURLError, match="non-public"):
        fetch()
    assert len(requests) == 1


def test_redirect_body_is_not_reused_or_followed_implicitly(http_pool):
    pool, requests = http_pool
    assert fetch("/redirect").status == 302
    assert len(requests) == 1 and pool.snapshot()["idle"] == 0


def test_connection_ownership_is_exclusive_and_wait_is_bounded(http_pool):
    pool, _ = http_pool
    pool.maximum = 1
    first = fetch()
    assert first.status == 200
    key, _, _ = pool._idle[0]
    connection, reused, generation = pool.acquire(
        key, lambda: None, time.monotonic() + 1
    )
    assert reused
    try:
        with ThreadPoolExecutor(max_workers=1) as executor:
            waiter = executor.submit(
                pool.acquire, key, lambda: None, time.monotonic() + 0.03
            )
            with pytest.raises(TimeoutError):
                waiter.result(timeout=1)
        assert pool.snapshot()["wait_timeouts"] == 1
    finally:
        pool.release(key, connection, generation, reusable=True)


def test_shutdown_discards_checked_out_connections_when_they_return(http_pool):
    pool, _ = http_pool
    fetch()
    key, _, _ = pool._idle[0]
    connection, _, generation = pool.acquire(key, lambda: None, time.monotonic() + 1)
    pool.close()
    pool.release(key, connection, generation, reusable=True)
    assert pool.snapshot()["open"] == pool.snapshot()["idle"] == 0
    with pytest.raises(TimeoutError, match="closed"):
        pool.acquire(
            key,
            lambda: pytest.fail("closed pool created a connection"),
            time.monotonic() + 1,
        )


def test_idle_expiration_closes_old_connection(http_pool):
    pool, requests = http_pool
    fetch()
    pool.idle_seconds = 0
    fetch()
    assert requests[0][1] != requests[1][1]


def test_expired_pool_wait_never_creates_a_connection(http_pool):
    pool, _ = http_pool
    with pytest.raises(TimeoutError):
        pool.acquire(
            ("https", "public.example", 443, "93.184.216.34", ""),
            lambda: pytest.fail("expired request connected"),
            time.monotonic() - 1,
        )


def test_request_remote_marks_pool_wait_as_local_overload(http_pool):
    pool, _ = http_pool
    pool.maximum = 1
    fetch()
    key, _, _ = pool._idle[0]
    connection, _, generation = pool.acquire(
        key, lambda: None, time.monotonic() + 1
    )
    try:
        with pytest.raises(remote.RemoteConnectionPoolTimeoutError):
            remote.request_remote_bytes(
                "http://public.example/slow",
                allow_http=True,
                max_bytes=10,
                timeout=0.03,
                reuse_connections=True,
            )
    finally:
        pool.release(key, connection, generation, reusable=True)


@pytest.mark.asyncio
async def test_joined_transport_preserves_pre_dispatch_pool_overload(http_pool):
    from app.ai.client import AITransportTimeout, _request_remote_joined

    pool, _ = http_pool
    pool.maximum = 1
    fetch()
    key, _, _ = pool._idle[0]
    connection, _, generation = pool.acquire(
        key, lambda: None, time.monotonic() + 1
    )
    try:
        with pytest.raises(AITransportTimeout) as caught:
            await _request_remote_joined(
                "http://public.example/slow",
                deadline=time.monotonic() + 0.03,
                method="POST",
                body=b"{}",
                max_bytes=10,
                allow_http=True,
                follow_redirects=False,
                reuse_connections=True,
            )
        assert caught.value.dispatched is False
        assert caught.value.local_overload is True
    finally:
        pool.release(key, connection, generation, reusable=True)

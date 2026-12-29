"""Exercise upload progress, stalled pipes, failure privacy and process cleanup."""

import os
from pathlib import Path
import select
import subprocess
import sys
import time

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import upload_release  # noqa: E402


def executable(path, source):
    path.write_text("#!/usr/bin/python3\n" + source)
    path.chmod(0o700)


@pytest.fixture
def pipeline(tmp_path, monkeypatch):
    package = tmp_path / "package"
    package.mkdir()
    (package / "request.json").write_bytes(b"a" * 131072)
    monkeypatch.setenv("PATH", str(tmp_path) + os.pathsep + os.environ["PATH"])
    monkeypatch.setenv("UPLOAD_TEST_ROOT", str(tmp_path))
    executable(
        tmp_path / "pv",
        """import os, sys, time
from pathlib import Path
Path(os.environ["UPLOAD_TEST_ROOT"], "pv.pid").write_text(str(os.getpid()))
total = 0
while True:
    content = os.read(0, 8192)
    if not content:
        break
    sys.stdout.buffer.write(content)
    sys.stdout.buffer.flush()
    total += len(content)
    print(total, file=sys.stderr, flush=True)
""",
    )
    executable(
        tmp_path / "ssh",
        """import os, signal, sys, time
from pathlib import Path
root = Path(os.environ["UPLOAD_TEST_ROOT"])
(root / "ssh.pid").write_text(str(os.getpid()))
mode = os.environ.get("UPLOAD_TEST_MODE", "success")
if os.environ.get("UPLOAD_TEST_IGNORE_TERM") == "1":
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
if mode == "error":
    print("private-test-diagnostic", file=sys.stderr)
    raise SystemExit(1)
if mode == "blocked":
    time.sleep(60)
else:
    with (root / "received.tar").open("wb") as output:
        while True:
            data = os.read(0, 8192)
            if not data:
                break
            output.write(data)
            time.sleep(0.02)
    if mode == "ack-blocked":
        time.sleep(60)
""",
    )
    return package


def assert_stopped(tmp_path):
    for name in ("pv.pid", "ssh.pid"):
        marker = tmp_path / name
        if marker.exists():
            with pytest.raises(ProcessLookupError):
                os.kill(int(marker.read_text()), 0)


def test_stop_processes_skips_reaped_process_groups(monkeypatch):
    class ReapedProcess:
        pid = 4242
        stdin = stdout = stderr = None

        def poll(self):
            return 0

        def wait(self, timeout=None):
            return 0

    calls = []
    monkeypatch.setattr(upload_release.os, "killpg", lambda *args: calls.append(args))
    upload_release.stop_processes([ReapedProcess()])
    assert calls == []


def test_v563_progress_warns_only_when_estimate_exceeds_budget(capsys):
    report = upload_release.report_progress
    assert not report(27_000, 406_560_435, 1, 3600)
    assert not report(99_086_336, 406_560_435, 3593.4, 16_000)
    assert not report(406_568_960, 406_560_435, 3593.4, 3600)
    assert not report(0, 406_560_435, 120, 3600)
    assert report(99_086_336, 406_560_435, 3593.4, 3600)
    output = capsys.readouterr()
    assert output.out.count("::warning::") == 1
    assert "estimated 11151s remaining" in output.err


def test_steady_progress_can_take_longer_than_idle_timeout(pipeline, capsys):
    started = time.monotonic()
    upload_release.upload(
        pipeline,
        ["request.json"],
        ["host.test", "upload 1-1"],
        stall_seconds=0.3,
        report_interval=0.05,
    )
    assert time.monotonic() - started > 0.3
    received = pipeline.parent / "received.tar"
    assert received.stat().st_size > (pipeline / "request.json").stat().st_size
    assert "bytes in" in capsys.readouterr().err
    assert_stopped(pipeline.parent)


@pytest.mark.parametrize("mode", ["blocked", "ack-blocked"])
def test_stalled_transfer_or_acknowledgement_fails_and_stops_children(
    pipeline, monkeypatch, mode
):
    monkeypatch.setenv("UPLOAD_TEST_MODE", mode)
    with pytest.raises(TimeoutError, match="no upload byte progress"):
        upload_release.upload(
            pipeline,
            ["request.json"],
            ["host.test"],
            stall_seconds=0.3,
        )
    assert_stopped(pipeline.parent)


def test_repeated_byte_count_does_not_reset_idle_timeout(pipeline):
    executable(
        pipeline.parent / "pv",
        "import sys, time\nwhile True:\n"
        "    print(8192, file=sys.stderr, flush=True)\n    time.sleep(0.02)\n",
    )
    with pytest.raises(TimeoutError):
        upload_release.upload(
            pipeline, ["request.json"], ["host.test"], stall_seconds=0.2
        )
    assert_stopped(pipeline.parent)


def test_cli_redacts_child_errors(pipeline, monkeypatch):
    monkeypatch.setenv("UPLOAD_TEST_MODE", "error")
    result = subprocess.run(
        [
            sys.executable,
            upload_release.__file__,
            "--package",
            str(pipeline),
            "--file",
            "request.json",
            "--",
            "host.test",
        ],
        capture_output=True,
        text=True,
        timeout=5,
    )
    assert result.returncode == 1
    assert "private-test-diagnostic" not in result.stdout + result.stderr
    assert "Release upload failed" in result.stderr
    assert_stopped(pipeline.parent)


def test_cancellation_stops_children_and_initial_progress_is_immediate(
    pipeline, monkeypatch
):
    monkeypatch.setenv("UPLOAD_TEST_MODE", "blocked")
    process = subprocess.Popen(
        [
            sys.executable,
            upload_release.__file__,
            "--package",
            str(pipeline),
            "--file",
            "request.json",
            "--",
            "host.test",
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    try:
        assert select.select([process.stderr], [], [], 2)[0]
        assert b"Upload progress:" in os.read(process.stderr.fileno(), 4096)
        markers = [pipeline.parent / name for name in ("pv.pid", "ssh.pid")]
        deadline = time.monotonic() + 2
        while (
            not all(marker.exists() for marker in markers)
            and time.monotonic() < deadline
        ):
            time.sleep(0.01)
        assert all(marker.exists() for marker in markers)
        process.terminate()
        output, error = process.communicate(timeout=5)
        assert process.returncode == 1
        assert "Traceback" not in error.decode()
    finally:
        if process.poll() is None:
            process.kill()
            process.communicate(timeout=5)
    assert_stopped(pipeline.parent)


def test_outer_timeout_leaves_time_to_kill_term_ignoring_children(
    pipeline, monkeypatch
):
    monkeypatch.setenv("UPLOAD_TEST_MODE", "blocked")
    monkeypatch.setenv("UPLOAD_TEST_IGNORE_TERM", "1")
    started = time.monotonic()
    process = subprocess.run(
        [
            "timeout",
            "--signal=TERM",
            "--kill-after=15s",
            "0.5s",
            sys.executable,
            upload_release.__file__,
            "--package",
            str(pipeline),
            "--file",
            "request.json",
            "--",
            "host.test",
        ],
        capture_output=True,
        text=True,
        timeout=12,
    )
    assert process.returncode == 124
    assert 4.5 < time.monotonic() - started < 12
    assert_stopped(pipeline.parent)


@pytest.mark.parametrize(
    "files", [["../request.json"], ["release.py"], ["request.json", "request.json"]]
)
def test_unsafe_members_fail_before_starting_children(pipeline, files):
    with pytest.raises(ValueError):
        upload_release.upload(pipeline, files, ["host.test"])
    assert not (pipeline.parent / "ssh.pid").exists()

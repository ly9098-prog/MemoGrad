"""Upload a release package with bounded idle time and private SSH diagnostics."""

import argparse
import math
import os
from pathlib import Path
import selectors
import signal
import subprocess
import sys
import time


def stop_processes(processes):
    for process in processes:
        if process.poll() is None:
            try:
                os.killpg(process.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
    deadline = time.monotonic() + 5
    for process in processes:
        try:
            process.wait(timeout=max(0, deadline - time.monotonic()))
        except subprocess.TimeoutExpired:
            pass
    for process in processes:
        if process.poll() is None:
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
        process.wait()
        for stream in (process.stdin, process.stdout, process.stderr):
            if stream is not None:
                stream.close()


def report_progress(
    transferred: int, package_bytes: int, elapsed: float, budget_seconds: int | None
) -> bool:
    rate = transferred / elapsed
    remaining = 0
    if rate and transferred < package_bytes:
        remaining = math.ceil((package_bytes - transferred) / rate)
    estimate = f", estimated {remaining}s remaining" if remaining else ""
    print(
        f"Upload progress: {transferred} bytes in {elapsed:.1f}s "
        f"({rate:.0f} bytes/s){estimate}",
        file=sys.stderr,
        flush=True,
    )
    if (
        remaining
        and budget_seconds
        and elapsed >= 120
        and elapsed + remaining > budget_seconds
    ):
        print(
            "::warning::At the current average rate the upload "
            f"will exceed its {budget_seconds}s budget; continuing",
            flush=True,
        )
        return True
    return False


def upload(
    package,
    files,
    ssh_args,
    *,
    stall_seconds=120,
    report_interval=15,
    budget_seconds=None,
):
    if (
        not 0 < stall_seconds <= 3600
        or (budget_seconds is not None and budget_seconds <= 0)
        or not ssh_args
        or len(files) != len(set(files))
        or set(files)
        not in (
            {"request.json"},
            {"request.json", "backend.oci.tar", "frontend.oci.tar"},
        )
    ):
        raise ValueError("invalid upload parameters")
    package_bytes = sum((Path(package) / name).stat().st_size for name in files)
    processes = []
    try:
        archive = subprocess.Popen(
            ["tar", "-C", str(package), "-cf", "-", *files],
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
        )
        processes.append(archive)
        progress = subprocess.Popen(
            ["pv", "--numeric", "--bytes", "--interval", "1"],
            stdin=archive.stdout,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            start_new_session=True,
        )
        processes.append(progress)
        archive.stdout.close()
        remote = subprocess.Popen(
            ["ssh", *ssh_args],
            stdin=progress.stdout,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
        )
        processes.append(remote)
        progress.stdout.close()
        started = last_progress = last_report = time.monotonic()
        transferred = 0
        pending = b""
        print("Upload progress: transfer started", file=sys.stderr, flush=True)
        with selectors.DefaultSelector() as events:
            events.register(progress.stderr, selectors.EVENT_READ)
            while True:
                for key, _ in events.select(min(1, stall_seconds)):
                    data = os.read(key.fd, 65536)
                    if not data:
                        events.unregister(key.fileobj)
                        continue
                    lines = (pending + data).split(b"\n")
                    pending = lines.pop()
                    for line in lines:
                        if line.isdigit() and int(line) > transferred:
                            transferred = int(line)
                            last_progress = time.monotonic()
                now = time.monotonic()
                codes = [process.poll() for process in processes]
                if any(code not in (None, 0) for code in codes):
                    raise RuntimeError("upload process failed")
                complete = all(code == 0 for code in codes)
                if now - last_report >= report_interval or complete:
                    elapsed = max(now - started, 0.001)
                    if report_progress(
                        transferred, package_bytes, elapsed, budget_seconds
                    ):
                        budget_seconds = None
                    last_report = now
                if complete:
                    return
                if now - last_progress >= stall_seconds:
                    raise TimeoutError(
                        f"no upload byte progress for {stall_seconds:g}s"
                    )
    finally:
        stop_processes(processes)


def interrupted(signum, frame):
    raise KeyboardInterrupt("upload interrupted")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--package", type=Path, required=True)
    parser.add_argument("--file", action="append", required=True)
    parser.add_argument("--stall-seconds", type=float, default=120)
    parser.add_argument("--budget-seconds", type=int)
    parser.add_argument("ssh_args", nargs=argparse.REMAINDER)
    args = parser.parse_args(argv)
    for name in (signal.SIGTERM, signal.SIGINT):
        signal.signal(name, interrupted)
    try:
        if args.ssh_args[:1] != ["--"]:
            raise ValueError("SSH arguments require a separator")
        upload(
            args.package,
            args.file,
            args.ssh_args[1:],
            stall_seconds=args.stall_seconds,
            budget_seconds=args.budget_seconds,
        )
    except TimeoutError as error:
        parser.exit(1, f"Release upload stopped: {error}.\n")
    except (
        OSError,
        ValueError,
        RuntimeError,
        subprocess.SubprocessError,
        KeyboardInterrupt,
    ):
        parser.exit(1, "Release upload failed; SSH diagnostics are private.\n")


if __name__ == "__main__":
    main()

"""Run the real entrypoints in isolation; no Docker, cluster or host firewall."""

import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


K3S_DIR = Path(__file__).resolve().parents[1]
CHAIN = "MEMOGRAD_K3S_INPUT"
FAMILIES = ("iptables", "ip6tables")
BASE_CHAINS = {
    "INPUT": [
        ["-p", "tcp", "--dport", port, "-j", "ACCEPT"] for port in ("22", "80", "443")
    ],
    "FORWARD": [["-j", "ACCEPT"]],
    "OUTPUT": [["-j", "ACCEPT"]],
    "UNRELATED": [["-p", "tcp", "--dport", "9443", "-j", "DROP"]],
}
MOCK_FIREWALL = r"""
import json
import os
from pathlib import Path
import sys

tool = Path(sys.argv[0]).name
args = sys.argv[1:]
with Path(os.environ["MOCK_LOG"]).open("a") as log:
    log.write(json.dumps([tool, *args]) + "\n")
assert args[:2] == ["-w", "5"], args
operation, chain, *rule = args[2:]
if os.environ.get("MOCK_FAIL") == f"{tool}:{operation}:{chain}":
    sys.exit(42)
path = Path(os.environ["MOCK_STATE"])
state = json.loads(path.read_text())
chains = state[tool]
if operation == "-S":
    sys.exit(0 if chain in chains else 1)
if operation == "-C":
    sys.exit(0 if rule in chains[chain] else 1)
if operation == "-N":
    assert chain not in chains
    chains[chain] = []
elif operation == "-F":
    chains[chain] = []
elif operation == "-A":
    chains[chain].append(rule)
elif operation == "-I":
    position, *rule = rule
    chains[chain].insert(int(position) - 1, rule)
else:
    raise AssertionError(args)
path.write_text(json.dumps(state))
"""


def executable(path: Path, source: str) -> None:
    path.write_text(source, encoding="utf-8")
    path.chmod(0o755)


class DeployGuardTests(unittest.TestCase):
    def setUp(self) -> None:
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name) / "temporary checkout"
        self.script = self.root / "deploy/scripts/deploy.sh"
        self.script.parent.mkdir(parents=True)
        shutil.copy2(K3S_DIR.parent / "scripts/deploy.sh", self.script)
        self.marker = self.root / "deploy/k3s/.generated/ACTIVE"
        self.marker.parent.mkdir(parents=True)
        fake_bin = self.root / "bin"
        fake_bin.mkdir()
        dirname = shutil.which("dirname")
        assert dirname is not None
        (fake_bin / "dirname").symlink_to(dirname)
        self.docker_log = self.root / "docker-called"
        executable(
            fake_bin / "docker",
            '#!/bin/bash\nprintf called >>"$DOCKER_LOG"\nexit 99\n',
        )
        self.env = {
            "PATH": str(fake_bin),
            "LANG": "C.UTF-8",
            "DOCKER_LOG": str(self.docker_log),
        }

    def run_deploy(self, *args: str, **env: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            ["/bin/bash", str(self.script), *args],
            cwd=self.root.parent,
            env=self.env | env,
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )

    def test_marker_blocks_legacy_commands_before_health_host(self) -> None:
        self.marker.touch()
        for command in (
            "init",
            "update",
            "update-all",
            "build",
            "migrate",
            "redis-restore",
        ):
            for env in ({}, {"HEALTH_HOST": "health.example.invalid"}):
                with self.subTest(command=command, env=env):
                    result = self.run_deploy(command, **env)
                    self.assertEqual(result.returncode, 1, result.stderr)
                    self.assertIn("K3s ACTIVE", result.stderr)
                    self.assertIn("禁止运行旧 Docker Compose", result.stderr)
                    self.assertIn("先停止 K3s 新写入", result.stderr)
                    self.assertNotIn("必须设置 HEALTH_HOST", result.stderr)
        self.assertTrue(self.marker.exists())
        self.assertFalse(self.docker_log.exists())

    def test_no_marker_preserves_required_health_host(self) -> None:
        result = self.run_deploy("update")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("必须设置 HEALTH_HOST", result.stderr)
        self.assertFalse(self.docker_log.exists())

    def test_explicit_marker_move_restores_legacy_entrypoint(self) -> None:
        self.marker.touch()
        self.assertEqual(self.run_deploy("update").returncode, 1)
        self.marker.rename(self.marker.with_name("ACTIVE.stopped"))
        result = self.run_deploy("help", HEALTH_HOST="health.example.invalid")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("使用方法", result.stdout)
        self.assertFalse(self.docker_log.exists())
        result = self.run_deploy("build", HEALTH_HOST="health.example.invalid")
        self.assertIn("需要安装 Docker Compose v2", result.stdout)
        self.assertTrue(self.docker_log.exists())

    def test_dangling_marker_symlink_also_blocks(self) -> None:
        self.marker.symlink_to("missing-marker-target")
        result = self.run_deploy("update")
        self.assertEqual(result.returncode, 1)
        self.assertIn("K3s ACTIVE", result.stderr)
        self.assertFalse(self.docker_log.exists())


class FirewallTests(unittest.TestCase):
    def setUp(self) -> None:
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.log = self.root / "calls.jsonl"
        self.state = self.root / "state.json"
        self.state.write_text(json.dumps(dict.fromkeys(FAMILIES, BASE_CHAINS)))
        self.bin = self.root / "bin"
        self.bin.mkdir()
        for name in FAMILIES:
            executable(self.bin / name, f"#!{sys.executable}\n" + MOCK_FIREWALL)
        executable(self.bin / "id", '#!/bin/bash\necho "$MOCK_UID"\n')
        # Only mocks are on PATH: real iptables/ip6tables cannot be invoked.
        self.env = {
            "PATH": str(self.bin),
            "MOCK_STATE": str(self.state),
            "MOCK_LOG": str(self.log),
            "MOCK_UID": "0",
        }

    def run_firewall(self, *args: str, **env: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            ["/bin/bash", str(K3S_DIR / "firewall.sh"), *args],
            env=self.env | env,
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )

    def calls(self) -> list[list[str]]:
        return (
            [json.loads(line) for line in self.log.read_text().splitlines()]
            if self.log.exists()
            else []
        )

    def assert_rules(self, interface: str) -> None:
        state = json.loads(self.state.read_text())
        rules = [
            ["-i", interface, "-p", protocol, "--dport", port, "-j", "REJECT"]
            for protocol, port in (
                ("tcp", "6443"),
                ("tcp", "10250"),
                ("tcp", "2379:2380"),
                ("udp", "8472"),
            )
        ]
        for family in FAMILIES:
            self.assertEqual(state[family][CHAIN], rules)
            jump = ["-i", interface, "-j", CHAIN]
            self.assertEqual(state[family]["INPUT"], [jump, *BASE_CHAINS["INPUT"]])
            for chain in ("FORWARD", "OUTPUT", "UNRELATED"):
                self.assertEqual(state[family][chain], BASE_CHAINS[chain])
        for _, _, _, operation, chain, *_ in self.calls():
            self.assertIn(operation, ("-S", "-N", "-F", "-A", "-C", "-I"))
            if operation in ("-N", "-F", "-A"):
                self.assertEqual(chain, CHAIN)
            elif operation in ("-C", "-I"):
                self.assertEqual(chain, "INPUT")

    def test_dual_stack_is_idempotent_and_preserves_other_rules(self) -> None:
        first = self.run_firewall()
        self.assertEqual(first.returncode, 0, first.stderr)
        self.assert_rules("eth0")
        state = json.loads(self.state.read_text())
        for family in FAMILIES:
            state[family][CHAIN].append(["-j", "RETURN"])
        self.state.write_text(json.dumps(state))
        second = self.run_firewall()
        self.assertEqual(second.returncode, 0, second.stderr)
        self.assert_rules("eth0")
        for family in FAMILIES:
            calls = [call for call in self.calls() if call[0] == family]
            self.assertEqual(sum(call[3] == "-N" for call in calls), 1)
            self.assertEqual(sum(call[3] == "-I" for call in calls), 1)
            self.assertEqual(sum(call[3] == "-C" for call in calls), 2)

    def test_explicit_interface_is_used_in_both_families(self) -> None:
        result = self.run_firewall("enp1s0.100")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assert_rules("enp1s0.100")

    def test_invalid_interfaces_and_extra_arguments_make_no_changes(self) -> None:
        for args in (
            ("",),
            ("eth0+",),
            ("--flush",),
            ("../eth0",),
            ("a" * 16,),
            ("eth0;id",),
            ("eth0", "ens3"),
        ):
            with self.subTest(args=args):
                self.assertNotEqual(self.run_firewall(*args).returncode, 0)
        self.assertEqual(self.calls(), [])

    def test_non_root_is_rejected_before_firewall_access(self) -> None:
        result = self.run_firewall(MOCK_UID="1000")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("root", result.stderr)
        self.assertEqual(self.calls(), [])

    def test_unavailable_ipv6_fails_before_any_mutation(self) -> None:
        before = self.state.read_bytes()
        result = self.run_firewall(MOCK_FAIL="ip6tables:-S:INPUT")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("IPv6 防火墙不可用", result.stderr)
        self.assertEqual(self.state.read_bytes(), before)
        self.assertTrue(all(call[3] == "-S" for call in self.calls()))

    def test_missing_ipv6_tool_is_an_explicit_failure(self) -> None:
        (self.bin / "ip6tables").unlink()
        result = self.run_firewall()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("缺少 ip6tables", result.stderr)
        self.assertEqual(self.calls(), [])

    def test_rule_failure_stops_without_installing_jump(self) -> None:
        result = self.run_firewall(MOCK_FAIL=f"iptables:-A:{CHAIN}")
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn("已为网卡", result.stdout)
        self.assertFalse(any(call[3] in ("-C", "-I") for call in self.calls()))


if __name__ == "__main__":
    unittest.main()

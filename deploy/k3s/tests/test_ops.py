"""Exercise the real ops.sh with isolated shell mocks; never contact a cluster."""

from pathlib import Path
import subprocess
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "ops.sh"
DEPLOYMENTS = [
    f"deployment/{name}"
    for name in (
        "postgres",
        "redis",
        "app",
        "worker",
        "scheduler",
        "admin",
        "web",
        "nginx",
    )
]
ORIGIN = "https://health.example.invalid"
DIAGNOSTIC = "SENSITIVE_TOOL_OUTPUT_MUST_STAY_PRIVATE"
MOCK = r"""
set -euo pipefail
tool=$MOCK_TOOL
printf '%s\0' "$tool" "$@" >>"$MOCK_LOG"
printf '\0' >>"$MOCK_LOG"
noisy() {
  printf '%s\n' "$MOCK_DIAGNOSTIC"
  printf '%s\n' "$MOCK_DIAGNOSTIC" >&2
}
if [[ "$tool" == id ]]; then
  printf '%s\n' "$MOCK_UID"
  exit 0
fi
if [[ "$tool" == curl ]]; then
  if [[ "$MOCK_FAIL" == curl ]]; then noisy; exit 37; fi
  printf '%s' "$MOCK_HTTP_STATUS"
  printf '%s\n' "$MOCK_DIAGNOSTIC" >&2
  exit 0
fi
if [[ "$tool" == nginx ]]; then
  phase=nginx-reload
  if [[ "$*" == '-t' ]]; then phase=nginx-test; fi
  noisy
  [[ "$MOCK_FAIL" != "$phase" ]] || exit 37
  exit 0
fi
[[ "$tool" == k3s ]] || exit 90
while [[ $# -gt 0 && "$1" != --request-timeout=15s ]]; do shift; done
(( $# > 0 )) || exit 91
shift
phase=$1
if [[ "$phase" == get ]]; then
  phase=status
  if [[ "$2" == deployment/* ]]; then phase=state; fi
fi
if [[ "$MOCK_FAIL" == "$phase" ]]; then noisy; exit 37; fi
case "$phase" in
  wait) noisy ;;
  state)
    state=1:1:3:3:True
    if [[ "$2" == "$MOCK_DEPLOYMENT" ]]; then state=$MOCK_STATE; fi
    printf '%s' "$state"
    ;;
  status) printf '%s\n' 'NAME READY STATUS' ;;
  exec)
    while [[ "$1" != -- ]]; do shift; done
    shift
    exec "$@"
    ;;
  *) exit 92 ;;
esac
"""


class OpsTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.bin = Path(self.temp.name)
        self.log = self.bin / "calls"
        for name in ("id", "k3s", "curl", "nginx"):
            path = self.bin / name
            path.write_text(f"#!/bin/bash\nMOCK_TOOL={name}\n" + MOCK, encoding="utf-8")
            path.chmod(0o755)
        (self.bin / "sh").symlink_to("/bin/sh")
        # PATH contains only mocks: no accidental real curl, kubectl or k3s.
        self.env = {
            "PATH": str(self.bin),
            "HOME": str(self.bin),
            "MOCK_LOG": str(self.log),
            "MOCK_DIAGNOSTIC": DIAGNOSTIC,
            "MOCK_UID": "0",
            "MOCK_FAIL": "",
            "MOCK_HTTP_STATUS": "200",
            "MOCK_DEPLOYMENT": "deployment/app",
            "MOCK_STATE": "1:1:3:3:True",
            "KUBECONFIG": "/must-not-use/remote-cluster",
            "HTTPS_PROXY": "http://proxy-user:" + DIAGNOSTIC + "@proxy.invalid:8080",
        }

    def run_ops(self, *args: str, **env: str) -> subprocess.CompletedProcess[str]:
        self.log.write_bytes(b"")
        result = subprocess.run(
            ["/bin/bash", str(SCRIPT), *args],
            env=self.env | env,
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        self.assertNotIn(DIAGNOSTIC, result.stdout + result.stderr)
        return result

    def calls(self, tool: str | None = None) -> list[list[str]]:
        records = self.log.read_bytes().split(b"\0\0")
        calls = [record.decode().split("\0") for record in records if record]
        return [call for call in calls if tool is None or call[0] == tool]

    def kubectl_calls(self, namespace: str = "memograd") -> list[list[str]]:
        prefix = [
            "k3s",
            "kubectl",
            "--kubeconfig",
            "/etc/rancher/k3s/k3s.yaml",
            "--server",
            "https://127.0.0.1:6443",
            "--namespace",
            namespace,
            "--request-timeout=15s",
        ]
        calls = self.calls("k3s")
        for call in calls:
            self.assertEqual(call[: len(prefix)], prefix)
        return [call[len(prefix) :] for call in calls]

    def assert_failed(
        self, result: subprocess.CompletedProcess[str], stage: str
    ) -> None:
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout, "")
        self.assertIn(stage, result.stderr)

    def test_health_checks_all_named_deployments_then_https(self) -> None:
        result = self.run_ops("health", ORIGIN + "/")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("All 8 Deployments", result.stdout)
        calls = self.kubectl_calls()
        self.assertEqual(
            calls[0],
            ["wait", "--for=condition=Available", "--timeout=60s", *DEPLOYMENTS],
        )
        self.assertEqual(
            [call[:2] for call in calls[1:]], [["get", d] for d in DEPLOYMENTS]
        )
        for call in calls[1:]:
            self.assertEqual(call[2], "-o")
            for field in (
                "spec.replicas",
                "status.availableReplicas",
                "metadata.generation",
                "status.observedGeneration",
                'type=="Available"',
            ):
                self.assertIn(field, call[3])
        self.assertEqual(
            self.calls()[-1],
            [
                "curl",
                "--disable",
                "--no-netrc",
                "--noproxy",
                "*",
                "--proto",
                "=https",
                "--connect-timeout",
                "5",
                "--max-time",
                "15",
                "--fail",
                "--silent",
                "--output",
                "/dev/null",
                "--write-out",
                "%{http_code}",
                ORIGIN + "/health/live",
            ],
        )

    def test_custom_namespace_for_every_command(self) -> None:
        for args in (("health", ORIGIN + ":8443"), ("status",), ("reload-nginx",)):
            with self.subTest(args=args):
                result = self.run_ops(*args, "ops-test")
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertTrue(self.kubectl_calls("ops-test"))

    def test_non_root_stops_before_cluster_or_http_calls(self) -> None:
        for args in (("health", ORIGIN), ("status",), ("reload-nginx",)):
            with self.subTest(args=args):
                result = self.run_ops(*args, MOCK_UID="1000")
                self.assert_failed(result, "root")
                self.assertEqual(self.calls(), [["id", "-u"]])

    def test_invalid_arguments_never_execute_tools_or_echo_input(self) -> None:
        invalid = [
            (),
            (DIAGNOSTIC,),
            ("health",),
            ("status", "ns", "extra"),
            ("reload-nginx", "ns", "extra"),
            ("health", ORIGIN, "ns", "extra"),
        ]
        invalid += [("status", ns) for ns in ("", "-all", "UPPER", "bad/ns", "x" * 64)]
        invalid += [
            ("health", url)
            for url in (
                "http://health.example.invalid",
                ORIGIN + "/path",
                ORIGIN + "?x=1",
                ORIGIN + "#fragment",
                "https://user:" + DIAGNOSTIC + "@host.invalid",
                "https://host.invalid\n" + DIAGNOSTIC,
                "--config",
            )
        ]
        for args in invalid:
            with self.subTest(args=args):
                result = self.run_ops(*args)
                self.assertEqual(result.returncode, 2)
                self.assertIn("Usage:", result.stderr)
                self.assertEqual(self.calls(), [])

    def test_wait_failure_stops_before_get_or_curl(self) -> None:
        result = self.run_ops("health", ORIGIN, MOCK_FAIL="wait")
        self.assert_failed(result, "Deployment Available")
        self.assertEqual(len(self.kubectl_calls()), 1)
        self.assertEqual(self.calls("curl"), [])

    def test_each_deployment_must_have_available_active_observed_replicas(self) -> None:
        states = (
            "0:0:3:3:True",
            "1::3:3:True",
            "2:1:3:3:True",
            "1:1:3:2:True",
            "1:1:3:3:False",
            "1:1:3:3:Unknown",
            "",
            DIAGNOSTIC,
        )
        for deployment in DEPLOYMENTS:
            for state in states:
                with self.subTest(deployment=deployment, state=state):
                    result = self.run_ops(
                        "health", ORIGIN, MOCK_DEPLOYMENT=deployment, MOCK_STATE=state
                    )
                    self.assert_failed(result, deployment)
                    self.assertEqual(self.kubectl_calls()[-1][:2], ["get", deployment])
                    self.assertEqual(self.calls("curl"), [])

    def test_get_failure_hides_partial_output(self) -> None:
        result = self.run_ops("health", ORIGIN, MOCK_FAIL="state")
        self.assert_failed(result, "active replica")
        self.assertEqual(len(self.kubectl_calls()), 2)
        self.assertEqual(self.calls("curl"), [])

    def test_https_transport_failure_and_non_200_fail_without_retry(self) -> None:
        for env in (
            {"MOCK_FAIL": "curl"},
            *(
                {"MOCK_HTTP_STATUS": code}
                for code in ("000", "204", "301", "401", "503", DIAGNOSTIC)
            ),
        ):
            with self.subTest(env=env):
                result = self.run_ops("health", ORIGIN, **env)
                self.assert_failed(result, "HTTPS health/live")
                self.assertEqual(len(self.calls("curl")), 1)
                self.assertEqual(len(self.kubectl_calls()), 9)

    def test_reload_checks_and_reloads_same_container_in_order(self) -> None:
        result = self.run_ops("reload-nginx")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            self.kubectl_calls(),
            [
                [
                    "exec",
                    "deployment/nginx",
                    "--container",
                    "nginx",
                    "--",
                    "sh",
                    "-ec",
                    "nginx -t && nginx -s reload",
                ]
            ],
        )
        self.assertEqual(
            self.calls("nginx"), [["nginx", "-t"], ["nginx", "-s", "reload"]]
        )
        self.assertEqual(self.calls("curl"), [])

    def test_reload_failure_boundaries_never_retry_or_roll_back(self) -> None:
        for phase, count in (("exec", 0), ("nginx-test", 1), ("nginx-reload", 2)):
            with self.subTest(phase=phase):
                result = self.run_ops("reload-nginx", MOCK_FAIL=phase)
                self.assert_failed(result, "Nginx")
                self.assertEqual(len(self.kubectl_calls()), 1)
                self.assertEqual(
                    self.calls("nginx"),
                    [["nginx", "-t"], ["nginx", "-s", "reload"]][:count],
                )

    def test_status_uses_only_resource_tables_and_hides_failed_stdout(self) -> None:
        for failure in ("", "status"):
            with self.subTest(failure=failure):
                result = self.run_ops("status", MOCK_FAIL=failure)
                self.assertEqual(
                    self.kubectl_calls(),
                    [["get", "deployments,pods,services,persistentvolumeclaims"]],
                )
                self.assertEqual(self.calls("curl"), [])
                if failure:
                    self.assert_failed(result, "resource status")
                else:
                    self.assertEqual(result.returncode, 0, result.stderr)
                    self.assertEqual(result.stdout, "NAME READY STATUS\n")

    def test_missing_k3s_fails_before_network_calls(self) -> None:
        (self.bin / "k3s").unlink()
        result = self.run_ops("status")
        self.assert_failed(result, "K3s prerequisite")
        self.assertEqual(self.calls(), [["id", "-u"]])

    def test_only_health_requires_curl(self) -> None:
        (self.bin / "curl").unlink()
        result = self.run_ops("health", ORIGIN)
        self.assert_failed(result, "curl prerequisite")
        self.assertEqual(self.kubectl_calls(), [])
        for command in ("status", "reload-nginx"):
            result = self.run_ops(command)
            self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == "__main__":
    unittest.main()

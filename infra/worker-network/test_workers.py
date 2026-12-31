import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import workers as w

URL = "http://[fd7a:115c:a1e0::2]:13773"
WORKER = {
    "Online": True,
    "Tags": [w.WORKER],
    "TailscaleIPs": ["100.64.0.2", "fd7a:115c:a1e0::2"],
    "PublicKey": "node",
}
LINK = {
    "environmentId": "pip",
    "access": "approval-required",
    "urls": [URL],
    "status": "reachable",
}


class WorkerTests(unittest.TestCase):
    def test_only_online_worker_with_tailnet_ipv6(self):
        self.assertEqual(w.check_node(WORKER, w.WORKER), URL)
        for override in [
            {"Online": False},
            {"Tags": [w.CONTROLLER]},
            {"Tags": [w.CONTROLLER, w.WORKER]},
            {"TailscaleIPs": ["127.0.0.1", "100.64.0.3", "::1", "2001:db8::1"]},
        ]:
            with self.subTest(override=override), self.assertRaises(w.SetupError):
                w.check_node({**WORKER, **override}, w.WORKER)

    def test_join_refuses_existing_network_and_insecure_key(self):
        with tempfile.TemporaryDirectory() as root, patch.object(w, "run") as run:
            key = Path(root) / "key"
            key.touch(mode=0o600)
            run.return_value = '{"BackendState":"Running"}'
            with self.assertRaises(w.SetupError):
                w.join("https://control.example.org", key, w.WORKER)
            run.assert_called_once_with("tailscale", "status", "--json")
            key.chmod(0o644)
            with self.assertRaises(w.SetupError):
                w.join("https://control.example.org", key, w.WORKER)
            with self.assertRaises(w.SetupError):
                w.join("http://control.example.org", key, w.WORKER)
            self.assertEqual(run.call_count, 1)

    def test_join_uses_key_file_and_checks_assigned_role(self):
        with tempfile.TemporaryDirectory() as root, patch.object(w, "run") as run:
            key = Path(root) / "key"
            key.touch(mode=0o600)
            key.write_text("private")
            run.side_effect = [
                '{"BackendState":"NeedsLogin"}',
                "",
                json.dumps({"BackendState": "Running", "Self": WORKER}),
            ]
            with self.assertRaises(w.SetupError):
                w.join("https://control.example.org", key, w.CONTROLLER)
            args = run.call_args_list[1].args
            self.assertIn("--auth-key=file:" + str(key.absolute()), args)
            self.assertNotIn("private", " ".join(args))

    def test_ssh_arguments_are_not_shell_input(self):
        for host in ("-oProxyCommand=bad", "foo\nbar", "a;echo", "a b"):
            with self.assertRaises(w.SetupError):
                w.ssh(host, "true")

    def test_failure_does_not_echo_credential(self):
        error = subprocess.CalledProcessError(1, ["t3"], stderr="private")
        with (
            patch("subprocess.run", side_effect=error),
            self.assertRaises(w.SetupError) as caught,
        ):
            w.run("t3", stdin="private")
        self.assertNotIn("private", str(caught.exception))

    def test_publish_never_replaces_a_forward_or_uses_funnel(self):
        for cfg in [
            {"TCP": {"13773": {"TCPForward": "127.0.0.1:80"}}},
            {"AllowFunnel": {"public:443": True}},
        ]:
            with (
                patch.object(w, "status", return_value={"Self": WORKER}),
                patch.object(w, "identity", return_value="pip"),
                patch.object(w, "run", return_value=json.dumps(cfg)) as run,
            ):
                with self.assertRaises(w.SetupError):
                    w.publish(3773)
                run.assert_called_once_with("tailscale", "serve", "status", "--json")

    def test_enrollment_and_rerun(self):
        with (
            patch.object(w, "status", return_value={"Peer": {"node": WORKER}}),
            patch.object(w, "identity", return_value="pip"),
            patch.object(
                w,
                "ssh",
                side_effect=[self.report(), '{"credential":"secret"}', self.report()],
            ) as ssh,
            patch.object(w, "links", side_effect=[[], [LINK], [LINK]]),
            patch.object(w, "run") as run,
        ):
            self.assertEqual(w.register("box", 3773), LINK)
            self.assertEqual(w.register("box", 3773), LINK)
            run.assert_called_once_with(
                "t3",
                "environment",
                "link",
                "--from",
                "-",
                "--access",
                "approval-required",
                stdin=URL + " secret\n",
            )
            self.assertEqual(ssh.call_count, 3)

    def report(self, **overrides):
        return json.dumps(
            {"environmentId": "pip", "node": "node", "url": URL, **overrides}
        )

    def test_mismatch_and_stale_links_fail_before_minting(self):
        for report, links in [
            (self.report(node="other"), []),
            (self.report(environmentId="other"), []),
            (self.report(url="http://evil.invalid"), []),
            (self.report(), [{**LINK, "status": "expired"}]),
            (self.report(), [{**LINK, "environmentId": "different"}]),
            (self.report(), [{**LINK, "access": "full-access"}]),
        ]:
            with (
                patch.object(w, "status", return_value={"Peer": {"node": WORKER}}),
                patch.object(w, "identity", return_value="pip"),
                patch.object(w, "ssh", return_value=report) as ssh,
                patch.object(w, "links", return_value=links),
                self.assertRaises(w.SetupError),
            ):
                try:
                    w.register("box", 3773)
                finally:
                    self.assertEqual(ssh.call_count, 1)

    def test_policy_is_one_way(self):
        policy = json.loads(Path(__file__).with_name("policy.json").read_text())
        self.assertEqual(
            policy["acls"],
            [
                {
                    "action": "accept",
                    "src": [w.CONTROLLER],
                    "dst": [f"{w.WORKER}:{w.PORT}"],
                }
            ],
        )


if __name__ == "__main__":
    unittest.main()

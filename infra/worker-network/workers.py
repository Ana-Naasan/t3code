#!/usr/bin/env python3
"""Enroll Pip workers on a private Headscale network. Python 3.10+, no dependencies."""

import argparse
import ipaddress
import json
import re
import stat
import subprocess
import sys
import urllib.parse
import urllib.request
from pathlib import Path

PORT = 13773
PREFIX = ipaddress.ip_network("fd7a:115c:a1e0::/48")
CONTROLLER = "tag:pip-controller"
WORKER = "tag:pip-worker"
ACCESS = "approval-required"


class SetupError(Exception):
    pass


def run(*args, stdin=None, timeout=40):
    # The pairing response and some CLI errors can contain credentials.
    try:
        result = subprocess.run(
            args,
            input=stdin,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=True,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        raise SetupError(
            f"{args[0]} failed. Check the executable, permissions and connectivity."
        ) from exc
    return result.stdout.strip()


def check_node(node, role):
    tags = node.get("Tags") or []
    if (
        not node.get("Online")
        or role not in tags
        or {CONTROLLER, WORKER}.issubset(tags)
    ):
        raise SetupError(f"Expected an online {role} node with no conflicting role.")
    for raw in node.get("TailscaleIPs") or []:
        ip = ipaddress.ip_address(raw)
        if ip in PREFIX:
            return f"http://[{ip}]:{PORT}"
    raise SetupError("No private Tailscale IPv6 address. Check the Headscale prefixes.")


def status(role):
    network = json.loads(run("tailscale", "status", "--json"))
    if network.get("BackendState") != "Running":
        raise SetupError("Start Tailscale before continuing.")
    check_node(network["Self"], role)
    return network


def join(control, key_file, role):
    url = urllib.parse.urlsplit(control)
    if (
        url.scheme != "https"
        or not url.hostname
        or url.username is not None
        or url.path not in ("", "/")
        or url.query
        or url.fragment
    ):
        raise SetupError("Use the HTTPS origin of your Headscale server.")
    key = key_file.lstat()
    if not stat.S_ISREG(key.st_mode) or key.st_mode & 0o077:
        raise SetupError("Use a private, regular key file with mode 0600.")
    network = json.loads(run("tailscale", "status", "--json"))
    if network.get("BackendState") != "NeedsLogin":
        raise SetupError(
            "Only fresh clients can join. Refusing to change an existing network."
        )
    run(
        "tailscale",
        "up",
        "--accept-dns=false",
        "--accept-routes=false",
        "--login-server=" + control,
        "--auth-key=file:" + str(key_file.absolute()),
        "--timeout=60s",
        timeout=70,
    )
    status(role)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def identity(origin):
    # Never send a private address through the shell's HTTP proxy.
    client = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    try:
        with client.open(origin + "/.well-known/t3/environment", timeout=8) as response:
            value = json.loads(response.read(65536))["environmentId"]
    except (OSError, ValueError, KeyError, TypeError) as exc:
        raise SetupError(
            f"Could not verify Pip at {origin}. Check T3 and the network policy."
        ) from exc
    if not isinstance(value, str) or not value:
        raise SetupError("Invalid environment identity.")
    return value


def publish(port):
    if not 1 <= port <= 65535:
        raise SetupError("Invalid local T3 port.")
    node = status(WORKER)["Self"]
    local = f"127.0.0.1:{port}"
    env_id = identity("http://" + local)
    config = json.loads(run("tailscale", "serve", "status", "--json") or "{}") or {}
    existing = (config.get("TCP") or {}).get(str(PORT))
    if any((config.get("AllowFunnel") or {}).values()):
        raise SetupError("Disable public Funnel access before publishing a worker.")
    if existing is not None and existing != {"TCPForward": local}:
        raise SetupError(f"Serve port {PORT} already belongs to another service.")
    if not existing:
        run("tailscale", "serve", "--bg", f"--tcp={PORT}", "tcp://" + local)
        current = json.loads(run("tailscale", "serve", "status", "--json"))
        if current.get("TCP", {}).get(str(PORT)) != {"TCPForward": local}:
            raise SetupError("Tailscale did not confirm the requested TCP forward.")
    return {
        "node": node["PublicKey"],
        "url": check_node(node, WORKER),
        "environmentId": env_id,
    }


def ssh(host, *command, stdin=None):
    if not re.fullmatch(r"[a-zA-Z0-9_][a-zA-Z0-9_.@-]*", host):
        raise SetupError("Use a trusted SSH config alias or user@hostname.")
    return run(
        "ssh",
        "-T",
        "-oBatchMode=yes",
        "-oStrictHostKeyChecking=yes",
        "-oConnectTimeout=10",
        "--",
        host,
        *command,
        stdin=stdin or "",
        timeout=60,
    )


def links():
    return json.loads(run("t3", "environment", "list", "--json"))


def verify_link(link, url):
    if (
        link["access"] != ACCESS
        or url not in link["urls"]
        or link["status"] != "reachable"
    ):
        raise SetupError(
            "The link is stale or has different permissions. Review it in T3 before retrying."
        )


def register(host, port):
    status(CONTROLLER)
    # Bootstrap over the operator's authenticated management channel. Never
    # transmit a pairing credential to an address chosen from DNS or a label.
    remote = json.loads(
        ssh(
            host,
            "python3",
            "-",
            "publish",
            "--port",
            str(port),
            stdin=Path(__file__).read_text(),
        )
    )
    network = status(CONTROLLER)
    peer = (network.get("Peer") or {}).get(remote["node"])
    if not peer:
        raise SetupError("The SSH worker is not visible on this controller's tailnet.")
    url = check_node(peer, WORKER)
    if remote["url"] != url or identity(url) != remote["environmentId"]:
        raise SetupError("The SSH and private network identities do not match.")
    env_id = remote["environmentId"]
    for link in links():
        if link["environmentId"] == env_id:
            verify_link(link, url)
            return link
        if url in link["urls"]:
            raise SetupError(
                "This worker address is already associated with another environment."
            )
    issued = json.loads(
        ssh(host, "t3", "auth", "pairing", "create", "--ttl", "2m", "--json")
    )
    code = issued["credential"]
    if not isinstance(code, str) or not code or any(c.isspace() for c in code):
        raise SetupError("Invalid one-time credential.")
    run(
        "t3",
        "environment",
        "link",
        "--from",
        "-",
        "--access",
        ACCESS,
        stdin=f"{url} {code}\n",
    )
    for link in links():
        if link["environmentId"] == env_id:
            verify_link(link, url)
            return link
    raise SetupError("T3 did not confirm the requested worker link.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    enroll = commands.add_parser("join", help="Enroll a fresh Tailscale client")
    enroll.add_argument("role", choices=["controller", "worker"])
    enroll.add_argument("control")
    enroll.add_argument("key_file", type=Path)
    for name in ("publish", "register"):
        sub = commands.add_parser(name)
        if name == "register":
            sub.add_argument("ssh_host")
        sub.add_argument(
            "--port", type=int, default=3773, help="Worker's loopback T3 port"
        )
    commands.add_parser("list", help="List T3 links with current health")
    args = parser.parse_args()
    if args.action == "join":
        join(
            args.control, args.key_file, WORKER if args.role == "worker" else CONTROLLER
        )
        print(f"Joined as {args.role}. Remove the used key file.")
    elif args.action == "publish":
        print(json.dumps(publish(args.port)))
    elif args.action == "register":
        print(json.dumps(register(args.ssh_host, args.port)))
    else:
        print(json.dumps(links(), indent=2))


if __name__ == "__main__":
    try:
        main()
    except SetupError as error:
        sys.exit(str(error))
    except (KeyError, TypeError, ValueError, OSError):
        sys.exit(
            "Unexpected response or inaccessible file. Check the T3 and Tailscale setup."
        )
